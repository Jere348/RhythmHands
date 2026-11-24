// USB Android phone camera bridge over ADB using scrcpy-server v3.3.4.
// Streams raw hardware-encoded H.264 frames directly from the phone's Camera2 API
// at 60 FPS or high-speed 120+ FPS with no phone APK, no root, and no v4l2loopback.
const { execFile, spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const SCRCPY_VERSION = '3.3.4';
const REMOTE_SERVER_PATH = '/data/local/tmp/rh-scrcpy-server.jar';
const PACKET_FLAG_CONFIG = 1n << 63n;
const PACKET_FLAG_KEY_FRAME = 1n << 62n;
const PACKET_PTS_MASK = (1n << 62n) - 1n;
const CODEC_H264 = 0x68323634;
const CODEC_H265 = 0x68323635;
const CODEC_AV1 = 0x00617631;
const MAX_PACKET_BYTES = 16 * 1024 * 1024;

function execFileAsync(cmd, args, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
      } else {
        resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
      }
    });
  });
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------- Pure parsers (exported for unit tests) ----------

function parseAdbDevices(stdout) {
  const lines = String(stdout || '').split(/\r?\n/);
  const devices = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('List of devices') || line.startsWith('*')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    const serial = parts[0];
    const state = parts[1];
    const meta = {};
    for (const token of parts.slice(2)) {
      const idx = token.indexOf(':');
      if (idx > 0) meta[token.slice(0, idx)] = token.slice(idx + 1);
    }
    devices.push({
      serial,
      state,
      model: (meta.model || '').replace(/_/g, ' '),
      product: meta.product || '',
      device: meta.device || '',
      usb: meta.usb || '',
      transportId: meta.transport_id || '',
    });
  }
  return devices;
}

function parseIntList(text) {
  if (!text) return [];
  return [...new Set(
    text.split(',')
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0),
  )].sort((a, b) => a - b);
}

function parseScrcpyCameras(output) {
  const lines = String(output || '').split(/\r?\n/);
  const cameras = [];
  let current = null;
  let inHighSpeed = false;

  for (const line of lines) {
    const camMatch = line.match(/--camera-id=(\S+)\s+\(([^,)]+),\s*(\d+x\d+)(?:,\s*fps=\[([^\]]*)\])?\)/);
    if (camMatch) {
      current = {
        id: camMatch[1],
        facing: camMatch[2].trim().toLowerCase(),
        sensorSize: camMatch[3],
        fps: parseIntList(camMatch[4]),
        sizes: [],
        highSpeedSizes: [],
      };
      cameras.push(current);
      inHighSpeed = false;
      continue;
    }
    if (!current) continue;
    if (/high\s+speed\s+capture/i.test(line)) {
      inHighSpeed = true;
      continue;
    }
    if (inHighSpeed) {
      const hsMatch = line.match(/^\s*-\s*(\d+)x(\d+)\s*\(fps=\[([^\]]*)\]\)/);
      if (hsMatch) {
        current.highSpeedSizes.push({
          width: Number.parseInt(hsMatch[1], 10),
          height: Number.parseInt(hsMatch[2], 10),
          fps: parseIntList(hsMatch[3]),
        });
      }
    } else {
      const sizeMatch = line.match(/^\s*-\s*(\d+)x(\d+)\s*$/);
      if (sizeMatch) {
        current.sizes.push({
          width: Number.parseInt(sizeMatch[1], 10),
          height: Number.parseInt(sizeMatch[2], 10),
        });
      }
    }
  }

  for (const cam of cameras) {
    const hsFps = cam.highSpeedSizes.flatMap((s) => s.fps);
    cam.allFps = [...new Set([...cam.fps, ...hsFps])].sort((a, b) => a - b);
    cam.maxRegularFps = cam.fps.length ? cam.fps[cam.fps.length - 1] : 30;
    cam.maxHighSpeedFps = hsFps.length ? Math.max(...hsFps) : 0;
    cam.maxFps = Math.max(cam.maxRegularFps, cam.maxHighSpeedFps);
  }
  return cameras;
}

