'use strict';

// Bridge between our own UI (src/renderer) and the main process.
// Web pages in tabs never get this preload.

const { contextBridge, ipcRenderer, webUtils, webFrame } = require('electron');

// Spell checking of our own fields (right panel, editor): Chromium marks the
// words, Alias decides (src/main/spelling.js: Windows' checker, the shipped
// dictionaries, own encrypted words, known names). Fields without
// spellcheck="true" are not checked (the page sets it off on <html>).
try {
  webFrame.setSpellCheckProvider(document.documentElement && document.documentElement.lang ? document.documentElement.lang : 'de-DE', {
    spellCheck(words, callback) {
      ipcRenderer.invoke('spell:check', words.slice(0, 2000)).then((bad) => callback(Array.isArray(bad) ? bad : []), () => callback([]));
    },
  });
} catch (_) { /* no spell checking */ }

contextBridge.exposeInMainWorld('dock', {
  platform: process.platform,

  // Terms of use (first start): accept, or decline and quit
  acceptTerms: () => ipcRenderer.send('terms:accept'),
  declineTerms: () => ipcRenderer.send('terms:decline'),

  // Tabs
  getState: () => ipcRenderer.invoke('state:get'),
  addTab: (data) => ipcRenderer.invoke('tab:add', data),
  updateTab: (id, data) => ipcRenderer.invoke('tab:update', id, data),
  navigate: (id, input) => ipcRenderer.invoke('tab:navigate', id, input),
  readArticle: (id) => ipcRenderer.invoke('tab:reader', id),
  readerPicture: (id, index) => ipcRenderer.invoke('tab:reader-picture', id, index),
  setReader: (data) => ipcRenderer.send('settings:reader', data),
  removeTab: (id, focus) => ipcRenderer.send('tab:remove', id, focus !== false),
  reopenTab: () => ipcRenderer.send('tab:reopen'),
  dropLink: (url) => ipcRenderer.send('tab:drop', url),
  // The pages before (-1) or after (1) the one on screen, as a menu.
  showHistory: (id, direction, at) => ipcRenderer.send('tab:history', id, direction, at),
  // focus: the page gets the keyboard too
  activateTab: (id, focus) => ipcRenderer.send('tab:activate', id, Boolean(focus)),
  reorderTabs: (ids) => ipcRenderer.send('tab:reorder', ids),
  reloadTab: (id) => ipcRenderer.send('tab:reload', id),
  goBack: (id) => ipcRenderer.send('tab:back', id),
  goForward: (id) => ipcRenderer.send('tab:forward', id),
  zoom: (id, step) => ipcRenderer.send('tab:zoom', id, step),
  openInBrowser: (id) => ipcRenderer.send('tab:open-external', id),
  showTabMenu: (id) => ipcRenderer.send('tab:menu', id),
  showAppMenu: () => ipcRenderer.send('app:menu'),
  // A native menu our UI describes; resolves with the id of the entry clicked or null.
  chooseFromMenu: (items, at) => ipcRenderer.invoke('menu:choose', items, at || null),
  // Questions in Alias's own dialog (src/main/ask.js).
  onAsk: (fn) => ipcRenderer.on('ask', (_e, q) => fn(q)),
  answerAsk: (id, response, checked, values) => ipcRenderer.send('ask:answer', id, response, Boolean(checked), values || null),
  onAskCancel: (fn) => ipcRenderer.on('ask:cancel', (_e, ids) => fn(Array.isArray(ids) ? ids.filter((x) => Number.isInteger(x)) : [])),
  setProtect: (id, on) => ipcRenderer.send('tab:set-protect', id, on),
  setPinned: (id, on) => ipcRenderer.send('tab:set-pinned', id, on),
  renameTab: (id, name) => ipcRenderer.send('tab:rename', id, name),
  stopTab: (id) => ipcRenderer.send('tab:stop', id),
  setMuted: (id, muted) => ipcRenderer.send('tab:mute', id, muted),
  setMicMuted: (id, muted) => ipcRenderer.send('tab:mute-mic', id, muted),
  loadInsecure: (id) => ipcRenderer.send('tab:load-insecure', id),

  // Downloads
  downloadAction: (id, action) => ipcRenderer.send('downloads:act', id, action),
  clearDownloads: () => ipcRenderer.send('downloads:clear'),
  openDownloadsFolder: () => ipcRenderer.send('downloads:open-folder'),
  markDownloadsSeen: () => ipcRenderer.send('downloads:seen'),

  // Find in page
  find: (id, text, opts) => ipcRenderer.send('find:start', id, text, opts),
  stopFind: (id) => ipcRenderer.send('find:stop', id),

  // Privacy shield
  getShield: () => ipcRenderer.invoke('shield:get'),
  revealEntries: (tokens, password) => ipcRenderer.invoke('shield:reveal', tokens, password),
  reportPerson: (value, password) => ipcRenderer.invoke('shield:report', value, password),
  saveReport: (value) => ipcRenderer.invoke('shield:save-report', value),
  forgetPerson: (value, documents) => ipcRenderer.invoke('shield:forget', value, documents),
  relabelEntry: (token, value) => ipcRenderer.invoke('shield:relabel', token, value),
  mergeEntries: (tokens, keep) => ipcRenderer.invoke('shield:merge', tokens, keep),
  setSeparateDomains: (on) => ipcRenderer.send('shield:set-domains', on),
  setPersonMemory: (on) => ipcRenderer.send('shield:set-person-memory', on),
  setRetentionDays: (days) => ipcRenderer.send('shield:set-retention', days),
  setUploadDays: (days) => ipcRenderer.send('shield:set-upload-days', days),
  unlockApp: (password) => ipcRenderer.invoke('lock:unlock', password),
  forgetPassword: () => ipcRenderer.invoke('lock:forget'),
  setPassword: (password) => ipcRenderer.invoke('lock:set', password),
  changePassword: (old, password) => ipcRenderer.invoke('lock:change', old, password),
  clearPassword: (password) => ipcRenderer.invoke('lock:clear', password),
  lockNow: () => ipcRenderer.send('lock:now'),
  setLockSetting: (key, value) => ipcRenderer.send('lock:setting', key, value),
  speechStatus: () => ipcRenderer.invoke('speech:status'),
  speechRecommend: () => ipcRenderer.invoke('speech:recommend'),
  speechInstall: (tier) => ipcRenderer.invoke('speech:install', tier),
  speechCancel: () => ipcRenderer.send('speech:cancel'),
  speechRemove: (tier) => ipcRenderer.invoke('speech:remove', tier),
  speechWarm: () => ipcRenderer.send('speech:warm'),
  transcribe: (audio) => ipcRenderer.invoke('speech:transcribe', audio),
  sendDocument: (id, tabId, instruction) => ipcRenderer.invoke('library:send', id, tabId, instruction),
  checkUpdates: () => ipcRenderer.invoke('update:check'),
  restartToUpdate: () => ipcRenderer.send('update:restart'),
  onUpdateStatus: (fn) => ipcRenderer.on('update-status', (_e, st) => fn(st)),
  onSpeechStatus: (fn) => ipcRenderer.on('speech-status', (_e, st) => fn(st)),
  focusTab: () => ipcRenderer.send('tab:focus'),
  findEntries: (term) => ipcRenderer.invoke('shield:find', term),
  reviewResult: (requestId, answer) => ipcRenderer.send('shield:review-result', requestId, answer),
  setShieldKind: (kind, on) => ipcRenderer.send('shield:set-kind', kind, on),
  setShieldPreview: (mode) => ipcRenderer.send('shield:set-preview', mode),
  setShieldView: (tokens) => ipcRenderer.send('shield:set-view', tokens),
  setShieldProfile: (profile) => ipcRenderer.send('shield:set-profile', profile),
  setComposer: (on) => ipcRenderer.send('shield:set-composer', on),
  composerCheck: (id, text, choices, opts) => ipcRenderer.invoke('composer:check', id, text, choices, opts),
  onComposerProgress: (fn) => ipcRenderer.on('composer-progress', (_e, id, ticket, progress) => fn(id, ticket, progress)),
  composerSubmit: (id, text, send, choices) => ipcRenderer.invoke('composer:submit', id, text, send, choices),
  composerClosed: (id) => ipcRenderer.send('composer:closed', id),
  composerRestore: (id, text, copy) => ipcRenderer.invoke('composer:restore', id, text, copy === true),
  onComposer: (fn) => ipcRenderer.on('composer', (_e, data) => fn(data)),
  onComposerField: (fn) => ipcRenderer.on('composer-field', (_e, data) => fn(data)),
  onComposerFocus: (fn) => ipcRenderer.on('composer-focus', (_e, id) => fn(id)),
  composerMirror: (id, mirror) => ipcRenderer.send('composer:mirror', id, mirror),
  composerGuard: (id, on) => ipcRenderer.send('composer:guard', id, on === true),
  getLists: () => ipcRenderer.invoke('lists:get'),
  addListEntry: (kind, value) => ipcRenderer.invoke('lists:add', kind, value),
  removeListEntry: (kind, value) => ipcRenderer.send('lists:remove', kind, value),
  addCategory: (label) => ipcRenderer.invoke('lists:category-add', label),
  removeCategory: (id) => ipcRenderer.send('lists:category-remove', id),
  setPreset: (id, on) => ipcRenderer.send('lists:preset', id, on === true),
  presetEntries: (id, query) => ipcRenderer.invoke('lists:preset-entries', id, query),
  learnTerm: (value, kind) => ipcRenderer.invoke('shield:learn', value, kind),
  clearVault: (id) => ipcRenderer.send('shield:clear-vault', id),
  setRestoreDownloads: (on) => ipcRenderer.send('shield:set-restore-downloads', on),
  setFileUploads: (on) => ipcRenderer.send('shield:set-file-uploads', on),
  setAskUnreadable: (on) => ipcRenderer.send('shield:set-ask-unreadable', on),

  // Files: uploads ("Dateien hochladen"), protected folders, restoring
  filesAnswer: (requestId, answer) => ipcRenderer.send('files:answer', requestId, answer),
  // Screen sharing picker: { kind, id, audio } or null
  shareAnswer: (requestId, choice) => ipcRenderer.send('share:answer', requestId, choice),
  onFilesUpdate: (fn) => ipcRenderer.on('files-update', (_e, requestId, index, item) => fn(requestId, index, item)),
  addFolder: () => ipcRenderer.invoke('folders:add'),
  removeFolder: (p) => ipcRenderer.send('folders:remove', p),
  openFolder: (p) => ipcRenderer.send('folders:open', p),
  restoreFiles: () => ipcRenderer.invoke('files:restore-pick'),
  restoreFilesAt: (paths) => ipcRenderer.invoke('files:restore-paths', paths),
  // "Dokumente": the library (src/main/library.js)
  libraryList: (query) => ipcRenderer.invoke('library:list', query),
  libraryGet: (id) => ipcRenderer.invoke('library:get', id),
  libraryImportPick: (folder, folders) => ipcRenderer.invoke('library:import-pick', folder || null, folders === true),
  libraryImport: (paths, folder) => ipcRenderer.invoke('library:import', paths, folder || null),
  libraryNewText: (folder) => ipcRenderer.invoke('library:new-text', folder || null),
  libraryUpdate: (id, patch) => ipcRenderer.invoke('library:update', id, patch),
  libraryRemake: (id) => ipcRenderer.invoke('library:remake', id),
  libraryCommit: (id) => ipcRenderer.invoke('library:commit', id),
  // What the page holds unsaved ({ text, edit }): saved before a lock, asked about before quitting.
  libraryUnsaved: (state) => ipcRenderer.send('library:unsaved', state),
  onLibraryFlush: (fn) => ipcRenderer.on('library-flush', () => fn()),
  onLibraryLeave: (fn) => ipcRenderer.on('library-leave', () => fn()),
  libraryQuit: () => ipcRenderer.send('library:quit'),
  libraryDelete: (id) => ipcRenderer.invoke('library:delete', id),
  libraryDuplicate: (id) => ipcRenderer.invoke('library:duplicate', id),
  libraryFolderAdd: (name, parent) => ipcRenderer.invoke('library:folder-add', name, parent || null),
  libraryFolderRename: (id, name) => ipcRenderer.invoke('library:folder-rename', id, name),
  libraryFolderMove: (id, parent) => ipcRenderer.invoke('library:folder-move', id, parent || null),
  libraryFolderDelete: (id) => ipcRenderer.invoke('library:folder-delete', id),
  libraryExport: (id, which, format) => ipcRenderer.invoke('library:export', id, which, format || null),
  libraryFile: (id, which) => ipcRenderer.invoke('library:file', id, which),
  libraryEditable: (id, which) => ipcRenderer.invoke('library:editable', id, which),
  librarySaveEdit: (id, which, doc) => ipcRenderer.invoke('library:save-edit', id, which, doc),
  libraryOpenExternal: (id, which) => ipcRenderer.invoke('library:open-external', id, which),
  libraryVersionRestore: (id, index) => ipcRenderer.invoke('library:version-restore', id, index),
  libraryVersionExport: (id, index) => ipcRenderer.invoke('library:version-export', id, index),
  libraryOpenLink: (url) => ipcRenderer.invoke('library:open-link', url),
  onLibraryOpened: (fn) => ipcRenderer.on('library-opened', (_e, ev) => fn(ev)),
  libraryCopy: (id) => ipcRenderer.invoke('library:copy', id),
  libraryAnswerText: (id, text) => ipcRenderer.invoke('library:answer-text', id, text),
  libraryAnswerPick: (id) => ipcRenderer.invoke('library:answer-pick', id),
  libraryAnswerDelete: (id, answerId) => ipcRenderer.invoke('library:answer-delete', id, answerId),
  libraryAnswerExport: (id, answerId) => ipcRenderer.invoke('library:answer-export', id, answerId),
  libraryAnswerCopy: (id, answerId) => ipcRenderer.invoke('library:answer-copy', id, answerId),
  libraryBackup: (password) => ipcRenderer.invoke('library:backup', password),
  libraryRestorePick: () => ipcRenderer.invoke('library:restore-pick'),
  libraryRestoreCancel: () => ipcRenderer.send('library:restore-cancel'),
  libraryRestore: (password) => ipcRenderer.invoke('library:restore', password),
  libraryReset: () => ipcRenderer.invoke('library:reset'),
  onLibraryChanged: (fn) => ipcRenderer.on('library-changed', () => fn()),
  // A dropped file's path on disk ('' for files that have none, e.g. from a web page)
  pathOf: (file) => { try { return webUtils.getPathForFile(file) || ''; } catch (_) { return ''; } },

  // Settings
  setSearchEngine: (key) => ipcRenderer.send('settings:search-engine', key),
  setCustomSearch: (data) => ipcRenderer.invoke('settings:custom-search', data),
  setPseudoAll: (on) => ipcRenderer.send('settings:pseudo-all', on),
  setLanguage: (value) => ipcRenderer.send('settings:language', value),
  setSidebar: (data) => ipcRenderer.send('settings:sidebar', data),
  setWebSetting: (key, value) => ipcRenderer.send('settings:web', key, value),

  // Layout, pages (settings, help) and popover
  setViewport: (rect) => ipcRenderer.send('layout:viewport', rect),
  setPage: (open) => ipcRenderer.send('page:set', open === true),
  openDataFolder: () => ipcRenderer.send('app:data-folder'),
  clearSessions: () => ipcRenderer.send('app:clear-sessions'),
  getPermissions: () => ipcRenderer.invoke('app:permissions'),
  clearPermissions: (origin) => ipcRenderer.send('app:permissions-clear', origin),
  enterOverlay: (quiet = false) => ipcRenderer.invoke('overlay:enter', quiet === true),
  exitOverlay: () => ipcRenderer.send('overlay:exit'),

  // Misc
  readClipboardUrl: () => ipcRenderer.invoke('clipboard:read-url'),
  writeClipboard: (text) => ipcRenderer.invoke('clipboard:write-text', text),
  setBadge: (count, dataUrl) => ipcRenderer.send('badge:set', count, dataUrl),
  toastAction: (id) => ipcRenderer.send('toast:action', id),

  // Spell checking (Allgemein › Rechtschreibung)
  spellInfo: () => ipcRenderer.invoke('spell:info'),
  setSpell: (key, value) => ipcRenderer.send('spell:set', key, value),
  onSpellChanged: (fn) => ipcRenderer.on('spell-changed', () => fn()),
  onLocked: (fn) => ipcRenderer.on('locked', () => fn()),

  // Main -> UI
  onState: (callback) => ipcRenderer.on('state', (_e, state) => callback(state)),
  onCommand: (callback) => ipcRenderer.on('command', (_e, name, arg) => callback(name, arg)),
  onToast: (callback) => ipcRenderer.on('toast', (_e, toast) => callback(toast)),
});
