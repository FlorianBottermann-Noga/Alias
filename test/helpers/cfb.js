'use strict';

// Test-only writers for Compound File Binary files (MS-CFB), Outlook
// messages on top of them (MS-OXMSG) and compressed RTF (MS-OXRTFCP), so the
// mail tests build their .msg fixtures in code. Not used by the app.

const FREESECT = 0xffffffff;
const ENDOFCHAIN = 0xfffffffe;
const FATSECT = 0xfffffffd;
const NOSTREAM = 0xffffffff;
const CUTOFF = 4096;

// CFB order of names in one storage: shorter first, then by upper case.
function compareNames(a, b) {
  if (a.length !== b.length) return a.length - b.length;
  const x = a.toUpperCase();
  const y = b.toUpperCase();
  return x < y ? -1 : x > y ? 1 : 0;
}

/**
 * Writes a compound file.
 * @param {{ children: Array<{ name: string, data?: Buffer, children?: Array }> }} root
 * @param {{ version?: 3|4, fragment?: boolean }} [opts] fragment: big streams get
 *   their sectors in reverse order, so readers must follow the FAT
 * @returns {{ buf: Buffer, layout: { ss: number, fatSectors: number[],
 *   entries: Map<string, { id, dirOffset, start, size, mini, chain }> } }}
 */
