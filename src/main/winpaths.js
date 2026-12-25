'use strict';

// Programs of Windows are started by their full path. By its bare name a
// program is looked for in the folder Alias was started from first, and
// that can be a folder with files from the internet: a "powershell.exe"
// lying there would run instead of the real one.

const path = require('path');

const systemRoot = (env = process.env) => env.SystemRoot || env.windir || 'C:\\Windows';

/** Windows PowerShell (part of every Windows). */
function powershell(env = process.env) {
  return path.win32.join(systemRoot(env), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

module.exports = { powershell, systemRoot };
