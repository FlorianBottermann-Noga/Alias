'use strict';

// Mail reader (src/protect/mail.js): Outlook .msg and .eml. Every fixture is
// built in code (test/helpers/cfb.js writes the compound files); all people
// and addresses are made up.

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isMail, readMail, mailToText, htmlToText, decompressRtf, rtfToText, rtfToHtml,
  decodeWords, parseAddressList, parseStructured, LIMITS,
} = require('../src/protect/mail');
const { writeCfb, fatOffset, buildMsg, PT, storeRtf, compressRtf, NOSTREAM } = require('./helpers/cfb');

const T = { timeout: 10000 };
const CRLF = (lines) => lines.join('\r\n');

// Deterministic bytes for attachments and fuzzing.
function prng(seed) {
  let x = seed >>> 0;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x;
  };
}
function bytes(n, seed, head = '') {
  const rnd = prng(seed);
  const b = Buffer.alloc(n);
  for (let i = 0; i < n; i++) b[i] = rnd() & 0xff;
  Buffer.from(head, 'latin1').copy(b);
  return b;
}

const throwsCode = (fn, code) => assert.throws(fn, (err) => {
  assert.equal(err.code, code, `expected ${code}, got ${err.code}: ${err.message}`);
  assert.ok(err.message.length > 0 && !/^[A-Z_]+$/.test(err.message), 'German message for the UI');
  return true;
});

// ------------------------------------------------------------ MSG fixtures

const DOCX = bytes(6000, 7, 'PK\x03\x04');
const PNG = bytes(300, 11, '\x89PNG\r\n\x1a\n');
const SENT = new Date('2026-11-03T09:15:00Z');
const LONG_BODY = 'Hallo Erika,\r\n\r\nhier die Unterlagen für Jean Dupont aus Graz.\r\n'
  + 'Die Abrechnung folgt nächste Woche. '.repeat(150) + '\r\n\r\nViele Grüße\r\nMax Mustermann';

