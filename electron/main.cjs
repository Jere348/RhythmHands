const { app, BrowserWindow, ipcMain, net, protocol, session } = require('electron');
const path = require('node:path');
const { cp, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const { PhoneCameraBridge } = require('./phone-camera.cjs');

const ROOT = path.resolve(__dirname, '..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.task': 'application/octet-stream',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.webm': 'audio/webm',
};

protocol.registerSchemesAsPrivileged([{
  scheme: 'app',
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    corsEnabled: true,
    stream: true,
  },
}]);

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

function isAppURL(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'app:' && url.host === 'game';
  } catch {
    return false;
  }
}

function isInside(root, filename) {
  const relative = path.relative(root, filename);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

async function resolveSongsDir() {
  if (!app.isPackaged) return path.join(ROOT, 'songs');

  const executableDir = process.platform === 'win32' && process.env.PORTABLE_EXECUTABLE_DIR
    ? process.env.PORTABLE_EXECUTABLE_DIR
    : process.env.APPIMAGE
      ? path.dirname(process.env.APPIMAGE)
      : path.dirname(process.execPath);
  const bundledSongs = path.join(process.resourcesPath, 'songs');

  async function prepare(directory) {
    let exists = true;
    try {
      await lstat(directory);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      exists = false;
    }
    await mkdir(directory, { recursive: true });
    // Test actual writes (including read-only mounts), not just permission bits.
    const probe = await mkdtemp(path.join(directory, '.rhythmhands-write-'));
    await rm(probe, { recursive: true });
    // Always add missing bundled files (never overwriting the player's), so upgrading
    // over an older songs folder still gets the new bundled songs.
    await cp(bundledSongs, directory, { recursive: true, force: false, errorOnExist: false });
    if (exists) await mergeSongIndex(path.join(bundledSongs, 'index.json'), path.join(directory, 'index.json'));
    return directory;
  }

  async function mergeSongIndex(bundledIndex, userIndex) {
    const readIds = async (file) => {
      try {
        const ids = JSON.parse(await readFile(file, 'utf8'));
        return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
      } catch {
        return [];
      }
    };
    const current = await readIds(userIndex);
    const missing = (await readIds(bundledIndex)).filter((id) => !current.includes(id));
    if (missing.length) await writeFile(userIndex, JSON.stringify([...current, ...missing], null, 2) + '\n');
  }

  try {
    return await prepare(path.join(executableDir, 'songs'));
  } catch (error) {
    console.warn('No se pudo usar songs junto al ejecutable; usando userData:', error.message);
    return prepare(path.join(app.getPath('userData'), 'songs'));
  }
}

app.whenReady().then(async () => {
  const SONGS_DIR = await resolveSongsDir();
  const RENDERER_DIR = path.join(ROOT, 'dist-renderer');
  console.info('RhythmHands songs:', SONGS_DIR);
  const asarRoot = app.isPackaged && path.basename(ROOT) === 'app.asar';
  const realRoot = await realpath(ROOT).catch((error) => {
    if (!asarRoot) throw error;
    return ROOT;
  });
  const realRendererRoot = await realpath(RENDERER_DIR).catch((error) => {
    if (!asarRoot) throw error;
    return RENDERER_DIR;
  });
  const realSongsRoot = await realpath(SONGS_DIR);
  protocol.handle('app', async (request) => {
    try {
      if (!isAppURL(request.url)) return new Response('Not found', { status: 404 });
      const pathname = decodeURIComponent(new URL(request.url).pathname);
      const isSong = pathname === '/songs' || pathname.startsWith('/songs/');
      const isRootAsset = pathname.startsWith('/assets/') || pathname.startsWith('/node_modules/');
      const root = isSong ? SONGS_DIR : isRootAsset ? ROOT : RENDERER_DIR;
      const realBase = isSong ? realSongsRoot : isRootAsset ? realRoot : realRendererRoot;
      const relativeURL = isSong
        ? pathname.slice('/songs'.length)
        : (pathname === '/' ? '/index.html' : pathname);
      const filename = path.resolve(root, `.${relativeURL || '/'}`);
      if (!isInside(root, filename)) return new Response('Not found', { status: 404 });
      // Check symlinks as well as the URL's resolved path.
      let realFilename;
      try {
        realFilename = await realpath(filename);
      } catch (error) {
        // Some Electron versions cannot realpath virtual files inside ASAR.
        // External songs always require the realpath/symlink check.
        if (isSong || !asarRoot) throw error;
      }
      if (realFilename && !isInside(realBase, realFilename)) return new Response('Not found', { status: 404 });
      const response = await net.fetch(pathToFileURL(filename).href);
      const headers = new Headers(response.headers);
      const mime = MIME[path.extname(filename).toLowerCase()];
      if (mime) headers.set('Content-Type', mime);
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });

  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    callback(permission === 'media'
      && isAppURL(details.requestingUrl)
      && details.mediaTypes?.length === 1
      && details.mediaTypes[0] === 'video');
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin, details) => (
    permission === 'media'
    && isAppURL(requestingOrigin)
    && details.mediaType === 'video'
  ));

  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 960,
    minHeight: 540,
    backgroundColor: '#05050c',
    autoHideMenuBar: true,
    title: 'RhythmHands',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const phoneCamera = new PhoneCameraBridge({
    rootDir: ROOT,
    userDataDir: app.getPath('userData'),
  });

  const safeSend = (channel, payload) => {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  };

  ipcMain.handle('phone-cam:probe', () => phoneCamera.probe());
  ipcMain.handle('phone-cam:stop', () => phoneCamera.stop());
  ipcMain.handle('phone-cam:start', (_event, opts) => phoneCamera.start(opts || {}, {
    onMeta: (meta) => safeSend('phone-cam:meta', meta),
    onPacket: (packet) => safeSend('phone-cam:packet', packet),
    onStatus: (status) => safeSend('phone-cam:status', status),
  }));

  const stopPhoneCamera = () => { phoneCamera.stop().catch(() => { }); };
  win.on('closed', stopPhoneCamera);
  app.on('before-quit', stopPhoneCamera);

  const guardNavigation = (event, url) => {
    if (!isAppURL(url)) event.preventDefault();
  };
  win.webContents.on('will-navigate', guardNavigation);
  win.webContents.on('will-frame-navigate', (event) => guardNavigation(event, event.url));
  win.webContents.on('will-redirect', guardNavigation);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      event.preventDefault();
      if (!input.isAutoRepeat) win.setFullScreen(!win.isFullScreen());
    }
    if (!app.isPackaged && input.type === 'keyDown' && input.key === 'F12' && !input.isAutoRepeat) {
      event.preventDefault();
      win.webContents.toggleDevTools();
    }
  });

  await win.loadURL('app://game/index.html');
}).catch((error) => {
  console.error('No se pudo iniciar RhythmHands:', error);
  app.exit(1);
});

app.on('window-all-closed', () => app.quit());
