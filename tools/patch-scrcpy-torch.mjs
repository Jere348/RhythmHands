#!/usr/bin/env node
// Patches scrcpy-server v3.3.4's CameraCapture.createCaptureRequest to honor RH_TORCH=1
// via official Android Camera2 CaptureRequest.FLASH_MODE = FLASH_MODE_TORCH (2).
// Requires baksmali, smali, unzip, and zip (only needed when rebuilding assets/tools/scrcpy-server-torch).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOOLS_DIR = path.resolve(__dirname, '../assets/tools');
const SRC_JAR = path.join(TOOLS_DIR, 'scrcpy-server');
const OUT_JAR = path.join(TOOLS_DIR, 'scrcpy-server-torch');

const TARGET_SNIPPET = `    :cond_24
    invoke-virtual {v0}, Landroid/hardware/camera2/CaptureRequest$Builder;->build()Landroid/hardware/camera2/CaptureRequest;`;

const PATCHED_SNIPPET = `    :cond_24
    const-string v1, "1"

    const-string v2, "RH_TORCH"

    invoke-static {v2}, Ljava/lang/System;->getenv(Ljava/lang/String;)Ljava/lang/String;

    move-result-object v2

    invoke-virtual {v1, v2}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z

    move-result v1

    if-eqz v1, :cond_rh_torch_end

    sget-object v1, Landroid/hardware/camera2/CaptureRequest;->FLASH_MODE:Landroid/hardware/camera2/CaptureRequest$Key;

    const/4 v2, 0x2

    invoke-static {v2}, Ljava/lang/Integer;->valueOf(I)Ljava/lang/Integer;

    move-result-object v2

    invoke-virtual {v0, v1, v2}, Landroid/hardware/camera2/CaptureRequest$Builder;->set(Landroid/hardware/camera2/CaptureRequest$Key;Ljava/lang/Object;)V

    :cond_rh_torch_end
    invoke-virtual {v0}, Landroid/hardware/camera2/CaptureRequest$Builder;->build()Landroid/hardware/camera2/CaptureRequest;`;

export function buildTorchServer() {
  if (!fs.existsSync(SRC_JAR)) {
    throw new Error(`No existe ${SRC_JAR}`);
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-torch-'));
  try {
    const jarDir = path.join(tmp, 'jar');
    const smaliDir = path.join(tmp, 'smali');
    fs.mkdirSync(jarDir, { recursive: true });
    execFileSync('unzip', ['-q', SRC_JAR, '-d', jarDir]);
    execFileSync('baksmali', ['d', path.join(jarDir, 'classes.dex'), '-o', smaliDir]);

    const smaliFile = path.join(smaliDir, 'com/genymobile/scrcpy/video/CameraCapture.smali');
    const original = fs.readFileSync(smaliFile, 'utf8');
    if (!original.includes(TARGET_SNIPPET)) {
      throw new Error('No se encontró el patrón esperado en CameraCapture.smali');
    }
    fs.writeFileSync(smaliFile, original.replace(TARGET_SNIPPET, PATCHED_SNIPPET), 'utf8');

    const newDex = path.join(jarDir, 'classes.dex');
    fs.unlinkSync(newDex);
    execFileSync('smali', ['a', smaliDir, '-o', newDex]);

    const tmpOut = path.join(tmp, 'scrcpy-server-torch.jar');
    execFileSync('zip', ['-q', '-r', tmpOut, '.'], { cwd: jarDir });
    fs.copyFileSync(tmpOut, OUT_JAR);
    console.log(`Servidor con soporte de linterna guardado en ${OUT_JAR} (${fs.statSync(OUT_JAR).size} bytes)`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildTorchServer();
}
