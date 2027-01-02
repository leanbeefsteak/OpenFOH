// A pretend DiGiCo SD or Quantum for tests, written from docs/desks/digico.md and never from our own tables.
// node test/fake-digico.mjs [address] [port to send to] starts one on this computer.
import dgram from 'node:dgram';
import { pathToFileURL } from 'node:url';
import { osc } from './fake-xair.mjs';

const count = (n) => Array.from({ length: n }, (_, i) => i + 1);
const readText = (b, o) => { const end = b.indexOf(0, o); return [b.toString('latin1', o, end), end + 4 - (end % 4)]; };
const f = (min, max, v) => ({ t: 'f', min, max, v }), sw = (v = 0) => ({ t: 'f', min: 0, max: 1, whole: true, v }), text = (v) => ({ t: 's', v }), whole = (min, max, v) => ({ t: 'f', min, max, whole: true, v });

/** What source L alone says a strip has. Times are in seconds. */
const processing = (matrix) => ({
  'Channel_Delay/delay': f(0, 1.3, 0), 'Channel_Delay/delay_on': sw(),
  'EQ/eq_in': sw(1), ...Object.fromEntries(count(4).flatMap((n) => [[`EQ/eq_freq_${n}`, f(20, 20000, [8000, 2000, 500, 100][n - 1])], [`EQ/eq_gain_${n}`, f(-18, 18, 0)], [`EQ/eq_Q_${n}`, f(0.1, 20, 1)], [`EQ/eq_curve_${n}`, whole(1, 4, 1)], [`EQ/eq_on_${n}`, sw(1)]])),
  'Dynamics/gate_in': sw(), 'Dynamics/gate_thresh': f(-60, 0, -40), 'Dynamics/gate_range': f(0, 90, 40), 'Dynamics/gate_attack': f(0.00005, 0.1, 0.001), 'Dynamics/gate_hold': f(0.002, 2, 0.05), 'Dynamics/gate_release': f(0.005, 10, 0.2),
  'Dynamics/comp_in': sw(), 'Dynamics/comp_all_thresh': f(-60, 0, -10), 'Dynamics/comp_all_gain': f(0, 40, 0), 'Dynamics/comp_ratio_1': f(1, 50, 3), 'Dynamics/comp_attack_1': f(0.00002, 0.1, 0.01), 'Dynamics/comp_release_1': f(0.001, 10, 0.1), 'Dynamics/comp_knee_1': whole(0, 2, 0),
  [matrix ? 'Dynamics/comp_multiband-desser' : 'Dynamics/comp-multiband-desser']: whole(0, 2, 0), // 0 compressor, 1 multiband, 2 de-esser: L spells it differently for a matrix
});
/** Not on groups: the list's switches for them can't be right, so the document leaves a group's filters out. */
const filters = () => ({ 'Filters/hi_filter_freq': f(20, 20000, 80), 'Filters/hi_filter_in': sw(), 'Filters/lo_filter_freq': f(20, 20000, 16000), 'Filters/lo_filter_in': sw() });

/** Every setting in the document, for a session with these sizes. */
function settings({ inputs, auxes, groups, matrices, controls }) {
  const d = {}, put = (base, o) => { for (const [k, v] of Object.entries(o)) d[`${base}/${k}`] = v; };
  const strip = (v = 0) => ({ fader: f(-150, 10, v), mute: sw(), solo: sw() });
  for (const n of count(inputs)) {
    put(`/Input_Channels/${n}`, { ...strip(-150), 'Channel_Input/name': text(`In ${n}`), 'Panner/pan': f(-1, 1, 0), 'Channel_Input/phantom': sw(), 'Channel_Input/analog_gain': f(-20, 60, 0), 'Channel_Input/trim': f(-40, 60, 0), 'Channel_Input/phase': sw(), ...filters(), ...processing() });
    for (const a of count(auxes)) put(`/Input_Channels/${n}/Aux_Send/${a}`, { send_level: f(-150, 10, -150), send_on: sw(1), send_pan: f(-1, 1, 0) });
  }
  for (const [kind, n, name] of [['Aux_Outputs', auxes, 'Aux'], ['Group_Outputs', groups, 'Grp'], ['Matrix_Outputs', matrices, 'Mtx']]) {
    for (const i of count(n)) put(`/${kind}/${i}`, { ...strip(), 'Buss_Trim/name': text(`${name} ${i}`), 'Buss_Trim/trim': f(-40, 60, 0), 'Buss_Trim/phase': sw(), ...(kind === 'Group_Outputs' ? {} : filters()), ...processing(kind === 'Matrix_Outputs') });
  }
  for (const i of count(groups)) for (const a of count(auxes)) put(`/Group_Outputs/${i}/Aux_Send/${a}`, { send_level: f(-150, 10, -150), send_on: sw(1), send_pan: f(-1, 1, 0) });
  for (const i of count(controls)) put(`/Control_Groups/${i}`, { ...strip(), name: text(`CG ${i}`) });
  return d;
}

