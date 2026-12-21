// Pure logic for the shared care board. No DOM, no storage: easy to test and reuse.
// Dates are stored as ISO strings in UTC; "today" is the device's local calendar day.

export const KINDS = ['medicine', 'meal', 'appointment', 'task'];

export function createBoard() {
  return { people: [], items: [] };
}

export function newId(prefix) {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function addPerson(board, name) {
  const clean = String(name ?? '').trim();
  if (!clean) throw new Error('A name is required.');
  return { ...board, people: [...board.people, { id: newId('p'), name: clean }] };
}

export function addItem(board, { title, kind = 'medicine', time = '', minGapMinutes = 0 } = {}) {
  const clean = String(title ?? '').trim();
  if (!clean) throw new Error('A task name is required.');
  if (!KINDS.includes(kind)) throw new Error(`Unknown kind: ${kind}`);
  const gap = Math.max(0, Math.floor(Number(minGapMinutes) || 0));
  const item = { id: newId('i'), title: clean, kind, time: String(time || ''), minGapMinutes: gap, log: [] };
  return { ...board, items: [...board.items, item] };
}

// Local calendar day as YYYY-MM-DD, so "today" follows the phone's clock and timezone.
export function dayKey(date) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function findItem(board, itemId) {
  const item = board.items.find((i) => i.id === itemId);
  if (!item) throw new Error('Task not found.');
  return item;
}

function replaceItem(board, updated) {
  return { ...board, items: board.items.map((i) => (i.id === updated.id ? updated : i)) };
}

// Records that someone gave/did an item now. If the item has a minimum gap and the last
// entry is too recent, nothing is recorded and a warning is returned instead, so a
// double dose is never logged by accident. Pass { force: true } after the user confirms.
export function markDone(board, itemId, personId, now = new Date(), { force = false } = {}) {
  const item = findItem(board, itemId);
  if (!board.people.some((p) => p.id === personId)) throw new Error('Person not found.');
  const nowMs = new Date(now).getTime();
  const last = item.log[item.log.length - 1];

  if (!force && last && item.minGapMinutes > 0) {
    const minutesSince = (nowMs - new Date(last.at).getTime()) / 60000;
    if (minutesSince < item.minGapMinutes) {
      return {
        board,
        warning: { lastBy: last.by, lastAt: last.at, minutesSince: Math.max(0, Math.floor(minutesSince)) },
      };
    }
  }

  const entry = { at: new Date(nowMs).toISOString(), by: personId };
  return { board: replaceItem(board, { ...item, log: [...item.log, entry] }), warning: null };
}

// Removes the most recent entry, but only if it was recorded today (guards against
// accidentally erasing yesterday's history).
export function undoLast(board, itemId, now = new Date()) {
  const item = findItem(board, itemId);
  const last = item.log[item.log.length - 1];
  if (!last || dayKey(last.at) !== dayKey(now)) return board;
  return replaceItem(board, { ...item, log: item.log.slice(0, -1) });
}

// Entries recorded on the same local day as `now`.
export function entriesToday(item, now = new Date()) {
  const key = dayKey(now);
  return item.log.filter((e) => dayKey(e.at) === key);
}

// Items sorted by their scheduled time (untimed items last), with today's entries attached.
export function todaysBoard(board, now = new Date()) {
  return [...board.items]
    .sort((a, b) => {
      if (a.time && b.time) return a.time.localeCompare(b.time);
      if (a.time) return -1;
      if (b.time) return 1;
      return a.title.localeCompare(b.title);
    })
    .map((item) => ({ item, today: entriesToday(item, now) }));
}
