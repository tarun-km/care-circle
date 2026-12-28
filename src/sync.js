// Sync through a small relay (server.mjs). Read, merge, write back only if something changed; if another phone wrote
// in between, the relay answers 409 and we start again. Photos and voices travel separately, once each.
import { list, merge, sameState, sanitize } from './core.js';
import { decrypt, encrypt } from './crypto.js';

export const isMedia = (s) => typeof s === 'string' && /^data:(image\/(jpeg|png|webp|svg\+xml)|audio\/[\w.+-]+)[;,]/.test(s);

// circle: {room, key}. etag, synced: version and state after the last sync. getState: called again after each wait, so no local change is lost.
export async function syncState({ circle, etag, synced = null, getState, fetchFn = fetch, base = '' }) {
  const url = `${base}/api/c/${circle.room}`;
  const label = `state:${circle.room}`;
  let known = synced ? etag : null;
  let fresh = false; // true when the relay had nothing, so photos must be sent again
  for (let tries = 0; tries < 5; tries += 1) {
    const res = await fetchFn(url, { headers: known ? { 'If-None-Match': known } : {}, cache: 'no-store' });
    let remote = null;
    if (res.status === 200) {
      remote = sanitize(await decrypt(await res.text(), circle.key, label)); // throws on a wrong key: nothing is overwritten
      known = res.headers.get('etag');
    } else if (res.status === 404) { known = null; fresh = true; }
    else if (res.status !== 304) throw new Error(`relay-${res.status}`);

    const local = getState();
    const merged = remote ? merge(local, remote) : local;
    if (res.status === 304 && sameState(local, synced)) return { merged, etag: known, fresh };
    if (remote && sameState(merged, remote)) return { merged, etag: known, fresh };

    const body = await encrypt(merged, circle.key, label);
    const sent = await fetchFn(url, { method: 'PUT', body, headers: known ? { 'If-Match': known } : { 'If-None-Match': '*' } });
    if (sent.ok) return { merged, etag: sent.headers.get('etag'), fresh };
    if (sent.status !== 409) throw new Error(`relay-${sent.status}`);
    known = null; // someone else wrote first: fetch theirs and merge again
  }
  throw new Error('relay-busy');
}

export async function syncMedia({ circle, state, media, uploaded, fetchFn = fetch, base = '' }) {
  const ids = [...new Set(list(state, 'card').flatMap((c) => [c.photo, c.voice]).filter(Boolean))];
  const got = {};
  const sent = [];
  for (const id of ids) {
    const url = `${base}/api/c/${circle.room}/m/${id}`;
    const label = `media:${circle.room}:${id}`;
    if (media[id] && !uploaded.includes(id)) {
      const res = await fetchFn(url, { method: 'PUT', body: await encrypt(media[id], circle.key, label) });
      if (res.ok) sent.push(id);
    } else if (!media[id]) {
      const res = await fetchFn(url);
      if (!res.ok) continue; // the other phone has not uploaded it yet
      const data = await decrypt(await res.text(), circle.key, label);
      if (isMedia(data)) { got[id] = data; sent.push(id); }
    }
  }
  return { got, sent };
}
