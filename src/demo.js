// Sample family, built around the current time so the board always looks lived-in. Everyone here is invented.
import { addDays, at, createState, dayKey, put } from './core.js';
import { DEMO } from './strings.js';

const face = (bg, skin, hair, shirt, long) => `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="${bg}"/>${
    long ? `<path d="M52 92q0-52 48-52t48 52v62H52z" fill="${hair}"/>` : ''}<path d="M30 200q8-48 70-48t70 48z" fill="${shirt}"/><rect x="86" y="126" width="28" height="36" rx="14" fill="${skin}"/><ellipse cx="100" cy="98" rx="36" ry="42" fill="${skin}"/><path d="M62 92q2-44 38-44t38 44q-14-22-40-24-22 4-36 24z" fill="${hair}"/><circle cx="87" cy="100" r="4" fill="#222"/><circle cx="113" cy="100" r="4" fill="#222"/><path d="M86 117q14 13 28 0" fill="none" stroke="#222" stroke-width="3.5" stroke-linecap="round"/></svg>`,
)}`;

export function demo(now, lang) {
  const w = DEMO[lang] || DEMO.en;
  const today = dayKey(now);
  const born = at(addDays(today, -14), '06:00');
  let state = createState();
  const add = (r) => { state = put(state, r, born, 'demo'); };

  add({ id: 'circle', type: 'circle', name: w.circle });
  [['asha', w.daughter], ['sunita', w.attendant], ['ravi', w.son], ['meena', w.daughter2]].forEach(([key, role], order) => add({
    id: `mem-${key}`, type: 'member', name: w[key], role, phone: `00000 0000${order + 1}`, order,
  }));
  const item = (id, kind, name, times, more = {}) => add({ id, type: 'item', kind, name, dose: '', note: '', times, gap: 0, created: born, ...more });
  item('i-med1', 'medicine', w.med1, ['08:00', '20:00'], { dose: w.one, note: w.food, gap: 480 });
  item('i-med2', 'medicine', w.med2, ['09:00'], { dose: w.one, gap: 720 });
  item('i-med3', 'medicine', w.med3, [], { dose: w.one, gap: 360 });
  item('i-meal1', 'meal', w.breakfast, ['08:30']);
  item('i-meal2', 'meal', w.lunch, ['13:00']);
  item('i-meal3', 'meal', w.dinner, ['20:30']);
  item('i-walk', 'task', w.walk, ['17:00'], { note: w.walkNote });
  for (let d = 0; d < 7; d += 1) add({ id: `rota:${d}`, type: 'rota', member: d % 6 === 0 ? 'mem-asha' : 'mem-sunita' });

  const who = ['mem-sunita', 'mem-asha'];
  let n = 0;
  for (let back = 7; back >= 0; back -= 1) {
    const day = addDays(today, -back);
    for (const it of Object.values(state.records).filter((r) => r.type === 'item')) {
      for (const slot of it.times) {
        n += 1;
        const when = at(day, slot) + ((n * 7) % 19) * 60000;
        // Today, the lunch entry is left open so the late reminder can be seen after 13:30.
        if (when > +now || (back === 0 && it.id === 'i-meal2') || (back === 3 && it.id === 'i-walk')) continue;
        const skipped = back === 2 && it.id === 'i-walk';
        add({ id: `log-demo${n}`, type: 'log', item: it.id, day, slot, status: skipped ? 'skipped' : 'done', by: who[n % 5 === 0 ? 1 : 0], at: when, reason: skipped ? w.refused : '', forced: false, checked: false, voidBy: '' });
      }
    }
  }
  add({ id: 'note-1', type: 'note', text: w.note, by: 'mem-sunita', at: Math.max(at(today, '00:01'), +now - 95 * 60000) });
  add({ id: 'v-1', type: 'visit', title: w.visit1, day: addDays(today, 1), time: '10:30', place: w.place1, bring: w.bring1, escort: 'mem-asha', result: '' });
  add({ id: 'v-2', type: 'visit', title: w.visit2, day: addDays(today, 9), time: '16:00', place: w.place2, bring: w.bring2, escort: '', result: '' });
  const media = {
    'm-de000001': face('#cfe0ff', '#b97a56', '#1f1a17', '#0b4fd6', true), 'm-de000002': face('#dfe7d3', '#a86b47', '#201a18', '#2f6b3f', false),
    'm-de000003': face('#ffe3c7', '#c58a64', '#2a1d18', '#b4471f', true), 'm-de000004': face('#e6dcf5', '#9c6240', '#17120f', '#6a3fa0', true),
  };
  [['asha', w.r1], ['ravi', w.r2], ['meena', w.r3], ['sunita', w.r4]].forEach(([key, relation], order) => add({
    id: `card-${key}`, type: 'card', name: w[key], relation, photo: `m-de00000${order + 1}`, voice: '', order,
  }));
  for (const [field, value] of Object.entries(w.about)) add({ id: `about:${field}`, type: 'about', value });
  return { state, media, me: 'mem-asha' };
}