function writeCfb(root, opts = {}) {
  const version = opts.version || 3;
  const ss = version === 4 ? 4096 : 512;
  const per = ss / 4;

  const entries = [];
  const add = (node, path, isRoot) => {
    const e = {
      name: isRoot ? 'Root Entry' : node.name,
      path,
      type: isRoot ? 5 : node.children ? 1 : 2,
      data: node.children ? null : Buffer.from(node.data || Buffer.alloc(0)),
      left: NOSTREAM,
      right: NOSTREAM,
      child: NOSTREAM,
      start: ENDOFCHAIN,
      size: 0,
    };
    const self = entries.push(e) - 1;
    if (node.children) {
      const ids = node.children.map((c) => add(c, path ? path + '/' + c.name : c.name, false));
      ids.sort((a, b) => compareNames(entries[a].name, entries[b].name));
      const bst = (lo, hi) => {
        if (lo > hi) return NOSTREAM;
        const mid = (lo + hi) >> 1;
        const id = ids[mid];
        entries[id].left = bst(lo, mid - 1);
        entries[id].right = bst(mid + 1, hi);
        return id;
      };
      e.child = bst(0, ids.length - 1);
    }
    return self;
  };
  add(root, '', true);

  // Mini stream: streams below the cutoff, 64-byte mini sectors.
  const miniParts = [];
  const miniFat = [];
  for (const e of entries) {
    if (e.type !== 2 || e.data.length === 0 || e.data.length >= CUTOFF) continue;
    const n = Math.ceil(e.data.length / 64);
    e.start = miniFat.length;
    e.mini = true;
    e.chain = [];
    for (let k = 0; k < n; k++) {
      e.chain.push(miniFat.length);
      miniFat.push(k === n - 1 ? ENDOFCHAIN : miniFat.length + 1);
    }
    const padded = Buffer.alloc(n * 64);
    e.data.copy(padded);
    miniParts.push(padded);
    e.size = e.data.length;
  }
  const miniStream = Buffer.concat(miniParts);

  // Sector budget.
  const dirSectors = Math.ceil((entries.length * 128) / ss);
  const miniFatSectors = Math.ceil((miniFat.length * 4) / ss);
  const miniStreamSectors = Math.ceil(miniStream.length / ss);
  const big = entries.filter((e) => e.type === 2 && e.data.length >= CUTOFF);
  const bigSectors = big.reduce((n, e) => n + Math.ceil(e.data.length / ss), 0);
  const dataSectors = dirSectors + miniFatSectors + miniStreamSectors + bigSectors;
  let nFat = 1;
  while (nFat * per < dataSectors + nFat) nFat++;
  if (nFat > 109) throw new Error('test CFB writer: too large for header DIFAT');
  const total = nFat + dataSectors;

  const fat = new Array(nFat * per).fill(FREESECT);
  const fatSectors = [];
  for (let k = 0; k < nFat; k++) {
    fat[k] = FATSECT;
    fatSectors.push(k);
  }
  let next = nFat;
  const alloc = (n, reverse) => {
    const ids = [];
    for (let k = 0; k < n; k++) ids.push(next++);
    if (reverse) ids.reverse();
    ids.forEach((id, k) => { fat[id] = k === ids.length - 1 ? ENDOFCHAIN : ids[k + 1]; });
    return ids;
  };
  const dirChain = alloc(dirSectors);
  const miniFatChain = alloc(miniFatSectors);
  const miniStreamChain = alloc(miniStreamSectors);
  entries[0].start = miniStreamChain.length ? miniStreamChain[0] : ENDOFCHAIN;
  entries[0].size = miniStream.length;
  for (const e of big) {
    e.chain = alloc(Math.ceil(e.data.length / ss), !!opts.fragment);
    e.start = e.chain[0];
    e.size = e.data.length;
    e.mini = false;
  }

  const buf = Buffer.alloc(ss + total * ss);
  const sectorOffset = (id) => (id + 1) * ss;
  const writeChain = (chain, data) => chain.forEach((id, k) => data.copy(buf, sectorOffset(id), k * ss, Math.min(data.length, (k + 1) * ss)));

  // Header.
  Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(buf, 0);
  buf.writeUInt16LE(0x3e, 0x18);
  buf.writeUInt16LE(version, 0x1a);
  buf.writeUInt16LE(0xfffe, 0x1c);
  buf.writeUInt16LE(version === 4 ? 12 : 9, 0x1e);
  buf.writeUInt16LE(6, 0x20);
  buf.writeUInt32LE(version === 4 ? dirSectors : 0, 0x28);
  buf.writeUInt32LE(nFat, 0x2c);
  buf.writeUInt32LE(dirChain[0], 0x30);
  buf.writeUInt32LE(CUTOFF, 0x38);
  buf.writeUInt32LE(miniFatChain.length ? miniFatChain[0] : ENDOFCHAIN, 0x3c);
  buf.writeUInt32LE(miniFatChain.length, 0x40);
  buf.writeUInt32LE(ENDOFCHAIN, 0x44);
  buf.writeUInt32LE(0, 0x48);
  for (let k = 0; k < 109; k++) buf.writeUInt32LE(k < nFat ? fatSectors[k] : FREESECT, 0x4c + 4 * k);

  // FAT, MiniFAT, mini stream, big streams.
  const fatBuf = Buffer.alloc(nFat * ss);
  fat.forEach((v, k) => fatBuf.writeUInt32LE(v >>> 0, 4 * k));
  writeChain(fatSectors, fatBuf);
  const miniFatBuf = Buffer.alloc(miniFatSectors * ss, 0xff);
  miniFat.forEach((v, k) => miniFatBuf.writeUInt32LE(v >>> 0, 4 * k));
  writeChain(miniFatChain, miniFatBuf);
  writeChain(miniStreamChain, miniStream);
  for (const e of big) writeChain(e.chain, e.data);

  // Directory.
  const dirBuf = Buffer.alloc(dirSectors * ss);
  const layoutEntries = new Map();
  for (let id = 0; id < dirSectors * (ss / 128); id++) {
    const p = id * 128;
    const e = entries[id];
    if (!e) {
      dirBuf.writeUInt32LE(NOSTREAM, p + 0x44);
      dirBuf.writeUInt32LE(NOSTREAM, p + 0x48);
      dirBuf.writeUInt32LE(NOSTREAM, p + 0x4c);
      continue;
    }
    const name = Buffer.from(e.name + '\0', 'utf16le');
    if (name.length > 64) throw new Error('test CFB writer: name too long: ' + e.name);
    name.copy(dirBuf, p);
    dirBuf.writeUInt16LE(name.length, p + 0x40);
    dirBuf[p + 0x42] = e.type;
    dirBuf[p + 0x43] = 1; // black
    dirBuf.writeUInt32LE(e.left >>> 0, p + 0x44);
    dirBuf.writeUInt32LE(e.right >>> 0, p + 0x48);
    dirBuf.writeUInt32LE(e.child >>> 0, p + 0x4c);
    dirBuf.writeUInt32LE(e.type === 1 ? 0 : e.start >>> 0, p + 0x74);
    dirBuf.writeUInt32LE(e.type === 1 ? 0 : e.size, p + 0x78);
    const sector = dirChain[Math.floor(p / ss)];
    layoutEntries.set(e.path, {
      id, dirOffset: sectorOffset(sector) + (p % ss), start: e.start, size: e.size, mini: !!e.mini, chain: e.chain || [],
    });
  }
  writeChain(dirChain, dirBuf);

  return { buf, layout: { ss, fatSectors, entries: layoutEntries } };
}

