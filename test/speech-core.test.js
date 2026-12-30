'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../src/renderer/speech-core');

const RATE = 16000;

function sine(freq, seconds, rate, amp = 0.5) {
  const a = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < a.length; i++) a[i] = amp * Math.sin((2 * Math.PI * freq * i) / rate);
  return a;
}

function rms(a, from = 0, to = a.length) {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i] * a[i];
  return Math.sqrt(s / Math.max(1, to - from));
}

function concat(...parts) {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** Quiet room noise (deterministic). */
function noise(seconds, amp = 0.002, seed = 1) {
  const a = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < a.length; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; a[i] = (seed / 4294967296 - 0.5) * 2 * amp; }
  return a;
}

/** Speech-like: syllables of 190 ms with 60 ms gaps (quiet room noise there). */
function speech(seconds, amp = 0.2) {
  const a = sine(220, seconds, RATE, amp);
  const room = noise(seconds, 0.002, 17);
  const cycle = Math.round(0.25 * RATE);
  const voiced = Math.round(0.19 * RATE);
  for (let i = 0; i < a.length; i++) {
    const p = i % cycle;
    a[i] = p < voiced ? a[i] * (0.6 + 0.4 * Math.sin((Math.PI * p) / voiced)) : room[i];
  }
  return a;
}

function segmentAll(audio, options, chunk = 1024) {
  const seg = core.createSegmenter(options);
  const out = [];
  for (let i = 0; i < audio.length; i += chunk) out.push(...seg.push(audio.subarray(i, i + chunk)));
  out.push(...seg.flush());
  return out;
}

// ---------------------------------------------------------------- audio

test('downmix: mean of the channels, mono passes through', () => {
  const l = Float32Array.from([1, 0, -1]);
  const r = Float32Array.from([0, 0, 1]);
  assert.deepEqual([...core.downmix([l, r])], [0.5, 0, 0]);
  assert.equal(core.downmix([l]), l);
  assert.equal(core.downmix(l), l);
});

test('resampler: 48 kHz and 22.05 kHz to 16 kHz keep a tone, length and level', () => {
  for (const rate of [48000, 44100, 22050, 8000]) {
    const out = core.toMono16k(sine(440, 1, rate), rate);
    assert.ok(Math.abs(out.length - RATE) <= 1, `length at ${rate}: ${out.length}`);
    assert.ok(Math.abs(rms(out, 200, out.length - 200) - 0.5 / Math.SQRT2) < 0.005, `level at ${rate}`);
  }
});

test('resampler: frequencies above 8 kHz do not fold into the speech band', () => {
  const out = core.toMono16k(sine(12000, 1, 48000), 48000);
  assert.ok(rms(out, 200, out.length - 200) < 0.001);
});

test('resampler: streaming in odd chunks gives the same samples as one push', () => {
  const x = sine(1000, 0.5, 48000);
  const once = core.toMono16k(x, 48000);
  const rs = core.createResampler(48000);
  const parts = [];
  for (let i = 0; i < x.length; i += 777) parts.push(rs.push(x.subarray(i, i + 777)));
  parts.push(rs.flush());
  const streamed = concat(...parts);
  assert.equal(streamed.length, once.length);
  for (let i = 0; i < once.length; i++) assert.ok(Math.abs(streamed[i] - once[i]) < 1e-6);
});

test('voicedMs: speech counts, silence, steady noise and clicks do not', () => {
  assert.equal(core.voicedMs(new Float32Array(3 * RATE)), 0);
  assert.equal(core.voicedMs(noise(3, 0.01)), 0);
  assert.equal(core.voicedMs(noise(3, 0.05, 3)), 0); // loud but steady (a fan)
  const clicks = noise(3, 0.001, 5);
  for (let k = 0; k < 15; k++) for (let i = 0; i < 160; i++) clicks[k * 3000 + i] += 0.5 * Math.exp(-i / 40);
  assert.equal(core.voicedMs(clicks), 0);
  const spoken = core.voicedMs(concat(noise(0.5), speech(1), noise(0.5)));
  assert.ok(spoken >= 600 && spoken <= 1000, String(spoken));
  assert.equal(core.voicedMs(new Float32Array(100)), 0);
});

