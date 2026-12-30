'use strict';

// Dictation, the parts that need neither Electron nor a model: audio to
// 16 kHz mono, cutting the microphone stream into utterances (an energy
// voice detector with an adaptive noise floor), joining the transcribed
// utterances into running text, and removing what Whisper is known to
// invent on silence or noise.
//
// Shared by Node (tests, main process: require) and our pages (<script>,
// also usable in an AudioWorklet): no Node and no DOM APIs. In a page it
// defines globalThis.AliasSpeech.
//
//   const seg = AliasSpeech.createSegmenter();          // 16 kHz input
//   const rs = AliasSpeech.createResampler(48000);      // 48 kHz mic -> 16 kHz
//   for (const u of seg.push(rs.push(AliasSpeech.downmix(channels)))) send(u.audio);
//   text = AliasSpeech.joinText(text, AliasSpeech.cleanTranscript(result.text));

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AliasSpeech = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  const TARGET_RATE = 16000;

  // ---------------------------------------------------------------- audio

  /** Channels (Float32Array[]) or one Float32Array -> one mono Float32Array (the mean). */
  function downmix(channels) {
    if (!Array.isArray(channels)) return channels instanceof Float32Array ? channels : Float32Array.from(channels || []);
    if (channels.length === 1) return channels[0] instanceof Float32Array ? channels[0] : Float32Array.from(channels[0]);
    const n = Math.min(...channels.map((c) => c.length));
    const out = new Float32Array(n);
    for (const c of channels) for (let i = 0; i < n; i++) out[i] += c[i];
    const k = 1 / channels.length;
    for (let i = 0; i < n; i++) out[i] *= k;
    return out;
  }

  /**
   * Streaming resampler (windowed sinc, Blackman window). Downsampling
   * filters below the new Nyquist frequency first, so a 44.1/48 kHz
   * microphone does not fold high frequencies into the speech band.
   * push(Float32Array) -> Float32Array at outRate; flush() -> the rest.
   */
  function createResampler(inRate, outRate = TARGET_RATE, { halfWidth = 16, rolloff = 0.94 } = {}) {
    if (!(inRate > 0) || !(outRate > 0)) throw new Error('bad sample rate');
    const step = inRate / outRate; // input samples per output sample
    if (step === 1) return { push: (x) => Float32Array.from(x), flush: () => new Float32Array(0) };
    const cutoff = Math.min(1, 1 / step) * rolloff; // of the input Nyquist frequency
    const reach = Math.ceil(halfWidth / cutoff); // input samples on each side
    // The kernel is sampled finely once and interpolated.
    const RES = 512;
    const table = new Float32Array(reach * RES + 2);
    for (let i = 0; i < table.length; i++) {
      const x = i / RES;
      if (x > reach) break;
      const s = x === 0 ? 1 : Math.sin(Math.PI * x * cutoff) / (Math.PI * x * cutoff);
      const w = 0.42 + 0.5 * Math.cos((Math.PI * x) / reach) + 0.08 * Math.cos((2 * Math.PI * x) / reach);
      table[i] = cutoff * s * w;
    }
    const kernel = (d) => {
      const at = Math.abs(d) * RES;
      const i = at | 0;
      if (i >= table.length - 1) return 0;
      return table[i] + (table[i + 1] - table[i]) * (at - i);
    };
    let buf = new Float32Array(0); // input not yet fully used; buf[0] is input sample `offset`
    let offset = -reach; // index of buf[0] in the whole input (starts with silence before it)
    let pos = 0; // position of the next output sample in the whole input
    let total = 0; // input samples seen
    let started = false;

    function run(final) {
      const out = [];
      const limit = final ? total - 1 + 1e-9 : total - 1 - reach;
      while (pos <= limit) {
        const centre = Math.floor(pos);
        let acc = 0;
        for (let j = centre - reach + 1; j <= centre + reach; j++) {
          const k = j - offset;
          const v = k >= 0 && k < buf.length ? buf[k] : 0;
          if (v !== 0) acc += v * kernel(pos - j);
        }
        out.push(acc);
        pos += step;
      }
      // Drop input nobody needs any more.
      const keepFrom = Math.floor(pos) - reach - offset;
      if (keepFrom > 0) { buf = buf.slice(keepFrom); offset += keepFrom; }
      return Float32Array.from(out);
    }

    return {
      push(x) {
        const input = x instanceof Float32Array ? x : Float32Array.from(x || []);
        if (!started) { started = true; buf = new Float32Array(reach); }
        const next = new Float32Array(buf.length + input.length);
        next.set(buf);
        next.set(input, buf.length);
        buf = next;
        total += input.length;
        return run(false);
      },
      flush() { return started ? run(true) : new Float32Array(0); },
    };
  }

  /** One-shot: any rate, mono or channels -> 16 kHz mono. */
  function toMono16k(channels, inRate) {
    const mono = downmix(channels);
    if (inRate === TARGET_RATE) return Float32Array.from(mono);
    const rs = createResampler(inRate, TARGET_RATE);
    const a = rs.push(mono);
    const b = rs.flush();
    const out = new Float32Array(a.length + b.length);
    out.set(a);
    out.set(b, a.length);
    return out;
  }

  /** Level of a block in dBFS (RMS); -120 for silence. */
  function levelDb(x, from = 0, to = x.length) {
    let sum = 0;
    for (let i = from; i < to; i++) sum += x[i] * x[i];
    const n = Math.max(1, to - from);
    return sum > 0 ? Math.max(-120, 10 * Math.log10(sum / n)) : -120;
  }

  /**
   * How much of a clip sounds like speech, in ms: runs of at least minRunMs
   * whose 20 ms frames are aboveDb over the clip's own quiet level (its 10th
   * percentile) and above minDb. Silence, a steady fan and single clicks
   * give 0; a spoken word gives its length. Whisper itself cannot be asked
   * (large-v3-turbo reports "no speech" with probability 0 on silence and
   * then writes "you" or "Thank you.").
   */
  function voicedMs(x, { rate = TARGET_RATE, frameMs = 20, aboveDb = 10, minRunMs = 60, minDb = -60 } = {}) {
    const len = Math.round((rate * frameMs) / 1000);
    const n = Math.floor(x.length / len);
    if (!n) return 0;
    const db = new Float32Array(n);
    for (let i = 0; i < n; i++) db[i] = levelDb(x, i * len, (i + 1) * len);
    const sorted = Array.from(db).sort((a, b) => a - b);
    const threshold = Math.max(minDb, sorted[Math.floor(n * 0.1)] + aboveDb);
    const minRun = Math.max(1, Math.round(minRunMs / frameMs));
    let total = 0;
    let run = 0;
    for (let i = 0; i <= n; i++) {
      if (i < n && db[i] >= threshold) { run++; continue; }
      if (run >= minRun) total += run;
      run = 0;
    }
    return total * frameMs;
  }

  // ------------------------------------------------------------ utterances

  const SEGMENT_DEFAULTS = Object.freeze({
    sampleRate: TARGET_RATE,
    frameMs: 20,
    preRollMs: 200, // audio kept from before the start of speech
    onsetMs: 60, // this much loud audio in a row starts an utterance
    endSilenceMs: 700, // this much quiet ends it
    postRollMs: 200, // quiet kept after the last speech
    minSpeechMs: 300, // shorter bursts (a click, a cough) are dropped
    maxSegmentMs: 25000, // longer speech is cut at its quietest moment
    floorWindowMs: 3000, // the noise floor: a low percentile of this much audio
    floorPercentile: 0.1,
    // During an utterance the floor rises at most this fast (dB per second):
    // someone speaking without pauses must not become the "noise". Unless
    // the sound is steady (the frames of the window lie within steadyDb, as
    // a fan's do; speech swings far more): then the floor follows at once.
    floorRiseDbPerS: 2,
    steadyDb: 6,
    startDb: 10, // above the noise floor: speech starts
    keepDb: 6, // above the noise floor: speech goes on
    minDb: -60, // never speech below this level (dBFS)
    initialFloorDb: -55,
  });

  /**
   * Cuts a 16 kHz mono stream into utterances.
   * push(Float32Array) -> [{ audio, start, end, forced }] (start/end in
   * samples of the whole stream; forced: cut because it grew too long).
   * flush() ends the stream and returns the utterance in progress, if any.
   * Read-only: speaking, levelDb (last frame), floorDb.
   */
  function createSegmenter(options = {}) {
    const o = { ...SEGMENT_DEFAULTS, ...options };
    const frameLen = Math.round((o.sampleRate * o.frameMs) / 1000);
    const frames = (ms) => Math.max(1, Math.round(ms / o.frameMs));
    const preRoll = frames(o.preRollMs);
    const onset = frames(o.onsetMs);
    const endSilence = frames(o.endSilenceMs);
    const postRoll = Math.min(frames(o.postRollMs), endSilence);
    const minSpeech = frames(o.minSpeechMs);
    const maxFrames = frames(o.maxSegmentMs);
    const floorWindow = frames(o.floorWindowMs);

    let pending = new Float32Array(0);
    let frameIndex = 0; // frames seen
    const history = []; // dB of the last floorWindow frames
    let floor = o.initialFloorDb;
    let level = -120;
    let speaking = false;
    let ring = []; // silence: the last frames { audio, db, index }
    let loud = 0; // silence: loud frames in a row
    let seg = []; // speech: frames { audio, db, speech, index }
    let quiet = 0; // speech: quiet frames in a row
    const out = [];

    const risePerFrame = (o.floorRiseDbPerS * o.frameMs) / 1000;
    let floorAt = 0; // frame of the last floor update

    function updateFloor(db) {
      history.push(db);
      if (history.length > floorWindow) history.shift();
      if (frameIndex % 5 === 0 || history.length < 25) {
        const sorted = history.slice().sort((a, b) => a - b);
        let target = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * o.floorPercentile))];
        if (history.length < 25) target = Math.min(target, o.initialFloorDb);
        const steady = sorted[Math.floor(sorted.length * 0.9)] - sorted[Math.floor(sorted.length * 0.1)] < o.steadyDb;
        // Falls at once; while someone speaks it only creeps up.
        floor = speaking && !steady ? Math.min(target, floor + risePerFrame * (frameIndex - floorAt)) : target;
        floorAt = frameIndex;
      }
    }

    function emit(list, forced) {
      const audio = new Float32Array(list.length * frameLen);
      list.forEach((f, i) => audio.set(f.audio, i * frameLen));
      const start = list[0].index * frameLen;
      out.push({ audio, start, end: start + audio.length, forced });
    }

    function finish() {
      const keep = seg.length - quiet + Math.min(postRoll, quiet);
      const part = seg.slice(0, keep);
      if (part.filter((f) => f.speech).length >= minSpeech) emit(part, false);
      ring = seg.slice(Math.max(0, seg.length - preRoll - onset));
      seg = [];
      quiet = 0;
      loud = 0;
      speaking = false;
    }

    /** Too long: cut where it is quietest (a 100 ms window) in the second half. */
    function cut() {
      const win = 5;
      let best = -1;
      let bestDb = Infinity;
      for (let i = Math.floor(seg.length / 2); i + win <= seg.length - frames(500); i++) {
        let sum = 0;
        for (let k = i; k < i + win; k++) sum += 10 ** (seg[k].db / 10);
        const db = 10 * Math.log10(sum / win + 1e-12);
        if (db < bestDb) { bestDb = db; best = i + Math.floor(win / 2); }
      }
      if (best < 1) best = seg.length - frames(500);
      emit(seg.slice(0, best), true);
      seg = seg.slice(best);
      quiet = 0;
      for (let i = seg.length - 1; i >= 0 && !seg[i].speech; i--) quiet++;
    }

    function frame(audio) {
      const db = levelDb(audio);
      level = db;
      const index = frameIndex++;
      const above = db - floor;
      if (!speaking) {
        const isLoud = db >= o.minDb && above >= o.startDb;
        ring.push({ audio, db, index, speech: isLoud });
        if (ring.length > preRoll + onset) ring.shift();
        loud = isLoud ? loud + 1 : 0;
        if (loud >= onset) {
          speaking = true;
          seg = ring;
          ring = [];
          quiet = 0;
        }
        updateFloor(db);
        return;
      }
      const isSpeech = db >= o.minDb && above >= o.keepDb;
      seg.push({ audio, db, index, speech: isSpeech });
      quiet = isSpeech ? 0 : quiet + 1;
      updateFloor(db);
      if (quiet >= endSilence) finish();
      else if (seg.length >= maxFrames) cut();
    }

    return {
      push(x) {
        const input = x instanceof Float32Array ? x : Float32Array.from(x || []);
        let data = input;
        if (pending.length) {
          data = new Float32Array(pending.length + input.length);
          data.set(pending);
          data.set(input, pending.length);
        }
        let at = 0;
        for (; at + frameLen <= data.length; at += frameLen) frame(data.slice(at, at + frameLen));
        pending = data.slice(at);
        return out.splice(0);
      },
      flush() {
        if (pending.length) {
          const last = new Float32Array(frameLen);
          last.set(pending);
          pending = new Float32Array(0);
          frame(last);
        }
        if (speaking) finish();
        return out.splice(0);
      },
      get speaking() { return speaking; },
      get levelDb() { return level; },
      get floorDb() { return floor; },
    };
  }

  // ----------------------------------------------------------------- text

  const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;
  const fold = (s) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/['’-]/g, '');

  // Numbers as people dictate them, folded: "null", "zweiundzwanzig",
  // "seventy", "quatre", "ocho". Said twice they mean twice.
  const NUMBER_DE = /^(?:(?:null|ein|eins|zwei|zwo|drei|vier|funf|sech|sechs|sieb|sieben|acht|neun|zehn|elf|zwolf|zwanzig|drei(?:ß|ss)ig|(?:vier|funf|sech|sieb|acht|neun)zig|hundert|tausend)(?:und(?!$))?)+$/u;
  const NUMBER_EN = /^(?:zero|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty(?:one|two|three|four|five|six|seven|eight|nine)?|hundred|thousand)$/u;
  const NUMBER_FR = /^(?:zero|deux|trois|quatre|cinq|six|sept|huit|neuf|dix(?:sept|huit|neuf)?|onze|douze|treize|quatorze|quinze|seize|(?:vingt|trente|quarante|cinquante|soixante|quatrevingts?)(?:deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|dixsept|dixhuit|dixneuf)?|cents?|mille)$/u;
  const NUMBER_ES = /^(?:cero|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci(?:seis|siete|ocho|nueve)|veinte|veinti(?:un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)|(?:trein|cuaren|cincuen|sesen|seten|ochen|noven)ta|cien|ciento|mil)$/u;
  // "one" is mostly an article or a pronoun: a number only among numbers.
  const ONE = /^(?:ein|one|une?|uno|una)$/u;
  const isNumber = (w) => /\p{N}/u.test(w) || (!ONE.test(w) && [NUMBER_DE, NUMBER_EN, NUMBER_FR, NUMBER_ES].some((re) => re.test(w)));
  /** Folded words that hold a number: said again, they are more of it ("0171 22 22 22", "null null"). */
  const holdsNumber = (words) => words.some(isNumber) || words.every((w) => ONE.test(w));

  function wordsOf(text) {
    return [...String(text).matchAll(WORD)].map((m) => ({ word: fold(m[0]), start: m.index, end: m.index + m[0].length }));
  }

  /**
   * Appends the next utterance to the running text: one space between them,
   * none before punctuation, a word or phrase repeated across the seam only
   * once (never numbers: "0171 22" + "22 45"). cut: the seam is a forced cut inside speech (no pause), so a
   * single repeated word and Whisper's sentence end there go too.
   */
  function joinText(prev, next, { cut = false } = {}) {
    let a = String(prev || '').replace(/[ \t]+$/u, '');
    let b = String(next || '').trim();
    if (!b) return a;
    if (!a.trim()) return b;
    // Whisper marks speech it heard cut off with an ellipsis.
    const leadingDots = /^(\.\.\.|…)\s*/u.test(b);
    b = b.replace(/^(\.\.\.|…)\s*/u, '');
    if (!b) return a;
    const continues = leadingDots || cut || /^\p{Ll}/u.test(b);
    if (continues) a = a.replace(/\s*(\.\.\.|…)$/u, '');
    if (cut && /\p{L}[.]$/u.test(a) && /^\p{Ll}/u.test(b)) a = a.slice(0, -1);
    // The same words on both sides of the seam: keep them once.
    const tail = wordsOf(a).slice(-3);
    const head = wordsOf(b).slice(0, 3);
    const sentenceEnd = /[.!?…]["»”']?$/u.test(a);
    for (let n = Math.min(tail.length, head.length); n >= 1; n--) {
      if (n === 1 && sentenceEnd && !cut) break;
      const same = tail.slice(-n).every((w, i) => w.word === head[i].word);
      const near = [tail[tail.length - n - 1], head[n]].some((w) => w && isNumber(w.word));
      if (same && !head.slice(0, n).some((w) => isNumber(w.word) || (near && ONE.test(w.word)))) {
        b = b.slice(head[n - 1].end).replace(/^[\s,;:]+/u, '');
        break;
      }
    }
    if (!b) return a;
    // "Das ist gut." + ", oder?": the sentence went on.
    if (/^[,;:]/u.test(b)) a = a.replace(/([\p{L}\p{N}])[.]$/u, '$1');
    if (/^[,.;:!?…)\]}”»]/u.test(b) || /[\n(\[{„“«]$/u.test(a)) return a + b;
    return `${a} ${b}`;
  }

  // Whisper's known inventions on silence and noise (from subtitles it was
  // trained on). Each is a whole sentence: one that only begins like a credit
  // ("Zum nächsten Mal bringe ich …") is the user's own.
  const STATION = '(?:zdf|ard(?:[ -]text)?|wdr|swr|ndr|br|mdr|rbb|hr|orf|srf|funk)';
  const YEAR = '(?:,? \\(?(?:19|20)\\d{2}\\)?)';
  const CREDITS = [
    // German
    `untertitel(?:ung)?[.:]?(?: im auftrag)? (?:des |der |von |vom |durch )?${STATION}(?: (?:im auftrag |für )(?:des |der |von )?${STATION})?${YEAR}?`,
    `(?:copyright )${STATION}${YEAR}?|${STATION}${YEAR}|${STATION} im auftrag (?:des |der |von )?${STATION}${YEAR}?`,
    "(?:vielen dank|danke)(?: schön| sehr)? (?:fürs|für['’]?s|für das) (?:zuschauen|zusehen|zuhören)(?:,? (?:und )?bis zum nächsten mal)?",
    '(?:tschüss,? )?(?:und )?(?:bis )?zum nächsten mal',
    'abonnier(?:t|e|en sie)(?: (?:doch|jetzt|bitte|gerne?|auch|noch|den|diesen|meinen|unseren))* (?:kanal|mich|uns)(?: und (?:aktiviert|aktiviere|aktivieren sie) die glocke)?',
    // English
    '(?:thanks|thank you)(?: (?:so|very) much)? for watching(?: (?:this|the|my|our) videos?)?(?:,? (?:and )?(?:i[\'’]?ll )?see you (?:in the )?next (?:time|video|one))?',
    '(?:please )?(?:do(?:n[\'’]t| not) forget to )?(?:like,? )?(?:share,? )?(?:and )?subscribe(?: to (?:my|our|the|this) channel)?(?: for more(?: videos)?)?',
    '(?:bye,? )?(?:i[\'’]?ll )?see you (?:all |guys )?(?:in the )?next (?:time|video|one)',
    'transcri(?:bed|ption) by (?:castingwords|eso|(?:https?://)?otter\\.ai)',
    // French
    "sous-titr(?:age|es)[.:]? (?:de la |la )?(?:société radio-canada|st['’] ?501|mfp|fr ?\\??)",
    "merci (?:à tous )?d['’]avoir regardé(?: (?:cette|la|ma|notre|mes|nos|ces) vidéos?)?",
    'abonnez-vous(?: à (?:la|ma|notre|cette) chaîne)?',
    '(?:à|a) (?:la )?prochaine(?: fois| vidéo)?',
    // Spanish
    'gracias por (?:ver|mirar)(?: (?:el|este|mi|nuestro|los|estos|mis|nuestros) v[ií]deos?)?',
    'suscr[ií]bete(?: (?:al|a mi|a nuestro|a este) canal)?',
    'nos vemos en el pr[óo]ximo v[ií]deo',
    // The volunteers' site, with nothing but the usual words before it.
    "(?:untertitel(?:ung)?|subtitles?|sous-titr(?:es|age)|subt[ií]tulos|subtitulado)(?: (?:von|der|die|durch|by|the|created|provided|réalisée?s?|realizados?|par|para|por|la|le|communauté|comunidad|de|d['’]))*[ '’]?amara\\.org(?:[ -](?:community|gemeinschaft))?",
  ].map((source) => new RegExp(`^(?:${source})$`, 'iu'));
  // "Untertitel von …" and a full name, nothing after it: capitals count here.
  CREDITS.push(/^(?:Untertitel(?:ung)?|Subtitles?|Sous-titr(?:es|age)|Subtítulos|Subtitulado|Transcri(?:bed|ption)) (?:(?:created|provided) )?(?:von|durch|by|par|por) \p{Lu}[\p{L}.'’-]*(?: \p{Lu}[\p{L}.'’-]*){1,3}$/u);

  // Short polite closings: real dictation too, so only removed when the
  // audio looked like no speech (see cleanTranscript's `weak`).
  const CLOSINGS = /^(?:(?:vielen )?dank(?:e)?(?: schön| sehr)?|tschüss|tschüs|ciao|thank you(?: very much)?|thanks|bye(?: bye)?|you|merci(?: beaucoup)?|au revoir|gracias|adiós|adios|hasta luego)$/iu;

  const SOUND_WORDS = /^(?:musik|music|musique|música|musica|applaus|applause|applaudissements|aplausos|lachen|lacht|gelächter|laughter|laughs|laughing|rires|rire|risas|risa|stille|silence|silencio|geräusch|geräusche|noise|bruit|ruido|husten|cough|toux|tos|unverständlich|inaudible|ininteligible|blank_audio|pause|seufzt|sighs|soupir|suspiro|atmet|breathing|respiración|respiration|klatschen|aplauso)$/iu;

  // What may stand beside a sound word: "[MUSIC PLAYING]", "[Musik spielt]".
  const SOUND_FILL = /^(?:playing|spielt|und|and|et|y)$/iu;
  const isSound = (inner) => {
    const words = inner.split(/[\s,]+/u).filter(Boolean);
    return words.some((w) => SOUND_WORDS.test(w)) && words.every((w) => SOUND_WORDS.test(w) || SOUND_FILL.test(w));
  };

  /** Whole sentences of a text (keeps their punctuation; "Amara.org", "2.5" stay whole). */
  function sentencesOf(text) {
    return String(text).split(/(?<=[.!?…]["»”']?)\s+/u).filter(Boolean);
  }

  /**
   * "Ich weiß nicht. Ich weiß nicht. Ich weiß nicht." -> once; a word four
   * times in a row -> once. Never numbers: "null null null null" is dictated.
   */
  function collapseLoops(text) {
    const tokens = String(text).split(/(\s+)/u); // words with their spaces
    const words = [];
    for (let i = 0; i < tokens.length; i += 2) if (tokens[i]) words.push(tokens[i]);
    const key = (w) => fold(w.replace(/[^\p{L}\p{N}'’-]/gu, ''));
    const keys = words.map(key);
    const outWords = [];
    let i = 0;
    while (i < words.length) {
      let skipped = false;
      // Shortest period first: "ja ja ja ja ja ja ja" is one word repeated, not "ja ja" three times.
      for (let size = 1; size <= Math.min(12, Math.floor((words.length - i) / 2)); size++) {
        const need = size === 1 ? 4 : 3;
        if (i + size * need > words.length) continue;
        let reps = 1;
        while (i + size * (reps + 1) <= words.length) {
          let same = true;
          for (let k = 0; k < size; k++) {
            if (!keys[i + k] || keys[i + k] !== keys[i + size * reps + k]) { same = false; break; }
          }
          if (!same) break;
          reps++;
        }
        if (reps >= need && !holdsNumber(keys.slice(i, i + size))) {
          // Keep the last copy: it carries the punctuation that ends the run.
          for (let k = 0; k < size; k++) outWords.push(words[i + size * (reps - 1) + k]);
          i += size * reps;
          skipped = true;
          break;
        }
      }
      if (!skipped) { outWords.push(words[i]); i++; }
    }
    let result = outWords.join(' ');
    // Long runs of one character ("aaaaaaa", "!!!!!!", "........"); never digits.
    result = result.replace(/([^\s\p{N}])\1{5,}/gu, '$1');
    return result;
  }

  /**
   * Removes Whisper's inventions from one utterance: subtitle credits, sound
   * annotations ("[Musik]", "(Applaus)", "♪"; "[3]" stays), repeated-phrase loops, and –
   * if the audio looked like no speech (weak: true) – lone polite closings
   * such as "Danke." or "Thank you.". Returns the cleaned text ('' if
   * nothing real is left).
   */
  function cleanTranscript(text, { weak = false } = {}) {
    let s = String(text || '').replace(/\s+/gu, ' ').trim();
    if (!s) return '';
    s = s.replace(/\[\s*([^[\]]{1,60}?)\s*\]/gu, (m, inner) => (isSound(inner) ? ' ' : m));
    s = s.replace(/[(*]\s*([^()*]{1,40}?)\s*[)*]/gu, (m, inner) => (isSound(inner) ? ' ' : m));
    s = s.replace(/[♪♫♬♩]+/gu, ' ').replace(/\s+/gu, ' ').trim();
    const kept = sentencesOf(s).filter((sentence) => {
      const plain = sentence.trim().replace(/^[\s"„“«¡¿-]+|[\s.!?…"»”',;:-]+$/gu, '');
      if (!plain) return false;
      if (CREDITS.some((re) => re.test(plain))) return false;
      return true;
    });
    s = collapseLoops(kept.map((x) => x.trim()).join(' ')).trim();
    if (weak) {
      const plain = s.replace(/[\s.!?…,"»”'¡¿-]+/gu, ' ').trim();
      if (!plain || CLOSINGS.test(plain)) return '';
    }
    if (!/[\p{L}\p{N}]/u.test(s)) return '';
    return s;
  }

  /**
   * A prompt that shows Whisper how known names are spelled: unique names,
   * separated by commas, at most maxChars long (Whisper reads at most 224
   * prompt tokens; a short prompt changes the style of the result less).
   */
  function namesPrompt(names, { maxChars = 180 } = {}) {
    const seen = new Set();
    const list = [];
    let length = 0;
    for (const raw of names || []) {
      const name = String(raw || '').replace(/\s+/gu, ' ').trim();
      if (!name || name.length > 60 || !/\p{L}/u.test(name)) continue;
      const k = fold(name);
      if (seen.has(k)) continue;
      if (length + name.length + 2 > maxChars) break;
      seen.add(k);
      list.push(name);
      length += name.length + 2;
    }
    return list.length ? `${list.join(', ')}.` : '';
  }

  return {
    TARGET_RATE,
    SEGMENT_DEFAULTS,
    downmix,
    createResampler,
    toMono16k,
    levelDb,
    voicedMs,
    createSegmenter,
    joinText,
    cleanTranscript,
    collapseLoops,
    namesPrompt,
  };
});
