import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBoard, addPerson, addItem, markDone, undoLast, todaysBoard, dayKey } from '../src/board.js';

function seeded() {
  let b = createBoard();
  b = addPerson(b, 'Asha');
  b = addPerson(b, 'Ravi');
  b = addItem(b, { title: 'Donepezil 5 mg', kind: 'medicine', time: '08:00', minGapMinutes: 240 });
  return b;
}

const asha = (b) => b.people[0].id;
const ravi = (b) => b.people[1].id;
const medId = (b) => b.items[0].id;

test('names are required and trimmed', () => {
  assert.throws(() => addPerson(createBoard(), '   '), /name is required/);
  assert.equal(addPerson(createBoard(), '  Asha ').people[0].name, 'Asha');
});

test('items need a title and a known kind', () => {
  assert.throws(() => addItem(createBoard(), { title: '' }), /task name is required/);
  assert.throws(() => addItem(createBoard(), { title: 'x', kind: 'bogus' }), /Unknown kind/);
});

test('markDone records who and when', () => {
  const b = seeded();
  const now = new Date('2026-12-21T08:05:00');
  const { board, warning } = markDone(b, medId(b), asha(b), now);
  assert.equal(warning, null);
  assert.equal(board.items[0].log.length, 1);
  assert.equal(board.items[0].log[0].by, asha(b));
});

test('a second dose inside the minimum gap is blocked with a warning', () => {
  let b = seeded();
  b = markDone(b, medId(b), asha(b), new Date('2026-12-21T08:00:00')).board;
  const again = markDone(b, medId(b), ravi(b), new Date('2026-12-21T09:30:00'));
  assert.ok(again.warning, 'expected a double-dose warning');
  assert.equal(again.warning.lastBy, asha(b));
  assert.equal(again.warning.minutesSince, 90);
  assert.equal(again.board.items[0].log.length, 1, 'nothing extra should be logged');
});

test('force records the dose after the user confirms', () => {
  let b = seeded();
  b = markDone(b, medId(b), asha(b), new Date('2026-12-21T08:00:00')).board;
  const forced = markDone(b, medId(b), ravi(b), new Date('2026-12-21T09:30:00'), { force: true });
  assert.equal(forced.warning, null);
  assert.equal(forced.board.items[0].log.length, 2);
});

test('after the gap has passed there is no warning', () => {
  let b = seeded();
  b = markDone(b, medId(b), asha(b), new Date('2026-12-21T08:00:00')).board;
  const later = markDone(b, medId(b), ravi(b), new Date('2026-12-21T12:01:00'));
  assert.equal(later.warning, null);
  assert.equal(later.board.items[0].log.length, 2);
});

test('items without a gap never warn', () => {
  let b = addItem(createBoard(), { title: 'Lunch', kind: 'meal', minGapMinutes: 0 });
  b = addPerson(b, 'Asha');
  const p = b.people[0].id;
  b = markDone(b, b.items[0].id, p, new Date('2026-12-21T13:00:00')).board;
  assert.equal(markDone(b, b.items[0].id, p, new Date('2026-12-21T13:01:00')).warning, null);
});

test('unknown person or item is rejected', () => {
  const b = seeded();
  assert.throws(() => markDone(b, 'nope', asha(b), new Date()), /Task not found/);
  assert.throws(() => markDone(b, medId(b), 'nope', new Date()), /Person not found/);
});

test('undo removes only today\'s last entry', () => {
  let b = seeded();
  const day = new Date('2026-12-21T08:00:00');
  b = markDone(b, medId(b), asha(b), day).board;
  const removed = undoLast(b, medId(b), new Date('2026-12-21T08:10:00'));
  assert.equal(removed.items[0].log.length, 0);

  // An entry from yesterday must not be erased by undo.
  const base = seeded();
  const yesterday = markDone(base, medId(base), asha(base), new Date('2026-12-20T08:00:00'));
  const kept = undoLast(yesterday.board, medId(yesterday.board), new Date('2026-12-21T08:10:00'));
  assert.equal(kept.items[0].log.length, 1);
});

test('todaysBoard sorts by time and only counts today', () => {
  let b = createBoard();
  b = addPerson(b, 'Asha');
  b = addItem(b, { title: 'Evening pill', kind: 'medicine', time: '20:00' });
  b = addItem(b, { title: 'Morning pill', kind: 'medicine', time: '07:30' });
  b = addItem(b, { title: 'Untimed note', kind: 'task' });
  const p = b.people[0].id;
  b = markDone(b, b.items[1].id, p, new Date('2026-12-20T07:30:00')).board; // yesterday only
  const rows = todaysBoard(b, new Date('2026-12-21T09:00:00'));
  assert.deepEqual(rows.map((r) => r.item.title), ['Morning pill', 'Evening pill', 'Untimed note']);
  assert.equal(rows[0].today.length, 0);
});

test('dayKey uses the local calendar day', () => {
  assert.equal(dayKey(new Date(2026, 11, 3, 23, 59)), '2026-12-03');
});
