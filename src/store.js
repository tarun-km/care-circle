// On-device storage. shared = the family's records; local = this phone only (who I am, language, key, check-ins).
const open = () => new Promise((resolve, reject) => {
  const req = indexedDB.open('care-circle', 1);
  req.onupgradeneeded = () => { req.result.createObjectStore('kv'); };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
let db;
const run = async (mode, work) => {
  db ??= await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode);
    const req = work(tx.objectStore('kv'));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};
export const load = (key) => run('readonly', (s) => s.get(key));
export const save = (key, value) => run('readwrite', (s) => s.put(value, key));
export const clear = () => run('readwrite', (s) => s.clear());
