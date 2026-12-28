// Care Circle core: every rule about doses, reminders and merging. No DOM, storage or network here.
//
// All shared data is a flat map of records. Each record has: id, type, t (last change, ms), d (device that changed it).
// Merging two phones keeps the newest version of each record. Log entries always get a fresh id, so two people
// logging the same dose offline gives two entries, which doubleDoses() then finds.

export const KINDS = ['medicine', 'meal', 'task'];
export const REMINDER_STEP = 30; // minutes before a late reminder moves to the next person
export const DEFAULT_GUARD = 60; // minutes: medicines are guarded this long even if the family set no gap
export const EARLY_LIMIT = 120; // minutes: confirm when a dose is logged this long before its time
export const ABOUT_FIELDS = [
  'name', 'callMe', 'age', 'languages', 'conditions', 'allergies', 'communication', 'senses',
  'upsets', 'calms', 'routine', 'eating', 'moving', 'doctor',
];

const MIN = 60000;

// ---------- ids and dates ----------
export function newId(prefix = 'r') {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return `${prefix}-${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}
const pad = (n) => String(n).padStart(2, '0');
export function dayKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function timeKey(date) {
  const d = new Date(date);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function at(day, time) {
  const [y, m, d] = day.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, min).getTime();
}
export function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + n, 12));
}

// ---------- records ----------
export const createState = () => ({ v: 2, records: {} });
export const get = (state, id) => {
  const r = state.records[id];
  return r && !r.del ? r : null;
};
export const list = (state, type) => Object.values(state.records).filter((r) => r.type === type && !r.del);
export const members = (state) => list(state, 'member').sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));

export function put(state, record, now, device) {
  const old = state.records[record.id];
  const t = Math.max(+now, old ? old.t + 1 : 0);
  return { ...state, records: { ...state.records, [record.id]: { ...record, t, d: device } } };
}
export function remove(state, id, now, device) {
  const old = state.records[id];
  return old ? put(state, { id, type: old.type, del: true }, now, device) : state;
}

// Same content must give the same text whatever order its keys were set in.
const stable = (r) => JSON.stringify(Object.entries(r).sort(([a], [b]) => (a < b ? -1 : 1)));
function newer(a, b) {
  if (a.t !== b.t) return a.t > b.t ? a : b;
  if (a.d !== b.d) return a.d > b.d ? a : b;
  return stable(a) >= stable(b) ? a : b;
}
export function merge(a, b) {
  const records = { ...a.records };
  for (const [id, r] of Object.entries(b.records)) records[id] = records[id] ? newer(records[id], r) : r;
  return { v: 2, records };
}
export function sameState(a, b) {
  const ids = Object.keys(a.records);
  return ids.length === Object.keys(b.records).length
    && ids.every((id) => b.records[id] && a.records[id].t === b.records[id].t && a.records[id].d === b.records[id].d);
}

// ---------- checking data that came from a file or another phone ----------
const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const isDay = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s);
const text = (s, max = 1000) => (typeof s === 'string' ? s.slice(0, max) : '');
const num = (n, fallback = 0) => (Number.isFinite(n) ? n : fallback);
const mediaId = (s) => (typeof s === 'string' && /^m-[0-9a-f]{8,64}$/.test(s) ? s : '');

const SHAPES = {
  circle: (r) => ({ name: text(r.name, 80) }),
  member: (r) => r.name && { name: text(r.name, 60), phone: text(r.phone, 30), role: text(r.role, 60), order: num(r.order) },
  item: (r) => r.name && KINDS.includes(r.kind) && {
    kind: r.kind, name: text(r.name, 100), dose: text(r.dose, 100), note: text(r.note, 300),
    times: Array.isArray(r.times) ? [...new Set(r.times.filter(isTime))].sort() : [],
    gap: Math.max(0, num(r.gap)), created: num(r.created),
  },
  log: (r) => typeof r.item === 'string' && ['done', 'skipped'].includes(r.status) && isDay(r.day) && Number.isFinite(r.at) && {
    item: r.item, day: r.day, slot: isTime(r.slot) ? r.slot : '', status: r.status, by: text(r.by, 60), at: r.at,
    reason: text(r.reason, 300), forced: !!r.forced, checked: !!r.checked, voidBy: text(r.voidBy, 60),
  },
  visit: (r) => r.title && isDay(r.day) && isTime(r.time) && {
    title: text(r.title, 120), day: r.day, time: r.time, place: text(r.place, 200), bring: text(r.bring, 500),
    escort: text(r.escort, 60), result: ['attended', 'missed'].includes(r.result) ? r.result : '',
  },
  card: (r) => r.name && {
    name: text(r.name, 60), relation: text(r.relation, 100), photo: mediaId(r.photo), voice: mediaId(r.voice), order: num(r.order),
  },
  note: (r) => r.text && Number.isFinite(r.at) && { text: text(r.text, 1000), by: text(r.by, 60), at: r.at },
  about: (r) => ({ value: text(r.value, 1000) }),
  rota: (r) => ({ member: text(r.member, 60) }),
};

export function sanitize(raw) {
  const state = createState();
  if (!raw || typeof raw !== 'object' || raw.v !== 2 || !raw.records || typeof raw.records !== 'object') {
    throw new Error('not-care-circle-data');
  }
  for (const r of Object.values(raw.records)) {
    if (!r || typeof r.id !== 'string' || !/^[\w:-]{1,60}$/.test(r.id) || r.id === '__proto__') continue;
    if (!Object.hasOwn(SHAPES, r.type) || !Number.isFinite(r.t)) continue;
    const base = { id: r.id, type: r.type, t: r.t, d: text(r.d, 40) };
    const body = r.del ? { del: true } : SHAPES[r.type](r);
    if (body) state.records[r.id] = { ...base, ...body };
  }
  return state;
}

// ---------- today's board ----------
const liveLogs = (state) => list(state, 'log').filter((l) => !l.voidBy);

export function slotsForDay(state, day, now) {
  const logs = liveLogs(state).filter((l) => l.day === day);
  const slots = [];
  for (const item of list(state, 'item')) {
    for (const slot of item.times) {
      const due = at(day, slot);
      const entries = logs.filter((l) => l.item === item.id && l.slot === slot).sort((a, b) => a.at - b.at);
      if (due < item.created && !entries.length) continue; // was not on the board yet
      const done = entries.find((l) => l.status === 'done');
      const log = done || entries[0] || null;
      const late = Math.floor((+now - due) / MIN);
      const status = log ? log.status : late < 0 ? 'later' : late < REMINDER_STEP ? 'due' : 'late';
      slots.push({ item, slot, due, log, status, late });
    }
  }
  return slots.sort((a, b) => a.due - b.due || a.item.name.localeCompare(b.item.name));
}
export const asNeeded = (state) => list(state, 'item').filter((i) => i.kind === 'medicine' && !i.times.length);
export const guardMinutes = (item) => (item.kind === 'medicine' ? item.gap || DEFAULT_GUARD : 0);
export function lastDone(state, itemId) {
  return liveLogs(state).filter((l) => l.item === itemId && l.status === 'done').sort((a, b) => b.at - a.at)[0] || null;
}

// Why logging this now needs a second look, or null when it is fine.
export function guard(state, itemId, slot, now) {
  const item = get(state, itemId);
  if (!item) throw new Error('item-missing');
  const day = dayKey(now);
  const done = liveLogs(state).filter((l) => l.item === itemId && l.status === 'done').sort((a, b) => b.at - a.at);
  const same = slot && done.find((l) => l.day === day && l.slot === slot);
  if (same) return { why: 'same', log: same };
  // Absolute difference: another phone's clock may run ahead of this one.
  const close = done.find((l) => Math.abs(+now - l.at) < guardMinutes(item) * MIN);
  if (close) return { why: 'gap', log: close };
  if (item.kind === 'medicine' && slot && at(day, slot) - +now > EARLY_LIMIT * MIN) return { why: 'early', log: null };
  return null;
}

export function record(state, { item, slot = '', by, status = 'done', reason = '', force = false }, now, device) {
  if (!get(state, by)) throw new Error('member-missing');
  const warning = status === 'done' ? guard(state, item, slot, now) : null;
  if (warning && !force) return { state, warning };
  const log = {
    id: newId('log'), type: 'log', item, day: dayKey(now), slot, status, by, at: +now, reason,
    forced: !!warning, checked: false, voidBy: '',
  };
  return { state: put(state, log, now, device), warning: null, log };
}
// Nothing is erased: a taken-back entry stays in the history with the name of who took it back.
export function takeBack(state, logId, by, now, device) {
  const log = get(state, logId);
  return log ? put(state, { ...log, voidBy: by }, now, device) : state;
}

// Doses logged too close together that nobody was warned about, e.g. by two phones that were both offline.
export function doubleDoses(state, since) {
  const found = [];
  for (const item of list(state, 'item').filter((i) => i.kind === 'medicine')) {
    const logs = liveLogs(state).filter((l) => l.item === item.id && l.status === 'done').sort((a, b) => a.at - b.at);
    for (let i = 1; i < logs.length; i += 1) {
      const [a, b] = [logs[i - 1], logs[i]];
      if (b.at < since || b.forced || a.checked || b.checked) continue;
      const sameSlot = b.slot && a.slot === b.slot && a.day === b.day;
      if (sameSlot || b.at - a.at < guardMinutes(item) * MIN) found.push({ item, first: a, second: b });
    }
  }
  return found;
}

// ---------- who is reminded ----------
export function dutyChain(state, day) {
  const all = members(state);
  const [y, m, d] = day.split('-').map(Number);
  const duty = get(state, `rota:${new Date(y, m - 1, d).getDay()}`)?.member;
  const first = all.findIndex((p) => p.id === duty);
  return first < 0 ? all : [...all.slice(first), ...all.slice(0, first)];
}
export const onDuty = (state, day) => {
  const chain = dutyChain(state, day);
  const [y, m, d] = day.split('-').map(Number);
  const set = get(state, `rota:${new Date(y, m - 1, d).getDay()}`)?.member;
  return chain[0] && chain[0].id === set ? chain[0] : null;
};
// The person on duty is reminded at the due time; one more person is added every REMINDER_STEP minutes.
export function remindersFor(state, memberId, now) {
  const day = dayKey(now);
  const place = dutyChain(state, day).findIndex((p) => p.id === memberId);
  if (place < 0) return [];
  return slotsForDay(state, day, now)
    .filter((s) => !s.log && s.late >= place * REMINDER_STEP)
    .map((s) => ({ ...s, key: `${day}|${s.item.id}|${s.slot}`, passedOn: place > 0 }));
}

// ---------- visits ----------
export function visits(state, now) {
  const all = list(state, 'visit').sort((a, b) => at(a.day, a.time) - at(b.day, b.time));
  const today = dayKey(now);
  return { upcoming: all.filter((v) => !v.result && v.day >= today), past: all.filter((v) => v.result || v.day < today).reverse() };
}
export function visitReminders(state, now) {
  return visits(state, now).upcoming.flatMap((v) => {
    const left = at(v.day, v.time) - +now;
    if (left <= 0) return [];
    if (left <= 120 * MIN) return [{ visit: v, key: `${v.id}|${v.day}|${v.time}|soon` }];
    if (left <= 1440 * MIN) return [{ visit: v, key: `${v.id}|${v.day}|${v.time}|day` }];
    return [];
  });
}

const icsText = (s) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line) {
  const out = [];
  let part = '';
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > 73) { out.push(part); part = ' '; size = 1; }
    part += ch;
    size += n;
  }
  return [...out, part].join('\r\n');
}
// Calendar file with alarms, so the phone's own calendar rings even when this app is closed.
export function visitToIcs(visit, now) {
  const start = `${visit.day.replaceAll('-', '')}T${visit.time.replace(':', '')}00`;
  const alarm = (trigger) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(visit.title)}`, `TRIGGER:${trigger}`, 'END:VALARM'];
  return `${[
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Open-Source Arena//Care Circle//EN', 'BEGIN:VEVENT',
    `UID:${visit.id}@care-circle`, `DTSTAMP:${new Date(now).toISOString().replace(/[-:]|\.\d+/g, '')}`,
    `DTSTART:${start}`, 'DURATION:PT1H', `SUMMARY:${icsText(visit.title)}`, `LOCATION:${icsText(visit.place)}`,
    `DESCRIPTION:${icsText(visit.bring)}`, ...alarm('-P1D'), ...alarm('-PT2H'), 'END:VEVENT', 'END:VCALENDAR',
  ].map(fold).join('\r\n')}\r\n`;
}

