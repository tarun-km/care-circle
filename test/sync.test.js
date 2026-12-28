import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.mjs';
import { createState, doubleDoses, get, merge, put, record } from '../src/core.js';
import { decrypt, encrypt, joinLink, newCircle, parseJoin } from '../src/crypto.js';
import { syncMedia, syncState } from '../src/sync.js';

let dir; let server; let base;
before(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'care-'));
  server = createApp({ dataDir: dir, maxCircles: 6 });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.closeAllConnections(); server.close(); await rm(dir, { recursive: true, force: true }); });

// A phone: its own copy of the board and its own sync position.
function phone(circle, state) {
  const p = { state, etag: null, synced: null };
  p.sync = async (fetchFn = fetch) => {
    const r = await syncState({ circle, etag: p.etag, synced: p.synced, getState: () => p.state, fetchFn, base });
    p.state = merge(p.state, r.merged); p.etag = r.etag; p.synced = r.merged;
    return r;
  };
  return p;
}
const now = Date.now();
const board = () => {
  let s = put(createState(), { id: 'asha', type: 'member', name: 'Asha', order: 0 }, now, 'a');
  s = put(s, { id: 'ravi', type: 'member', name: 'Ravi', order: 1 }, now, 'a');
  return put(s, { id: 'med', type: 'item', kind: 'medicine', name: 'SecretMedicine', dose: '', note: '', times: [], gap: 240, created: 0 }, now, 'a');
};

test('join links carry the circle and survive a round trip', () => {
  const c = newCircle();
  assert.deepEqual(parseJoin(joinLink('https://x.org', c)), c);
  assert.equal(parseJoin('https://x.org/#join=abc.def'), null);
});

test('encryption: wrong key or moved text is refused', async () => {
  const { key } = newCircle();
  const sealed = await encrypt({ a: 'क' }, key, 'one');
  assert.deepEqual(await decrypt(sealed, key, 'one'), { a: 'क' });
  await assert.rejects(decrypt(sealed, newCircle().key, 'one'));
  await assert.rejects(decrypt(sealed, key, 'two'));
});

test('two phones that were offline meet: nothing is lost, the double dose shows on both', async () => {
  const circle = newCircle();
  const a = phone(circle, board());
  await a.sync();
  const b = phone(circle, createState());
  await b.sync();
  assert.equal(get(b.state, 'med').name, 'SecretMedicine');
  a.state = record(a.state, { item: 'med', by: 'asha' }, now, 'a').state;
  b.state = record(b.state, { item: 'med', by: 'ravi' }, now + 1000, 'b').state;
  await Promise.all([a.sync(), b.sync()]); // one of them gets a 409 or an old version and must recover
  await a.sync(); await b.sync();
  assert.equal(doubleDoses(a.state, 0).length, 1);
  assert.equal(doubleDoses(b.state, 0).length, 1);
  const stored = await readFile(path.join(dir, circle.room, 'state'), 'utf8');
  assert.ok(!stored.includes('SecretMedicine'));
});

test('an idle phone sends nothing and downloads nothing', async () => {
  const a = phone(newCircle(), board());
  await a.sync();
  const calls = [];
  await a.sync(async (...args) => { const r = await fetch(...args); calls.push([args[1].method || 'GET', r.status]); return r; });
  assert.deepEqual(calls, [['GET', 304]]);
});

test('a phone with the wrong key cannot overwrite the board', async () => {
  const circle = newCircle();
  await phone(circle, board()).sync();
  const file = path.join(dir, circle.room, 'state');
  const old = await readFile(file, 'utf8');
  await assert.rejects(phone({ ...circle, key: newCircle().key }, board()).sync());
  assert.equal(await readFile(file, 'utf8'), old);
});

test('photos travel once and only real media is accepted', async () => {
  const circle = newCircle();
  const state = put(board(), { id: 'c', type: 'card', name: 'A', photo: 'm-aabbccdd', voice: 'm-aabbccee' }, now, 'a');
  await phone(circle, state).sync();
  const photo = 'data:image/jpeg;base64,AAAA';
  const up = await syncMedia({ circle, state, media: { 'm-aabbccdd': photo, 'm-aabbccee': 'data:text/html,x' }, uploaded: [], base });
  assert.equal(up.sent.length, 2);
  const down = await syncMedia({ circle, state, media: {}, uploaded: [], base });
  assert.deepEqual(down.got, { 'm-aabbccdd': photo });
});

test('relay: serves only the app, limits size and number of circles', async () => {
  const status = async (url, opt) => (await fetch(base + url, opt)).status;
  assert.equal(await status('/'), 200);
  for (const url of ['/server.mjs', '/package.json', '/..%2fpackage.json', '/src/../server.mjs', '/data/x', '/.git/config']) assert.equal(await status(url), 404, url);
  const room = `/api/c/${newCircle().room}`;
  assert.equal(await status(room, { method: 'PUT', body: '<script>' }), 400);
  assert.equal(await status(room, { method: 'DELETE' }), 405);
  assert.equal(await status(`${room}/m/m-aabbccdd`, { method: 'PUT', body: 'a.b' }), 404);
  const big = await status(room, { method: 'PUT', body: `a.${'b'.repeat(3 * 1024 * 1024)}` }).catch(() => 413);
  assert.equal(big, 413);
  const all = [];
  for (let i = 0; i < 8; i += 1) all.push(await status(`/api/c/${newCircle().room}`, { method: 'PUT', body: 'a.b' }));
  assert.equal(all.at(-1), 507);
});
