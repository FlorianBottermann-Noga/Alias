'use strict';

// Bridge for the hidden PDF page: receives a PDF, returns its text.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pdfHost', {
  onExtract: (callback) => ipcRenderer.on('pdf-host:extract', (_e, id, data, maxPages) => callback(id, data, maxPages)),
  reply: (id, result) => ipcRenderer.send('pdf-host:result', id, result),
  ready: () => ipcRenderer.send('pdf-host:ready'),
});
