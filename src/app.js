import { createBoard, addPerson, addItem, markDone, undoLast, todaysBoard } from './board.js';

// All user-visible text lives here so it can be translated (Hindi and regional languages are v1 goals).
const T = {
  title: 'Care Circle',
  whoAreYou: 'Who are you?',
  pickName: 'Choose your name',
  addPersonTitle: 'Add a family member',
  nameLabel: 'Name',
  add: 'Add',
  addTaskTitle: 'Add a medicine, meal or appointment',
  taskLabel: 'What is it?',
  kindLabel: 'Type',
  timeLabel: 'Time',
  gapLabel: 'Minimum minutes between doses (0 = no check)',
  done: 'Done',
  undo: 'Undo last',
  noPeople: 'Add a family member to start.',
  noItems: 'No tasks yet. Add today\'s medicines and appointments.',
  givenNone: 'Not done today',
  givenOnce: (by, time) => `Done by ${by} at ${time}`,
  givenMany: (n, by, time) => `Done ${n} times today. Last by ${by} at ${time}`,
  doubleWarn: (by, mins) =>
    `${by} did this ${mins} minutes ago. Are you sure you want to record another dose?`,
  kinds: { medicine: 'Medicine', meal: 'Meal', appointment: 'Appointment', task: 'Task' },
  saveError: 'Could not save on this device. Your last change may be lost.',
};

const STORAGE_KEY = 'care-circle.board.v1';
const ME_KEY = 'care-circle.me.v1';

function loadBoard() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : createBoard();
  } catch {
    return createBoard();
  }
}

let board = loadBoard();
let me = localStorage.getItem(ME_KEY) || '';

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(board));
  } catch {
    showMessage(T.saveError);
  }
}

function showMessage(text) {
  const el = document.getElementById('message');
  el.textContent = text;
  el.hidden = !text;
}

function timeOf(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function personName(id) {
  return board.people.find((p) => p.id === id)?.name ?? '?';
}

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'text') node.textContent = v;
    else if (k === 'className') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) node.append(c);
  return node;
}

function statusText(today) {
  if (today.length === 0) return T.givenNone;
  const last = today[today.length - 1];
  const by = personName(last.by);
  const time = timeOf(last.at);
  return today.length === 1 ? T.givenOnce(by, time) : T.givenMany(today.length, by, time);
}

function onDone(itemId) {
  if (!me) return showMessage(T.pickName);
  const now = new Date();
  const result = markDone(board, itemId, me, now);
  if (result.warning) {
    const ok = window.confirm(T.doubleWarn(personName(result.warning.lastBy), result.warning.minutesSince));
    if (!ok) return;
    board = markDone(board, itemId, me, now, { force: true }).board;
  } else {
    board = result.board;
  }
  save();
  render();
}

function onUndo(itemId) {
  board = undoLast(board, itemId, new Date());
  save();
  render();
}

function renderPeople() {
  const select = document.getElementById('me');
  select.replaceChildren(
    el('option', { value: '', text: T.pickName }),
    ...board.people.map((p) => el('option', { value: p.id, text: p.name })),
  );
  select.value = board.people.some((p) => p.id === me) ? me : '';
  me = select.value;
}

function renderBoard() {
  const list = document.getElementById('board');
  const rows = todaysBoard(board, new Date());
  if (board.people.length === 0) {
    list.replaceChildren(el('p', { className: 'empty', text: T.noPeople }));
    return;
  }
  if (rows.length === 0) {
    list.replaceChildren(el('p', { className: 'empty', text: T.noItems }));
    return;
  }
  list.replaceChildren(
    ...rows.map(({ item, today }) =>
      el('article', { className: `card ${today.length ? 'is-done' : ''}` }, [
        el('div', { className: 'card-head' }, [
          el('h2', { text: item.title }),
          el('span', { className: 'tag', text: `${T.kinds[item.kind]}${item.time ? ` · ${item.time}` : ''}` }),
        ]),
        el('p', { className: 'status', text: statusText(today) }),
        el('div', { className: 'actions' }, [
          el('button', { className: 'big', type: 'button', text: T.done, onclick: () => onDone(item.id) }),
          el('button', {
            className: 'small',
            type: 'button',
            text: T.undo,
            disabled: today.length === 0 ? 'disabled' : null,
            onclick: () => onUndo(item.id),
          }),
        ]),
      ]),
    ),
  );
}

function render() {
  renderPeople();
  renderBoard();
}

document.getElementById('me').addEventListener('change', (e) => {
  me = e.target.value;
  localStorage.setItem(ME_KEY, me);
});

document.getElementById('add-person').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = e.target.elements.name;
  try {
    board = addPerson(board, input.value);
    save();
    input.value = '';
    showMessage('');
    render();
  } catch (err) {
    showMessage(err.message);
  }
});

document.getElementById('add-item').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target.elements;
  try {
    board = addItem(board, {
      title: f.title.value,
      kind: f.kind.value,
      time: f.time.value,
      minGapMinutes: f.gap.value,
    });
    save();
    e.target.reset();
    showMessage('');
    render();
  } catch (err) {
    showMessage(err.message);
  }
});

document.getElementById('app-title').textContent = T.title;
document.getElementById('who-label').textContent = T.whoAreYou;
document.getElementById('person-form-title').textContent = T.addPersonTitle;
document.getElementById('person-name-label').textContent = T.nameLabel;
document.getElementById('person-submit').textContent = T.add;
document.getElementById('item-form-title').textContent = T.addTaskTitle;
document.getElementById('item-title-label').textContent = T.taskLabel;
document.getElementById('item-kind-label').textContent = T.kindLabel;
document.getElementById('item-time-label').textContent = T.timeLabel;
document.getElementById('item-gap-label').textContent = T.gapLabel;
document.getElementById('item-submit').textContent = T.add;
document.getElementById('item-kind').replaceChildren(
  ...Object.entries(T.kinds).map(([value, text]) => el('option', { value, text })),
);

render();