test('levelDb: full-scale sine about -3 dBFS, silence -120', () => {
  assert.ok(Math.abs(core.levelDb(sine(440, 0.1, RATE, 1)) + 3.01) < 0.1);
  assert.equal(core.levelDb(new Float32Array(100)), -120);
});

// ------------------------------------------------------------ segmenter

test('segmenter: one utterance with pre-roll, ended by 700 ms of quiet', () => {
  const audio = concat(noise(1.5), speech(1.2), noise(1.5));
  const out = segmentAll(audio);
  assert.equal(out.length, 1);
  const u = out[0];
  const speechStart = 1.5 * RATE;
  // Pre-roll: starts about 200 ms (+ onset) before the speech.
  assert.ok(u.start <= speechStart - 0.15 * RATE && u.start >= speechStart - 0.35 * RATE, `start ${u.start / RATE}`);
  // Ends with about 200 ms of post-roll, not the whole silence.
  const speechEnd = 2.7 * RATE;
  assert.ok(u.end >= speechEnd + 0.1 * RATE && u.end <= speechEnd + 0.4 * RATE, `end ${u.end / RATE}`);
  assert.equal(u.forced, false);
  assert.equal(u.audio.length, u.end - u.start);
});

test('segmenter: a pause shorter than 700 ms keeps one utterance, a longer one splits', () => {
  const short = segmentAll(concat(noise(1), speech(0.8), noise(0.4), speech(0.8), noise(1.5)));
  assert.equal(short.length, 1);
  const long = segmentAll(concat(noise(1), speech(0.8), noise(1.2), speech(0.8), noise(1.5)));
  assert.equal(long.length, 2);
});

test('segmenter: bursts shorter than 300 ms (a click, a cough) are dropped', () => {
  const out = segmentAll(concat(noise(1.5), speech(0.15), noise(1.5)));
  assert.equal(out.length, 0);
});

test('segmenter: the noise floor adapts – a constant fan is not speech, speech over it is', () => {
  const fan = noise(6, 0.03, 9); // about -35 dBFS, far above the initial floor
  const out = segmentAll(concat(fan, noise(1, 0.03, 5)));
  // The first moments may count as speech while the floor learns; nothing after that.
  assert.ok(out.every((u) => u.start < 1 * RATE), JSON.stringify(out.map((u) => u.start / RATE)));
  const withSpeech = concat(noise(4, 0.03, 9), speech(1.5, 0.3).map((v, i) => v + ((i * 7919) % 13 - 6) * 0.004), noise(2, 0.03, 4));
  const found = segmentAll(withSpeech).filter((u) => u.start > 3 * RATE);
  assert.equal(found.length, 1);
});

test('segmenter: speech longer than 25 s is cut at the quietest moment of the second half', () => {
  // 30 s of speech with a short dip at 20 s (not long enough to end it).
  const parts = [noise(1), speech(19), noise(0.3), speech(10.7), noise(1.5)];
  const out = segmentAll(concat(...parts));
  assert.ok(out.length >= 2);
  assert.equal(out[0].forced, true);
  const cutAt = out[0].end / RATE;
  assert.ok(cutAt > 20 && cutAt < 20.4, `cut at ${cutAt}`);
  assert.ok(out[0].audio.length <= 25 * RATE);
  assert.equal(out[out.length - 1].forced, false);
});

test('segmenter: a loud constant sound is not speech for ever (the floor creeps up)', () => {
  const out = segmentAll(concat(noise(1), sine(220, 30, RATE, 0.2), noise(1)));
  assert.ok(out.length >= 1 && out.length <= 2, String(out.length));
  assert.equal(out[0].forced, false);
  assert.ok(out[0].end / RATE < 6, `ends at ${out[0].end / RATE}`);
});

