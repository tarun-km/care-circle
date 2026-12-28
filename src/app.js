import * as C from './core.js';
import * as K from './crypto.js';
import * as store from './store.js';
import { isMedia, syncMedia, syncState } from './sync.js';
import { LANGS, SPEECH, translator } from './strings.js';
import { demo } from './demo.js';
import { arc, button, download, h, icon, sheet, toast } from './ui.js';

// ---------- state ----------
const blank = () => ({ device: C.newId('dev'), me: '', lang: pickLang(), size: 1, circle: null, uploaded: [], notified: [], checkins: [], demo: false, started: false });
function pickLang() {
  const code = (navigator.language || 'en').slice(0, 2);
  return code in LANGS ? code : 'en';
}
let state = C.createState();
let media = {};
let local = blank();
let tab = 'today';
let t = translator('en');
let pos = { etag: null, synced: null }; // where the last sync left off
let syncStatus = 'wait';
let syncedAt = 0;

const locale = () => `${SPEECH[local.lang]}-u-nu-latn`;
const fmt = {
  time: (d) => new Date(d).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }),
  day: (day) => new Date(C.at(day, '12:00')).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' }),
  weekday: (n) => new Date(2026, 1, 1 + n).toLocaleDateString(locale(), { weekday: 'long' }), // 1 Feb 2026 is a Sunday
  near: (day) => (day === C.dayKey(new Date()) ? t('v_today') : day === C.addDays(C.dayKey(new Date()), 1) ? t('v_tomorrow') : fmt.day(day)),
  when: (ms) => (C.dayKey(ms) === C.dayKey(new Date()) ? fmt.time(ms) : `${fmt.day(C.dayKey(ms))}, ${fmt.time(ms)}`),
};
const nameOf = (id) => state.records[id]?.name || C.get(state, id)?.name || '?';
const about = (field) => C.get(state, `about:${field}`)?.value || '';

// ---------- saving; other tabs of the same phone are told to merge ----------
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('care-circle') : null;
channel?.addEventListener('message', async ({ data }) => {
  if (data === 'erased') return location.reload();
  const saved = await store.load('state');
  if (!saved) return;
  media = { ...media, ...(await store.load('media')) };
  state = C.merge(state, saved);
  render();
});
let saving = Promise.resolve();
function persist(...keys) {
  const all = { state, media, local };
  saving = saving.then(async () => {
    try {
      for (const k of keys) await store.save(k, all[k]);
      if (keys.includes('state')) channel?.postMessage('changed');
    } catch { toast(t('save_fail')); }
  });
  return saving;
}
function commit(next) {
  state = next;
  persist('state');
  render();
  scheduleSync(800);
}
const put = (r) => commit(C.put(state, r, Date.now(), local.device));
const setLocal = (more) => { local = { ...local, ...more }; persist('local'); };

// ---------- sync ----------
let syncTimer; let syncing = false; let again = false;
function scheduleSync(ms) { clearTimeout(syncTimer); syncTimer = setTimeout(sync, ms); }
async function sync() {
  if (!local.circle || local.demo) return;
  if (!K.available()) { syncStatus = 'none'; return; }
  if (syncing) { again = true; return; }
  syncing = true;
  const before = syncStatus;
  try {
    const { circle } = local;
    const r = await syncState({ circle, ...pos, getState: () => state });
    if (local.circle !== circle) return;
    const merged = C.merge(state, r.merged);
    const changed = !C.sameState(merged, state);
    pos = { etag: r.etag, synced: r.merged };
    if (changed) { state = merged; persist('state'); }
    if (r.fresh) setLocal({ uploaded: [] });
    const m = await syncMedia({ circle, state, media, uploaded: local.uploaded });
    if (Object.keys(m.got).length) { media = { ...media, ...m.got }; persist('media'); }
    if (m.sent.length) setLocal({ uploaded: [...new Set([...local.uploaded, ...m.sent])] });
    syncStatus = 'ok';
    syncedAt = Date.now();
    if (changed || Object.keys(m.got).length || before !== 'ok') { render(); tick(); }
  } catch (e) {
    syncStatus = 'wait';
    if (before !== 'wait') render();
    console.warn('sync:', e.message);
  } finally {
    syncing = false;
    scheduleSync(again ? 300 : document.hidden ? 120000 : 20000);
    again = false;
  }
}

// ---------- reminders (only while the app is open) ----------
async function notify(title, body, tag) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, tag, icon: 'icon.svg', requireInteraction: true });
    else new Notification(title, { body, tag });
  } catch (e) { console.warn('notify:', e.message); }
}
function reminderText(r) {
  const duty = C.dutyChain(state, C.dayKey(Date.now()))[0];
  const vars = { item: r.item.name, time: fmt.time(r.due), duty: duty?.name };
  return t(r.passedOn ? 'rem_passed' : 'rem_yours', vars);
}
function tick() {
  if (!local.started) return;
  const now = Date.now();
  const fresh = [
    ...C.remindersFor(state, local.me, now).map((r) => ({ key: r.key, title: t('rem_title'), body: reminderText(r) })),
    ...C.visitReminders(state, now).map((r) => ({
      key: r.key, title: t('visits'), body: t('rem_visit', { title: r.visit.title, day: fmt.near(r.visit.day), time: fmt.time(C.at(r.visit.day, r.visit.time)) }),
    })),
    ...C.doubleDoses(state, now - 86400000).map((p) => ({ key: p.second.id, title: t('dd_title'), body: ddText(p) })),
  ].filter((r) => !local.notified.includes(r.key));
  if (!fresh.length) return;
  setLocal({ notified: [...local.notified, ...fresh.map((r) => r.key)].slice(-300) });
  for (const r of fresh) notify(r.title, r.body, r.key);
}

// ---------- speech ----------
function speak(text) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = SPEECH[local.lang];
  const voice = speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-').startsWith(local.lang));
  if (voice) u.voice = voice;
  u.rate = 0.9;
  speechSynthesis.speak(u);
}