/** Byte offset of FAT entry `id` in a file written by writeCfb. */
function fatOffset(layout, id) {
  const per = layout.ss / 4;
  return (layout.fatSectors[Math.floor(id / per)] + 1) * layout.ss + (id % per) * 4;
}

// ------------------------------------------------------------ MS-OXMSG

const PT = { SHORT: 0x0002, LONG: 0x0003, BOOLEAN: 0x000b, SYSTIME: 0x0040, STRING8: 0x001e, UNICODE: 0x001f, BINARY: 0x0102, OBJECT: 0x000d };
const hex = (n, w) => n.toString(16).toUpperCase().padStart(w, '0');

function propertyStorage(props, headerSize, extra = []) {
  const children = [...extra];
  const stream = Buffer.alloc(headerSize + props.length * 16);
  props.forEach(([id, type, value], k) => {
    const p = headerSize + k * 16;
    stream.writeUInt32LE(((id << 16) | type) >>> 0, p);
    stream.writeUInt32LE(6, p + 4);
    const name = '__substg1.0_' + hex(id, 4) + hex(type, 4);
    switch (type) {
      case PT.UNICODE: {
        const data = Buffer.from(value, 'utf16le');
        children.push({ name, data });
        stream.writeUInt32LE(data.length + 2, p + 8);
        break;
      }
      case PT.STRING8: {
        const data = Buffer.isBuffer(value) ? value : Buffer.from(value, 'latin1');
        children.push({ name, data });
        stream.writeUInt32LE(data.length + 1, p + 8);
        break;
      }
      case PT.BINARY:
        children.push({ name, data: value });
        stream.writeUInt32LE(value.length, p + 8);
        break;
      case PT.OBJECT:
        stream.writeUInt32LE(0xffffffff, p + 8);
        break;
      case PT.SHORT:
        stream.writeInt16LE(value, p + 8);
        break;
      case PT.LONG:
        stream.writeInt32LE(value, p + 8);
        break;
      case PT.BOOLEAN:
        stream.writeUInt16LE(value ? 1 : 0, p + 8);
        break;
      case PT.SYSTIME: {
        const ticks = (BigInt(value.getTime()) + 11644473600000n) * 10000n;
        stream.writeBigUInt64LE(ticks, p + 8);
        break;
      }
      default:
        throw new Error('test MSG writer: unknown type ' + type);
    }
  });
  children.push({ name: '__properties_version1.0', data: stream });
  return { stream, children };
}

/**
 * Storage children of a message.
 * @param {{ props?: Array<[id, type, value]>, recipients?: Array<Array<[id, type, value]>>,
 *   attachments?: Array<{ props: Array<[id, type, value]>, embedded?: object }> }} spec
 * @param {boolean} top 32-byte header (top level) or 24 (embedded)
 */
