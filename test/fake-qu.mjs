// A pretend Allen & Heath Qu-5, 6 or 7. Every number below was copied row by row from the tables of the maker's "MIDI Protocol, Issue 2" for firmware 1.1, not from src/desk/qu.rs.
// The messages it describes have the form of the SQ's, so the pretend SQ sends and takes them. What the document doesn't say is listed in docs/desks/qu.md.
// node test/fake-qu.mjs starts one on this computer.
import { pathToFileURL } from 'node:url';
import { fakeSq } from './fake-sq.mjs';

const seq = (name, n, end = '') => Array.from({ length: n }, (_, i) => `${name}${i + 1}${end}`);
const GROUPS = seq('Grp', 12), RETURNS = seq('FX', 6, 'Rtn'), AUXES = seq('Aux', 12), MIXES = seq('MIX', 12), FXSENDS = seq('FX', 4, 'Snd'), MATRICES = seq('Mtx', 3), DCAS = seq('DCA', 8);
const SOURCES = [...seq('Ip', 32), 'ST1', 'ST2', 'USB', ...GROUPS, ...RETURNS];
/** The number in the first column of every row, MSB and LSB together, in the order of SOURCES. Level tables: a pan is 10 00 more and an assign 20 00 more. */
const FIRST = {
  lr: '4000 4001 4002 4003 4004 4005 4006 4007 4008 4009 400A 400B 400C 400D 400E 400F 4010 4011 4012 4013 4014 4015 4016 4017 4018 4019 401A 401B 401C 401D 401E 401F 4020 4022 4024 4030 4031 4032 4033 4034 4035 4036 4037 4038 4039 403A 403B 403C 403D 403E 403F 4040 4041',
  // Group 1 has no first column. Its second is 4505.
  aux: '4044 4050 405C 4068 4074 4100 410C 4118 4124 4130 413C 4148 4154 4160 416C 4178 4204 4210 421C 4228 4234 4240 424C 4258 4264 4270 427C 4308 4314 4320 432C 4338 4344 435C 4374 4504 4510 451C 4528 4534 4540 454C 4558 4564 4570 457C 4608 4614 4620 462C 4638 4644 4650',
  fx: '4C14 4C18 4C1C 4C20 4C24 4C28 4C2C 4C30 4C34 4C38 4C3C 4C40 4C44 4C48 4C4C 4C50 4C54 4C58 4C5C 4C60 4C64 4C68 4C6C 4C70 4C74 4C78 4C7C 4D00 4D04 4D08 4D0C 4D10 4D14 4D1C 4D24 4D54 4D58 4D5C 4D60 4D64 4D68 4D6C 4D70 4D74 4D78 4D7C 4E00 4E04 4E08 4E0C 4E10 4E14 4E18',
  matrix: '4E24 4E27 4E2A 4E2D 4E30 4E33 4E36 4E39 4E3C 4E3F 4E42 4E45 4E48',
  group: '6B34 6B40 6B4C 6B58 6B64 6B70',
  mute: '0000 0001 0002 0003 0004 0005 0006 0007 0008 0009 000A 000B 000C 000D 000E 000F 0010 0011 0012 0013 0014 0015 0016 0017 0018 0019 001A 001B 001C 001D 001E 001F 0020 0022 0024 - - - - - - - - - - - - 003C 003D 003E 003F 0040 0041',
};
const num = (hex) => (parseInt(hex, 16) >> 8) * 128 + (parseInt(hex, 16) & 127);
/** The columns of the pan tables. The second aux or matrix of a pair has none. */
const PANNED = ['LR', 'Aux1', 'Aux3', 'Aux5', 'Aux7', 'Aux8', 'Aux9', 'Aux10', 'Aux11', 'Aux12', 'Mtx1', 'Mtx3'];
/** "level Ip1 Aux3" -> its number. Outputs are "level MIX1 out". */
export const NUMBERS = new Map();
function row(source, dests, first) {
  dests.forEach((d, k) => {
    if (d.slice(0, 3) === 'Aux' && source === `Grp${d.slice(3)}`) return; // a dash in the tables
    NUMBERS.set(`level ${source} ${d}`, num(first) + k);
    if (PANNED.includes(d)) NUMBERS.set(`pan ${source} ${d}`, num(first) + num('1000') + k);
    NUMBERS.set(`assign ${source} ${d}`, num(first) + num('2000') + k);
  });
}
const column = (name, i) => FIRST[name].split(' ')[i];
SOURCES.forEach((s, i) => { row(s, ['LR'], column('lr', i)); row(s, AUXES, column('aux', i)); row(s, FXSENDS, column('fx', i)); if (column('mute', i) !== '-') NUMBERS.set(`mute ${s}`, num(column('mute', i))); });
['LR', ...MIXES].forEach((s, i) => row(s, MATRICES, column('matrix', i)));
RETURNS.forEach((s, i) => GROUPS.forEach((g, k) => NUMBERS.set(`assign ${s} ${g}`, num(column('group', i)) + k)));
// NOT from the Qu's document: inputs to groups. The SQ's document has them from 66 74, 12 to a row, and the returns above land on the rows after 48 inputs.
SOURCES.slice(0, 35).forEach((s, i) => GROUPS.forEach((g, k) => NUMBERS.set(`assign ${s} ${g}`, num('6674') + (num(column('lr', i)) - num('4000')) * 12 + k)));
for (const [names, mute, level] of [[['LR'], '0044', '4F00'], [MIXES, '0045', '4F01'], [FXSENDS, '0051', '4F0D'], [MATRICES, '0055', '4F11'], [DCAS, '0200', '4F20']]) names.forEach((s, i) => { NUMBERS.set(`mute ${s}`, num(mute) + i); NUMBERS.set(`level ${s} out`, num(level) + i); });
for (let i = 0; i < 8; i++) NUMBERS.set(`mute MGRP${i + 1}`, num('0400') + i);

/** inputsToGroups: false for a desk that has only what its document says. groups: which of the 12 mixes are set up as groups, the others are auxes. mono: the auxes and matrices that aren't stereo. As far as we know nothing answers for what isn't set up, nor for a pan to a mono mix. */
export const fakeQu = ({ groups = [9, 10, 11, 12], mono = ['Aux1', 'Aux3', 'Mtx1', 'Mtx3'], inputsToGroups = true, ...more } = {}) => fakeSq({
  ...more, numbers: NUMBERS,
  exists: (key) => (inputsToGroups || !/^assign (Ip|ST|USB)\S* Grp/.test(key)) && !(key.startsWith('pan') && mono.includes(key.split(' ')[2])) && key.split(' ').every((w) => { const n = +w.slice(3); return w.startsWith('Aux') ? !groups.includes(n) : !w.startsWith('Grp') || groups.includes(n); }),
});
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await fakeQu().ready;
  console.log('A pretend Qu is waiting on 127.0.0.1. Stop it with Ctrl+C.');
}
