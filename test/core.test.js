import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/core.js';
import { demo } from '../src/demo.js';
import { STRINGS, translator } from '../src/strings.js';

const D = '2026-12-21'; // a Monday
const T = (time, day = D) => C.at(day, time);
function family({ gap = 240, times = ['08:00', '20:00'], kind = 'medicine' } = {}) {
  let s = C.createState();
  const add = (r) => { s = C.put(s, r, T('06:00'), 'a'); };
  add({ id: 'asha', type: 'member', name: 'Asha', order: 0 });
  add({ id: 'ravi', type: 'member', name: 'Ravi', order: 1 });
  add({ id: 'sunita', type: 'member', name: 'Sunita', order: 2 });
  add({ id: 'med', type: 'item', kind, name: 'Tablet', dose: '', times, gap, created: T('00:00') });
  return s;
}
const give = (s, slot, by, time, more = {}, device = 'a') => C.record(s, { item: 'med', slot, by, ...more }, T(time), device);

test('a dose records who, when and which slot', () => {
  const { state, warning } = give(family(), '08:00', 'asha', '08:05');
  assert.equal(warning, null);
  const [morning, night] = C.slotsForDay(state, D, T('08:06'));
  assert.deepEqual([morning.status, morning.log.by, morning.log.at], ['done', 'asha', T('08:05')]);
  assert.equal(night.status, 'later');
});

test('the same slot cannot be logged twice by accident', () => {
  const s = give(family({ gap: 0 }), '08:00', 'asha', '08:05').state;
  const again = give(s, '08:00', 'ravi', '13:00');
  assert.equal(again.warning.why, 'same');
  assert.equal(again.state, s, 'nothing was written');
});

test('the gap is checked across different slots, and force records it', () => {
  const s = give(family(), '08:00', 'asha', '18:30').state; // morning dose given very late
  assert.equal(give(s, '20:00', 'ravi', '20:00').warning.why, 'gap');
  assert.equal(give(s, '20:00', 'ravi', '20:00', { force: true }).log.forced, true);
  assert.equal(give(s, '20:00', 'ravi', '22:30').warning, null, 'exactly at the gap is allowed');
});

test('the gap still holds over midnight', () => {
  const s = give(family({ times: ['00:30', '23:30'] }), '23:30', 'asha', '23:30').state;
  const next = C.record(s, { item: 'med', slot: '00:30', by: 'ravi' }, T('00:30', '2026-12-22'), 'a');
  assert.equal(next.warning.why, 'gap');
});

test('medicines without a family gap are still guarded, even if a time was changed', () => {
  let s = give(family({ gap: 0, times: ['08:00'] }), '08:00', 'asha', '08:00').state;
  s = C.put(s, { ...C.get(s, 'med'), times: ['08:30'] }, T('08:10'), 'a');
  assert.equal(give(s, '08:30', 'ravi', '08:30').warning.why, 'gap');
});

test('a dose logged hours early asks first', () => {
  assert.equal(give(family(), '20:00', 'asha', '09:00').warning.why, 'early');
  assert.equal(give(family(), '20:00', 'asha', '18:30').warning, null);
});

test('as-needed medicine is guarded by its gap', () => {
  const s = give(family({ times: [] }), '', 'asha', '10:00').state;
  assert.equal(give(s, '', 'ravi', '12:00').warning.why, 'gap');
  assert.equal(give(s, '', 'ravi', '14:00').warning, null);
});

test('"not done" keeps the reason and never blocks a later dose', () => {
  const s = give(family(), '08:00', 'asha', '08:05', { status: 'skipped', reason: 'Asleep' }).state;
  assert.equal(C.slotsForDay(s, D, T('09:00'))[0].log.reason, 'Asleep');
  assert.equal(give(s, '08:00', 'asha', '08:40').warning, null);
});

test('taking back an entry reopens the slot and keeps the history', () => {
  const r = give(family(), '08:00', 'asha', '08:05');
  const s = C.takeBack(r.state, r.log.id, 'ravi', T('08:06'), 'a');
  assert.equal(C.slotsForDay(s, D, T('08:07'))[0].log, null);
  assert.equal(C.lastDays(s, T('08:07'))[0].logs[0].voidBy, 'ravi');
  assert.equal(give(s, '08:00', 'ravi', '08:08').warning, null);
});

test('two offline phones logging one dose: both entries survive and the family is warned', () => {
  const base = family();
  const a = give(base, '08:00', 'asha', '08:05', {}, 'phone-a').state;
  const b = give(base, '08:00', 'sunita', '08:20', {}, 'phone-b').state;
  assert.equal(C.doubleDoses(a, 0).length, 0);
  const merged = C.merge(a, b);
  const [pair] = C.doubleDoses(merged, 0);
  assert.deepEqual([pair.first.by, pair.second.by], ['asha', 'sunita']);
  const checked = C.put(merged, { ...pair.second, checked: true }, T('09:00'), 'a');
  assert.equal(C.doubleDoses(checked, 0).length, 0);
});

test('merge gives the same answer in any order, and repeated', () => {
  const base = family();
  const a = C.put(base, { ...C.get(base, 'med'), name: 'A' }, T('10:00'), 'a');
  const b = C.put(base, { ...C.get(base, 'med'), name: 'B' }, T('10:00'), 'b'); // same time: device decides
  const c = C.remove(base, 'ravi', T('11:00'), 'c');
  const x = C.merge(C.merge(a, b), c);
  const y = C.merge(c, C.merge(b, a));
  assert.deepEqual(Object.entries(x.records).sort(), Object.entries(y.records).sort());
  assert.deepEqual(C.merge(x, x), x);
  assert.equal(C.get(x, 'med').name, 'B');
  assert.equal(C.get(x, 'ravi'), null, 'deleted stays deleted after merging an old copy');
  assert.ok(C.sameState(x, y));
});