// ---------- history and summary ----------
export function lastDays(state, now, count = 7) {
  const today = dayKey(now);
  return Array.from({ length: count }, (_, i) => {
    const day = addDays(today, -i);
    const slots = slotsForDay(state, day, now);
    const logs = list(state, 'log').filter((l) => l.day === day).sort((a, b) => a.at - b.at);
    return {
      day, logs, total: slots.length,
      done: slots.filter((s) => s.status === 'done').length,
      skipped: slots.filter((s) => s.status === 'skipped').length,
      open: slots.filter((s) => s.status === 'late').length,
    };
  });
}

export function summary(state, now, t, format) {
  const day = dayKey(now);
  const who = (id) => get(state, id)?.name || '?';
  const slots = slotsForDay(state, day, now);
  const lines = [`*${t('sum_title', { name: get(state, 'about:callMe')?.value || get(state, 'about:name')?.value || '', day: format.day(day) })}*`];
  for (const s of slots) {
    const name = [s.item.name, s.item.dose].filter(Boolean).join(', ');
    if (s.status === 'done') lines.push(`✅ ${format.time(s.due)} ${name}: ${who(s.log.by)}, ${format.time(s.log.at)}`);
    else if (s.status === 'skipped') lines.push(`➖ ${format.time(s.due)} ${name}: ${t('st_skipped')}${s.log.reason ? ` (${s.log.reason})` : ''}`);
    else lines.push(`${s.status === 'late' ? '⚠️' : '⏳'} ${format.time(s.due)} ${name}: ${t(`st_${s.status}`)}`);
  }
  const extra = liveLogs(state).filter((l) => l.day === day && !l.slot && l.status === 'done');
  for (const l of extra) lines.push(`✅ ${get(state, l.item)?.name || '?'}: ${who(l.by)}, ${format.time(l.at)}`);
  for (const p of doubleDoses(state, at(day, '00:00'))) lines.push(`🔴 ${t('dd_title')}: ${p.item.name}`);
  const next = visits(state, now).upcoming[0];
  if (next) lines.push('', `📅 ${t('sum_visit')}: ${next.title}, ${format.day(next.day)}, ${format.time(at(next.day, next.time))}${next.place ? `, ${next.place}` : ''}`);
  return lines.join('\n');
}