// ---------- forms ----------
let fieldId = 0;
function field(label, control, hint) {
  fieldId += 1;
  control.id ||= `f${fieldId}`;
  const hintId = `${control.id}-hint`;
  if (hint) control.setAttribute('aria-describedby', hintId);
  return h('div', { class: 'field' }, h('label', { for: control.id }, label), hint && h('p', { class: 'hint', id: hintId }, hint), control);
}
const input = (name, value = '', props = {}) => h('input', { name, type: 'text', autocomplete: 'off', maxlength: 100, value, ...props });
const area = (name, value = '', props = {}) => h('textarea', { name, rows: 3, maxlength: 1000, value, ...props });
const select = (name, options, value) => h('select', { name, value: null }, options.map(([v, label]) => h('option', { value: v, selected: v === value }, label)));
function choices(name, legend, options, value) {
  return h('fieldset', { class: 'choices' }, h('legend', {}, legend), options.map(([v, label]) => h('label', { class: 'choice' },
    h('input', { type: 'radio', name, value: v, checked: v === value }), h('span', {}, label))));
}
function form(title, fields, onsave, { save = t('save'), extra } = {}) {
  sheet(title, (close) => h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      const missing = [...e.target.elements].find((el) => el.required && !el.value.trim());
      if (missing) { missing.setCustomValidity(t('needed')); missing.reportValidity(); missing.setCustomValidity(''); return; }
      const data = Object.fromEntries([...new FormData(e.target)].map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
      if (onsave(data, e.target) !== false) close();
    },
    novalidate: true,
  }, fields, h('div', { class: 'row end' }, extra?.(close), button(t('cancel'), close), button(save, null, { cls: 'primary', type: 'submit' }))));
}
function confirmBox(title, text, yes, run, cls = 'danger') {
  sheet(title, (close) => [text && h('p', {}, text), h('div', { class: 'row end' },
    button(t('cancel'), close), button(yes, () => { close(); run(); }, { cls }))], { alert: true });
}
const deleteButton = (id, name) => (close) => button(t('del'), () => confirmBox(t('del'), t('del_sure', { name }), t('del'), () => {
  close();
  commit(C.remove(state, id, Date.now(), local.device));
}), { cls: 'quiet-danger' });

// ---------- today ----------
function log(item, slot, more = {}) {
  const r = C.record(state, { item: item.id, slot, by: local.me, ...more }, Date.now(), local.device);
  if (r.warning) return guardBox(item, slot, r.warning);
  commit(r.state);
  toast(t('recorded', { name: item.name }), { label: t('undo'), run: () => commit(C.takeBack(state, r.log.id, local.me, Date.now(), local.device)) });
}
function guardBox(item, slot, { why, log: last }) {
  const vars = last ? { name: nameOf(last.by), time: fmt.when(last.at), mins: Math.max(0, Math.round((Date.now() - last.at) / 60000)) } : { time: fmt.time(C.at(C.dayKey(Date.now()), slot)) };
  const text = t(`g_${why}`, vars);
  navigator.vibrate?.([120, 80, 120]);
  sheet(t('g_title'), (close) => [
    h('p', { class: 'strong' }, [item.name, item.dose].filter(Boolean).join(', ')), h('p', { class: 'big' }, text),
    item.kind === 'medicine' && h('p', {}, t('g_advice')),
    h('div', { class: 'stack' }, button(t('g_stop'), close, { cls: 'primary wide' }),
      button(t('g_force'), () => { close(); log(item, slot, { force: true }); }, { cls: 'wide' }), button(t('listen'), () => speak(text), { cls: 'plain', ic: 'speak' })),
  ], { alert: true }).classList.add('warn');
}
function skipBox(s) {
  sheet(t('why_not'), (close) => [h('p', { class: 'strong' }, s.item.name), h('div', { class: 'stack' },
    ['refused', 'asleep', 'unwell', 'out', 'other'].map((k) => button(t(`why_${k}`), () => { close(); log(s.item, s.slot, { status: 'skipped', reason: t(`why_${k}`) }); }, { cls: 'wide' })),
    button(t('cancel'), close, { cls: 'plain' }))]);
}
function undoBox(l, item) {
  confirmBox(t('undo'), t('undo_sure', { name: item.name, who: nameOf(l.by), time: fmt.time(l.at) }), t('undo'),
    () => commit(C.takeBack(state, l.id, local.me, Date.now(), local.device)));
}
const ddText = (p) => t('dd_text', { item: p.item.name, a: nameOf(p.first.by), atime: fmt.when(p.first.at), b: nameOf(p.second.by), btime: fmt.when(p.second.at) });