test('an edit wins over an older version even if this clock is behind', () => {
  const ahead = C.put(family(), { id: 'asha', type: 'member', name: 'Asha K', order: 0 }, T('23:00'), 'b');
  const mine = C.put(ahead, { ...C.get(ahead, 'asha'), name: 'Asha' }, T('09:00'), 'a');
  assert.equal(C.get(C.merge(ahead, mine), 'asha').name, 'Asha');
});

test('reminders start with the person on duty and widen every 30 minutes', () => {
  const s = C.put(family(), { id: 'rota:1', type: 'rota', member: 'ravi' }, T('06:00'), 'a');
  const names = (time) => ['asha', 'ravi', 'sunita'].filter((m) => C.remindersFor(s, m, T(time)).length);
  assert.deepEqual(names('07:59'), []);
  assert.deepEqual(names('08:00'), ['ravi']);
  assert.deepEqual(names('08:30'), ['ravi', 'sunita']);
  assert.deepEqual(names('09:00'), ['asha', 'ravi', 'sunita']);
  assert.equal(C.onDuty(s, D).name, 'Ravi');
  assert.deepEqual(C.remindersFor(give(s, '08:00', 'ravi', '09:01').state, 'ravi', T('09:02')), []);
});

test('an item added at noon does not show its morning slot as late', () => {
  let s = family();
  s = C.put(s, { ...C.get(s, 'med'), created: T('12:00') }, T('12:00'), 'a');
  assert.deepEqual(C.slotsForDay(s, D, T('12:01')).map((x) => x.slot), ['20:00']);
});

test('visits: order, reminders and calendar file', () => {
  let s = family();
  const visit = { id: 'v', type: 'visit', title: 'Clinic; eye, ear', day: '2026-12-22', time: '10:30', place: 'Ward 2', bring: 'File\nसभी पुरानी रिपोर्ट और चश्मा साथ में ले जाना है', escort: '', result: '' };
  s = C.put(s, visit, T('06:00'), 'a');
  assert.equal(C.visitReminders(s, T('10:00')).length, 0);
  assert.match(C.visitReminders(s, T('11:00'))[0].key, /day$/);
  assert.match(C.visitReminders(s, T('09:00', '2026-12-22'))[0].key, /soon$/);
  const ics = C.visitToIcs(visit, T('10:00'));
  assert.match(ics, /DTSTART:20261222T103000\r\n/);
  assert.match(ics, /SUMMARY:Clinic\\; eye\\, ear\r\n/);
  assert.equal(ics.match(/BEGIN:VALARM/g).length, 2);
  assert.ok(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75));
  assert.ok(ics.replaceAll('\r\n ', '').includes('साथ में ले जाना है'));
});

test('data from a file is checked: junk is dropped, not trusted', () => {
  assert.throws(() => C.sanitize({ hello: 1 }), /not-care-circle/);
  assert.throws(() => C.sanitize(null), /not-care-circle/);
  const s = C.sanitize({ v: 2, records: {
    a: { id: 'a', type: 'item', t: 1, kind: 'medicine', name: 'X', times: ['25:00', '08:00', 5], gap: 'x', evil: 1 },
    b: { id: 'b', type: 'log', t: 1, item: 'a', status: 'done', day: 'nope', at: 1 },
    c: { id: 'c', type: 'constructor', t: 1 },
    d: { id: 'd', type: 'card', t: 1, name: 'Y', photo: 'javascript:alert(1)' },
    e: { id: 'e<', type: 'note', t: 1, text: 'x', at: 1 },
  } });
  assert.deepEqual(Object.keys(s.records), ['a', 'd']);
  assert.deepEqual([s.records.a.times, s.records.a.gap, s.records.a.evil], [['08:00'], 0, undefined]);
  assert.equal(s.records.d.photo, '');
});

test('the demo survives the checker unchanged, in every language and at any hour', () => {
  for (const lang of ['en', 'hi', 'mr']) for (const h of ['00:05', '09:10', '14:10', '23:50']) {
    const { state } = demo(T(h), lang);
    const clean = C.sanitize(JSON.parse(JSON.stringify(state)));
    assert.ok(C.sameState(clean, state));
    assert.equal(C.doubleDoses(state, 0).length, 0);
    assert.ok(C.list(state, 'log').every((l) => l.at <= T(h)));
  }
  assert.equal(C.slotsForDay(demo(T('14:10'), 'en').state, D, T('14:10')).filter((s) => s.status === 'late').length, 1);
});

test('the WhatsApp summary lists done, late and the next visit', () => {
  const { state } = demo(T('14:10'), 'en');
  const text = C.summary(state, T('14:10'), translator('en'), { time: (d) => C.timeKey(d), day: (d) => d });
  assert.match(text, /^\*Care for Baba, 2026-12-21\*/);
  assert.match(text, /✅ 08:00 Memory tablet \(sample\), 1 tablet: (Sunita|Asha), 08:/);
  assert.match(text, /⚠️ 13:00 Lunch: Late/);
  assert.match(text, /Next visit: Memory clinic/);
});

test('every language has every string and the same placeholders', () => {
  const holes = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
  for (const [lang, words] of Object.entries(STRINGS)) {
    assert.deepEqual(Object.keys(words).sort(), Object.keys(STRINGS.en).sort(), lang);
    for (const [k, v] of Object.entries(words)) assert.equal(holes(v), holes(STRINGS.en[k]), `${lang}.${k}`);
  }
});
