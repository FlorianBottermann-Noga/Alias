'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readCapped } = require('../src/main/net');

test('readCapped returns a short body whole', async () => {
  const buf = await readCapped(new Response('Hallo Welt'), 100);
  assert.equal(buf.toString('utf8'), 'Hallo Welt');
});

test('readCapped returns an empty body as an empty buffer', async () => {
  const buf = await readCapped(new Response(''), 100);
  assert.equal(buf.length, 0);
});

test('readCapped refuses a body whose stated length is too long, without reading it', async () => {
  let pulled = 0;
  const stream = new ReadableStream({ pull(c) { pulled += 1; c.enqueue(new Uint8Array(10)); } }, { highWaterMark: 0 });
  const res = new Response(stream, { headers: { 'content-length': '5000' } });
  assert.equal(await readCapped(res, 100), null);
  assert.equal(pulled, 0);
});

test('readCapped stops reading a body that never ends', async () => {
  let pulled = 0;
  const stream = new ReadableStream({ pull(c) { pulled += 1; c.enqueue(new Uint8Array(64)); } }, { highWaterMark: 0 });
  assert.equal(await readCapped(new Response(stream), 1000), null);
  assert.ok(pulled <= 20, `read ${pulled} chunks`);
});

test('readCapped accepts a body of exactly the limit and joins its chunks', async () => {
  const chunks = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])];
  const stream = new ReadableStream({ pull(c) { const next = chunks.shift(); if (next) c.enqueue(next); else c.close(); } });
  const buf = await readCapped(new Response(stream), 5);
  assert.deepEqual([...buf], [1, 2, 3, 4, 5]);
});
