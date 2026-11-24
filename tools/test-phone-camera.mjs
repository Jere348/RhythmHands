import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { parseH264CodecFromAnnexB, hasSpsNal, concatBytes } from '../src/engine/phone-stream.js';

const require = createRequire(import.meta.url);
const {
  ScrcpyStreamParser,
  parseAdbDevices,
  parseScrcpyCameras,
  planCameraAttempts,
} = require('../electron/phone-camera.cjs');

// 1. ADB devices parsing
{
  const sample = [
    '* daemon not running; starting now at tcp:5037',
    '* daemon started successfully',
    'List of devices attached',
    'a16a137b               unauthorized usb:3-2 transport_id:1',
    'emulator-5554          device product:sdk_gphone64 model:Pixel_8_Pro device:emu64x transport_id:2',
    '',
  ].join('\n');

  const devs = parseAdbDevices(sample);
  assert.equal(devs.length, 2);
  assert.equal(devs[0].serial, 'a16a137b');
  assert.equal(devs[0].state, 'unauthorized');
  assert.equal(devs[1].serial, 'emulator-5554');
  assert.equal(devs[1].state, 'device');
  assert.equal(devs[1].model, 'Pixel 8 Pro');
}

// 2. scrcpy-server v3.3.4 list_cameras + list_camera_sizes parsing
{
  const sample = `
[server] INFO: List of cameras:
    --camera-id=0    (back, 4000x3000, fps=[15, 24, 30, 60])
        - 3840x2160
        - 1920x1080
        - 1280x720
        - 640x480
      High speed capture (--camera-high-speed):
        - 1920x1080 (fps=[120, 240])
        - 1280x720 (fps=[120, 240])
    --camera-id=1    (front, 4624x3468, fps=[15, 30, 60])
        - 1920x1080
        - 1280x720
        - 640x360
`;
  const cams = parseScrcpyCameras(sample);
  assert.equal(cams.length, 2);

  assert.equal(cams[0].id, '0');
  assert.equal(cams[0].facing, 'back');
  assert.deepEqual(cams[0].fps, [15, 24, 30, 60]);
  assert.equal(cams[0].sizes.length, 4);
  assert.equal(cams[0].highSpeedSizes.length, 2);
  assert.equal(cams[0].maxRegularFps, 60);
  assert.equal(cams[0].maxHighSpeedFps, 240);
  assert.equal(cams[0].maxFps, 240);

  // 'max' mode on rear camera prefers 120fps high-speed at 1280x720 (sweet spot > 60fps), then 240fps, then 60fps regular
  const backMax = planCameraAttempts(cams[0], 'max');
  assert.equal(backMax[0].highSpeed, true);
  assert.equal(backMax[0].fps, 120);
  assert.equal(backMax[0].size, '1280x720');
  assert.ok(backMax.some((a) => !a.highSpeed && a.fps === 60 && a.size === '640x480'));

  // Explicit 240fps picks 240fps high-speed first
  const back240 = planCameraAttempts(cams[0], 240);
  assert.equal(back240[0].highSpeed, true);
  assert.equal(back240[0].fps, 240);

  // Explicit 60fps picks regular 60fps at compact size (640x480)
  const back60 = planCameraAttempts(cams[0], 60);
  assert.equal(back60[0].highSpeed, false);
  assert.equal(back60[0].fps, 60);
  assert.equal(back60[0].size, '640x480');

  // Front camera with max 60fps regular picks 640x360@60fps first
  const frontMax = planCameraAttempts(cams[1], 'max');
  assert.equal(frontMax[0].highSpeed, false);
  assert.equal(frontMax[0].fps, 60);
  assert.equal(frontMax[0].size, '640x360');

  // OEM camera (like POCO F5 Pro) whose regular AE list stops at 30 but supports high-speed 120fps:
  // requesting 60fps must try 60fps regular & 120fps high-speed BEFORE dropping to 30fps!
  const pocoCam = {
    id: '0',
    facing: 'back',
    fps: [10, 15, 24, 30],
    sizes: [{ width: 1280, height: 720 }, { width: 640, height: 480 }],
    highSpeedSizes: [{ width: 1280, height: 720, fps: [120, 240] }],
  };
  const poco60 = planCameraAttempts(pocoCam, 60);
  assert.equal(poco60[0].fps, 60);
  assert.equal(poco60[0].highSpeed, false);
  const idxHs120 = poco60.findIndex((a) => a.highSpeed && a.fps === 120);
  const idxReg30 = poco60.findIndex((a) => !a.highSpeed && a.fps === 30);
  assert.ok(idxHs120 > 0 && idxHs120 < idxReg30, 'high-speed 120 should come before 30fps fallback');
}

