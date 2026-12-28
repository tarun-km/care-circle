// The server only ever sees what encrypt() returns. The key lives on the family's phones and in the join link.
const b64 = {
  to: (bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  },
  from: (s) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)),
};
export const available = () => !!globalThis.crypto?.subtle; // browsers allow this on https and localhost only

export function newCircle() {
  const hex = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { room: hex, key: b64.to(crypto.getRandomValues(new Uint8Array(32))) };
}
export const joinLink = (origin, { room, key }) => `${origin}/#join=${room}.${key}`;
export function parseJoin(textOrLink) {
  const m = /(?:#join=|^)([0-9a-f]{32})\.([\w-]{43})(?:\s|$)/.exec(String(textOrLink).trim());
  return m ? { room: m[1], key: m[2] } : null;
}

const importKey = (key) => crypto.subtle.importKey('raw', b64.from(key), 'AES-GCM', false, ['encrypt', 'decrypt']);
// `label` ties the text to its place, so the server cannot swap one stored piece for another.
export async function encrypt(value, key, label) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = new TextEncoder().encode(label);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, await importKey(key), new TextEncoder().encode(JSON.stringify(value)));
  return `${b64.to(iv)}.${b64.to(new Uint8Array(data))}`;
}
export async function decrypt(textValue, key, label) {
  const [iv, data] = textValue.split('.').map(b64.from);
  const additionalData = new TextEncoder().encode(label);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData }, await importKey(key), data)));
}
