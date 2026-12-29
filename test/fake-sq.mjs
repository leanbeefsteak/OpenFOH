// A pretend Allen & Heath SQ. Every number below was copied row by row from the tables of the maker's "SQ MIDI Protocol" for firmware 1.6 and "SQ+ MIDI Protocol" for 2.0.3, not from src/desk/sq.rs.
// What the document doesn't say (docs/desks/sq.md calls it a guess) is a switch here where it matters.
// node test/fake-sq.mjs starts one on this computer.
import net from 'node:net';
import { pathToFileURL } from 'node:url';

const seq = (name, n, end = '') => Array.from({ length: n }, (_, i) => `${name}${i + 1}${end}`);
const INPUTS = seq('Ip', 48), GROUPS = seq('Grp', 12), RETURNS = seq('FX', 8, 'Rtn'), AUXES = seq('Aux', 12), FXSENDS = seq('FX', 4, 'Snd'), MATRICES = seq('Mtx', 6), DCAS = seq('DCA', 8);
const SOURCES = [...INPUTS, ...GROUPS, ...RETURNS], OUTPUTS = ['LR', ...AUXES, ...FXSENDS, ...MATRICES];
/** The first number of every row in the document, MSB and LSB together. The rest of a row counts up. */
const FIRST = {
  aux: '4044 4050 405C 4068 4074 4100 410C 4118 4124 4130 413C 4148 4154 4160 416C 4178 4204 4210 421C 4228 4234 4240 424C 4258 4264 4270 427C 4308 4314 4320 432C 4338 4344 4350 435C 4368 4374 4400 440C 4418 4424 4430 443C 4448 4454 4460 446C 4478 4504 4510 451C 4528 4534 4540 454C 4558 4564 4570 457C - 4614 4620 462C 4638 4644 4650 465C 4668',
  fx: '4C14 4C18 4C1C 4C20 4C24 4C28 4C2C 4C30 4C34 4C38 4C3C 4C40 4C44 4C48 4C4C 4C50 4C54 4C58 4C5C 4C60 4C64 4C68 4C6C 4C70 4C74 4C78 4C7C 4D00 4D04 4D08 4D0C 4D10 4D14 4D18 4D1C 4D20 4D24 4D28 4D2C 4D30 4D34 4D38 4D3C 4D40 4D44 4D48 4D4C 4D50 4D54 4D58 4D5C 4D60 4D64 4D68 4D6C 4D70 4D74 4D78 4D7C 4E00 4E04 4E08 4E0C 4E10 4E14 4E18 4E1C 4E20',
  matrix: '4E24 4E27 4E2A 4E2D 4E30 4E33 4E36 4E39 4E3C 4E3F 4E42 4E45 4E48 4E4B 4E4E 4E51 4E54 4E57 4E5A 4E5D 4E60 4E63 4E66 4E69 4E6C',
  matrixPlus: '4E24 4E2A 4E30 4E36 4E3C 4E42 4E48 4E4E 4E54 4E5A 4E60 4E66 4E6C 4E72 4E78 4E7E 4F04 4F0A 4F10 4F16 4F1C 4F22 4F28 4F2E 4F34',
  group: '6674 6700 670C 6718 6724 6730 673C 6748 6754 6760 676C 6778 6804 6810 681C 6828 6834 6840 684C 6858 6864 6870 687C 6908 6914 6920 692C 6938 6944 6950 695C 6968 6974 6A00 6A0C 6A18 6A24 6A30 6A3C 6A48 6A54 6A60 6A6C 6A78 6B04 6B10 6B1C 6B28 - - - - - - - - - - - - 6B34 6B40 6B4C 6B58 6B64 6B70 6B7C 6C08',
};
const num = (hex) => (parseInt(hex, 16) >> 8) * 128 + (parseInt(hex, 16) & 127), PAN = num('1000'), ASSIGN = num('2000');
/** "level Ip1 Aux3" -> its number. Outputs are "level Aux1 out". */
export const numbersOf = (plus) => {
  const NUMBERS = new Map();
  SOURCES.forEach((s, i) => {
    NUMBERS.set(`mute ${s}`, i);
    for (const [what, add] of [['level', 0], ['pan', PAN], ['assign', ASSIGN]]) {
      NUMBERS.set(`${what} ${s} LR`, num('4000') + i + add);
      const aux = FIRST.aux.split(' ')[i], n = s.startsWith('Grp') ? 12 - +s.slice(3) : 12;
      AUXES.slice(0, n).forEach((t, k) => NUMBERS.set(`${what} ${s} ${t}`, num(aux) + k + add));
      if (what !== 'pan') FXSENDS.forEach((t, k) => NUMBERS.set(`${what} ${s} ${t}`, num(FIRST.fx.split(' ')[i]) + k + add));
    }
    const group = FIRST.group.split(' ')[i];
    if (group !== '-') GROUPS.forEach((t, k) => NUMBERS.set(`assign ${s} ${t}`, num(group) + k));
  });
  ['LR', ...AUXES, ...GROUPS].forEach((s, i) => MATRICES.slice(0, plus ? 6 : 3).forEach((t, k) => { for (const [what, add] of [['level', 0], ['pan', PAN], ['assign', ASSIGN]]) NUMBERS.set(`${what} ${s} ${t}`, num(FIRST[plus ? 'matrixPlus' : 'matrix'].split(' ')[i]) + k + add); }));
  OUTPUTS.forEach((s, i) => { NUMBERS.set(`mute ${s}`, num('0044') + i); NUMBERS.set(`level ${s} out`, num(plus ? '4F50' : '4F00') + i); if (!/^FX|Mtx[456]/.test(s)) NUMBERS.set(`pan ${s} out`, num(plus ? '5F50' : '5F00') + i); });
  DCAS.forEach((s, i) => { NUMBERS.set(`mute ${s}`, num('0200') + i); NUMBERS.set(`mute MGRP${i + 1}`, num('0400') + i); NUMBERS.set(`level ${s} out`, num(plus ? '4F67' : '4F20') + i); });
  return NUMBERS;
};
/** What an effects unit of an SQ+ answers, on its own MIDI channel. */
const UNIT = [['4000', 100], ['5000', 96], ['6000', 100], ['4F50', 2], ['5F50', 2], ['6F50', 2]], isUnit = (n) => UNIT.some(([hex, many]) => n >= num(hex) && n < num(hex) + many);