// 3. ScrcpyStreamParser framing across arbitrary TCP chunk boundaries
{
  const dummy = Buffer.from([0x00]);
  const codecMeta = Buffer.alloc(12);
  codecMeta.writeUInt32BE(0x68323634, 0); // 'h264'
  codecMeta.writeUInt32BE(1280, 4);
  codecMeta.writeUInt32BE(720, 8);

  const makePacket = (ptsAndFlags, payload) => {
    const hdr = Buffer.alloc(12);
    hdr.writeBigUInt64BE(ptsAndFlags, 0);
    hdr.writeUInt32BE(payload.length, 8);
    return Buffer.concat([hdr, payload]);
  };

  const spsPayload = Buffer.from([0x00, 0x00, 0x00, 0x01, 0x67, 0x64, 0x00, 0x28, 0xac]);
  const keyPayload = Buffer.from([0x00, 0x00, 0x00, 0x01, 0x65, 0x88, 0x84]);
  const deltaPayload = Buffer.from([0x00, 0x00, 0x00, 0x01, 0x41, 0x9a]);

  const fullStream = Buffer.concat([
    dummy,
    codecMeta,
    makePacket(1n << 63n, spsPayload),
    makePacket((1n << 62n) | 16666n, keyPayload),
    makePacket(33333n, deltaPayload),
  ]);

  let readyMeta = null;
  const packets = [];
  let error = null;
  const parser = new ScrcpyStreamParser({
    onReady: (m) => { readyMeta = m; },
    onPacket: (p) => { packets.push(p); },
    onError: (e) => { error = e; },
  });

  // Feed 3 bytes at a time to verify partial-read buffering
  for (let i = 0; i < fullStream.length; i += 3) {
    parser.push(fullStream.subarray(i, i + 3));
  }

  assert.equal(error, null);
  assert.deepEqual(readyMeta, { codec: 'h264', codecId: 0x68323634, width: 1280, height: 720 });
  assert.equal(packets.length, 3);
  assert.equal(packets[0].isConfig, true);
  assert.equal(packets[0].isKeyFrame, false);
  assert.deepEqual(Buffer.from(packets[0].data), spsPayload);
  assert.equal(packets[1].isConfig, false);
  assert.equal(packets[1].isKeyFrame, true);
  assert.equal(packets[1].ptsUs, 16666);
  assert.equal(packets[2].isConfig, false);
  assert.equal(packets[2].isKeyFrame, false);
  assert.equal(packets[2].ptsUs, 33333);

  // Error codec id 1 should trigger onError
  let errMsg = '';
  const errParser = new ScrcpyStreamParser({
    onReady: () => { assert.fail('should not fire onReady'); },
    onPacket: () => {},
    onError: (e) => { errMsg = e.message; },
  });
  errParser.push(Buffer.from([0x00, 0x00, 0x00, 0x00, 0x01]));
  assert.match(errMsg, /deshabilitó/);
}

// 4. H.264 Annex-B SPS codec string extraction
{
  const highProfile = new Uint8Array([0x00, 0x00, 0x00, 0x01, 0x67, 0x64, 0x00, 0x28, 0xac]);
  assert.equal(parseH264CodecFromAnnexB(highProfile), 'avc1.640028');
  assert.equal(hasSpsNal(highProfile), true);

  const baseline3Byte = new Uint8Array([0x00, 0x00, 0x01, 0x27, 0x42, 0xe0, 0x1f, 0x00]);
  assert.equal(parseH264CodecFromAnnexB(baseline3Byte), 'avc1.42e01f');

  const idrOnly = new Uint8Array([0x00, 0x00, 0x00, 0x01, 0x65, 0x88, 0x84, 0x00]);
  assert.equal(parseH264CodecFromAnnexB(idrOnly), null);
  assert.equal(hasSpsNal(idrOnly), false);

  const combined = concatBytes(highProfile, idrOnly);
  assert.equal(combined.byteLength, highProfile.byteLength + idrOnly.byteLength);
  assert.equal(parseH264CodecFromAnnexB(combined), 'avc1.640028');
}

console.log('phone-camera: all checks passed');