function messageChildren(spec, top) {
  const recipients = spec.recipients || [];
  const attachments = spec.attachments || [];
  const extra = [];
  recipients.forEach((props, k) => {
    extra.push({ name: '__recip_version1.0_#' + hex(k, 8), children: propertyStorage(props, 8).children });
  });
  attachments.forEach((a, k) => {
    const props = [...a.props];
    const more = [];
    if (a.embedded) {
      props.push([0x3705, PT.LONG, 5], [0x3701, PT.OBJECT, null]);
      more.push({ name: '__substg1.0_3701000D', children: messageChildren(a.embedded, false) });
    }
    extra.push({ name: '__attach_version1.0_#' + hex(k, 8), children: propertyStorage(props, 8, more).children });
  });
  if (top) extra.push({ name: '__nameid_version1.0', children: [{ name: '__substg1.0_00020102', data: Buffer.alloc(0) }] });
  const { stream, children } = propertyStorage(spec.props || [], top ? 32 : 24, extra);
  stream.writeUInt32LE(recipients.length, 8);
  stream.writeUInt32LE(attachments.length, 12);
  stream.writeUInt32LE(recipients.length, 16);
  stream.writeUInt32LE(attachments.length, 20);
  return children;
}

/** A whole .msg file; see messageChildren for spec. */
function buildMsg(spec, opts = {}) {
  return writeCfb({ children: messageChildren(spec, true) }, opts);
}

// ------------------------------------------------------------ MS-OXRTFCP

const RTF_PREFIX = Buffer.from(
  '{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman \\fswiss \\fmodern \\fscript '
  + '\\fdecor MS Sans SerifSymbolArialTimes New RomanCourier{\\colortbl\\red0\\green0\\blue0\r\n\\par '
  + '\\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx', 'latin1');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function rtfCrc(buf) {
  let c = 0;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return c >>> 0;
}

function rtfHeader(body, rawSize, type, crc) {
  const h = Buffer.alloc(16);
  h.writeUInt32LE(body.length + 12, 0);
  h.writeUInt32LE(rawSize, 4);
  h.writeUInt32LE(type, 8);
  h.writeUInt32LE(crc, 12);
  return Buffer.concat([h, body]);
}

/** The uncompressed form ("MELA") of PR_RTF_COMPRESSED. */
function storeRtf(rtf) {
  const data = Buffer.from(rtf, 'latin1');
  return rtfHeader(data, data.length, 0x414c454d, 0);
}

/** A tiny greedy LZFu compressor (brute-force search over the dictionary). */
function compressRtf(rtf) {
  const input = Buffer.from(rtf, 'latin1');
  const dict = Buffer.alloc(4096);
  RTF_PREFIX.copy(dict);
  let wp = RTF_PREFIX.length;
  let filled = RTF_PREFIX.length;
  const put = (b) => {
    dict[wp] = b;
    wp = (wp + 1) & 0xfff;
    filled = Math.min(4096, filled + 1);
  };
  const out = [];
  let i = 0;
  let done = false;
  while (!done) {
    let ctrl = 0;
    const tokens = [];
    for (let bit = 0; bit < 8; bit++) {
      if (i >= input.length) {
        ctrl |= 1 << bit;
        tokens.push((wp << 4) >> 8, (wp << 4) & 0xff); // end marker
        done = true;
        break;
      }
      let bestLen = 0;
      let bestOff = 0;
      const maxLen = Math.min(17, input.length - i);
      for (let off = 0; off < filled; off++) {
        let len = 0;
        while (len < maxLen) {
          const pos = (off + len) & 0xfff;
          if (pos === wp || pos >= filled || dict[pos] !== input[i + len]) break;
          len++;
        }
        if (len > bestLen) {
          bestLen = len;
          bestOff = off;
        }
      }
      if (bestLen >= 2) {
        ctrl |= 1 << bit;
        const ref = (bestOff << 4) | (bestLen - 2);
        tokens.push(ref >> 8, ref & 0xff);
        for (let k = 0; k < bestLen; k++) put(input[i + k]);
        i += bestLen;
      } else {
        tokens.push(input[i]);
        put(input[i]);
        i++;
      }
    }
    out.push(ctrl, ...tokens);
  }
  const body = Buffer.from(out);
  return rtfHeader(body, input.length, 0x75465a4c, rtfCrc(body));
}

module.exports = { writeCfb, fatOffset, buildMsg, messageChildren, PT, storeRtf, compressRtf, ENDOFCHAIN, NOSTREAM };
