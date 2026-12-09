'use strict';

// The Windows spell checker (ISpellChecker, the one Word, Edge and the
// Windows text fields use) for Alias's own UI. Chromium uses it for its own
// squiggles too, but gives pages no way to ask it; Alias asks it through a
// small helper: PowerShell compiles a few lines of C# (COM interop, no
// files written) and answers on stdin/stdout. Local only, no network.
// Nothing is ever added to Windows' user dictionary: Alias's own words stay
// in Alias, encrypted (spelling.js).
//
// Started on first use, closed after some idle time. If PowerShell or
// Add-Type is not allowed (company policy, Constrained Language Mode) the
// helper reports "unavailable" and spelling.js uses Chromium's Hunspell only.

const { spawn } = require('child_process');

const IDLE_MS = 5 * 60 * 1000;
const START_MS = 20 * 1000;
const REQUEST_MS = 10 * 1000;
const SEP = '\u001f';

// C#: reads "id<TAB>op<TAB>lang<TAB>payload" lines, writes "id<TAB>result".
//   langs   payload: tags joined by U+001F → the supported ones
//   check   payload: words joined by U+001F → indices of misspelled words
//   suggest payload: one word → suggestions joined by U+001F
// Errors answer "!" + message. Interfaces from spellcheck.h (Windows 8+).
const SOURCE = String.raw`
using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;

[ComImport, Guid("8E018A9D-2415-4677-BF08-794EA61F94BB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface AdkSpellCheckerFactory {
  AdkEnumString SupportedLanguages { get; }
  int IsSupported([MarshalAs(UnmanagedType.LPWStr)] string languageTag);
  AdkSpellChecker CreateSpellChecker([MarshalAs(UnmanagedType.LPWStr)] string languageTag);
}
[ComImport, Guid("00000101-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface AdkEnumString {
  [PreserveSig] int Next(uint celt, [MarshalAs(UnmanagedType.LPWStr)] out string rgelt, out uint fetched);
}
[ComImport, Guid("B7C82D61-FBE8-4B47-9B27-6C0D2E0DE0A3"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface AdkSpellingError {
  uint StartIndex { get; }
  uint Length { get; }
  int CorrectiveAction { get; }
}
[ComImport, Guid("803E3BD4-2828-4410-8290-418D1D73C762"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface AdkEnumSpellingError {
  [PreserveSig] int Next(out AdkSpellingError value);
}
[ComImport, Guid("B6FD0B71-E2BC-4653-8D05-F197E412770B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface AdkSpellChecker {
  string LanguageTag { [return: MarshalAs(UnmanagedType.LPWStr)] get; }
  AdkEnumSpellingError Check([MarshalAs(UnmanagedType.LPWStr)] string text);
  AdkEnumString Suggest([MarshalAs(UnmanagedType.LPWStr)] string word);
}
[ComImport, Guid("7AB36653-1796-484B-BDFA-E74F1DB7C1DC")]
class AdkSpellCheckerFactoryClass {}

public static class AdkWinSpell {
  static AdkSpellCheckerFactory factory;
  static Dictionary<string, AdkSpellChecker> checkers = new Dictionary<string, AdkSpellChecker>();
  const char SEP = '\u001f';

  static AdkSpellChecker Checker(string tag) {
    AdkSpellChecker c;
    if (!checkers.TryGetValue(tag, out c)) { c = factory.CreateSpellChecker(tag); checkers[tag] = c; }
    return c;
  }

  static string Answer(string op, string lang, string payload) {
    if (op == "langs") {
      var list = new List<string>();
      foreach (var tag in payload.Split(SEP)) if (tag.Length > 0 && factory.IsSupported(tag) != 0) list.Add(tag);
      return string.Join(SEP.ToString(), list);
    }
    if (op == "check") {
      var c = Checker(lang);
      var words = payload.Split(SEP);
      var bad = new List<string>();
      for (int i = 0; i < words.Length; i++) {
        if (words[i].Length == 0) continue;
        var e = c.Check(words[i]);
        AdkSpellingError err;
        while (e.Next(out err) == 0) {
          int action = err.CorrectiveAction;
          Marshal.ReleaseComObject(err);
          if (action == 1 || action == 2) { bad.Add(i.ToString()); break; }
        }
        Marshal.ReleaseComObject(e);
      }
      return string.Join(",", bad);
    }
    if (op == "suggest") {
      var e = Checker(lang).Suggest(payload);
      var list = new List<string>();
      string s; uint n;
      while (list.Count < 8 && e.Next(1, out s, out n) == 0 && n == 1) list.Add(s);
      Marshal.ReleaseComObject(e);
      return string.Join(SEP.ToString(), list);
    }
    return "!unknown";
  }

  public static void Run() {
    var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
    var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
    output.AutoFlush = true;
    try { factory = (AdkSpellCheckerFactory)new AdkSpellCheckerFactoryClass(); }
    catch (Exception ex) { output.WriteLine("0\t!" + ex.GetType().Name); return; }
    output.WriteLine("0\tready");
    string line;
    while ((line = input.ReadLine()) != null) {
      var parts = line.Split('\t');
      if (parts.Length < 4) continue;
      string result;
      try { result = Answer(parts[1], parts[2], parts[3]); }
      catch (Exception ex) { result = "!" + ex.GetType().Name; }
      output.WriteLine(parts[0] + "\t" + result.Replace("\n", " ").Replace("\r", " "));
    }
  }
}
`;

