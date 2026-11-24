import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const ASSETS = [
  {
    name: 'modelo de manos de MediaPipe',
    url: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task',
    target: fileURLToPath(new URL('../assets/models/hand_landmarker.task', import.meta.url)),
    minSize: 1024 * 1024,
  },
  {
    name: 'servidor de cámara USB (scrcpy-server v3.3.4)',
    url: 'https://github.com/Genymobile/scrcpy/releases/download/v3.3.4/scrcpy-server-v3.3.4',
    target: fileURLToPath(new URL('../assets/tools/scrcpy-server', import.meta.url)),
    minSize: 50 * 1024,
    sha256: '8588238c9a5a00aa542906b6ec7e6d5541d9ffb9b5d0f6e1bc0e365e2303079e',
  },
];

async function sha256File(filepath) {
  const buf = await readFile(filepath);
  return createHash('sha256').update(buf).digest('hex');
}

async function ensureAsset({ name, url, target, minSize, sha256 }) {
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    const existing = await stat(target).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (existing?.isFile() && existing.size > minSize) {
      if (!sha256 || (await sha256File(target)) === sha256) {
        console.log(`${name} ya disponible; se omite la descarga.`);
        return;
      }
      console.warn(`Checksum inválido en ${target}; descargando de nuevo...`);
    }
    await mkdir(new URL('.', `file://${target}`), { recursive: true });
    console.log(`Descargando ${name}...`);
    const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(120_000) });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} ${response.statusText}`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary, { flags: 'wx' }));
    if ((await stat(temporary)).size <= minSize) {
      throw new Error(`El archivo descargado es demasiado pequeño (se esperaba más de ${minSize} bytes).`);
    }
    if (sha256) {
      const actual = await sha256File(temporary);
      if (actual !== sha256) throw new Error(`SHA-256 inesperado (${actual})`);
    }
    await rename(temporary, target);
    console.log(`${name} guardado en ${target}`);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    console.error(`No se pudo descargar ${name}: ${error.message}. Comprueba la conexión y ejecuta npm install de nuevo.`);
    process.exitCode = 1;
  }
}

// Electron 45 downloads its binary lazily; prepare it now for an offline first launch.
try {
  await import('electron');
} catch (error) {
  console.error(`No se pudo preparar Electron para usarlo sin conexión: ${error.message}. Comprueba la conexión y ejecuta npm install de nuevo.`);
  process.exit(1);
}

for (const asset of ASSETS) {
  await ensureAsset(asset);
}

// Optionally rebuild torch-enabled scrcpy-server if baksmali/smali are installed and not yet generated.
try {
  const torchTarget = fileURLToPath(new URL('../assets/tools/scrcpy-server-torch', import.meta.url));
  const exists = await stat(torchTarget).catch(() => null);
  if (!exists?.isFile()) {
    const { buildTorchServer } = await import('./patch-scrcpy-torch.mjs');
    buildTorchServer();
  }
} catch (error) {
  console.warn(`Aviso: no se pudo generar scrcpy-server-torch (${error.message}); se usará scrcpy-server estándar.`);
}