function slotRow(s) {
  const { item } = s;
  const time = fmt.time(s.due);
  const vars = { name: item.name, time };
  const key = `${item.id}-${s.slot.replace(':', '')}`;
  return h('li', { class: `tile slot is-${s.status}` },
    h('div', { class: 'slot-mark' }, icon(s.status === 'done' ? 'check' : s.status === 'skipped' ? 'cross' : item.kind)),
    h('div', { class: 'slot-text' },
      h('p', { class: 'slot-time' }, time, h('span', { class: 'chip' }, t(`st_${s.status}`))),
      h('h3', {}, item.name), (item.dose || item.note) && h('p', { class: 'soft' }, [item.dose, item.note].filter(Boolean).join(' · ')),
      s.log && h('p', { class: 'soft who' }, t('by_at', { name: nameOf(s.log.by), time: fmt.time(s.log.at) }), s.log.reason && ` · ${s.log.reason}`)),
    h('div', { class: 'slot-act' }, s.log
      ? button(t('undo'), () => undoBox(s.log, item), { cls: 'plain', aria: t('undo_label', vars), id: `u-${key}` })
      : [button(t('mark_done'), () => log(item, s.slot), { cls: s.status === 'later' ? '' : 'primary', aria: t('mark_label', vars), id: `d-${key}` }),
        s.status !== 'later' && button(t('not_done'), () => skipBox(s), { cls: 'plain', aria: t('not_done_label', vars), id: `n-${key}` })]));
}
function todayView(now) {
  const day = C.dayKey(now);
  const slots = C.slotsForDay(state, day, now);
  const done = slots.filter((s) => s.status === 'done').length;
  const late = slots.filter((s) => s.status === 'late').length;
  const next = slots.find((s) => !s.log);
  const duty = C.onDuty(state, day);
  const lastLog = C.list(state, 'log').filter((l) => !l.voidBy && l.day === day).sort((a, b) => b.at - a.at)[0];
  const nextText = next ? `${t('hero_next')}: ${next.item.name}, ${fmt.time(next.due)}` : t('hero_clear');
  const progress = slots.length ? t('hero_done', { done, total: slots.length }) : t('hero_empty');
  const double = C.doubleDoses(state, now - 2 * 86400000);
  const mine = C.remindersFor(state, local.me, now).filter((r) => r.passedOn);
  const visit = C.visits(state, now).upcoming.find((v) => v.day <= C.addDays(day, 1));
  const parts = [['morning', 0, 12], ['afternoon', 12, 17], ['evening', 17, 20], ['night', 20, 24]];
  const notes = C.list(state, 'note').filter((n) => n.at > now - 2 * 86400000).sort((a, b) => b.at - a.at);
  const needed = C.asNeeded(state);
  return [
    h('section', { class: 'hero' },
      h('div', { class: 'hero-top' }, h('div', {}, h('p', { class: 'hero-day' }, fmt.day(day)), h('h1', {}, progress)),
        slots.length > 0 && h('div', { class: 'dial' }, arc(done / slots.length), h('span', { 'aria-hidden': 'true' }, `${done}/${slots.length}`))),
      slots.length > 0 && h('p', { class: 'hero-next' }, nextText, late > 0 && h('span', { class: 'chip late' }, t('hero_late', { n: late }))),
      h('div', { class: 'hero-foot' }, h('p', {}, duty ? t('duty', { name: duty.name }) : t('duty_none')), lastLog && h('p', {}, t('last_seen', { name: nameOf(lastLog.by), time: fmt.time(lastLog.at) }))),
      button(t('listen'), () => speak([progress, slots.length ? nextText : '', late ? t('hero_late', { n: late }) : '', duty ? t('duty', { name: duty.name }) : ''].filter(Boolean).join('. ')), { cls: 'on-dark', ic: 'speak', id: 'listen' })),
    !C.list(state, 'item').length && button(t('item_add'), () => itemForm(), { cls: 'primary wide', ic: 'plus', id: 'first-item' }),
    double.map((p) => h('section', { class: 'tile danger', role: 'alert' }, h('h2', {}, icon('alert'), t('dd_title')), h('p', {}, ddText(p)), h('div', { class: 'row' },
      button(t('dd_checked'), () => put({ ...p.second, checked: true }), { cls: 'light', id: `c-${p.second.id}` }),
      button(t('dd_wrong'), () => undoBox(p.second, p.item), { cls: 'light', id: `w-${p.second.id}` })))),
    mine.length > 0 && h('section', { class: 'tile amber' }, h('h2', {}, icon('alert'), t('rem_title')), mine.map((r) => h('p', {}, reminderText(r)))),
    visit && h('section', { class: 'tile blue' }, h('h2', {}, icon('visits'), `${fmt.near(visit.day)}, ${fmt.time(C.at(visit.day, visit.time))}`),
      h('p', { class: 'strong' }, visit.title), visit.bring && h('p', {}, `${t('v_bring')}: ${visit.bring}`), h('p', {}, visit.escort ? t('v_going', { name: nameOf(visit.escort) }) : t('v_nobody'))),
    parts.map(([key, from, to]) => {
      const rows = slots.filter((s) => +s.slot.slice(0, 2) >= from && +s.slot.slice(0, 2) < to);
      return rows.length > 0 && h('section', {}, h('h2', { class: 'part' }, t(`part_${key}`)), h('ul', { class: 'list' }, rows.map(slotRow)));
    }),
    needed.length > 0 && h('section', {}, h('h2', { class: 'part' }, t('when_needed')), h('ul', { class: 'list' }, needed.map((item) => {
      const last = C.lastDone(state, item.id);
      return h('li', { class: 'tile slot is-later' }, h('div', { class: 'slot-mark' }, icon('medicine')), h('div', { class: 'slot-text' }, h('h3', {}, item.name),
        h('p', { class: 'soft' }, [item.dose, item.gap && t('i_every', { h: +(item.gap / 60).toFixed(1) })].filter(Boolean).join(' · ')),
        h('p', { class: 'soft who' }, last ? t('last_given', { name: nameOf(last.by), when: fmt.when(last.at) }) : t('never_given'))),
      h('div', { class: 'slot-act' }, button(t('mark_done'), () => log(item, ''), { aria: t('give_label', { name: item.name }), id: `g-${item.id}` })));
    }))),
    h('section', {}, h('div', { class: 'part-row' }, h('h2', { class: 'part' }, t('notes')), button(t('note_add'), () => form(t('note_add'), [field(t('note_text'), area('text', '', { required: true }))],
      (d) => put({ id: C.newId('note'), type: 'note', text: d.text, by: local.me, at: Date.now() })), { ic: 'plus', id: 'add-note' })),
    notes.map((n) => h('div', { class: 'tile note' }, h('p', {}, n.text), h('div', { class: 'part-row' }, h('p', { class: 'soft' }, t('by_at', { name: nameOf(n.by), time: fmt.when(n.at) })),
      n.by === local.me && button(t('del'), () => confirmBox(t('del'), t('del_sure', { name: n.text.slice(0, 40) }), t('del'), () => commit(C.remove(state, n.id, Date.now(), local.device))), { cls: 'plain', id: `x-${n.id}` }))))),
  ];
}