// PowerShell gets the C# source from an environment variable: no quoting
// problems on the command line, no encoded command, no file.
const SCRIPT = "$ErrorActionPreference = 'Stop'; Add-Type -TypeDefinition $env:ADK_WINSPELL_SOURCE -Language CSharp; [AdkWinSpell]::Run()";

/** Drops tabs, line breaks and the separator from text sent to the helper. */
const clean = (s) => String(s || '').replace(/[\t\r\n\u001f]/g, ' ');

class WinSpell {
  /** @param {object} [o] spawn: replaceable for tests */
  constructor({ spawnFn = spawn, idleMs = IDLE_MS } = {}) {
    this.spawnFn = spawnFn;
    this.idleMs = idleMs;
    this.proc = null;
    this.ready = null; // Promise<boolean>
    this.state = process.platform === 'win32' ? 'idle' : 'unavailable';
    this.pending = new Map(); // id → { resolve, reject, timer }
    this.nextId = 1;
    this.buffer = '';
    this.idleTimer = null;
    this.supportedCache = new Map(); // tag → boolean
  }

  get available() { return this.state !== 'unavailable'; }

  start() {
    if (this.ready) return this.ready;
    if (!this.available) return Promise.resolve(false);
    this.ready = new Promise((resolve) => {
      let proc;
      try {
        proc = this.spawnFn('powershell.exe', ['-NoProfile', '-NonInteractive', '-NoLogo', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT], {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
          env: { ...process.env, ADK_WINSPELL_SOURCE: SOURCE },
        });
      } catch (_) {
        this.state = 'unavailable';
        resolve(false);
        return;
      }
      this.proc = proc;
      const timer = setTimeout(() => { this.fail(); resolve(false); }, START_MS);
      this.onReady = (ok) => { clearTimeout(timer); if (ok) this.state = 'ready'; else this.fail(); resolve(ok); };
      proc.stdout.setEncoding('utf8');
      proc.stdout.on('data', (chunk) => this.receive(chunk));
      proc.stderr.on('data', () => {}); // compile errors etc.: the missing "ready" says enough
      proc.on('error', () => { this.fail(); resolve(false); });
      proc.on('exit', () => {
        const wasReady = this.state === 'ready';
        this.proc = null;
        this.ready = null;
        this.rejectAll(new Error('Windows spell checker stopped.'));
        if (!wasReady && this.state !== 'idle') this.state = 'unavailable';
        else if (wasReady) this.state = 'idle';
        resolve(false);
      });
    });
    return this.ready;
  }

  fail() {
    this.state = 'unavailable';
    this.stop();
  }

  receive(chunk) {
    this.buffer += chunk;
    let at;
    while ((at = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, at).replace(/\r$/, '');
      this.buffer = this.buffer.slice(at + 1);
      const tab = line.indexOf('\t');
      if (tab < 0) continue;
      const id = Number(line.slice(0, tab));
      const result = line.slice(tab + 1);
      if (id === 0) { if (this.onReady) this.onReady(result === 'ready'); this.onReady = null; continue; }
      const p = this.pending.get(id);
      if (!p) continue;
      this.pending.delete(id);
      clearTimeout(p.timer);
      if (result.startsWith('!')) p.reject(new Error(result.slice(1)));
      else p.resolve(result);
    }
  }

  async request(op, lang, payload) {
    const ok = await this.start();
    if (!ok || !this.proc) throw new Error('Windows spell checker unavailable.');
    this.touch();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('timeout')); }, REQUEST_MS);
      this.pending.set(id, { resolve, reject, timer });
      this.proc.stdin.write(`${id}\t${op}\t${clean(lang)}\t${payload}\n`);
    });
  }

  touch() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.stop(), this.idleMs);
    if (this.idleTimer.unref) this.idleTimer.unref();
  }

  /** The tags Windows can check (e.g. ['de-DE', 'en-US']), [] if none or unavailable. */
  async supported(tags) {
    const unknown = tags.filter((tag) => !this.supportedCache.has(tag));
    if (unknown.length) {
      try {
        const answer = await this.request('langs', '', unknown.map(clean).join(SEP));
        const yes = new Set(answer ? answer.split(SEP) : []);
        for (const tag of unknown) this.supportedCache.set(tag, yes.has(tag));
      } catch (_) {
        return [];
      }
    }
    return tags.filter((tag) => this.supportedCache.get(tag));
  }

  /** Indices of the words Windows flags in one language. */
  async check(lang, words) {
    const answer = await this.request('check', lang, words.map(clean).join(SEP));
    return answer ? answer.split(',').map(Number).filter(Number.isInteger) : [];
  }

  async suggest(lang, word) {
    const answer = await this.request('suggest', lang, clean(word));
    return answer ? answer.split(SEP).filter(Boolean) : [];
  }

  rejectAll(err) {
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(err); }
    this.pending.clear();
  }

  stop() {
    clearTimeout(this.idleTimer);
    const proc = this.proc;
    this.proc = null;
    this.ready = null;
    if (this.state === 'ready') this.state = 'idle';
    this.rejectAll(new Error('Windows spell checker stopped.'));
    if (proc) { try { proc.stdin.end(); } catch (_) { /* gone */ } try { proc.kill(); } catch (_) { /* gone */ } }
  }
}

module.exports = { WinSpell, SOURCE, SCRIPT };