test('segmenter: someone speaking without pauses for 20 s stays one utterance', () => {
  // Continuous syllables, no gap below the 6 dB "keep" margin for long.
  const loud = sine(220, 20, RATE, 0.2);
  for (let i = 0; i < loud.length; i++) loud[i] *= 0.15 + 0.85 * Math.abs(Math.sin((Math.PI * 4 * i) / RATE));
  const out = segmentAll(concat(noise(1), loud, noise(1.5)));
  assert.equal(out.length, 1);
  assert.ok(out[0].end / RATE > 20.5);
});

test('segmenter: flush returns the utterance in progress', () => {
  const seg = core.createSegmenter();
  assert.deepEqual(seg.push(concat(noise(1), speech(1))), []);
  assert.equal(seg.speaking, true);
  const out = seg.flush();
  assert.equal(out.length, 1);
  assert.equal(seg.speaking, false);
});

// ----------------------------------------------------------------- text

test('joinText: spaces, punctuation, seams', () => {
  assert.equal(core.joinText('', 'Hallo.'), 'Hallo.');
  assert.equal(core.joinText('Hallo.', ''), 'Hallo.');
  assert.equal(core.joinText('Hallo.', 'Wie geht es?'), 'Hallo. Wie geht es?');
  assert.equal(core.joinText('Das ist gut.', ', oder?'), 'Das ist gut, oder?');
  assert.equal(core.joinText('Ich wollte noch sagen...', '...dass morgen frei ist.'), 'Ich wollte noch sagen dass morgen frei ist.');
  // A phrase repeated across the seam is kept once; one word only without a sentence end.
  assert.equal(core.joinText('Wir treffen uns in Graz', 'Graz ist schön.'), 'Wir treffen uns in Graz ist schön.');
  assert.equal(core.joinText('Wir treffen uns in Graz.', 'Graz ist schön.'), 'Wir treffen uns in Graz. Graz ist schön.');
  assert.equal(core.joinText('Er sagte, dass wir', 'dass wir kommen.', { cut: true }), 'Er sagte, dass wir kommen.');
  // A forced cut: Whisper's period before a lower-case continuation goes.
  assert.equal(core.joinText('Das Treffen ist am.', 'am Montag.', { cut: true }), 'Das Treffen ist am Montag.');
  assert.equal(core.joinText('Das Treffen ist.', 'Montag passt.', { cut: true }), 'Das Treffen ist. Montag passt.');
});

test('cleanTranscript: subtitle credits in de/en/fr/es are removed', () => {
  for (const s of [
    'Untertitel im Auftrag des ZDF, 2020',
    'Untertitel der Amara.org-Community',
    'Vielen Dank fürs Zuschauen!',
    'Thanks for watching!',
    'Thank you so much for watching.',
    'Subtitles by the Amara.org community',
    'Sous-titres réalisés par la communauté d\'Amara.org',
    'Merci d\'avoir regardé cette vidéo !',
    'Subtítulos realizados por la comunidad de Amara.org',
    'Gracias por ver el video.',
  ]) assert.equal(core.cleanTranscript(s), '', s);
  assert.equal(core.cleanTranscript('Das passt. Untertitel der Amara.org-Community'), 'Das passt.');
});