// ---------- visits ----------
function visitForm(v) {
  const today = C.dayKey(Date.now());
  form(v ? t('edit') : t('visit_add'), [
    field(t('v_title'), input('title', v?.title, { required: true, maxlength: 120 })),
    h('div', { class: 'two' }, field(t('v_day'), input('day', v?.day || C.addDays(today, 1), { type: 'date', required: true })), field(t('v_time'), input('time', v?.time || '10:00', { type: 'time', required: true }))),
    field(t('v_place'), input('place', v?.place, { maxlength: 200 })), field(t('v_bring'), area('bring', v?.bring, { maxlength: 500 })),
    field(t('v_escort'), select('escort', [['', t('none')], ...C.members(state).map((m) => [m.id, m.name])], v?.escort || '')),
  ], (d) => put({ id: v?.id || C.newId('v'), type: 'visit', result: '', ...v, ...d }), { extra: v && deleteButton(v.id, v.title) });
}
function visitCard(v, past) {
  const when = `${fmt.near(v.day)}, ${fmt.time(C.at(v.day, v.time))}`;
  return h('li', { class: 'tile visit' },
    h('p', { class: 'visit-when' }, when, v.result && h('span', { class: 'chip' }, t(v.result === 'attended' ? 'v_went' : 'v_missed'))), h('h3', {}, v.title), v.place && h('p', {}, v.place),
    v.bring && h('p', { class: 'bring' }, h('strong', {}, t('v_bring')), h('br'), v.bring),
    !v.result && h('p', { class: v.escort ? 'ok-line' : 'warn-line' }, icon(v.escort ? 'check' : 'alert'), v.escort ? t('v_going', { name: nameOf(v.escort) }) : t('v_nobody')),
    h('div', { class: 'row' },
      !v.escort && !past && button(t('v_igo'), () => put({ ...v, escort: local.me }), { cls: 'primary', id: `go-${v.id}` }),
      !past && button(t('v_calendar'), () => download('care-circle-visit.ics', 'text/calendar', C.visitToIcs(v, Date.now())), { ic: 'visits', id: `ics-${v.id}` }),
      !v.result && C.at(v.day, v.time) <= Date.now() && [button(t('v_went'), () => put({ ...v, result: 'attended' }), { cls: 'primary', id: `w-${v.id}` }), button(t('v_missed'), () => put({ ...v, result: 'missed' }), { id: `m-${v.id}` })],
      button(t('edit'), () => visitForm(v), { cls: 'plain', aria: `${t('edit')}: ${v.title}`, id: `e-${v.id}` })));
}
function visitsView(now) {
  const { upcoming, past } = C.visits(state, now);
  return [
    h('div', { class: 'head' }, h('h1', {}, t('visits')), button(t('visit_add'), () => visitForm(), { cls: 'primary', ic: 'plus', id: 'add-visit' })),
    upcoming.length ? h('ul', { class: 'list' }, upcoming.map((v) => visitCard(v))) : h('p', { class: 'tile empty' }, t('visit_none')),
    past.length > 0 && h('section', {}, h('h2', { class: 'part' }, t('v_past')), h('ul', { class: 'list' }, past.slice(0, 20).map((v) => visitCard(v, true)))),
  ];
}

// ---------- people cards ----------
const photoOf = (card, cls = 'photo') => (isMedia(media[card.photo])
  ? h('img', { class: cls, src: media[card.photo], alt: '' }) : h('div', { class: `${cls} letter`, 'aria-hidden': 'true' }, [...card.name][0]));
let player;
function hear(card) {
  player?.pause();
  if (isMedia(media[card.voice])) { player = new Audio(media[card.voice]); player.play().catch((e) => console.warn(e.message)); } else speak(t('p_say', { name: card.name, relation: card.relation }));
}
async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = h('canvas', { width: 480, height: 480 });
    canvas.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 480, 480);
    return canvas.toDataURL('image/jpeg', 0.75);
  } finally { URL.revokeObjectURL(url); }
}
function voiceControl(start) {
  let data = start; let rec; let timer; let stream;
  const status = h('p', { class: 'hint', role: 'status' });
  const stop = () => { clearTimeout(timer); if (rec?.state === 'recording') rec.stop(); stream?.getTracks().forEach((x) => x.stop()); };
  const toggle = button(t('p_record'), async () => {
    if (rec?.state === 'recording') return stop();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = [];
      rec = new MediaRecorder(stream, { audioBitsPerSecond: 24000 });
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => {
        const reader = new FileReader();
        reader.onload = () => { data = reader.result; draw(); };
        reader.readAsDataURL(new Blob(chunks, { type: rec.mimeType }));
      };
      rec.start();
      timer = setTimeout(stop, 15000);
      status.textContent = t('p_recording');
      toggle.querySelector('span').textContent = t('p_stop');
    } catch { status.textContent = t('p_mic_fail'); }
  });
  const drop = button(t('p_remove_voice'), () => { data = ''; draw(); }, { cls: 'plain' });
  function draw() {
    status.textContent = t(data ? 'p_voice_yes' : 'p_voice_no');
    toggle.querySelector('span').textContent = t('p_record');
    drop.hidden = !data;
  }
  draw();
  return { node: h('fieldset', { class: 'field' }, h('legend', {}, t('p_voice')), status, h('div', { class: 'row' }, toggle, drop)), get: () => data, stop };
}
function cardForm(card) {
  let photo = media[card?.photo] || '';
  const preview = h('div', { class: 'preview' });
  const draw = () => preview.replaceChildren(photo ? h('img', { class: 'photo', src: photo, alt: '' }) : '');
  draw();
  const problem = h('p', { class: 'hint', role: 'status' });
  const file = h('input', { type: 'file', accept: 'image/*', onchange: async (e) => {
    if (!e.target.files[0]) return;
    try { photo = await shrinkPhoto(e.target.files[0]); problem.textContent = ''; draw(); } catch { problem.textContent = t('p_photo_fail'); }
  } });
  const voice = voiceControl(media[card?.voice] || '');
  const keep = (data, old) => {
    if (!data) return '';
    if (data === media[old]) return old;
    const id = C.newId('m');
    media = { ...media, [id]: data };
    return id;
  };
  form(card ? t('edit') : t('p_add'), [
    field(t('p_name'), input('name', card?.name, { required: true, maxlength: 60 })), field(t('p_relation'), input('relation', card?.relation), t('p_relation_hint')),
    field(t('p_photo'), file), preview, problem, voice.node,
  ], (d) => {
    voice.stop();
    const next = { id: card?.id || C.newId('card'), type: 'card', order: card?.order ?? Date.now(), name: d.name, relation: d.relation, photo: keep(photo, card?.photo), voice: keep(voice.get(), card?.voice) };
    persist('media');
    put(next);
  }, { extra: card && deleteButton(card.id, card.name) });
}
const cards = () => C.list(state, 'card').sort((a, b) => a.order - b.order);
function showCards(start = 0) {
  let i = start;
  const all = cards();
  const box = h('dialog', { class: 'full', 'aria-label': t('people') });
  const draw = (focus) => {
    const c = all[i];
    box.replaceChildren(h('div', { class: 'full-top' }, button(t('close'), () => box.close(), { cls: 'on-dark' })),
      h('div', { class: 'full-card', 'aria-live': 'polite' }, photoOf(c, 'photo huge'), h('p', { class: 'full-name' }, c.name), h('p', { class: 'full-rel' }, c.relation)),
      button(t('p_hear', { name: c.name }), () => hear(c), { cls: 'lime wide', ic: 'speak' }),
      all.length > 1 ? h('div', { class: 'full-nav' }, button(t('p_prev'), () => { i = (i + all.length - 1) % all.length; draw(0); }, { cls: 'on-dark', id: 'f-0' }), button(t('p_next'), () => { i = (i + 1) % all.length; draw(1); }, { cls: 'on-dark', id: 'f-1' })) : '');
    if (focus !== undefined) document.getElementById(`f-${focus}`)?.focus();
  };
  box.addEventListener('close', () => { box.remove(); player?.pause(); window.speechSynthesis?.cancel(); });
  draw();
  document.body.append(box);
  box.showModal();
}
function peopleView() {
  const all = cards();
  return [
    h('div', { class: 'head' }, h('div', {}, h('h1', {}, t('people')), h('p', { class: 'soft' }, t('people_intro'))), button(t('p_add'), () => cardForm(), { ic: 'plus', id: 'add-card' })),
    all.length > 0 && button(t('people_show'), () => showCards(), { cls: 'primary wide', id: 'show-cards' }),
    all.length ? h('ul', { class: 'cards' }, all.map((c, i) => h('li', { class: 'tile person' },
      h('button', { type: 'button', class: 'person-open', id: `o-${c.id}`, onclick: () => showCards(i) }, photoOf(c), h('span', { class: 'person-name' }, c.name), h('span', { class: 'soft' }, c.relation)),
      button(t('edit'), () => cardForm(c), { cls: 'plain', aria: `${t('edit')}: ${c.name}`, id: `e-${c.id}` })))) : h('p', { class: 'tile empty' }, t('people_none')),
  ];
}