// Picks a compact landscape resolution suited for low-latency MediaPipe hand tracking (480..1280px wide).
function pickBestSizes(sizes, idealW = 640, maxPreferredW = 1280) {
  if (!sizes || !sizes.length) return [];
  const scored = sizes
    .filter((s) => s.width >= 320 && s.height >= 240)
    .map((s) => {
      const landscape = s.width >= s.height;
      const ar = landscape ? s.width / s.height : s.height / s.width;
      const goodAr = ar >= 1.25 && ar <= 1.9; // 4:3 .. 16:9
      const inRange = s.width >= 480 && s.width <= maxPreferredW;
      const dist = Math.abs(s.width - idealW);
      // Lower score is better
      const score =
        (landscape ? 0 : 10000) +
        (goodAr ? 0 : 4000) +
        (inRange ? 0 : 2000) +
        (s.width < 480 ? 1500 : 0) +
        dist;
      return { size: s, score };
    })
    .sort((a, b) => a.score - b.score);

  const unique = [];
  const seen = new Set();
  for (const { size } of scored) {
    const key = `${size.width}x${size.height}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(size);
    }
  }
  return unique;
}

// Builds an ordered list of scrcpy camera capture attempts from best to safest fallback.
// targetFps: 'max' (prefer >60fps e.g. 120fps if supported, else 60fps, else max) or numeric (240, 120, 60, 30).
function planCameraAttempts(camera, targetFps = 'max') {
  const attempts = [];
  const seen = new Set();
  const pushAttempt = (a) => {
    const key = `${a.size || 'auto'}|${a.fps || 0}|${a.highSpeed ? 1 : 0}`;
    if (seen.has(key)) return;
    seen.add(key);
    attempts.push(a);
  };

  const regSizes = pickBestSizes(camera?.sizes || [], 640, 1280);
  const regPrimary = regSizes[0] ? `${regSizes[0].width}x${regSizes[0].height}` : null;
  const regSecondary = regSizes[1] ? `${regSizes[1].width}x${regSizes[1].height}` : null;
  const regFpsList = (camera?.fps || []).slice().sort((a, b) => b - a);

  // Collect high-speed candidates ordered by preferred size then FPS.
  const hsSizes = camera?.highSpeedSizes || [];
  const hsCandidatesForFps = (fps) => {
    const matching = hsSizes.filter((s) => s.fps.includes(fps));
    return pickBestSizes(matching, 1280, 1920).slice(0, 2);
  };

  const allHsFps = [...new Set(hsSizes.flatMap((s) => s.fps))].sort((a, b) => b - a);
  const wantNumeric = targetFps !== 'max' && Number.isFinite(Number(targetFps)) && Number(targetFps) > 0
    ? Number(targetFps)
    : null;

  if (wantNumeric === null) {
    // 'max': prefer 120fps (or highest in 61..120), then >120fps if no 61..120 exists,
    // then regular >=60fps, then regular max, then auto.
    const sweetSpotHs = allHsFps.filter((f) => f > 60 && f <= 120);
    const ultraHs = allHsFps.filter((f) => f > 120);
    const hsOrder = [...sweetSpotHs, ...ultraHs];

    for (const fps of hsOrder) {
      for (const s of hsCandidatesForFps(fps)) {
        pushAttempt({ size: `${s.width}x${s.height}`, fps, highSpeed: true });
      }
    }
    // Regular mode: prefer highest >= 60, then highest available
    for (const fps of regFpsList) {
      if (regPrimary) pushAttempt({ size: regPrimary, fps, highSpeed: false });
      if (regSecondary && fps >= 60) pushAttempt({ size: regSecondary, fps, highSpeed: false });
    }
    // If camera metadata was empty/missing, still try 60fps explicitly before auto
    if (!regFpsList.length) {
      pushAttempt({ size: '1280x720', fps: 60, highSpeed: false });
      pushAttempt({ size: '640x480', fps: 60, highSpeed: false });
    }
  } else {
    // User chose an explicit target FPS (e.g. 240, 120, 60, 30)
    const hsAtOrBelow = allHsFps.filter((f) => f <= wantNumeric);
    const regAtOrBelow = regFpsList.filter((f) => f <= wantNumeric);

    if (wantNumeric > 60) {
      // Try exact or highest high-speed <= wantNumeric first
      for (const fps of hsAtOrBelow) {
        for (const s of hsCandidatesForFps(fps)) {
          pushAttempt({ size: `${s.width}x${s.height}`, fps, highSpeed: true });
        }
      }
      // Also try regular if camera supports >60 in regular mode
      for (const fps of regAtOrBelow) {
        if (regPrimary) pushAttempt({ size: regPrimary, fps, highSpeed: false });
      }
    } else {
      // <= 60 FPS: always try the exact requested FPS first (some OEMs like Xiaomi support 60fps even when AE ranges only list 30).
      if (regPrimary) pushAttempt({ size: regPrimary, fps: wantNumeric, highSpeed: false });
      if (regSecondary) pushAttempt({ size: regSecondary, fps: wantNumeric, highSpeed: false });
      // If user asked for 60 FPS and camera has high-speed >= 60 (e.g. 120fps), prefer that over dropping to 30fps.
      if (wantNumeric >= 60 && allHsFps.length) {
        const lowestHs = allHsFps[allHsFps.length - 1];
        for (const s of hsCandidatesForFps(lowestHs)) {
          pushAttempt({ size: `${s.width}x${s.height}`, fps: lowestHs, highSpeed: true });
        }
      }
      for (const fps of regAtOrBelow) {
        if (regPrimary) pushAttempt({ size: regPrimary, fps, highSpeed: false });
        if (regSecondary) pushAttempt({ size: regSecondary, fps, highSpeed: false });
      }
      pushAttempt({ size: null, fps: wantNumeric, highSpeed: false });
    }

    // Fallback to highest available regular FPS if nothing matched
    for (const fps of regFpsList) {
      if (regPrimary) pushAttempt({ size: regPrimary, fps, highSpeed: false });
    }
  }

  // Final guaranteed-safe fallback: let scrcpy-server pick size and fps automatically
  pushAttempt({ size: null, fps: 60, highSpeed: false });
  pushAttempt({ size: null, fps: 0, highSpeed: false });
  return attempts;
}

// Stateful binary parser for scrcpy-server v3.3.4 stream (dummy byte + codec meta + frame meta packets).
class ScrcpyStreamParser {
  constructor({ onReady, onPacket, onError }) {
    this.onReady = onReady;
    this.onPacket = onPacket;
    this.onError = onError;
    this.state = 'dummy'; // 'dummy' -> 'codec' -> 'header' -> 'payload'
    this.buf = Buffer.alloc(0);
    this.packetMeta = null;
  }

  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    while (true) {
      if (this.state === 'dummy') {
        if (this.buf.length < 1) return;
        this.buf = this.buf.subarray(1);
        this.state = 'codec';
      } else if (this.state === 'codec') {
        if (this.buf.length < 4) return;
        const codecId = this.buf.readUInt32BE(0);
        if (codecId === 0 || codecId === 1) {
          this.onError(new Error(`scrcpy deshabilitó el stream de video (código ${codecId})`));
          return;
        }
        if (this.buf.length < 12) return;
        const width = this.buf.readUInt32BE(4);
        const height = this.buf.readUInt32BE(8);
        this.buf = this.buf.subarray(12);
        const codec = codecId === CODEC_H264 ? 'h264' : codecId === CODEC_H265 ? 'h265' : codecId === CODEC_AV1 ? 'av1' : `0x${codecId.toString(16)}`;
        this.state = 'header';
        this.onReady({ codec, codecId, width, height });
      } else if (this.state === 'header') {
        if (this.buf.length < 12) return;
        const ptsAndFlags = this.buf.readBigUInt64BE(0);
        const packetSize = this.buf.readUInt32BE(8);
        if (packetSize > MAX_PACKET_BYTES) {
          this.onError(new Error(`Paquete de video inválido (${packetSize} bytes)`));
          return;
        }
        this.buf = this.buf.subarray(12);
        const isConfig = (ptsAndFlags & PACKET_FLAG_CONFIG) !== 0n;
        const isKeyFrame = !isConfig && (ptsAndFlags & PACKET_FLAG_KEY_FRAME) !== 0n;
        const ptsUs = isConfig ? 0 : Number(ptsAndFlags & PACKET_PTS_MASK);
        this.packetMeta = { isConfig, isKeyFrame, ptsUs, packetSize };
        this.state = 'payload';
      } else if (this.state === 'payload') {
        const { packetSize } = this.packetMeta;
        if (this.buf.length < packetSize) return;
        // Copy out a standalone Uint8Array so Electron IPC doesn't retain the whole backing buffer.
        const data = Uint8Array.from(this.buf.subarray(0, packetSize));
        this.buf = this.buf.subarray(packetSize);
        const meta = this.packetMeta;
        this.packetMeta = null;
        this.state = 'header';
        this.onPacket({
          isConfig: meta.isConfig,
          isKeyFrame: meta.isKeyFrame,
          ptsUs: meta.ptsUs,
          data,
        });
      }
    }
  }
}

// ---------- Phone Camera Bridge Manager ----------

class PhoneCameraBridge {
  constructor({ rootDir, userDataDir }) {
    this.rootDir = rootDir;
    this.userDataDir = userDataDir;
    this.adbPath = null;
    this.pushedSerials = new Set();
    this.active = null; // { serial, port, proc, socket }
    this.sessionSeq = 0;
  }

  async findAdb() {
    if (this.adbPath) {
      try {
        await execFileAsync(this.adbPath, ['version'], 3000);
        return this.adbPath;
      } catch {
        this.adbPath = null;
      }
    }

    const candidates = ['adb'];
    if (process.env.ADB_PATH) candidates.unshift(process.env.ADB_PATH);
    if (process.platform === 'win32') {
      const local = process.env.LOCALAPPDATA || '';
      const home = os.homedir();
      candidates.push(
        path.join(local, 'Android', 'Sdk', 'platform-tools', 'adb.exe'),
        path.join(home, 'AppData', 'Local', 'Android', 'Sdk', 'platform-tools', 'adb.exe'),
        'C:\\platform-tools\\adb.exe',
      );
    } else {
      const home = os.homedir();
      candidates.push(
        '/usr/bin/adb',
        '/usr/local/bin/adb',
        path.join(home, 'Android', 'Sdk', 'platform-tools', 'adb'),
        path.join(home, '.local', 'bin', 'adb'),
      );
    }

    for (const candidate of candidates) {
      if (!candidate) continue;
      try {
        await execFileAsync(candidate, ['version'], 3000);
        this.adbPath = candidate;
        return candidate;
      } catch {}
    }
    return null;
  }

  async resolveServerJar() {
    const torchUnpacked = path.join(this.rootDir, 'assets', 'tools', 'scrcpy-server-torch')
      .replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
    const torchDirect = path.join(this.rootDir, 'assets', 'tools', 'scrcpy-server-torch');
    const unpackedPath = path.join(this.rootDir, 'assets', 'tools', 'scrcpy-server')
      .replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
    const directPath = path.join(this.rootDir, 'assets', 'tools', 'scrcpy-server');
    const systemPaths = ['/usr/share/scrcpy/scrcpy-server', '/usr/local/share/scrcpy/scrcpy-server'];

    for (const p of [torchUnpacked, torchDirect, unpackedPath, directPath, ...systemPaths]) {
      try {
        const st = await fsp.stat(p);
        if (st.isFile() && st.size > 30_000 && !p.includes('app.asar' + path.sep)) {
          return p;
        }
      } catch {}
    }

    // Fallback: if bundled inside app.asar, extract to userData so adb push can read it.
    for (const fallback of [torchDirect, directPath]) {
      if (fs.existsSync(fallback)) {
        const extracted = path.join(this.userDataDir || os.tmpdir(), path.basename(fallback));
        const data = await fsp.readFile(fallback);
        await fsp.mkdir(path.dirname(extracted), { recursive: true });
        await fsp.writeFile(extracted, data);
        return extracted;
      }
    }

    throw new Error('Falta assets/tools/scrcpy-server. Ejecuta "npm install" con conexión para descargarlo.');
  }

  async ensureServerPushed(adb, serial) {
    const jarPath = await this.resolveServerJar();
    const localSize = (await fsp.stat(jarPath)).size;
    try {
      const { stdout } = await execFileAsync(adb, ['-s', serial, 'shell', `wc -c < ${REMOTE_SERVER_PATH} 2>/dev/null || echo 0`], 4000);
      if (Number.parseInt(stdout.trim(), 10) === localSize) {
        this.pushedSerials.add(serial);
        return;
      }
    } catch {}
    await execFileAsync(adb, ['-s', serial, 'push', jarPath, REMOTE_SERVER_PATH], 15000);
    this.pushedSerials.add(serial);
  }

  async getDeviceName(adb, serial, fallbackModel) {
    try {
      const { stdout } = await execFileAsync(
        adb,
        ['-s', serial, 'shell', 'getprop ro.product.marketname; echo ---; getprop ro.product.model; echo ---; getprop ro.build.version.release'],
        4000,
      );
      const [market, model, androidVer] = stdout.split('---').map((s) => s.trim());
      const name = market || model || fallbackModel || serial;
      return { name, androidVersion: androidVer || '' };
    } catch {
      return { name: fallbackModel || serial, androidVersion: '' };
    }
  }

  async probe() {
    const adb = await this.findAdb();
    if (!adb) {
      return {
        adbAvailable: false,
        status: 'no-adb',
        devices: [],
        cameras: [],
        message: 'No se encontró ADB. Instala "android-tools-adb" (Linux) o Android Platform Tools (Windows).',
      };
    }

    let stdout = '';
    try {
      ({ stdout } = await execFileAsync(adb, ['devices', '-l'], 6000));
    } catch (err) {
      return {
        adbAvailable: true,
        status: 'error',
        devices: [],
        cameras: [],
        message: `Error ejecutando ADB: ${err.message}`,
      };
    }

    const devices = parseAdbDevices(stdout);
    if (!devices.length) {
      return {
        adbAvailable: true,
        status: 'no-device',
        devices: [],
        cameras: [],
        message: 'No se detectó ningún celular por cable USB. Activa "Depuración USB" en Opciones de desarrollador.',
      };
    }

    const readyDev = devices.find((d) => d.state === 'device');
    if (!readyDev) {
      const unauth = devices.find((d) => d.state === 'unauthorized');
      if (unauth) {
        return {
          adbAvailable: true,
          status: 'unauthorized',
          devices,
          device: unauth,
          cameras: [],
          message: `Celular detectado (${unauth.model || unauth.serial}). Acepta "¿Permitir depuración USB?" en la pantalla del celular y pulsa Reintentar.`,
        };
      }
      const first = devices[0];
      return {
        adbAvailable: true,
        status: first.state || 'offline',
        devices,
        device: first,
        cameras: [],
        message: `Celular en estado "${first.state}". Reconecta el cable USB o desbloquea el celular.`,
      };
    }

    const { name, androidVersion } = await this.getDeviceName(adb, readyDev.serial, readyDev.model);
    const deviceInfo = { ...readyDev, name, androidVersion };

    const androidMajor = Number.parseInt(androidVersion, 10);
    if (Number.isFinite(androidMajor) && androidMajor < 12) {
      return {
        adbAvailable: true,
        status: 'unsupported',
        devices,
        device: deviceInfo,
        cameras: [],
        message: `${name} usa Android ${androidVersion}. La cámara directa por cable requiere Android 12 o superior.`,
      };
    }

    try {
      await this.ensureServerPushed(adb, readyDev.serial);
      const { stdout: listOut, stderr: listErr } = await execFileAsync(
        adb,
        [
          '-s', readyDev.serial,
          'shell',
          `CLASSPATH=${REMOTE_SERVER_PATH} app_process / com.genymobile.scrcpy.Server ${SCRCPY_VERSION} log_level=info list_cameras=true list_camera_sizes=true cleanup=false`,
        ],
        10000,
      );
      const cameras = parseScrcpyCameras(`${listOut}\n${listErr}`);
      return {
        adbAvailable: true,
        status: 'ready',
        devices,
        device: deviceInfo,
        cameras,
        message: cameras.length
          ? `${name} listo (${cameras.length} cámaras detectadas)`
          : `${name} conectado, pero no se listaron cámaras compatibles`,
      };
    } catch (err) {
      const detail = (err.stderr || err.stdout || err.message || '').trim().split(/\r?\n/).slice(-2).join(' ');
      return {
        adbAvailable: true,
        status: 'error',
        devices,
        device: deviceInfo,
        cameras: [],
        message: `No se pudo consultar la cámara de ${name}: ${detail}`,
      };
    }
  }

  async stop() {
    this.sessionSeq++;
    const current = this.active;
    this.active = null;
    if (!current) return;
    await this.teardownInstance(current);
  }

  async teardownInstance(inst) {
    if (!inst) return;
    try { inst.socket?.destroy(); } catch {}
    if (inst.proc && !inst.proc.killed) {
      try { inst.proc.kill('SIGTERM'); } catch {}
      setTimeout(() => {
        try { if (!inst.proc.killed) inst.proc.kill('SIGKILL'); } catch {}
      }, 400).unref();
    }
    if (inst.adb && inst.serial && inst.port) {
      await execFileAsync(inst.adb, ['-s', inst.serial, 'forward', '--remove', `tcp:${inst.port}`], 3000).catch(() => {});
    }
  }

  async start(opts = {}, callbacks = {}) {
    const seq = ++this.sessionSeq;
    const prev = this.active;
    this.active = null;
    if (prev) await this.teardownInstance(prev);

    const probeResult = await this.probe();
    if (seq !== this.sessionSeq) return { cancelled: true };
    if (probeResult.status !== 'ready') {
      throw new Error(probeResult.message || 'Celular no disponible por USB');
    }

    const adb = await this.findAdb();
    const { device, cameras } = probeResult;

    // Select camera by explicit ID, else by facing ('front' | 'back'), else first camera.
    let selectedCamera = null;
    if (opts.cameraId && opts.cameraId !== 'auto') {
      selectedCamera = cameras.find((c) => c.id === String(opts.cameraId)) || null;
    }
    if (!selectedCamera && opts.facing) {
      selectedCamera = cameras.find((c) => c.facing === opts.facing) || null;
    }
    if (!selectedCamera) {
      selectedCamera = cameras.find((c) => c.facing === 'front') || cameras[0] || null;
    }

    const rotation = [0, 90, 180, 270].includes(Number(opts.rotation)) ? Number(opts.rotation) : 0;
    const effectiveFacing = selectedCamera?.facing || opts.facing || 'front';
    const enableTorch = Boolean(opts.torch) && effectiveFacing === 'back';
    const attempts = planCameraAttempts(selectedCamera, opts.targetFps ?? 'max');
    let lastError = null;

    for (const attempt of attempts) {
      if (seq !== this.sessionSeq) return { cancelled: true };
      try {
        const result = await this.launchAttempt({
          seq,
          adb,
          device,
          camera: selectedCamera,
          facing: effectiveFacing,
          attempt,
          rotation,
          torch: enableTorch,
          callbacks,
        });
        return result;
      } catch (err) {
        lastError = err;
        console.warn('[PhoneCamera] Intento fallido:', attempt, err.message);
      }
    }

    throw lastError || new Error('No se pudo iniciar la cámara del celular por USB');
  }

  async launchAttempt({ seq, adb, device, camera, facing, attempt, rotation, torch = false, callbacks }) {
    const port = await getFreePort();
    const scid = crypto.randomBytes(4).readUInt32BE(0) & 0x7fffffff;
    const scidHex = scid.toString(16).padStart(8, '0');
    const socketName = `scrcpy_${scidHex}`;

    await execFileAsync(adb, ['-s', device.serial, 'forward', `tcp:${port}`, `localabstract:${socketName}`], 4000);

    const serverArgs = [];
    if (torch && facing === 'back') serverArgs.push('RH_TORCH=1');
    serverArgs.push(
      `CLASSPATH=${REMOTE_SERVER_PATH}`,
      'app_process', '/', 'com.genymobile.scrcpy.Server', SCRCPY_VERSION,
      `scid=${scidHex}`,
      'log_level=warn',
      'tunnel_forward=true',
      'video=true',
      'audio=false',
      'control=false',
      'video_source=camera',
      'video_codec=h264',
      `video_bit_rate=${attempt.highSpeed || (attempt.fps || 0) > 60 ? 10000000 : 6000000}`,
      'send_device_meta=false',
      'send_codec_meta=true',
      'send_frame_meta=true',
      'send_dummy_byte=true',
      'cleanup=false',
      'power_on=false',
    );

    if (camera?.id != null) {
      serverArgs.push(`camera_id=${camera.id}`);
    } else if (facing) {
      serverArgs.push(`camera_facing=${facing}`);
    }
    if (attempt.size) serverArgs.push(`camera_size=${attempt.size}`);
    if (attempt.fps > 0) serverArgs.push(`camera_fps=${attempt.fps}`);
    if (attempt.highSpeed) serverArgs.push('camera_high_speed=true');
    if (rotation) serverArgs.push(`capture_orientation=${rotation}`);

    const proc = spawn(adb, ['-s', device.serial, 'shell', serverArgs.join(' ')], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const inst = { adb, serial: device.serial, port, proc, socket: null };
    let procStderr = '';
    let procExited = false;
    let procExitCode = null;
    proc.stdout.on('data', (d) => { procStderr += d.toString(); });
    proc.stderr.on('data', (d) => { procStderr += d.toString(); });
    proc.on('exit', (code) => {
      procExited = true;
      procExitCode = code;
    });

    const cleanup = async () => {
      if (this.active === inst) this.active = null;
      await this.teardownInstance(inst);
    };

    try {
      const meta = await this.connectAndHandshake({ seq, inst, port, isProcExited: () => procExited, getLog: () => procStderr, callbacks });
      if (seq !== this.sessionSeq) {
        await cleanup();
        return { cancelled: true };
      }

      this.active = inst;

      // Notify renderer if phone gets unplugged mid-stream
      const onDisconnect = () => {
        if (this.active !== inst) return;
        this.active = null;
        this.teardownInstance(inst).catch(() => {});
        callbacks.onStatus?.({
          state: 'disconnected',
          message: 'Se desconectó la cámara del celular USB.',
        });
      };
      inst.socket.once('close', onDisconnect);
      proc.once('exit', () => {
        if (this.active === inst) onDisconnect();
      });

      return {
        serial: device.serial,
        deviceName: device.name,
        cameraId: camera?.id ?? 'auto',
        facing: camera?.facing ?? facing,
        width: meta.width,
        height: meta.height,
        codec: meta.codec,
        requestedFps: attempt.fps || camera?.maxRegularFps || 60,
        highSpeed: Boolean(attempt.highSpeed),
        torch: Boolean(torch && facing === 'back'),
        rotation,
      };
    } catch (err) {
      await cleanup();
      const extra = procStderr.trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' | ');
      const detail = extra ? `${err.message} (${extra})` : err.message;
      throw new Error(procExitCode != null && !extra ? `${detail} (exit ${procExitCode})` : detail);
    }
  }

  connectAndHandshake({ seq, inst, port, isProcExited, getLog, callbacks }) {
    return new Promise((resolve, reject) => {
      const connectDeadline = Date.now() + 5500;
      let settled = false;
      let streamStarted = false;
      let handshakeTimer = null;

      const clearTimers = () => {
        if (handshakeTimer) {
          clearTimeout(handshakeTimer);
          handshakeTimer = null;
        }
      };

      const fail = (err) => {
        if (settled) return;
        settled = true;
        clearTimers();
        reject(err);
      };

      const tryConnect = () => {
        if (settled) return;
        if (seq !== this.sessionSeq) return fail(new Error('Cancelado'));
        if (isProcExited()) return fail(new Error('El servidor de cámara se cerró en el celular'));
        if (Date.now() > connectDeadline) return fail(new Error('Tiempo de espera agotado conectando con la cámara del celular'));

        const socket = net.createConnection({ host: '127.0.0.1', port });
        socket.setNoDelay(true);
        inst.socket = socket;

        let gotAnyByte = false;
        const parser = new ScrcpyStreamParser({
          onReady: (meta) => {
            streamStarted = true;
            clearTimers();
            callbacks.onMeta?.(meta);
            if (!settled) {
              settled = true;
              resolve(meta);
            }
          },
          onPacket: (packet) => {
            callbacks.onPacket?.(packet);
          },
          onError: (err) => {
            socket.destroy();
            fail(err);
          },
        });

        socket.on('data', (chunk) => {
          if (!gotAnyByte) {
            gotAnyByte = true;
            // Once dummy byte arrives, give Camera2 + encoder up to 6s to emit codec metadata.
            handshakeTimer = setTimeout(() => {
              socket.destroy();
              fail(new Error('La cámara del celular no envió video a tiempo'));
            }, 6000);
          }
          parser.push(chunk);
        });

        socket.on('error', () => {
          // Handled in close
        });

        socket.on('close', () => {
          if (settled || streamStarted) return;
          if (!gotAnyByte && !isProcExited() && Date.now() < connectDeadline) {
            setTimeout(tryConnect, 70);
          } else {
            const log = getLog().trim();
            fail(new Error(log ? 'La cámara rechazó esta configuración' : 'Conexión cerrada antes de recibir video'));
          }
        });
      };

      tryConnect();
    });
  }
}

module.exports = {
  PhoneCameraBridge,
  ScrcpyStreamParser,
  parseAdbDevices,
  parseScrcpyCameras,
  planCameraAttempts,
};