const law = (rows) => rows.split(' ').map((r) => { const [db, hex] = r.split(':'); return [+db, num(hex)]; });
/** Both level tables of the document: dB and value. 0 is off in both. */
export const LAWS = {
  linear: law('-89:2416 -85:2771 -80:2C42 -75:3114 -70:3565 -65:3A37 -60:3F09 -55:435A -50:482C -45:4C7D -40:514F -38:533C -36:552A -35:5621 -34:5717 -33:580E -32:5905 -31:597C -30:5A72 -29:5B69 -28:5C60 -27:5D56 -26:5E4D -25:5F44 -24:603B -23:6131 -22:6228 -21:631F -20:6416 -19:650C -18:6603 -17:667A -16:6770 -15:6867 -14:695E -13:6A55 -12:6B4B -11:6C42 -10:6D39 -9:6E2F -8:6F26 -7:701D -6:7114 -5:720A -4:7301 -3:7378 -2:746F -1:7565 0:765C 1:7753 2:7849 3:7940 4:7A37 5:7B2E 6:7C24 7:7D1B 8:7E12 9:7F08 10:7F7F'),
  audio: law('-89:0140 -85:0200 -80:0240 -75:0340 -70:0400 -65:0500 -60:0600 -55:0700 -50:0800 -45:0C00 -40:0F40 -38:1240 -36:1540 -35:1700 -34:1900 -33:1A40 -32:1C00 -31:1D40 -30:1F00 -29:2040 -28:2200 -27:2340 -26:2500 -25:2640 -24:2840 -23:2A00 -22:2B40 -21:2D00 -20:2E40 -19:3000 -18:3140 -17:3300 -16:3440 -15:3600 -14:3800 -13:3940 -12:3B00 -11:3C40 -10:3E00 -9:4140 -8:4440 -7:4800 -6:4B00 -5:4E40 -4:5240 -3:5640 -2:5A00 -1:5E00 0:6200 1:6540 2:6900 3:6C40 4:7000 5:7340 6:7540 7:7800 8:7A40 9:7D00 10:7F40'),
};
const between = (rows, x, a, b) => { const i = Math.max(1, rows.findIndex((r) => r[a] >= x)), [p, q] = [rows[i - 1], rows[i]]; return p[b] + (q[b] - p[b]) * (x - p[a]) / (q[a] - p[a]); };
export const toValue = (kind, db) => { const v = db < -89 ? 0 : between(LAWS[kind], Math.min(db, 10), 0, 1); return kind === 'audio' ? Math.round(v / 64) * 64 : Math.round(v); };
export const toDb = (kind, v) => (v < LAWS[kind][0][1] ? -Infinity : between(LAWS[kind], Math.min(v, LAWS[kind].at(-1)[1]), 1, 0));

/** auxes and groups: how many of the 12 mixes are set up as which. The others don't answer. old: firmware that takes "get" for a plain step. plus: an SQ+, and units: the MIDI channels of its effects.
 *  rough: single bytes, left out status bytes, and clock bytes in the middle of messages, all of which MIDI allows.
 *  single: takes only one connection at a time.
 *  numbers and exists: another desk's settings, and which of them are set up (see fake-qu.mjs). */