// ---------- about me ----------
function aboutForm() {
  const short = ['name', 'callMe', 'age', 'languages', 'doctor'];
  form(t('about_edit'), C.ABOUT_FIELDS.map((f) => field(t(`f_${f}`), short.includes(f) ? input(f, about(f), { maxlength: 200 }) : area(f, about(f)))), (d) => {
    let next = state;
    for (const f of C.ABOUT_FIELDS) if (d[f] !== about(f)) next = C.put(next, { id: `about:${f}`, type: 'about', value: d[f] }, Date.now(), local.device);
    commit(next);
  });
}
function aboutView(now) {
  const box = (f, cls = '') => h('div', { class: `fact ${cls} ${about(f) ? '' : 'blank'}` }, h('h3', {}, t(`f_${f}`)), h('p', {}, about(f) || t('about_empty')));
  const meds = C.list(state, 'item').filter((i) => i.kind === 'medicine').sort((a, b) => a.name.localeCompare(b.name));
  return [
    h('div', { class: 'head no-print' }, h('div', {}, h('h1', {}, t('about')), h('p', { class: 'soft' }, t('about_intro')))),
    h('div', { class: 'row no-print' }, button(t('about_print'), () => window.print(), { cls: 'primary', id: 'print' }), button(t('about_edit'), aboutForm, { id: 'edit-about' })),
    h('article', { class: 'passport' },
      h('header', {}, h('p', {}, t('about')), h('h2', {}, about('name') || t('about_empty')), h('p', {}, [about('callMe') && `${t('f_callMe')}: ${about('callMe')}`, about('age') && `${t('f_age')}: ${about('age')}`].filter(Boolean).join(' · '))),
      h('div', { class: 'facts' }, box('allergies', 'red'), box('communication', 'key'), box('conditions'), box('languages'), box('senses'), box('upsets'), box('calms'), box('routine'), box('eating'), box('moving')),
      h('div', { class: 'facts' },
        h('div', { class: 'fact' }, h('h3', {}, t('about_meds')), meds.length ? h('ul', {}, meds.map((i) => h('li', {}, [i.name, i.dose, i.times.length ? i.times.map((x) => fmt.time(C.at('2026-01-01', x))).join(', ') : t('when_needed'), i.note].filter(Boolean).join(' · ')))) : h('p', {}, t('about_empty'))),
        h('div', { class: 'fact' }, h('h3', {}, t('about_contacts')), h('ul', {}, C.members(state).filter((m) => m.phone).map((m) => h('li', {}, [m.name, m.role, m.phone].filter(Boolean).join(' · ')))), h('h3', {}, t('f_doctor')), h('p', {}, about('doctor') || t('about_empty')))),
      h('footer', {}, h('p', {}, t('about_note')), h('p', {}, `${t('about_updated', { day: fmt.day(C.dayKey(now)) })}. ${t('about_kept')}`))),
  ];
}