test('cleanTranscript: more of the credits Whisper invents, each a whole sentence', () => {
  for (const s of [
    'Untertitelung des ZDF, 2020', 'Untertitel im Auftrag des ZDF für funk, 2017', 'Untertitelung im Auftrag des ZDF, 2021', 'Untertitel: ARD Text im Auftrag von Funk (2018)',
    'Copyright WDR 2021', 'SWR 2020', 'Untertitel von Max Mustermann', 'Vielen Dank für\'s Zuschauen!', 'Bis zum nächsten Mal!', 'Abonniert jetzt den Kanal!',
    'Please subscribe to my channel.', 'Don\'t forget to like and subscribe!', 'See you in the next video!', 'Thank you for watching this video.', 'Transcription by CastingWords', 'Transcribed by https://otter.ai',
    'Sous-titrage Société Radio-Canada', 'Sous-titrage ST\' 501', 'Abonnez-vous !', 'Abonnez-vous à la chaîne !', 'À la prochaine !', 'Sous-titres réalisés para la communauté d\'Amara.org',
    'Subtítulos por la comunidad de Amara.org', '¡Suscríbete al canal!', '¡Gracias por ver!', 'Nos vemos en el próximo video.',
  ]) assert.equal(core.cleanTranscript(s), '', s);
});

test('cleanTranscript: a sentence that only begins like a credit is the user\'s own', () => {
  for (const s of [
    // German
    'Zum nächsten Mal bringe ich die Unterlagen von Erika Musterfrau mit.', 'Bis zum nächsten Mal liest bitte jeder das dritte Kapitel.',
    'Bitte prüfe die Untertitel der Folien drei bis fünf.', 'Die Untertitel des Films stimmen nicht.', 'Untertitel der zweiten Folie bitte kürzen.', 'Untertitel von Max Mustermann fehlen noch.',
    'Untertitel gibt es auch auf amara.org zum Mitmachen.', 'Abonniere bitte die Zeitung ab Januar.', 'Abonniert hat das Heft niemand.', 'Vielen Dank fürs Zuhören gestern am Telefon, Frau Musterfrau.', 'Danke fürs Zusehen beim Aufbau.',
    'Beim ZDF lief 2020 ein Bericht über uns.', 'ZDF.',
    // English
    'Subscribe Jean Dupont to the mailing list.', 'Please subscribe Erika Musterfrau to the newsletter.', 'Thanks for watching the children on Friday.', 'Thank you for watching my cat, Eleanor.',
    'See you next time in Vienna, Max.', 'Transcription by hand is slow.', 'Subtitles by Monday, please.',
    // French
    'À la prochaine réunion, je présenterai le budget.', 'Merci d\'avoir regardé le dossier de Jean Dupont.', 'Abonnez-vous au journal avant mardi.', 'Sous-titres à corriger avant lundi.', 'Sous-titrage de la vidéo de Marie Martin à revoir.',
    // Spanish
    'Gracias por ver a mi madre ayer.', 'Gracias por mirar el informe de Juan Pérez.', 'Suscríbete al boletín de la escuela.', 'Subtítulos del vídeo para María García.', 'Nos vemos en el próximo congreso.',
  ]) {
    assert.equal(core.cleanTranscript(s), s);
    assert.equal(core.cleanTranscript(s, { weak: true }), s, 'also when the audio was faint');
  }
});

test('numbers are never shortened: digits, number words, what stands in brackets', () => {
  for (const s of [
    'Die Nummer lautet 5 5 5 5 1 2.', 'Die Kontonummer ist 0000 0000 0000 0000 12.', '0171 22 22 22 45', 'Zimmer 12 12 12.',
    'Meine Nummer ist null null null null eins zwei.', 'Der Code ist zweiundzwanzig zweiundzwanzig zweiundzwanzig zweiundzwanzig.', 'Drei sieben drei sieben drei sieben.',
    'My number is zero zero zero zero one two.', 'The code is seventy seventy seventy seventy.',
    'Mon numéro est zéro zéro zéro zéro un deux.', 'Le code est quatre-vingt quatre-vingt quatre-vingt quatre-vingt.', 'Un un un un deux.',
    'Mi número es cero cero cero cero uno dos.',
    'Siehe Abschnitt [3] und [4].', 'Trag dort [Name einsetzen] ein.',
  ]) assert.equal(core.cleanTranscript(s), s);
  // Across the seam of two utterances.
  assert.equal(core.joinText('Meine Nummer ist 0171 22', '22 45.'), 'Meine Nummer ist 0171 22 22 45.');
  assert.equal(core.joinText('Meine Nummer ist 0171 22', '22 45.', { cut: true }), 'Meine Nummer ist 0171 22 22 45.');
  assert.equal(core.joinText('Die Vorwahl ist null', 'null vier drei.'), 'Die Vorwahl ist null null vier drei.');
  assert.equal(core.joinText('My number is zero one', 'one two.'), 'My number is zero one one two.');
  // Loops of ordinary words still end, an article is no number.
  assert.equal(core.cleanTranscript('Das ist ein Test. Das ist ein Test. Das ist ein Test.'), 'Das ist ein Test.');
  assert.equal(core.joinText('Das ist ein', 'ein Haus.'), 'Das ist ein Haus.');
});

