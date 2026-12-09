'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const { WinSpell, SOURCE, SCRIPT } = require('../src/main/winspell');

/** A stand-in for the PowerShell helper: answers like the C# loop. */
function fakeSpawn({ ready = true, answers = {} } = {}) {
  const calls = [];
  const spawnFn = (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    const proc = new EventEmitter();
    proc.stdin = new PassThrough();
    proc.stdout = new PassThrough();
    proc.stderr = new PassThrough();
    proc.kill = () => { proc.killed = true; setImmediate(() => proc.emit('exit', 0)); };
    let buf = '';
    proc.stdin.on('data', (d) => {
      buf += d.toString('utf8');
      let at;
      while ((at = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, at);
        buf = buf.slice(at + 1);
        const [id, op, lang, payload] = line.split('\t');
        const fn = answers[op];
        proc.stdout.write(`${id}\t${fn ? fn(lang, payload) : '!unknown'}\n`);
      }
    });
    setImmediate(() => proc.stdout.write(ready ? '0\tready\n' : '0\t!COMException\n'));
    return proc;
  };
  return { spawnFn, calls };
}

const SEP = '\u001f';

test('winspell: languages, checks and suggestions over the helper protocol', { skip: process.platform !== 'win32' }, async () => {
  const { spawnFn, calls } = fakeSpawn({
    answers: {
      langs: (_l, p) => p.split(SEP).filter((x) => x === 'de-DE').join(SEP),
      check: (_l, p) => p.split(SEP).map((w, i) => (w === 'Hauss' ? String(i) : '')).filter(Boolean).join(','),
      suggest: () => ['Elfriede', 'Elfrieda'].join(SEP),
    },
  });
  const w = new WinSpell({ spawnFn });
  assert.deepEqual(await w.supported(['de-DE', 'fr-FR']), ['de-DE']);
  assert.deepEqual(await w.supported(['fr-FR']), []); // cached, no new request
  assert.deepEqual(await w.check('de-DE', ['Das', 'Hauss', 'steht']), [1]);
  assert.deepEqual(await w.suggest('de-DE', 'Elfride'), ['Elfriede', 'Elfrieda']);
  // Tabs and line breaks in words cannot break the protocol.
  assert.deepEqual(await w.check('de-DE', ['Ha\tuss', 'x\ny']), []);
  assert.equal(calls.length, 1); // one helper for all requests
  // No file, no encoded command: the C# source travels in the environment.
  assert.equal(calls[0].cmd, 'powershell.exe');
  assert.ok(!calls[0].args.includes('-EncodedCommand'));
  assert.equal(calls[0].opts.env.ADK_WINSPELL_SOURCE, SOURCE);
  assert.ok(calls[0].opts.windowsHide);
  w.stop();
});

test('winspell: a helper that cannot start makes it unavailable, without throwing', { skip: process.platform !== 'win32' }, async () => {
  const { spawnFn } = fakeSpawn({ ready: false });
  const w = new WinSpell({ spawnFn });
  assert.deepEqual(await w.supported(['de-DE']), []);
  assert.equal(w.available, false);
  await assert.rejects(w.check('de-DE', ['Haus']));
  const broken = new WinSpell({ spawnFn: () => { throw new Error('blocked by policy'); } });
  assert.deepEqual(await broken.supported(['de-DE']), []);
  assert.equal(broken.available, false);
});

test('winspell: the C# helper never adds words to Windows’ dictionary', () => {
  // ISpellChecker.Add would write to the user dictionary every program reads.
  assert.ok(!/\.Add\(\s*word|AddWord|\bIgnore\(/.test(SOURCE));
  assert.ok(SCRIPT.includes('$env:ADK_WINSPELL_SOURCE'));
});