// ---------- more ----------
function itemForm(item) {
  const times = h('div', { class: 'stack' });
  const addTime = (value = '') => {
    const row = h('div', { class: 'time-row' }, h('input', { type: 'time', name: 'time', value, 'aria-label': t('v_time') }), button('×', () => { row.remove(); }, { aria: t('i_time_del', { time: value }) }));
    times.append(row);
    return row;
  };
  (item ? item.times : ['']).forEach(addTime);
  const medicineOnly = h('div', {}, field(t('i_dose'), input('dose', item?.dose), t('i_dose_hint')),
    field(t('i_gap'), input('gap', item?.gap ? String(item.gap / 60) : '', { type: 'number', min: 0, max: 72, step: 0.5, inputmode: 'decimal' }), t('i_gap_hint')));
  const kind = choices('kind', t('i_kind'), C.KINDS.map((k) => [k, t(`kind_${k}`)]), item?.kind || 'medicine');
  const show = () => { medicineOnly.hidden = kind.querySelector(':checked').value !== 'medicine'; };
  kind.addEventListener('change', show);
  show();
  form(item ? t('edit') : t('item_add'), [kind, field(t('i_name'), input('name', item?.name, { required: true })), medicineOnly,
    h('fieldset', { class: 'field' }, h('legend', {}, t('i_times')), h('p', { class: 'hint' }, t('i_times_hint')), times, button(t('i_time_add'), () => addTime().querySelector('input').focus(), { ic: 'plus' })),
    field(t('i_note'), input('note', item?.note, { maxlength: 300 }))], (d, el) => {
    const list = [...new Set(new FormData(el).getAll('time').filter(Boolean))].sort();
    if (d.kind !== 'medicine' && !list.length) { const box = times.querySelector('input') || addTime().querySelector('input'); box.setCustomValidity(t('needed')); box.reportValidity(); box.setCustomValidity(''); return false; }
    const med = d.kind === 'medicine';
    put({ id: item?.id || C.newId('i'), type: 'item', kind: d.kind, name: d.name, note: d.note, times: list, dose: med ? d.dose : '', gap: med ? Math.round((Number(d.gap) || 0) * 60) : 0, created: item?.created ?? Date.now() });
  }, { extra: item && deleteButton(item.id, item.name) });
}
function memberForm(m) {
  form(m ? t('edit') : t('m_add'), [field(t('p_name'), input('name', m?.name, { required: true, maxlength: 60 })), field(t('m_role'), input('role', m?.role, { maxlength: 60 }), t('m_role_hint')), field(t('m_phone'), input('phone', m?.phone, { type: 'tel', maxlength: 30 }))],
    (d) => put({ id: m?.id || C.newId('mem'), type: 'member', order: m?.order ?? Date.now(), ...d }),
    { extra: m && ((close) => (m.id === local.me ? h('p', { class: 'hint' }, t('m_last')) : deleteButton(m.id, m.name)(close))) });
}
function rotaForm() {
  const opts = [['', t('rota_none')], ...C.members(state).map((m) => [m.id, m.name])];
  form(t('rota'), [h('p', {}, t('rota_text', { n: C.REMINDER_STEP })), [1, 2, 3, 4, 5, 6, 0].map((n) => field(fmt.weekday(n), select(`d${n}`, opts, C.get(state, `rota:${n}`)?.member || '')))], (d) => {
    let next = state;
    for (let n = 0; n < 7; n += 1) if (d[`d${n}`] !== (C.get(state, `rota:${n}`)?.member || '')) next = C.put(next, { id: `rota:${n}`, type: 'rota', member: d[`d${n}`] }, Date.now(), local.device);
    commit(next);
  });
}
function weekBox() {
  sheet(t('week'), (close) => [C.lastDays(state, Date.now()).map((d) => h('details', { class: 'day' },
    h('summary', {}, h('strong', {}, fmt.day(d.day)), h('span', {}, d.total ? t('w_line', d) : t('w_none'))),
    h('ul', {}, d.logs.map((l) => h('li', { class: l.voidBy ? 'void' : '' }, `${fmt.time(l.at)} · ${nameOf(l.item)} · ${t(`st_${l.status}`)} · ${nameOf(l.by)}${l.reason ? ` (${l.reason})` : ''}${l.voidBy ? ` · ${t('w_back', { name: nameOf(l.voidBy) })}` : ''}`))))),
  h('div', { class: 'row end' }, button(t('close'), close))]);
}
function checkinBox() {
  const opts = ['good', 'mixed', 'hard'].map((k) => [k, t(`ci_${k}`)]);
  form(t('checkin'), [h('p', {}, t('ci_text')), choices('sleep', t('ci_sleep'), opts), choices('time', t('ci_time'), opts), choices('cope', t('ci_cope'), opts), h('p', { class: 'warn-line', id: 'ci-all', role: 'status' })], (d) => {
    const all = [d.sleep, d.time, d.cope];
    if (all.some((x) => !x)) { document.getElementById('ci-all').textContent = t('ci_all'); return false; }
    setLocal({ checkins: [...local.checkins, { at: Date.now(), ...d }].slice(-52) });
    const hard = d.cope === 'hard' || all.filter((x) => x === 'hard').length >= 2 || all.every((x) => x !== 'good');
    setTimeout(() => sheet(t('checkin'), (close) => [h('p', { class: 'big' }, t(hard ? 'ci_help' : 'ci_ok')), hard && h('a', { class: 'btn primary wide', href: 'tel:14416' }, icon('phone'), h('span', {}, t('ci_call'))), hard && h('p', {}, t('ci_urgent')), h('div', { class: 'row end' }, button(t('close'), close))]));
    render();
  }, { save: t('ok') });
}
function inviteBox() {
  if (!local.circle) { setLocal({ circle: K.newCircle() }); }
  sync();
  const link = K.joinLink(location.origin, local.circle);
  const message = t('invite_msg', { link });
  const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
  sheet(t('invite'), (close) => [h('p', { class: 'strong' }, t('invite_text')), isLocal && h('p', { class: 'warn-line' }, t('invite_local')), field(t('join_link'), h('input', { type: 'text', readonly: true, value: link, onfocus: (e) => e.target.select() })),
    h('div', { class: 'row end' }, button(t('close'), close), button(t('invite_copy'), async (e) => { const label = e.currentTarget.querySelector('span'); try { await navigator.clipboard.writeText(link); label.textContent = t('copied'); } catch { /* the field above can be copied by hand */ } }), h('a', { class: 'btn primary', target: '_blank', rel: 'noopener noreferrer', href: `https://wa.me/?text=${encodeURIComponent(message)}` }, icon('send'), h('span', {}, t('invite_send'))))], { onclosed: render });
}
function backupLoad() {
  const file = h('input', { type: 'file', accept: '.json,application/json', onchange: async () => {
    try {
      const raw = JSON.parse(await file.files[0].text());
      const clean = C.sanitize(raw.state);
      for (const [id, data] of Object.entries(raw.media || {})) if (/^m-[0-9a-f]{8,64}$/.test(id) && isMedia(data)) media[id] = data;
      persist('media');
      commit(C.merge(state, clean));
      toast(t('backup_ok'));
    } catch { toast(t('backup_bad')); }
  } });
  file.click();
}
async function erase() {
  clearTimeout(syncTimer);
  await saving;
  await store.clear();
  channel?.postMessage('erased');
  location.assign(location.pathname);
}
const syncText = () => (local.demo ? t('sync_demo') : !local.circle ? t('sync_off') : syncStatus === 'ok' ? t('sync_ok', { time: fmt.time(syncedAt) }) : t(`sync_${syncStatus}`));
function moreView(now) {
  const kinds = C.list(state, 'item').sort((a, b) => C.KINDS.indexOf(a.kind) - C.KINDS.indexOf(b.kind) || (a.times[0] || '99').localeCompare(b.times[0] || '99'));
  const perm = 'Notification' in window ? Notification.permission : 'none';
  const lastCheck = local.checkins.at(-1);
  const line = (main, sub, act) => h('li', { class: 'line' }, h('div', {}, h('p', { class: 'strong' }, main), sub && h('p', { class: 'soft' }, sub)), h('div', { class: 'row' }, act));
  return [
    h('h1', {}, t('more')),
    h('section', { class: 'tile' }, h('a', { class: 'btn primary wide', id: 'whatsapp', target: '_blank', rel: 'noopener noreferrer', href: `https://wa.me/?text=${encodeURIComponent(C.summary(state, now, t, fmt))}` }, icon('send'), h('span', {}, t('share_sum'))), h('p', { class: 'soft' }, t('share_sum_text')),
      h('div', { class: 'row' }, !local.demo && button(t('invite'), inviteBox, { ic: 'people', id: 'invite' }), button(t('week'), weekBox, { ic: 'today', id: 'week' }))),
    h('section', { class: 'tile' }, h('div', { class: 'part-row' }, h('h2', {}, t('meds')), button(t('add'), () => itemForm(), { ic: 'plus', aria: t('item_add'), id: 'add-item' })),
      h('ul', { class: 'lines' }, kinds.map((i) => line(i.name, [t(`kind_${i.kind}`), i.dose, i.times.length ? i.times.map((x) => fmt.time(C.at('2026-01-01', x))).join(', ') : t('when_needed')].filter(Boolean).join(' · '), button(t('edit'), () => itemForm(i), { cls: 'plain', aria: `${t('edit')}: ${i.name}`, id: `e-${i.id}` }))))),
    h('section', { class: 'tile' }, h('div', { class: 'part-row' }, h('h2', {}, t('family')), button(t('add'), () => memberForm(), { ic: 'plus', aria: t('m_add'), id: 'add-member' })),
      h('ul', { class: 'lines' }, C.members(state).map((m) => line(m.id === local.me ? `${m.name} (${t('m_you')})` : m.name, m.role, [m.phone && m.id !== local.me && h('a', { class: 'btn plain round', href: `tel:${m.phone.replace(/[^\d+]/g, '')}`, 'aria-label': t('call', { name: m.name }) }, icon('phone')), button(t('edit'), () => memberForm(m), { cls: 'plain', aria: `${t('edit')}: ${m.name}`, id: `e-${m.id}` })]))),
      button(t('rota'), rotaForm, { ic: 'visits', cls: 'wide', id: 'rota' })),
    h('section', { class: 'tile lilac' }, h('h2', {}, t('checkin')), h('p', {}, t('ci_text')), lastCheck && h('p', { class: 'soft' }, t('ci_last', { day: fmt.day(C.dayKey(lastCheck.at)) })), button(t('ci_open'), checkinBox, { id: 'checkin' })),
    h('section', { class: 'tile' }, h('h2', {}, t('settings')), langPicker(), h('div', { class: 'choices', role: 'group', 'aria-label': t('set_size') }, h('p', { class: 'strong' }, t('set_size')), [1, 2, 3].map((n) => button(t(`size_${n}`), () => { setLocal({ size: n }); render(); }, { pressed: local.size === n, id: `size-${n}` }))),
      h('ul', { class: 'lines' }, line(t('set_alerts'), perm === 'granted' ? t('alerts_are_on') : perm === 'denied' ? t('alerts_blocked') : perm === 'none' ? t('alerts_no') : '', perm === 'default' && button(t('alerts_on'), async () => { await Notification.requestPermission(); render(); }, { id: 'alerts' })),
        line(t('sync'), syncText(), local.circle && !local.demo && button(t('sync_now'), sync, { id: 'sync' })),
        line(t('backup'), t('backup_text'), [button(t('backup_save'), () => download(`care-circle-${C.dayKey(now)}.json`, 'application/json', JSON.stringify({ state, media })), { id: 'save-copy' }), button(t('backup_load'), backupLoad, { id: 'load-copy' })])),
      button(t(local.demo ? 'erase_demo' : 'erase'), () => (local.demo ? erase() : confirmBox(t('erase'), t('erase_sure'), t('erase'), erase)), { cls: 'quiet-danger', id: 'erase' })),
    h('p', { class: 'draft' }, t('draft')),
  ];
}
const langPicker = () => h('div', { class: 'choices', role: 'group', 'aria-label': 'Language' }, h('p', { class: 'strong' }, t('set_lang')), Object.entries(LANGS).map(([code, label]) => {
  const b = button(label, () => { setLocal({ lang: code }); if (local.demo) { ({ state, media } = demo(new Date(), code)); persist('state', 'media'); } render(); }, { pressed: local.lang === code, id: `lang-${code}` });
  b.lang = code;
  return b;
}));

