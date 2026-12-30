'use strict';

// Does the window appear on every start? Starts the real app several times in
// a row, each time with a new throw-away data folder, and looks whether its
// window is visible. Under Wayland it stayed hidden on about every second
// start (src/main/first-show.js), so a single start proves nothing.
//
//   npm run smoke:start            SMOKE_STARTS=20 for more than 10 starts

const fs = require('fs');
const os = require('os');
const path = require('path');

const VISIBLE_WITHIN_MS = 5000; // well below GIVE_UP_MS: the page itself has to show the window

if (process.versions.electron) {
  const { app } = require('electron');
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-smoke-start-'));
  app.setPath('userData', data);
  process.env.ADK_ACCOUNT_LOOKUP = '0';
  const dockApp = require('../src/main/main.js');
  app.whenReady().then(async () => {
    const end = Date.now() + VISIBLE_WITHIN_MS;
    const visible = () => Boolean(dockApp.getWindow() && dockApp.getWindow().isVisible());
    while (!visible() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 100));
    const ok = visible();
    try { fs.rmSync(data, { recursive: true, force: true }); } catch (_) { /* ignore */ }
    app.exit(ok ? 0 : 1);
  });
} else {
  const { spawnSync } = require('child_process');
  const starts = Number(process.env.SMOKE_STARTS) || 10;
  let shown = 0;
  for (let i = 0; i < starts; i++) {
    const run = spawnSync(require('electron'), [__filename], { stdio: 'ignore', timeout: 60000 });
    if (run.status === 0) shown += 1;
  }
  console.log(`The window appeared on ${shown} of ${starts} starts.`);
  process.exit(shown === starts ? 0 : 1);
}