test('cleanTranscript: sound annotations go, real words in brackets stay', () => {
  for (const s of ['[MUSIC PLAYING]', '[Musik spielt]', '[Applaus und Gelächter]', '[BLANK_AUDIO]', '[ Silence ]']) assert.equal(core.cleanTranscript(s), '', s);
  assert.equal(core.cleanTranscript('[Musik]'), '');
  assert.equal(core.cleanTranscript('(Applaus) Gut gemacht.'), 'Gut gemacht.');
  assert.equal(core.cleanTranscript('*Lachen* Na gut.'), 'Na gut.');
  assert.equal(core.cleanTranscript('♪ ♪'), '');
  assert.equal(core.cleanTranscript('Wir treffen uns (wie besprochen) in Bern.'), 'Wir treffen uns (wie besprochen) in Bern.');
});

test('cleanTranscript: loops collapse, numbers and normal text stay', () => {
  assert.equal(core.cleanTranscript('Ich weiß nicht. Ich weiß nicht. Ich weiß nicht. Ich weiß nicht.'), 'Ich weiß nicht.');
  assert.equal(core.cleanTranscript('ja ja ja ja ja ja ja'), 'ja');
  assert.equal(core.cleanTranscript('Ja, ja, genau.'), 'Ja, ja, genau.');
  assert.equal(core.cleanTranscript('Die Summe ist 1000000 Euro.'), 'Die Summe ist 1000000 Euro.');
  assert.equal(core.cleanTranscript('Version 2.5 ist fertig.'), 'Version 2.5 ist fertig.');
  assert.equal(core.cleanTranscript('Neinnnnnnnnn!'), 'Nein!');
  assert.equal(core.cleanTranscript('Hallo, wie geht es dir?'), 'Hallo, wie geht es dir?');
});

test('cleanTranscript: lone polite closings only go when the audio looked like no speech', () => {
  for (const s of ['Danke.', 'Vielen Dank.', 'Thank you.', 'you', 'Merci.', 'Gracias.']) {
    assert.equal(core.cleanTranscript(s, { weak: true }), '', s);
    assert.equal(core.cleanTranscript(s), s.trim(), s);
  }
  assert.equal(core.cleanTranscript('Danke für die schnelle Antwort.', { weak: true }), 'Danke für die schnelle Antwort.');
});

test('collapseLoops: a phrase three times, a word four times', () => {
  assert.equal(core.collapseLoops('a b a b a b'), 'a b');
  assert.equal(core.collapseLoops('a b a b'), 'a b a b');
  assert.equal(core.collapseLoops('so so so'), 'so so so');
  assert.equal(core.collapseLoops('so so so so'), 'so');
});

test('namesPrompt: unique names, comma separated, bounded', () => {
  assert.equal(core.namesPrompt(['Max Mustermann', 'Erika Musterfrau', 'max mustermann', '', '42']), 'Max Mustermann, Erika Musterfrau.');
  assert.equal(core.namesPrompt([]), '');
  const long = core.namesPrompt(Array.from({ length: 50 }, (_, i) => `Kunigunde Ochsenknecht ${String.fromCharCode(65 + (i % 26))}${i}`), { maxChars: 100 });
  assert.ok(long.length <= 101);
});
