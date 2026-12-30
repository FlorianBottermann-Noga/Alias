'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const { WinSpell, SOURCE, SCRIPT } = require('../src/main/winspell');

/**
 * A stand-in for the PowerShell helper: answers like the C# loop.
 * behave(n) says how the n-th helper starts: 'ready', 'refused' (the COM
 * error line), 'silent' (never a word), 'dies' (ends by itself at once) or
 * 'hangs' (starts, then never answers).
 */
function fakeSpawn({ ready = true, answers = {}, behave = () => (ready ? 'ready' : 'refused') } = {}) {
  const calls = [];
  const procs = [];
  const spawnFn = (cmd, args, opts) => {
    const how = behave(calls.length);
    calls.push({ cmd, args, opts });
    const proc = new EventEmitter();
    procs.push(proc);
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
        if (how === 'hangs') continue;
        const [id, op, lang, payload] = line.split('\t');
        const fn = answers[op];
        proc.stdout.write(`${id}\t${fn ? fn(lang, payload) : '!unknown'}\n`);
      }
    });
    setImmediate(() => {
      if (how === 'dies') proc.emit('exit', 1);
      else if (how !== 'silent') proc.stdout.write(how !== 'refused' ? '0\tready\n' : '0\t!COMException\n');
    });
    return proc;
  };
  return { spawnFn, calls, procs };
}

const turn = () => new Promise((resolve) => setImmediate(resolve));
const CHECK = { check: (_l, p) => p.split(SEP).map((w, i) => (w === 'Hauss' ? String(i) : '')).filter(Boolean).join(',') };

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
  // By its full path: a bare name would be looked for in the start folder first.
  assert.match(calls[0].cmd, /^[A-Za-z]:\\.+\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/);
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

test('winspell: the end of a stopped helper does not touch the next one', { skip: process.platform !== 'win32' }, async () => {
  const { spawnFn, calls, procs } = fakeSpawn({ answers: CHECK });
  const w = new WinSpell({ spawnFn });
  assert.deepEqual(await w.check('de-DE', ['Hauss']), [0]);
  // What the idle timer does. The helper's "exit" arrives a moment later,
  // after the next request has started a new helper.
  w.stop();
  const next = w.check('de-DE', ['Das', 'Hauss']);
  assert.equal(calls.length, 2);
  assert.deepEqual(await next, [1]);
  await turn();
  assert.equal(procs[0].killed, true);
  assert.equal(procs[1].killed, undefined);
  assert.equal(w.available, true);
  assert.deepEqual(await w.check('de-DE', ['Haus']), []);
  assert.equal(calls.length, 2); // still the second helper, no third
  w.stop();
});

test('winspell: a stopped helper leaves no start timer and no half line behind', { skip: process.platform !== 'win32' }, async () => {
  const { spawnFn, calls, procs } = fakeSpawn({ answers: CHECK, behave: (n) => (n === 0 ? 'silent' : 'ready') });
  const w = new WinSpell({ spawnFn, startMs: 30 });
  const first = w.start();
  w.stop(); // before it ever said "ready"
  assert.equal(await first, false); // whoever waited for it is told at once
  assert.deepEqual(await w.check('de-DE', ['Hauss']), [0]);
  // Past the first helper's time to start: its timer must not end the second.
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(w.available, true);
  assert.equal(procs[1].killed, undefined);
  assert.deepEqual(await w.check('de-DE', ['Hauss']), [0]);
  assert.equal(calls.length, 2);

  // The second helper dies by itself in the middle of a line.
  procs[1].stdout.write('99\thalf a li');
  await turn();
  assert.equal(w.buffer, '99\thalf a li');
  procs[1].emit('exit', 1);
  assert.equal(w.buffer, '');
  assert.equal(w.available, true); // it had run: the next request starts it again
  assert.deepEqual(await w.check('de-DE', ['Hauss']), [0]); // "0<TAB>ready" of the third is read as such
  assert.equal(calls.length, 3);
  w.stop();
});

test('winspell: a helper that never answers or ends before it is ready counts as unavailable', { skip: process.platform !== 'win32' }, async () => {
  const silent = fakeSpawn({ behave: () => 'silent' });
  const slow = new WinSpell({ spawnFn: silent.spawnFn, startMs: 20 });
  assert.deepEqual(await slow.supported(['de-DE']), []);
  assert.equal(slow.available, false);
  assert.equal(silent.procs[0].killed, true);

  // PowerShell or Add-Type not allowed: the helper ends without a word.
  const dying = fakeSpawn({ behave: () => 'dies' });
  const w = new WinSpell({ spawnFn: dying.spawnFn });
  assert.deepEqual(await w.supported(['de-DE']), []);
  assert.equal(w.available, false);
  await assert.rejects(w.check('de-DE', ['Haus']));
  assert.equal(dying.calls.length, 1); // not started again for every request
});

test('winspell: a helper that hangs is ended, the next request gets a new one', { skip: process.platform !== 'win32' }, async () => {
  const { spawnFn, calls, procs } = fakeSpawn({ answers: CHECK, behave: (n) => (n === 0 ? 'hangs' : 'ready') });
  const w = new WinSpell({ spawnFn, requestMs: 30 });
  await assert.rejects(w.check('de-DE', ['Hauss']), /timeout/);
  assert.equal(procs[0].killed, true);
  assert.equal(w.available, true);
  assert.deepEqual(await w.check('de-DE', ['Hauss']), [0]);
  assert.equal(calls.length, 2);
  w.stop();
});

test('winspell: hanging again and again it counts as unavailable, no helper after helper', { skip: process.platform !== 'win32' }, async () => {
  const { spawnFn, calls, procs } = fakeSpawn({ behave: () => 'hangs' });
  const w = new WinSpell({ spawnFn, requestMs: 20 });
  for (let i = 0; i < 5; i += 1) await assert.rejects(w.check('de-DE', ['Hauss']));
  assert.equal(calls.length, 3);
  assert.equal(w.available, false);
  assert.ok(procs.every((p) => p.killed));
});

test('winspell: a write to a helper that just died does not throw', { skip: process.platform !== 'win32' }, async () => {
  const { spawnFn, procs } = fakeSpawn({ answers: CHECK });
  const w = new WinSpell({ spawnFn });
  assert.deepEqual(await w.check('de-DE', ['Hauss']), [0]);
  // An 'error' on a stream nobody listens to would be an uncaught exception.
  assert.ok(procs[0].stdin.listenerCount('error') >= 1);
  assert.doesNotThrow(() => procs[0].stdin.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })));
  w.stop();
});
