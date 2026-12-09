'use strict';

// Bridge for the hidden speech page: receives jobs (probe, load,
// transcribe), returns results. Audio arrives as a Float32Array (16 kHz mono).

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('speechHost', {
  onJob: (callback) => ipcRenderer.on('speech:job', (_e, id, op, payload) => callback(id, op, payload)),
  onCancel: (callback) => ipcRenderer.on('speech:cancel', (_e, id) => callback(id)),
  reply: (id, result) => ipcRenderer.send('speech:result', id, result),
  progress: (id) => ipcRenderer.send('speech:progress', id),
  ready: () => ipcRenderer.send('speech:ready'),
});
