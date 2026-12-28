// Small DOM helpers. Text always goes in as text, never as HTML.
const NS = 'http://www.w3.org/2000/svg';
const PATHS = {
  medicine: 'M10.5 20.5a5 5 0 0 1-7-7l10-10a5 5 0 0 1 7 7zM8.5 8.5l7 7', meal: 'M3 11h18a9 9 0 0 1-6 8.5V21H9v-1.5A9 9 0 0 1 3 11zM9 3v4M13 3v4',
  task: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2', check: 'M4 12.5l5.5 5.5L20 6.5', cross: 'M6 6l12 12M18 6L6 18',
  today: 'M4 6h2M4 12h2M4 18h2M10 6h10M10 12h10M10 18h10', visits: 'M4 6h16v15H4zM4 10.5h16M8 3v5M16 3v5',
  people: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-7 7-7s7 3 7 7M16 3.5a4 4 0 0 1 0 7M18.5 14.5c2.2 1 3.5 3.5 3.5 6.5',
  about: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h4', more: 'M5 12h.01M12 12h.01M19 12h.01', speak: 'M4 9.5h4l5-4.5v14l-5-4.5H4zM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11',
  plus: 'M12 5v14M5 12h14', alert: 'M12 3.5L22 20.5H2zM12 10v4.5M12 17.5h.01', note: 'M5 4h14v11l-5 5H5zM14 20v-5h5', undo: 'M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3',
  send: 'M21 3L10 14M21 3l-7 18-4-7-7-4z', phone: 'M6 3h4l1.5 5L9 9.5a12 12 0 0 0 5.5 5.5L16 12.5l5 1.5v4a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z',
};
export function icon(name) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `icon icon-${name}`);
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', PATHS[name]);
  svg.append(p);
  return svg;
}
export function arc(part) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('class', 'arc');
  svg.setAttribute('aria-hidden', 'true');
  for (const [cls, share] of [['arc-back', 1], ['arc-fill', part]]) {
    if (!share) continue;
    const c = document.createElementNS(NS, 'path');
    c.setAttribute('d', 'M20 80a42.4 42.4 0 1 1 60 0');
    c.setAttribute('pathLength', '100');
    c.setAttribute('stroke-dasharray', `${share * 100} 200`);
    c.setAttribute('class', cls);
    svg.append(c);
  }
  return svg;
}
export function h(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'value') node.value = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...kids.flat(3).filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  return node;
}
export const button = (label, onclick, { cls = '', ic, id, aria, type = 'button', pressed, value } = {}) => h('button', {
  type, class: `btn ${cls}`, onclick, id, 'aria-label': aria, 'aria-pressed': pressed === undefined ? null : String(pressed), value,
}, ic && icon(ic), h('span', {}, label));

// A dialog that removes itself. build(close) returns the content.
export function sheet(title, build, { alert = false, onclosed } = {}) {
  const id = `t${Math.random().toString(36).slice(2)}`;
  const box = h('dialog', { class: 'sheet', 'aria-labelledby': id, role: alert ? 'alertdialog' : null });
  const close = () => box.close();
  box.append(h('h2', { id }, title), ...[build(close)].flat(3).filter(Boolean));
  box.addEventListener('close', () => { box.remove(); onclosed?.(); });
  document.body.append(box);
  box.showModal();
  return box;
}
let toastTimer;
export function toast(message, action) {
  const area = document.getElementById('toast');
  clearTimeout(toastTimer);
  area.replaceChildren(h('span', {}, message), action ? button(action.label, () => { area.replaceChildren(); action.run(); }, { cls: 'toast-btn' }) : '');
  toastTimer = setTimeout(() => area.replaceChildren(), action ? 10000 : 5000);
}
export function download(name, type, content) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
