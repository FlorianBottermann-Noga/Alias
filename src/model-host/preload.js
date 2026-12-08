'use strict';

// Bridge for the hidden model page: receives texts, returns findings.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('modelHost', {
  onRequest: (callback) => ipcRenderer.on('model:recognize', (_e, id, text) => callback(id, text)),
  onCancel: (callback) => ipcRenderer.on('model:cancel', (_e, id) => callback(id)),
  reply: (id, result) => ipcRenderer.send('model:result', id, result),
  progress: (id, done, total) => ipcRenderer.send('model:progress', id, done, total),
  status: (state, detail) => ipcRenderer.send('model:status', state, detail),
});