export function fakeSq({ host = '127.0.0.1', port = 51325, channel = 1, law: kind = 'linear', auxes = 8, groups = 4, old = false, plus = false, units = [], rough = false, single = false, numbers: NUMBERS = numbersOf(plus),
  exists = (key) => !key.split(' ').some((w) => (w.startsWith('Aux') && +w.slice(3) > auxes) || (w.startsWith('Grp') && +w.slice(3) > groups)) } = {}) {
  const NAMES = new Map([...NUMBERS].map(([k, n]) => [n, k]));
  const desk = {}, clients = new Set();
  for (const key of NUMBERS.keys()) if (exists(key)) desk[key] = { mute: 0, level: key.endsWith(' out') ? 0 : -Infinity, pan: num('3F7F'), assign: 1 }[key.split(' ')[0]];
  const me = {
    desk, clients, heard: [], stepped: [], gets: 0, strays: 0, scenes: [], touched: [], connections: 0, refused: 0, silent: false, law: kind, channel, mute: false,
    /** Someone at the desk changes something. */
    change(key, value) { desk[key] = value; me.tell(key); },
    tell(key, not) { for (const c of clients) if (c !== not) c.say(message(key)); },
    /** Someone loads a scene at the desk. It reports the scene and none of the changed values, and older firmware adds a byte too many. */
    scene(n, values = {}, extra = false) { Object.assign(desk, values); for (const c of clients) c.say([0xb0 + me.channel - 1, 0, (n - 1) >> 7, 0xc0 + me.channel - 1, (n - 1) & 127, ...(extra ? [0] : [])]); },
    /** Any bytes, for example from a MIDI fader strip. */
    raw(bytes) { for (const c of clients) c.say(bytes); },
    /** Reads nothing and says nothing, as if the network cable was pulled. */
    silence(on) { me.silent = on; for (const c of clients) on ? c.pause() : c.resume(); },
    cut() { for (const c of clients) c.destroy(); },
    stop() { me.cut(); server.close(); },
  };
  const wire = (n, v, channel = me.channel) => { const b = 0xb0 + channel - 1; return [b, 0x63, n >> 7, b, 0x62, n & 127, b, 0x06, v >> 7, b, 0x26, v & 127]; };
  const message = (key) => { const v = desk[key]; return wire(NUMBERS.get(key), key.startsWith('level') ? toValue(me.law, v) : v); };
  function told(c, n, value) {
    const key = NAMES.get(n);
    if (!(key in desk)) return;
    if (/^(mute|assign)/.test(key) && value > 1) return;
    desk[key] = key.startsWith('level') ? toDb(me.law, value) : value;
    me.heard.push([key, desk[key], value]);
    me.tell(key, c); // never told to the one who did it
  }
  function step(c, n, by) {
    const key = NAMES.get(n);
    if (by === 127 && !old) {
      me.gets++;
      if (key in desk) c.say(message(key));
      return;
    }
    if (!(key in desk)) return;
    me.stepped.push(key);
    desk[key] = /^(mute|assign)/.test(key) ? 1 - desk[key] : key.startsWith('level') ? Math.max(-89, desk[key]) + 1 : Math.min(16383, desk[key] + 128);
  }
  const server = net.createServer((c) => {
    if (single && clients.size) { me.refused++; return c.destroy(); }
    me.connections++;
    clients.add(c);
    let status = 0, data = [], msb, lsb, coarse;
    c.say = (bytes) => {
      if (me.silent || me.mute) return;
      if (!rough) return c.write(Buffer.from(bytes));
      let last;
      const out = bytes.filter((b) => { const again = b >= 0x80 && b === last; if (b >= 0x80) last = b; return !again; }).flatMap((b, i) => (i % 5 === 3 ? [0xfe, b] : [b]));
      for (const b of out) c.write(Buffer.from([b]));
    };
    c.setNoDelay(true);
    c.on('error', () => {});
    c.on('close', () => clients.delete(c));
    if (me.silent) c.pause();
    c.on('data', (d) => {
      for (const b of d) {
        if (b >= 0xf8) continue;
        if (b >= 0x80) { status = b; data = []; continue; }
        data.push(b);
        const kindOf = status & 0xf0;
        if (data.length < (kindOf === 0xc0 || kindOf === 0xd0 ? 1 : 2)) continue;
        const [x, y] = data;
        data = [];
        if (units.includes((status & 15) + 1)) {
          if (x === 0x63) msb = y; else if (x === 0x62) lsb = y;
          else if (x === 0x60 && y === 127) { if (isUnit(msb * 128 + lsb)) c.say(wire(msb * 128 + lsb, num('3F7F'), (status & 15) + 1)); }
          else me.touched.push([status, x, y]);
          continue;
        }
        if ((status & 15) !== me.channel - 1) { me.strays++; continue; }
        if (kindOf === 0xc0) me.scenes.push(x);
        if (kindOf !== 0xb0) continue;
        if (x === 0x63) msb = y;
        else if (x === 0x62) lsb = y;
        else if (x === 0x06) coarse = y;
        else if (x === 0x26) told(c, msb * 128 + lsb, coarse * 128 + y);
        else if (x === 0x60 || x === 0x61) step(c, msb * 128 + lsb, y);
      }
    });
  });
  me.ready = new Promise((done, fail) => { server.once('error', fail); server.listen(port, host, done); });
  return me;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await fakeSq().ready;
  console.log('A pretend SQ is waiting on 127.0.0.1. Stop it with Ctrl+C.');
}