// ---------- first start and joining ----------
function startDemo(lang = local.lang) {
  const d = demo(new Date(), lang);
  ({ state, media } = d);
  local = { ...local, lang, me: d.me, demo: true, started: true, circle: null };
  persist('state', 'media', 'local');
  render();
}
function newCircleForm() {
  form(t('start_new'), [field(t('person_name'), input('person', '', { required: true, maxlength: 80 })), field(t('your_name'), input('name', '', { required: true, maxlength: 60 }))], (d) => {
    const me = C.newId('mem');
    let s = C.put(C.createState(), { id: 'circle', type: 'circle', name: d.person }, Date.now(), local.device);
    s = C.put(s, { id: 'about:callMe', type: 'about', value: d.person }, Date.now(), local.device);
    s = C.put(s, { id: me, type: 'member', name: d.name, role: '', phone: '', order: Date.now() }, Date.now(), local.device);
    setLocal({ me, started: true });
    commit(s);
  });
}
async function join(circle) {
  const box = sheet(t('join_title'), () => h('p', { role: 'status' }, t('join_wait')));
  try {
    if (!K.available()) throw new Error('needs-https');
    const r = await syncState({ circle, etag: null, getState: C.createState });
    if (!Object.keys(r.merged.records).length) throw new Error('empty');
    box.close();
    const finish = (s, me) => {
      pos = { etag: r.etag, synced: r.merged };
      media = {};
      local = { ...local, me, circle, demo: false, started: true, uploaded: [], notified: [] };
      persist('media', 'local');
      commit(s);
      sync();
    };
    sheet(t('join_who'), (close) => h('div', { class: 'stack' }, C.members(r.merged).map((m) => button(m.name, () => { close(); finish(r.merged, m.id); }, { cls: 'wide' })),
      button(t('join_new'), () => { close(); form(t('join_title'), [field(t('your_name'), input('name', '', { required: true, maxlength: 60 }))], (d) => {
        const me = C.newId('mem');
        finish(C.put(r.merged, { id: me, type: 'member', name: d.name, role: '', phone: '', order: Date.now() }, Date.now(), local.device), me);
      }); }, { cls: 'primary wide', ic: 'plus' })));
  } catch (e) {
    console.warn('join:', e.message);
    box.close();
    sheet(t('join_title'), (close) => [h('p', {}, t(K.available() ? 'join_fail' : 'sync_none')), h('div', { class: 'row end' }, button(t('close'), close))]);
  }
}
function openJoin(value) {
  const circle = K.parseJoin(value);
  if (!circle) { toast(t('join_bad')); return false; }
  if (local.started && !local.demo) {
    if (local.circle?.room !== circle.room) sheet(t('join_title'), (close) => [h('p', {}, t('join_have')), h('div', { class: 'row end' }, button(t('close'), close))]);
    return true;
  }
  join(circle);
  return true;
}
const startView = () => [h('section', { class: 'hero start' }, icon('people'), h('h1', {}, t('app')), h('p', {}, t('start_lead'))),
  h('section', { class: 'stack' }, button(t('start_new'), newCircleForm, { cls: 'primary wide', id: 'start-new' }), button(t('start_join'), () => form(t('join_title'), [field(t('join_link'), input('link', '', { required: true, maxlength: 500 }))], (d, el) => {
    if (K.parseJoin(d.link)) return openJoin(d.link);
    el.elements.link.setCustomValidity(t('join_bad'));
    el.elements.link.reportValidity();
    el.elements.link.setCustomValidity('');
    return false;
  }), { cls: 'wide', id: 'start-join' }), button(t('start_demo'), () => startDemo(), { cls: 'wide', id: 'start-demo' })),
  h('section', { class: 'tile' }, langPicker()), h('p', { class: 'draft' }, t('start_draft'))];