function mainSpec() {
  return {
    props: [
      [0x0037, PT.UNICODE, 'Unterlagen für Grüße – Projekt Linz'],
      [0x0c1a, PT.UNICODE, 'Max Mustermann'],
      [0x0c1f, PT.UNICODE, '/O=EXAMPLE/OU=FIRST ADMINISTRATIVE GROUP/CN=RECIPIENTS/CN=MMUSTERMANN'],
      [0x5d01, PT.UNICODE, 'max.mustermann@example.org'],
      [0x0039, PT.SYSTIME, SENT],
      [0x1000, PT.UNICODE, LONG_BODY],
      [0x1013, PT.BINARY, Buffer.from('<html><body><p>Hallo <b>Erika</b>, Grüße</p><img src="cid:logo@example.org"></body></html>', 'utf8')],
      [0x3fde, PT.LONG, 65001],
    ],
    recipients: [
      [[0x3001, PT.UNICODE, 'Erika Musterfrau'], [0x39fe, PT.UNICODE, 'erika.musterfrau@example.com'], [0x0c15, PT.LONG, 1]],
      [[0x3001, PT.UNICODE, 'Jean Dupont'], [0x3003, PT.UNICODE, 'jean.dupont@example.net'], [0x0c15, PT.LONG, 2]],
      [[0x3001, PT.UNICODE, 'archiv@example.com'], [0x39fe, PT.UNICODE, 'archiv@example.com'], [0x0c15, PT.LONG, 3]],
    ],
    attachments: [
      {
        props: [
          [0x3707, PT.UNICODE, 'Vertrag Erika Musterfrau.docx'],
          [0x3704, PT.UNICODE, 'VERTRA~1.DOC'],
          [0x3705, PT.LONG, 1],
          [0x3701, PT.BINARY, DOCX],
          [0x370e, PT.UNICODE, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
        ],
      },
      {
        props: [
          [0x3707, PT.UNICODE, 'logo.png'],
          [0x3705, PT.LONG, 1],
          [0x3701, PT.BINARY, PNG],
          [0x370e, PT.UNICODE, 'image/png'],
          [0x3712, PT.UNICODE, 'logo@example.org'],
          [0x7ffe, PT.BOOLEAN, true],
        ],
      },
      {
        props: [[0x3001, PT.UNICODE, 'Termin am Donnerstag']],
        embedded: {
          props: [
            [0x0037, PT.UNICODE, 'Termin am Donnerstag'],
            [0x0c1a, PT.UNICODE, 'Jean Dupont'],
            [0x0c1f, PT.UNICODE, 'jean.dupont@example.net'],
            [0x0e06, PT.SYSTIME, new Date('2026-10-29T16:30:00Z')],
            [0x1000, PT.UNICODE, 'Bonjour Max,\r\nder Termin mit Erika Musterfrau passt.'],
          ],
          recipients: [[[0x3001, PT.UNICODE, 'Max Mustermann'], [0x39fe, PT.UNICODE, 'max.mustermann@example.org']]],
          attachments: [{
            props: [[0x3707, PT.UNICODE, 'notiz.txt'], [0x3705, PT.LONG, 1], [0x3701, PT.BINARY, Buffer.from('Notiz für Max Mustermann')]],
          }],
        },
      },
      { props: [[0x3707, PT.UNICODE, 'Freigabe.url'], [0x3705, PT.LONG, 2]] }, // by reference: no data
    ],
  };
}

// ------------------------------------------------------------ basics

test('isMail knows .msg and .eml', () => {
  assert.equal(isMail('Anfrage.msg'), true);
  assert.equal(isMail('C:\\Mails\\Antwort.EML'), true);
  assert.equal(isMail('notiz.txt'), false);
  assert.equal(isMail('msg'), false);
  assert.equal(isMail(''), false);
  throwsCode(() => readMail('bericht.pdf', Buffer.from('x')), 'MAIL_TYPE');
});

// ------------------------------------------------------------ MSG

test('reads an Outlook message: header, recipients, body, html, attachments', T, () => {
  const { buf, layout } = buildMsg(mainSpec());
  // Both storage paths are used: the long body and the .docx live in regular sectors.
  assert.equal(layout.entries.get('__substg1.0_1000001F').mini, false);
  assert.equal(layout.entries.get('__attach_version1.0_#00000000/__substg1.0_37010102').mini, false);
  assert.equal(layout.entries.get('__substg1.0_0037001F').mini, true);

  const mail = readMail('Unterlagen.msg', buf);
  assert.equal(mail.format, 'msg');
  assert.equal(mail.subject, 'Unterlagen für Grüße – Projekt Linz');
  assert.deepEqual(mail.from, { name: 'Max Mustermann', address: 'max.mustermann@example.org' });
  assert.deepEqual(mail.to, [{ name: 'Erika Musterfrau', address: 'erika.musterfrau@example.com' }]);
  assert.deepEqual(mail.cc, [{ name: 'Jean Dupont', address: 'jean.dupont@example.net' }]);
  assert.deepEqual(mail.bcc, [{ name: '', address: 'archiv@example.com' }]);
  assert.equal(mail.date, '2026-11-03T09:15:00.000Z');
  assert.equal(mail.body, LONG_BODY.replace(/\r\n/g, '\n'));
  assert.match(mail.html, /<b>Erika<\/b>, Grüße/);

  assert.deepEqual(mail.attachments.map((a) => a.name), ['Vertrag Erika Musterfrau.docx', 'logo.png', 'Termin am Donnerstag.msg']);
  const [docx, logo, fwd] = mail.attachments;
  assert.ok(docx.data.equals(DOCX));
  assert.equal(docx.mime, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(docx.inline, false);
  assert.ok(logo.data.equals(PNG));
  assert.equal(logo.inline, true);
  assert.equal(logo.contentId, 'logo@example.org');

  assert.equal(fwd.mime, 'application/vnd.ms-outlook');
  assert.equal(fwd.data.length, 0);
  assert.equal(fwd.mail.format, 'msg');
  assert.equal(fwd.mail.subject, 'Termin am Donnerstag');
  assert.deepEqual(fwd.mail.from, { name: 'Jean Dupont', address: 'jean.dupont@example.net' });
  assert.deepEqual(fwd.mail.to, [{ name: 'Max Mustermann', address: 'max.mustermann@example.org' }]);
  assert.equal(fwd.mail.date, '2026-10-29T16:30:00.000Z');
  assert.equal(fwd.mail.body, 'Bonjour Max,\nder Termin mit Erika Musterfrau passt.');
  assert.equal(fwd.mail.attachments.length, 1);
  assert.equal(fwd.mail.attachments[0].name, 'notiz.txt');
  assert.equal(fwd.mail.attachments[0].data.toString(), 'Notiz für Max Mustermann');
});

test('version 4 files (4096-byte sectors) and fragmented chains', T, () => {
  const spec = {
    props: [[0x0037, PT.UNICODE, 'Version vier'], [0x1000, PT.UNICODE, 'Kurzer Text von Erika.']],
    attachments: [{ props: [[0x3707, PT.UNICODE, 'daten.bin'], [0x3701, PT.BINARY, bytes(20000, 3)]] }],
  };
  for (const opts of [{ version: 4 }, { version: 4, fragment: true }, { version: 3, fragment: true }]) {
    const mail = readMail('v.msg', buildMsg(spec, opts).buf);
    assert.equal(mail.subject, 'Version vier');
    assert.equal(mail.body, 'Kurzer Text von Erika.');
    assert.ok(mail.attachments[0].data.equals(bytes(20000, 3)), JSON.stringify(opts));
    assert.equal(mail.attachments[0].mime, 'application/octet-stream');
  }
});

test('8-bit strings are decoded with the message code page', T, () => {
  const cz = Buffer.from([0x50, 0xf8, 0xed, 0x6c, 0x69, 0x9a, 0x20, 0x9e, 0x6c, 0x75, 0x9d, 0x6f, 0x75, 0xe8, 0x6b, 0xfd]);
  const mail = readMail('cz.msg', buildMsg({
    props: [[0x0037, PT.STRING8, cz], [0x3ffd, PT.LONG, 1250], [0x0c1a, PT.STRING8, Buffer.from('Jean Dupont')]],
  }).buf);
  assert.equal(mail.subject, 'Příliš žluťoučký');
  assert.equal(mail.from.name, 'Jean Dupont');

  // Without a code page: Windows-1252.
  const de = readMail('de.msg', buildMsg({ props: [[0x0037, PT.STRING8, Buffer.from('Gr\xfc\xdfe \x80 5', 'latin1')]] }).buf);
  assert.equal(de.subject, 'Grüße € 5');
});

test('transport headers fill in what the properties lack', T, () => {
  const headers = CRLF([
    'Received: from mail.example.net by mx.example.org',
    'From: Erika Musterfrau <erika.musterfrau@example.com>',
    'To: Max Mustermann <max.mustermann@example.org>,',
    ' "Dupont, Jean" <jean.dupont@example.net>',
    'Date: Wed, 4 Nov 2026 08:00:00 +0100',
    'Subject: =?utf-8?Q?Gr=C3=BC=C3=9Fe?=',
    '',
  ]);
  const mail = readMail('h.msg', buildMsg({ props: [[0x007d, PT.UNICODE, headers], [0x1000, PT.UNICODE, 'Text']] }).buf);
  assert.equal(mail.subject, 'Grüße');
  assert.deepEqual(mail.from, { name: 'Erika Musterfrau', address: 'erika.musterfrau@example.com' });
  assert.deepEqual(mail.to, [
    { name: 'Max Mustermann', address: 'max.mustermann@example.org' },
    { name: 'Dupont, Jean', address: 'jean.dupont@example.net' },
  ]);
  assert.equal(mail.date, '2026-11-04T07:00:00.000Z');
});

const PLAIN_RTF = '{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fswiss Arial;}}{\\colortbl;\\red0\\green0\\blue0;}'
  + '{\\*\\generator Example Writer;}\\viewkind4\\uc1\\pard\\f0\\fs20 Hallo Erika,\\par\\par die Unterlagen f\\\'fcr '
  + 'Max Mustermann liegen bei.\\tab Seite 2\\par Gr\\u252?\\\'dfe\\par}';

const HTML_RTF = '{\\rtf1\\ansi\\ansicpg1252\\fromhtml1 \\deff0{\\fonttbl{\\f0\\fswiss Arial;}}\r\n'
  + '{\\*\\htmltag19 <html>}{\\*\\htmltag50 <body>}{\\*\\htmltag64 <p>}\\htmlrtf {\\htmlrtf0 Bonjour Jean Dupont,'
  + '{\\*\\htmltag116 <br>}\\htmlrtf\\par\\htmlrtf0 die Rechnung f\\\'fcr {\\*\\htmltag84 <b>}\\htmlrtf {\\b\\htmlrtf0 '
  + 'Erika Musterfrau\\htmlrtf}\\htmlrtf0 {\\*\\htmltag92 </b>} ist angeh\\\'e4ngt.}\\htmlrtf0 {\\*\\htmltag72 </p>}'
  + '{\\*\\htmltag58 </body>}{\\*\\htmltag27 </html>}}';

test('RTF-only bodies: plain RTF (stored) and HTML in RTF (compressed)', T, () => {
  const plain = readMail('rtf.msg', buildMsg({ props: [[0x0037, PT.UNICODE, 'RTF'], [0x1009, PT.BINARY, storeRtf(PLAIN_RTF)]] }).buf);
  assert.equal(plain.body, 'Hallo Erika,\n\ndie Unterlagen für Max Mustermann liegen bei.\tSeite 2\nGrüße');
  assert.equal(plain.html, '');

  const html = readMail('html.msg', buildMsg({ props: [[0x1009, PT.BINARY, compressRtf(HTML_RTF)]] }).buf);
  assert.equal(html.html, '<html><body><p>Bonjour Jean Dupont,<br>die Rechnung für <b>Erika Musterfrau</b> ist angehängt.</p></body></html>');
  assert.equal(html.body, 'Bonjour Jean Dupont,\ndie Rechnung für Erika Musterfrau ist angehängt.');
});

test('LZFu: the sample from MS-OXRTFCP and a round trip through a real compressor', () => {
  const sample = Buffer.from('2d0000002b0000004c5a4675f1c5c7a703000a007263706731323542320af32068656c0900206277'
    + '05b06c647d0a800fa0', 'hex');
  assert.equal(decompressRtf(sample).toString('latin1'), '{\\rtf1\\ansi\\ansicpg1252\\pard hello world}\r\n');

  const compressed = compressRtf(PLAIN_RTF + PLAIN_RTF);
  assert.equal(compressed.readUInt32LE(8), 0x75465a4c);
  assert.ok(compressed.length < PLAIN_RTF.length * 2, 'really compressed');
  assert.equal(decompressRtf(compressed).toString('latin1'), PLAIN_RTF + PLAIN_RTF);
  assert.equal(decompressRtf(storeRtf(PLAIN_RTF)).toString('latin1'), PLAIN_RTF);

  const broken = Buffer.from(compressed);
  broken[20] ^= 0xff;
  throwsCode(() => decompressRtf(broken), 'MAIL_RTF');
  const huge = Buffer.from(compressed);
  huge.writeUInt32LE(0xfffffff0, 4);
  throwsCode(() => decompressRtf(huge), 'MAIL_TOO_LARGE');
  const inflated = Buffer.from(compressed);
  inflated.writeUInt32LE(50 * 1024 * 1024, 4);
  throwsCode(() => decompressRtf(inflated), 'MAIL_RTF');
  throwsCode(() => decompressRtf(Buffer.alloc(8)), 'MAIL_RTF');
});

test('rtfToText and rtfToHtml', () => {
  assert.equal(rtfToText(Buffer.from('{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\pard Liebe Erika,\\par {\\*\\unknown x}'
    + '{\\field{\\*\\fldinst HYPERLINK "x"}{\\fldrslt Link}}\\line \\u8364?\\ldblquote ok\\rdblquote\\par}', 'latin1')),
  'Liebe Erika,\nLink\n€“ok”');
  assert.equal(rtfToHtml(Buffer.from(HTML_RTF, 'latin1')).startsWith('<html><body><p>Bonjour'), true);
});

test('attachment names are made safe', T, () => {
  const mail = readMail('n.msg', buildMsg({
    attachments: [
      { props: [[0x3707, PT.UNICODE, '..\\..\\Windows\\evil.bat'], [0x3701, PT.BINARY, Buffer.from('x')]] },
      { props: [[0x3701, PT.BINARY, Buffer.from('y')], [0x370e, PT.UNICODE, 'text/plain']] },
      { props: [[0x3707, PT.UNICODE, 'a:b?.txt'], [0x3701, PT.BINARY, Buffer.from('z')]] },
    ],
  }).buf);
  assert.deepEqual(mail.attachments.map((a) => a.name), ['evil.bat', 'Anhang 2.txt', 'a_b_.txt']);
});

// ------------------------------------------------------------ MSG: hostile files

function mainFile() {
  return buildMsg(mainSpec());
}

test('a FAT loop is refused, not followed', T, () => {
  const { buf, layout } = mainFile();
  const { chain } = layout.entries.get('__attach_version1.0_#00000000/__substg1.0_37010102');
  buf.writeUInt32LE(chain[1], fatOffset(layout, chain[2]));
  throwsCode(() => readMail('loop.msg', buf), 'MAIL_LOOP');
});

test('a sector outside the file is refused', T, () => {
  const { buf, layout } = mainFile();
  const { chain } = layout.entries.get('__attach_version1.0_#00000000/__substg1.0_37010102');
  buf.writeUInt32LE(0x00f00000, fatOffset(layout, chain[0]));
  throwsCode(() => readMail('range.msg', buf), 'MAIL_TRUNCATED');
  const early = mainFile();
  const c2 = early.layout.entries.get('__attach_version1.0_#00000000/__substg1.0_37010102').chain;
  early.buf.writeUInt32LE(0xfffffffe, fatOffset(early.layout, c2[3])); // chain ends too soon
  throwsCode(() => readMail('short.msg', early.buf), 'MAIL_TRUNCATED');
});

test('huge declared sizes are refused before anything is allocated', T, () => {
  const a = mainFile();
  const e = a.layout.entries.get('__attach_version1.0_#00000000/__substg1.0_37010102');
  a.buf.writeUInt32LE(0xffffff00, e.dirOffset + 0x78);
  throwsCode(() => readMail('huge.msg', a.buf), 'MAIL_TOO_LARGE');

  const b = mainFile();
  b.buf.writeUInt32LE(50 * 1024 * 1024, b.layout.entries.get('__attach_version1.0_#00000000/__substg1.0_37010102').dirOffset + 0x78);
  throwsCode(() => readMail('big.msg', b.buf), 'MAIL_TRUNCATED');

  const c = mainFile(); // the root's mini stream
  c.buf.writeUInt32LE(0x7fffffff, c.layout.entries.get('').dirOffset + 0x78);
  throwsCode(() => readMail('mini.msg', c.buf), 'MAIL_TRUNCATED');

  throwsCode(() => readMail('limit.msg', mainFile().buf, { maxTotal: 5000 }), 'MAIL_TOO_LARGE');
});

test('a cycle in the directory tree is refused', T, () => {
  const { buf, layout } = mainFile();
  const e = layout.entries.get('__substg1.0_0037001F');
  const target = buf.readUInt32LE(e.dirOffset + 0x44) === NOSTREAM ? 0x44 : 0x48;
  buf.writeUInt32LE(layout.entries.get('__substg1.0_1000001F').id, e.dirOffset + target);
  const f = buildMsg(mainSpec());
  const s = f.layout.entries.get('__attach_version1.0_#00000000');
  f.buf.writeUInt32LE(s.id, s.dirOffset + 0x4c); // a storage that contains itself
  for (const file of [buf, f.buf]) {
    assert.throws(() => readMail('cycle.msg', file), (err) => err.code === 'MAIL_LOOP');
  }
});

test('too deeply nested messages and too many attachments are refused', T, () => {
  let spec = { props: [[0x0037, PT.UNICODE, 'innen'], [0x1000, PT.UNICODE, 'Text']] };
  for (let k = 0; k < 7; k++) spec = { props: [[0x0037, PT.UNICODE, 'Ebene ' + k]], attachments: [{ props: [], embedded: spec }] };
  throwsCode(() => readMail('deep.msg', buildMsg(spec).buf), 'MAIL_TOO_DEEP');

  throwsCode(() => readMail('main.msg', mainFile().buf, { maxDepth: 0 }), 'MAIL_TOO_DEEP');
  throwsCode(() => readMail('main.msg', mainFile().buf, { maxAttachments: 2 }), 'MAIL_TOO_MANY');
  assert.equal(LIMITS.MAX_DEPTH, 5);
  assert.equal(LIMITS.MAX_ATTACHMENTS, 200);
});

test('broken and foreign files', T, () => {
  const { buf } = mainFile();
  assert.throws(() => readMail('cut.msg', buf.subarray(0, 3000)), (err) => /^MAIL_(TRUNCATED|LOOP)$/.test(err.code));
  throwsCode(() => readMail('cut.msg', buf.subarray(0, 300)), 'MAIL_TRUNCATED');
  throwsCode(() => readMail('null.msg', Buffer.alloc(2048)), 'MAIL_FORMAT');
  throwsCode(() => readMail('leer.eml', Buffer.alloc(0)), 'MAIL_FORMAT');
  throwsCode(() => readMail('text.eml', Buffer.from('Hallo Erika,\nwie geht es dir?\n')), 'MAIL_FORMAT');
  const wrongVersion = Buffer.from(buf);
  wrongVersion.writeUInt16LE(5, 0x1a);
  throwsCode(() => readMail('v5.msg', wrongVersion), 'MAIL_FORMAT');
  // Not a CFB, but named .msg: read as RFC 822 text if it is one.
  assert.equal(readMail('export.msg', Buffer.from('Subject: Kurz\r\n\r\nText')).subject, 'Kurz');
});

test('random damage never hangs and only throws MAIL_ errors', { timeout: 60000 }, () => {
  const { buf } = mainFile();
  const rnd = prng(2026);
  for (let round = 0; round < 300; round++) {
    const copy = Buffer.from(buf);
    const flips = 1 + (rnd() % 8);
    for (let k = 0; k < flips; k++) {
      // Mostly hit the header, FAT and directory, where damage matters most.
      const pos = rnd() % 2 ? rnd() % Math.min(copy.length, 4096) : rnd() % copy.length;
      copy[pos] = rnd() & 0xff;
    }
    try {
      readMail('fuzz.msg', copy);
    } catch (err) {
      assert.match(String(err.code), /^MAIL_/, err.stack);
    }
  }
});

// ------------------------------------------------------------ EML

const EML_HTML = '<html><head><style>p{margin:0}</style></head><body><p>Hallo Erika,</p>'
  + '<p>die Unterlagen f&uuml;r Herrn Dupont sind angeh&auml;ngt.</p><img src="cid:logo@example.org"></body></html>';
const EML_DOCX = bytes(3000, 5, 'PK\x03\x04');

function b64lines(buf) {
  return buf.toString('base64').match(/.{1,76}/g).join('\r\n');
}

function emlFixture() {
  return Buffer.from(CRLF([
    'Return-Path: <max.mustermann@example.org>',
    'From: "Mustermann, Max" <max.mustermann@example.org>',
    'To: Erika Musterfrau <erika.musterfrau@example.com>, jean.dupont@example.net (Jean Dupont)',
    'Cc: Projekt: =?utf-8?Q?J=C3=BCrgen_Beispiel?= <juergen.beispiel@example.net>,',
    '  team@example.com;',
    'Subject: =?iso-8859-1?Q?Unterlagen_f=FCr_Gr=FC?=',
    ' =?iso-8859-1?Q?=DFe?= aus Linz',
    'Date: Tue, 3 Nov 2026 10:15:00 +0100 (CET)',
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed;',
    '\tboundary="==outer=="',
    '',
    'This is a multi-part message in MIME format.',
    '--==outer==',
    'Content-Type: multipart/alternative; boundary=inner',
    '',
    '--inner',
    'Content-Type: text/plain; charset=iso-8859-1',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    'Hallo Erika,',
    '',
    'die Unterlagen f=FCr Herrn Dupont sind angeh=E4ngt. Dies ist ein l=E4ngerer Satz, der=',
    ' weich umbrochen wird.',
    '',
    'Gr=FC=DFe',
    'Max',
    '--inner',
    'Content-Type: multipart/related; boundary="rel"',
    '',
    '--rel',
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64lines(Buffer.from(EML_HTML)),
    '--rel',
    'Content-Type: image/png',
    'Content-Transfer-Encoding: base64',
    'Content-ID: <logo@example.org>',
    'Content-Disposition: inline',
    '',
    b64lines(PNG),
    '--rel--',
    '--inner--',
    '',
    '--==outer==',
    'Content-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'Content-Transfer-Encoding: base64',
    'Content-Disposition: attachment;',
    " filename*0*=utf-8''Vertrags%C3%BCbersicht%20;",
    ' filename*1="2026.docx"',
    '',
    b64lines(EML_DOCX),
    '--==outer==',
    'Content-Type: application/pdf; name="=?utf-8?B?' + Buffer.from('Übersicht Erika.pdf').toString('base64') + '?="',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from('%PDF-1.4 kein echtes PDF').toString('base64'),
    '--==outer==',
    'Content-Type: message/rfc822',
    'Content-Disposition: attachment',
    '',
    'From: Jean Dupont <jean.dupont@example.net>',
    'To: Max Mustermann <max.mustermann@example.org>',
    'Subject: Termin am Donnerstag',
    'Date: Thu, 29 Oct 2026 17:30:00 +0100',
    'Content-Type: multipart/mixed; boundary=nested',
    '',
    '--nested',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    'Bonjour Max, der Termin mit Erika passt. Grüße',
    '--nested',
    'Content-Type: text/plain; name="notiz.txt"',
    'Content-Disposition: attachment; filename="notiz.txt"',
    '',
    'Notiz von Erika.',
    '--nested--',
    '--==outer==--',
    'Epilog, wird ignoriert.',
    '',
  ]), 'utf8');
}

test('reads a MIME message: headers, alternative body, attachments, nested message', T, () => {
  const mail = readMail('Unterlagen.eml', emlFixture());
  assert.equal(mail.format, 'eml');
  assert.equal(mail.subject, 'Unterlagen für Grüße aus Linz');
  assert.deepEqual(mail.from, { name: 'Mustermann, Max', address: 'max.mustermann@example.org' });
  assert.deepEqual(mail.to, [
    { name: 'Erika Musterfrau', address: 'erika.musterfrau@example.com' },
    { name: 'Jean Dupont', address: 'jean.dupont@example.net' },
  ]);
  assert.deepEqual(mail.cc, [
    { name: 'Jürgen Beispiel', address: 'juergen.beispiel@example.net' },
    { name: '', address: 'team@example.com' },
  ]);
  assert.deepEqual(mail.bcc, []);
  assert.equal(mail.date, '2026-11-03T09:15:00.000Z');
  assert.equal(mail.body, 'Hallo Erika,\n\ndie Unterlagen für Herrn Dupont sind angehängt. Dies ist ein längerer Satz, der weich umbrochen wird.\n\nGrüße\nMax');
  assert.equal(mail.html, EML_HTML);

  assert.deepEqual(mail.attachments.map((a) => a.name), ['Anhang 1.png', 'Vertragsübersicht 2026.docx', 'Übersicht Erika.pdf', 'Termin am Donnerstag.eml']);
  const [logo, docx, pdf, fwd] = mail.attachments;
  assert.equal(logo.inline, true);
  assert.equal(logo.contentId, 'logo@example.org');
  assert.ok(logo.data.equals(PNG));
  assert.equal(docx.inline, false);
  assert.ok(docx.data.equals(EML_DOCX));
  assert.equal(docx.mime, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(pdf.data.toString(), '%PDF-1.4 kein echtes PDF');
  assert.equal(fwd.mime, 'message/rfc822');
  assert.equal(fwd.inline, false);
  assert.match(fwd.data.toString(), /^From: Jean Dupont/);
  assert.equal(fwd.mail.subject, 'Termin am Donnerstag');
  assert.equal(fwd.mail.date, '2026-10-29T16:30:00.000Z');
  assert.equal(fwd.mail.body, 'Bonjour Max, der Termin mit Erika passt. Grüße');
  assert.deepEqual(fwd.mail.attachments.map((a) => [a.name, a.data.toString()]), [['notiz.txt', 'Notiz von Erika.']]);
});

test('simple messages: LF endings, mbox line, raw UTF-8 headers, HTML only', T, () => {
  const lf = readMail('a.eml', Buffer.from([
    'From max.mustermann@example.org Tue Nov  3 10:15:00 2026',
    'From: Max Mustermann <max.mustermann@example.org>',
    'To: Erika Musterfrau <erika.musterfrau@example.com>',
    'Subject: Grüße aus Bern',
    'Content-Type: text/html; charset=utf-8',
    '',
    '<p>Liebe Erika,</p><p>bis <a href="https://example.com/termin">morgen</a>!</p>',
  ].join('\n'), 'utf8'));
  assert.equal(lf.subject, 'Grüße aus Bern');
  assert.equal(lf.from.address, 'max.mustermann@example.org');
  assert.equal(lf.body, 'Liebe Erika,\n\nbis morgen (https://example.com/termin)!');
  assert.equal(lf.attachments.length, 0);

  const latin = readMail('b.eml', Buffer.from('Subject: Gr\xfc\xdfe\r\nContent-Type: text/plain\r\n\r\nSch\xf6n\r\n', 'latin1'));
  assert.equal(latin.subject, 'Grüße');
  assert.equal(latin.body, 'Schön');
  assert.equal(latin.date, '');
  assert.deepEqual(latin.from, { name: '', address: '' });
});

test('a body in several parts is read whole and in order; two versions of one text count once', T, () => {
  const part = (type, text) => ['Content-Type: ' + type + '; charset=utf-8', '', text];
  const multi = (sub, b, parts) => [`Content-Type: multipart/${sub}; boundary="${b}"`, '', ...parts.flatMap((x) => ['--' + b, ...x]), `--${b}--`, ''];
  const read = (lines) => readMail('x.eml', Buffer.from(['From: Max Mustermann <max@example.com>', 'MIME-Version: 1.0', ...lines].join('\r\n')));
  const html = part('text/html', '<p>Termin am Montag in <b>Graz</b>.</p>');
  const footer = part('text/plain', 'Verteiler abmelden');
  const pdf = ['Content-Type: application/pdf; name="a.pdf"', 'Content-Disposition: attachment; filename="a.pdf"', '', 'x'];

  // A mailing list adds a plain footer to an HTML mail.
  assert.equal(read(multi('mixed', 'm', [html, footer])).body, 'Termin am Montag in Graz.\n\nVerteiler abmelden');
  // Apple Mail: text, attachment, text in HTML.
  const apple = read(multi('mixed', 'm', [part('text/plain', 'Anbei die Liste.'), pdf, part('text/html', '<p>Bitte bis Freitag.</p>')]));
  assert.equal(apple.body, 'Anbei die Liste.\n\nBitte bis Freitag.');
  assert.deepEqual(apple.attachments.map((a) => a.name), ['a.pdf']);
  // The same text as plain and as HTML side by side: once.
  assert.equal(read(multi('mixed', 'm', [part('text/plain', 'Termin am Montag in Graz.'), html])).body, 'Termin am Montag in Graz.');

  // Alternatives: one of them, whole; an empty plain version does not count.
  const both = (plain) => multi('alternative', 'a', [part('text/plain', plain), multi('related', 'r', [html, ['Content-Type: image/png', 'Content-ID: <logo>', '', 'x']])]);
  assert.equal(read(multi('mixed', 'm', [both('Termin am Montag, reiner Text.'), footer])).body, 'Termin am Montag, reiner Text.\n\nVerteiler abmelden');
  const empty = read(multi('mixed', 'm', [both(' '), footer]));
  assert.equal(empty.body, 'Termin am Montag in Graz.\n\nVerteiler abmelden');
  assert.match(empty.html, /<b>Graz<\/b>/);
});

test('encoded words, parameters and address lists', () => {
  assert.equal(decodeWords('=?utf-8?B?' + Buffer.from('Grüße aus Zürich').toString('base64') + '?='), 'Grüße aus Zürich');
  assert.equal(decodeWords('=?ISO-8859-15?Q?Preis_=A4_5?= =?windows-1252?Q?=80?= ok'), 'Preis € 5€ ok');
  assert.equal(decodeWords('a =?utf-8*de?Q?x?= b'), 'a x b');
  assert.equal(decodeWords('=?x-unbekannt?Q?Gr=C3=BC=C3=9Fe?='), 'Grüße');
  // A UTF-8 character split over two encoded words.
  assert.equal(decodeWords('=?utf-8?Q?Gr=C3?= =?utf-8?Q?=BC=C3=9Fe?='), 'Grüße');

  const p = parseStructured("attachment; filename*0*=iso-8859-1'de'Gr%FC%DFe; filename*1=\".txt\"; size=12");
  assert.equal(p.value, 'attachment');
  assert.equal(p.params.filename, 'Grüße.txt');
  assert.equal(p.params.size, '12');
  assert.equal(parseStructured('text/plain; charset="UTF-8"; format=flowed').params.charset, 'UTF-8');

  assert.deepEqual(parseAddressList('Undisclosed recipients:;'), []);
  assert.deepEqual(parseAddressList('"Musterfrau, Erika \\"Riki\\"" <erika@example.com>, <max@example.org>, Jean <jean@example.net> (Büro)'), [
    { name: 'Musterfrau, Erika "Riki"', address: 'erika@example.com' },
    { name: '', address: 'max@example.org' },
    { name: 'Jean', address: 'jean@example.net' },
  ]);
});

test('hostile MIME: deep nesting, many parts, unterminated multipart', T, () => {
  let inner = Buffer.from('Subject: innen\r\n\r\nText');
  for (let k = 0; k < 7; k++) {
    inner = Buffer.concat([Buffer.from(`Subject: Ebene ${k}\r\nContent-Type: message/rfc822\r\n\r\n`), inner]);
  }
  throwsCode(() => readMail('deep.eml', inner), 'MAIL_TOO_DEEP');

  let multi = 'Text';
  for (let k = 0; k < 60; k++) multi = `Content-Type: multipart/mixed; boundary=b${k}\r\n\r\n--b${k}\r\n${multi}\r\n--b${k}--`;
  throwsCode(() => readMail('nest.eml', Buffer.from('Subject: x\r\n' + multi)), 'MAIL_TOO_DEEP');

  const many = ['Subject: viele', 'Content-Type: multipart/mixed; boundary=m', ''];
  for (let k = 0; k < 5; k++) many.push('--m', `Content-Disposition: attachment; filename="a${k}.txt"`, '', 'x');
  throwsCode(() => readMail('many.eml', Buffer.from(CRLF(many)), { maxAttachments: 4 }), 'MAIL_TOO_MANY');
  throwsCode(() => readMail('big.eml', emlFixture(), { maxTotal: 1000 }), 'MAIL_TOO_LARGE');

  const open = readMail('open.eml', Buffer.from(CRLF(['Subject: offen', 'Content-Type: multipart/mixed; boundary=z', '', '--z', '', 'kein Ende'])));
  assert.equal(open.body, 'kein Ende');
  const noBoundary = readMail('nb.eml', Buffer.from(CRLF(['Subject: x', 'Content-Type: multipart/mixed', '', 'roher Text'])));
  assert.equal(noBoundary.body, 'roher Text');
});

test('random damage to a MIME message never hangs', { timeout: 60000 }, () => {
  const eml = emlFixture();
  const rnd = prng(77);
  for (let round = 0; round < 200; round++) {
    const copy = Buffer.from(eml);
    for (let k = 0; k < 1 + (rnd() % 10); k++) copy[rnd() % copy.length] = rnd() & 0xff;
    try {
      readMail('fuzz.eml', copy);
    } catch (err) {
      assert.match(String(err.code), /^MAIL_/, err.stack);
    }
  }
});

// ------------------------------------------------------------ text output

test('htmlToText: blocks, lists, links, tables, entities, hidden parts', () => {
  const html = '<!DOCTYPE html><html><head><title>Titel</title><style>p{}</style></head><body>'
    + '<script>alert("x")</script><!-- Kommentar --><![if !supportLists]><p class=MsoNormal>Hallo&nbsp;<b>Erika</b>,</p>'
    + '<p class=MsoNormal>zweite Zeile</p><div>Block</div><ul><li>eins</li><li>zwei<ul><li>drei</li></ul></li></ul>'
    + '<p>Siehe <a href="https://www.example.org/x?a=1&amp;b=2">hier</a>, <a href="mailto:max@example.org">max@example.org</a>'
    + ' und <a href="https://example.com/">example.com</a>.</p><table><tr><th>Name</th><th>Ort</th></tr>'
    + '<tr><td>Max</td><td>Wien</td></tr></table><pre>  eingerückt\n  bleibt</pre>Zeile 1<br>Zeile 2<br><br>Absatz'
    + '<p>&auml;&#228;&#x20AC;&#150;&copy;&unknown;</p></body></html>';
  assert.equal(htmlToText(html), [
    'Hallo Erika,', 'zweite Zeile', 'Block', '', '- eins', '- zwei', '  - drei', '',
    'Siehe hier (https://www.example.org/x?a=1&b=2), max@example.org und example.com.', '',
    'Name\tOrt', 'Max\tWien', '', '  eingerückt', '  bleibt', '', 'Zeile 1', 'Zeile 2', '', 'Absatz', '', 'ää€–©&unknown;',
  ].join('\n'));
  assert.equal(htmlToText(''), '');
  assert.equal(htmlToText('a < b und <unclosed'), 'a < b und');
  assert.equal(htmlToText('<p>Text<script>nie geschlossen'), 'Text');
});

test('pathological HTML, RTF and headers stay fast', { timeout: 20000 }, () => {
  const started = Date.now();
  for (const piece of ['<head>', '<a href="x">', '<ul><li>', '<script>', '<!--', '<a href="', '<p class="x', '&#x', '<']) {
    htmlToText(piece.repeat(40000) + 'Ende');
  }
  rtfToText(Buffer.from('{'.repeat(50000) + '\\u252?'.repeat(20000) + '}'.repeat(50000), 'latin1'));
  rtfToHtml(Buffer.from('{\\*\\htmltag1 '.repeat(30000), 'latin1'));
  decodeWords('=?utf-8?Q?'.repeat(50000));
  parseAddressList('"a'.repeat(50000) + '<' + '(b'.repeat(50000));
  readMail('h.eml', Buffer.from('Subject: x\r\n' + 'X-A: b\r\n'.repeat(20000) + '\r\n' + '--b\r\n'.repeat(20000)));
  assert.ok(Date.now() - started < 15000, `took ${Date.now() - started} ms`);
});

test('mailToText quotes names with special characters', () => {
  const from = (name) => mailToText({ from: { name, address: 'erika@example.org' }, text: '' }).split('\n')[0];
  assert.equal(from('Erika Musterfrau'), 'Von: Erika Musterfrau <erika@example.org>');
  assert.equal(from('Musterfrau, Erika'), 'Von: "Musterfrau, Erika" <erika@example.org>');
  assert.equal(from('Erika "Rika" Musterfrau'), 'Von: "Erika \\"Rika\\" Musterfrau" <erika@example.org>');
  assert.equal(from('Team\\Erika'), 'Von: "Team\\\\Erika" <erika@example.org>');
});

test('mailToText renders headers, body and attachments', T, () => {
  const mail = readMail('Unterlagen.eml', emlFixture());
  const text = mailToText(mail);
  assert.equal(text.split('\n\n')[0], [
    'Betreff: Unterlagen für Grüße aus Linz',
    'Von: "Mustermann, Max" <max.mustermann@example.org>',
    'An: Erika Musterfrau <erika.musterfrau@example.com>, Jean Dupont <jean.dupont@example.net>',
    'Cc: Jürgen Beispiel <juergen.beispiel@example.net>, team@example.com',
    'Datum: 2026-11-03 09:15 UTC',
  ].join('\n'));
  assert.ok(text.includes('\n\nHallo Erika,\n\ndie Unterlagen für Herrn Dupont'));
  assert.ok(text.endsWith('\n\nAnhänge: Vertragsübersicht 2026.docx, Übersicht Erika.pdf, Termin am Donnerstag.eml\n'));

  const en = mailToText(readMail('m.msg', mainFile().buf), {
    subject: 'Subject', from: 'From', to: 'To', cc: 'Cc', date: 'Date', attachments: 'Attachments',
  });
  assert.match(en, /^Subject: Unterlagen für Grüße – Projekt Linz\nFrom: Max Mustermann <max\.mustermann@example\.org>\n/);
  assert.match(en, /\nBcc: archiv@example\.com\n/);
  assert.match(en, /\nAttachments: Vertrag Erika Musterfrau\.docx, Termin am Donnerstag\.msg\n$/);
  assert.equal(mailToText({ body: 'nur Text', attachments: [] }), 'nur Text\n');
});

test('the test CFB writer itself round-trips plain storages', () => {
  const { buf } = writeCfb({ children: [{ name: 'A', data: Buffer.from('x') }, { name: 'Ordner', children: [] }] });
  assert.equal(buf.length % 512, 0);
  assert.equal(buf.readUInt32LE(0), 0xe011cfd0);
});
