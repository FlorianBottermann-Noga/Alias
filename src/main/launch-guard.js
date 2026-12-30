'use strict';

// Command-line switches that would let another program on this PC take
// Alias over or read along: the Chrome DevTools Protocol (how browser
// automation and many AI agents attach to a Chromium app), Node's inspector,
// switched-off certificate checks, redirected name resolution or proxies,
// a switched-off sandbox, verbose logs. Electron honours most of them even
// in the installed app (the fuses only cover Node's own flags), so the
// installed app refuses to start with any of them. Development runs and the
// tests keep them (npm start, smoke tests set host rules themselves).
// Electron-free and unit-tested.

const BLOCKED = Object.freeze([
  'remote-debugging-port',
  'remote-debugging-pipe',
  'remote-debugging-address',
  'remote-debugging-targets',
  'remote-allow-origins',
  'inspect',
  'inspect-brk',
  'inspect-port',
  'inspect-publish-uid',
  'js-flags',
  'ignore-certificate-errors',
  'ignore-certificate-errors-spki-list',
  'ignore-urlfetcher-cert-requests',
  'allow-insecure-localhost',
  'unsafely-treat-insecure-origin-as-secure',
  'allow-running-insecure-content',
  'disable-web-security',
  'disable-site-isolation-trials',
  'no-sandbox',
  'disable-gpu-sandbox',
  // The same on Linux: its parts one by one, or a program put before every page process.
  'disable-setuid-sandbox',
  'disable-namespace-sandbox',
  'disable-seccomp-filter-sandbox',
  'renderer-cmd-prefix',
  'host-resolver-rules',
  'host-rules',
  'proxy-server',
  'proxy-pac-url',
  'proxy-bypass-list',
  'enable-logging',
  'log-file',
  // A log of every connection, or the keys of every encrypted one.
  'log-net-log',
  'net-log-capture-mode',
  'ssl-key-log-file',
  'v',
  'vmodule',
  'remote-debugging-io-pipes',
  'load-extension',
  'enable-blink-features',
  'auto-open-devtools-for-tabs',
]);

/**
 * The blocked switches present on this command line.
 * @param {(name: string) => boolean} hasSwitch  app.commandLine.hasSwitch
 * @param {string[]} [argv]  process.argv, also checked by hand: Chromium
 *   accepts "--switch", "-switch" and "--switch=value"
 */
function blockedSwitches(hasSwitch, argv = []) {
  const found = new Set();
  for (const name of BLOCKED) {
    try { if (hasSwitch(name)) found.add(name); } catch (_) { /* ignore */ }
  }
  for (const arg of argv) {
    const m = /^--?([a-z0-9-]+)(?:=|$)/i.exec(String(arg || ''));
    if (m && BLOCKED.includes(m[1].toLowerCase())) found.add(m[1].toLowerCase());
  }
  return [...found];
}

/** Environment variables with the same effect (Electron reads them itself). */
// (NODE_OPTIONS and ELECTRON_RUN_AS_NODE are already ignored by the
// installed app's fuses, so a developer's global NODE_OPTIONS does not stop it.)
const BLOCKED_ENV = Object.freeze(['ELECTRON_ENABLE_LOGGING', 'ELECTRON_LOG_FILE', 'ELECTRON_ENABLE_STACK_DUMPING']);

function blockedEnv(env = {}) {
  return BLOCKED_ENV.filter((name) => env[name] !== undefined && env[name] !== '');
}

/**
 * SSLKEYLOGFILE makes Chromium write the keys of every encrypted connection
 * into a file: whoever has that file and a recording of the traffic reads
 * everything, sign-ins included. People who analyse networks set it for
 * their whole account, so it is no reason to refuse the start; Alias just
 * never honours it. Must run before the app is ready (the network part of
 * Chromium reads the variable when it starts). Returns whether it was set.
 */
function dropKeyLog(env = process.env) {
  let had = false;
  for (const name of Object.keys(env)) {
    if (name.toUpperCase() !== 'SSLKEYLOGFILE') continue;
    had = had || Boolean(env[name]);
    delete env[name];
  }
  return had;
}

module.exports = { BLOCKED, BLOCKED_ENV, blockedSwitches, blockedEnv, dropKeyLog };