function switchPerson() {
  sheet(t('switch_who'), (close) => h('div', { class: 'stack' }, C.members(state).map((m) => button(m.name, () => { close(); setLocal({ me: m.id }); render(); }, { cls: 'wide', pressed: m.id === local.me })), button(t('cancel'), close, { cls: 'plain' })));
}

// ---------- drawing ----------
const VIEWS = { today: todayView, visits: visitsView, people: peopleView, about: aboutView, more: moreView };
let drawnMinute = 0;
function render() {
  t = translator(local.lang);
  document.documentElement.lang = local.lang;
  document.documentElement.dataset.size = local.size;
  document.title = t('app');
  document.getElementById('skip').textContent = t('skip');
  const focus = document.activeElement?.id;
  const y = window.scrollY;
  const top = document.getElementById('top');
  const nav = document.getElementById('nav');
  const main = document.getElementById('main');
  const now = Date.now();
  drawnMinute = Math.floor(now / 60000);
  nav.hidden = top.hidden = !local.started;
  if (!local.started) main.replaceChildren(...startView().flat(3).filter(Boolean));
  else {
    const me = C.get(state, local.me) || C.members(state)[0]; // someone may have deleted this person on another phone
    if (me && me.id !== local.me) setLocal({ me: me.id });
    top.replaceChildren(h('p', { class: 'circle-name' }, nameOf('circle'), local.demo && h('span', { class: 'chip' }, t('demo_tag'))), button(me?.name || '?', switchPerson, { cls: 'me', aria: `${t('using')}: ${me?.name}. ${t('switch_who')}`, id: 'me' }));
    nav.setAttribute('aria-label', t('app'));
    nav.replaceChildren(...Object.keys(VIEWS).map((key) => {
      const b = button(t(`nav_${key}`), () => { tab = key; render(); window.scrollTo(0, 0); main.focus({ preventScroll: true }); }, { ic: key, cls: 'tab', id: `tab-${key}` });
      if (key === tab) b.setAttribute('aria-current', 'page');
      return b;
    }));
    main.replaceChildren(...VIEWS[tab](now).flat(3).filter(Boolean));
  }
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
  window.scrollTo(0, y);
}

// ---------- start ----------
async function boot() {
  try {
    const saved = await store.load('local');
    if (saved) local = { ...local, ...saved };
    state = (await store.load('state')) || state;
    media = (await store.load('media')) || {};
  } catch (e) { console.warn('storage:', e.message); }
  const wanted = new URLSearchParams(location.search);
  if (wanted.has('demo') && !local.started) startDemo(wanted.get('lang') in LANGS ? wanted.get('lang') : local.lang);
  render();
  const hash = location.hash;
  if (hash.startsWith('#join=')) { history.replaceState(null, '', location.pathname); openJoin(hash); }
  window.addEventListener('hashchange', () => { if (location.hash.startsWith('#join=')) { const v = location.hash; history.replaceState(null, '', location.pathname); openJoin(v); } });
  sync();
  tick();
  setInterval(() => { tick(); if (Math.floor(Date.now() / 60000) !== drawnMinute) render(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); tick(); sync(); } });
  window.addEventListener('online', sync);
  navigator.serviceWorker?.register('sw.js').catch((e) => console.warn('offline copy:', e.message));
  navigator.storage?.persist?.();
}
boot();
