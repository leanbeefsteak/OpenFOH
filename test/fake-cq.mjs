// A pretend Allen & Heath CQ. Every number below was copied row by row from the tables of the maker's "MIDI Protocol, Firmware V1.2, Issue 5", not from src/desk/cq.rs.
// The messages it describes have the form of the SQ's, so the pretend SQ sends and takes them. What the document doesn't say is listed in docs/desks/cq.md.
// node test/fake-cq.mjs starts one on this computer.
import { pathToFileURL } from 'node:url';
import { fakeSq } from './fake-sq.mjs';

const seq = (name, n) => Array.from({ length: n }, (_, i) => `${name}${i + 1}`);
const OUTS = seq('Out', 6), FX = seq('FX', 4), SOURCES = [...seq('Ip', 16), 'ST1', 'ST2', 'USB', 'BT', ...FX];
/** The number in the first column of every row, MSB and LSB together, in the order of SOURCES. */
const FIRST = {
  mute: '0000 0001 0002 0003 0004 0005 0006 0007 0008 0009 000A 000B 000C 000D 000E 000F 0018 001A 001C 001E 0051 0052 0053 0054',
  lr: '4000 4001 4002 4003 4004 4005 4006 4007 4008 4009 400A 400B 400C 400D 400E 400F 4018 401A 401C 401E 403C 403D 403E 403F',
  out: '4044 4050 405C 4068 4074 4100 410C 4118 4124 4130 413C 4148 4154 4160 416C 4178 4264 427C 4314 432C 4614 4620 462C 4638',
  // Effect 1 has no first column. Its second is 4E05.
  fx: '4C14 4C18 4C1C 4C20 4C24 4C28 4C2C 4C30 4C34 4C38 4C3C 4C40 4C44 4C48 4C4C 4C50 4C74 4C7C 4D04 4D0C 4E04 4E08 4E0C 4E10',
  panLr: '5000 5001 5002 5003 5004 5005 5006 5007 5008 5009 500A 500B 500C 500D 500E 500F 5018 501A 501C 501E 503C 503D 503E 503F',
  // To Out1/2. Out3/4 and Out5/6 are two and four higher.
  panOut: '5044 5050 505C 5068 5074 5100 510C 5118 5124 5130 513C 5148 5154 5160 516C 5178 5264 527C 5314 532C 5614 5620 562C 5638',
};
const num = (hex) => (parseInt(hex, 16) >> 8) * 128 + (parseInt(hex, 16) & 127);
/** "level Ip1 Out3" -> its number. A pan to Out3/4 is "pan Ip1 Out3". Outputs are "level Out1 out", and so is what goes into an effect: "level FX1 out". */
export const NUMBERS = new Map();
SOURCES.forEach((s, i) => {
  const at = (table) => num(FIRST[table].split(' ')[i]);
  NUMBERS.set(`mute ${s}`, at('mute')).set(`level ${s} LR`, at('lr')).set(`pan ${s} LR`, at('panLr'));
  OUTS.forEach((o, k) => NUMBERS.set(`level ${s} ${o}`, at('out') + k));
  ['Out1', 'Out3', 'Out5'].forEach((o, k) => NUMBERS.set(`pan ${s} ${o}`, at('panOut') + k * 2));
  FX.forEach((f, k) => { if (f !== s) NUMBERS.set(`level ${s} ${f}`, at('fx') + k); });
});
for (const [names, mute, level] of [[['LR'], '0044', '4F00'], [OUTS, '0045', '4F01'], [FX, null, '4F0D'], [seq('DCA', 4), '0200', '4F20'], [seq('MGRP', 4), '0400', null]]) names.forEach((s, i) => { if (mute) NUMBERS.set(`mute ${s}`, num(mute) + i); if (level) NUMBERS.set(`level ${s} out`, num(level) + i); });
/** The document's only level table. */
export const LEVELS = '-89:0140 -85:0200 -80:0240 -75:0340 -70:0400 -65:0500 -60:0600 -55:0700 -50:0800 -45:0C00 -40:0F40 -38:1240 -36:1540 -35:1700 -34:1900 -33:1A40 -32:1C00 -31:1D40 -30:1F00 -29:2040 -28:2200 -27:2340 -26:2500 -25:2640 -24:2840 -23:2A00 -22:2B40 -21:2D00 -20:2E40 -19:3000 -18:3140 -17:3300 -16:3440 -15:3600 -14:3800 -13:3940 -12:3B00 -11:3C40 -10:3E00 -9:4140 -8:4440 -7:4800 -6:4B00 -5:4E40 -4:5240 -3:5640 -2:5A00 -1:5E00 0:6200 1:6540 2:6900 3:6C40 4:7000 5:7340 6:7540 7:7800 8:7A40 9:7D00 10:7F40'
  .split(' ').map((r) => { const [db, hex] = r.split(':'); return [+db, num(hex)]; });

/** without: what this model doesn't have. linked: the outputs that are a stereo pair and don't follow the main pan. As far as we know nothing answers for the rest. */
export function fakeCq({ without = [], linked = ['Out3'], ...more } = {}) {
  const me = fakeSq({ ...more, law: 'audio', channel: 1, single: true, numbers: NUMBERS, exists: (key) => { const [what, ...names] = key.split(' '); return !names.some((n) => without.includes(n)) && !(what === 'pan' && names[1] !== 'LR' && !linked.includes(names[1])); } });
  for (const key of Object.keys(me.desk)) if (key.startsWith('pan')) me.desk[key] = num('4000');
  return me;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await fakeCq().ready;
  console.log('A pretend CQ is waiting on 127.0.0.1. Stop it with Ctrl+C.');
}
