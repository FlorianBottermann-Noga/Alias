'use strict';

// What main fetches by itself (a site icon, a picture for the reading view)
// comes from an address a page picked. Such a body is read only up to a
// limit: a server that never stops sending must not fill the memory of the
// main process. Electron-free, see test/net.test.js.

/**
 * The body of a fetch Response as a Buffer, or null once it is longer than
 * `max` bytes. The rest of a body that is too long is not read.
 * @param {Response} res
 * @param {number} max
 */
async function readCapped(res, max) {
  const cancel = async (stream) => { try { await stream.cancel(); } catch (_) { /* already closed */ } };
  const declared = Number(res.headers.get('content-length'));
  if (declared > max) {
    if (res.body) await cancel(res.body);
    return null;
  }
  if (!res.body || typeof res.body.getReader !== 'function') {
    const all = Buffer.from(await res.arrayBuffer());
    return all.length > max ? null : all;
  }
  const reader = res.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await cancel(reader);
      return null;
    }
    parts.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
  }
  return Buffer.concat(parts, size);
}

module.exports = { readCapped };
