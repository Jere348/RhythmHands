const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('rhythmHands', {
  isElectron: true,
  phoneCamera: {
    probe: () => ipcRenderer.invoke('phone-cam:probe'),
    start: (opts) => ipcRenderer.invoke('phone-cam:start', opts),
    stop: () => ipcRenderer.invoke('phone-cam:stop'),
    onMeta: (cb) => subscribe('phone-cam:meta', cb),
    onPacket: (cb) => subscribe('phone-cam:packet', cb),
    onStatus: (cb) => subscribe('phone-cam:status', cb),
  },
});