/** to: the computer typed in on the desk. elsewhere: answers come from another port than the one it listens to. counts: how the sizes are told, "each" or "all" at once. */
export function fakeDigico({ host = '127.0.0.1', port = 7001, to = { address: '127.0.0.1', port: 7000 }, name = 'SD9', session = 'D:\\Shows\\Friday.ses', elsewhere = false, counts = 'each',
  sizes = { inputs: 48, auxes: 16, groups: 8, matrices: 8, controls: 12 } } = {}) {
  const udp = dgram.createSocket('udp4'), out = elsewhere ? dgram.createSocket('udp4') : udp;
  const me = { desk: settings(sizes), sizes, session, current: 1, snapshots: [[100, 'Intro'], [200, 'Song 1'], [250, 'Song 2']], recalled: [], wrote: [], unknown: new Set(), dropped: 0, asked: new Map(), silent: false, lose: 0, deaf: /^$/, most: 20 };
  const send = (addr, tags, ...v) => me.silent || (me.lose && Math.random() < me.lose) || out.send(osc(addr, tags, ...v), to.port, to.address);
  const answer = (a) => send(a, me.desk[a].t, me.desk[a].v);
  const console_ = () => ({ Input_Channels: me.sizes.inputs, Aux_Outputs: me.sizes.auxes, Group_Outputs: me.sizes.groups, Matrix_Outputs: me.sizes.matrices, Control_Groups: me.sizes.controls });
  /** Someone at the desk changes something. how: "silent", "tell" (with the new value) or "notice" (only that it changed). */
  me.change = (a, v, how = 'silent') => {
    me.desk[a].v = v;
    if (how === 'tell') answer(a);
    if (how === 'notice') send(`${a}/!`, '');
  };
  /** Someone loads another session. */
  me.load = (file, size = me.sizes) => { me.session = file; me.sizes = size; me.desk = settings(size); };
  me.tellAbout = (addr) => out.send(Buffer.from(`${addr}\0`.padEnd((addr.length + 4) & ~3, '\0')), to.port, to.address); // without a type list
  let recent = [];
  udp.on('message', (b, from) => {
    if (me.silent || (me.lose && Math.random() < me.lose) || from.address !== to.address) return;
    const [addr, o] = readText(b, 0), [tags, p] = o < b.length ? readText(b, o) : ['', o];
    if (addr.endsWith('/?')) {
      const now = performance.now(), a = addr.slice(0, -2);
      me.asked.set(a, (me.asked.get(a) ?? 0) + 1);
      recent = recent.filter((t) => now - t < 20);
      if (recent.length >= me.most) { me.dropped++; return; } // too many at once
      recent.push(now);
      if (tags !== ',') { me.unknown.add(`${addr} ${tags}`); return; }
      if (me.deaf.test(a)) return;
      if (a === '/Console/Name') return send(a, 's', name);
      if (a === '/Console/Session/Filename') return send(a, 's', me.session);
      if (a === '/Snapshots/Current_Snapshot') return send(a, 'i', me.current);
      if (a === '/Snapshots/count') return send(a, 'i', me.snapshots.length);
      // One answer for each: the place in the list from 0, the number × 100, the group and the name.
      if (a === '/Snapshots/names') { me.snapshots.forEach(([number, title], i) => send('/Snapshots/name', 'iiis', i, number, 0, title)); return; }
      if (a === '/Console/Channels') { if (counts === 'all') for (const [k, n] of Object.entries(console_())) send(`/Console/${k}`, 'i', n); return; }
      const size = a.startsWith('/Console/') && console_()[a.slice(9)];
      if (Number.isInteger(size)) { if (counts === 'each') send(a, 'i', size); return; }
      if (me.desk[a]) return answer(a);
      me.unknown.add(a);
      return;
    }
    const recall = /^\/Snapshots\/Recall_Snapshot\/(\d+)$/.exec(addr);
    if (recall && tags === ',' && me.snapshots[recall[1]]) { me.recalled.push(+recall[1]); me.current = +recall[1]; return; }
    const own = me.desk[addr], v = tags === ',f' ? b.readFloatBE(p) : tags === ',s' ? readText(b, p)[0] : undefined;
    if (!own || tags !== `,${own.t}` || (own.t === 'f' && !(v >= own.min - 1e-4 && v <= own.max + 1e-4)) || (own.whole && !Number.isInteger(v))) { me.unknown.add(`${addr} ${tags} ${v}`); return; }
    me.wrote.push([addr, v]);
    own.v = v;
  });
  me.ready = Promise.all([[udp, port], ...(elsewhere ? [[out, 0]] : [])].map(([s, at]) => new Promise((done, fail) => { s.once('error', fail); s.bind(at, host, done); })));
  me.stop = () => { udp.close(); if (elsewhere) out.close(); };
  return me;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [host = '127.0.0.1', port = 7000] = process.argv.slice(2), mixer = fakeDigico({ host, to: { address: '127.0.0.1', port: +port } });
  await mixer.ready;
  console.log(`Pretend DiGiCo at ${host}, sending to port ${port}. Ctrl+C stops it.`);
}
