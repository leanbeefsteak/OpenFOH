// Front panels of the effects. The controls sit where an X32 owner expects them, but every shape and word here is drawn by us.
// Units: a panel is 560 wide. at: [control's index, x, y, options]. y is the middle of a knob or the top of a fader.
// Options: k kind (knob, fader, read, led, keys, col), r radius, l and v where the name and value go from y, name another name.

const text = (x, y, s, size = 7, more = '') => `<text x="${x}" y="${y}" font-size="${size}" ${more} ${more.includes('text-anchor') ? '' : 'text-anchor="middle"'}>${s}</text>`;
const box = (x, y, w, h, r, fill, more = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${more}/>`;
const line = (d, stroke = '#e8e8e4', width = 1) => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}"/>`;
const frame = (x, y, w, h) => box(x, y, w, h, 5, 'none', 'stroke="#d8d8d4" stroke-width="1.2"');
const screws = (h, inset = 9) => [inset, 560 - inset].flatMap((x) => [h * 0.16, h * 0.84].map((y) => `<circle cx="${x}" cy="${y}" r="3.6" fill="#0a0a0b" stroke="#8a8d92" stroke-width=".7"/>${line(`M${x - 2} ${y - 1.5}L${x + 2} ${y + 1.5}`, '#777', 0.8)}`)).join('');
const plate = (h, colour, sheen = 'sheen') => box(0, 0, 560, h, 2, colour) + `<rect width="560" height="${h}" fill="url(#${sheen})"/>`;
const buttons = (x, y, cols, rows, w = 21, h = 17) => Array.from({ length: cols * rows }, (_, i) => box(x + (i % cols) * (w + 2.5), y + Math.floor(i / cols) * (h + 2.5), w, h, 1.5, 'url(#key)', 'stroke="#000" stroke-width=".8"')).join('');
const lcd = (x, y, w, h, back, glow, words = '') => box(x, y, w, h, 2, back, 'stroke="#000" stroke-width="2"') + (words ? text(x + w / 2, y + h / 2 + 4.5, words, 13, `class="digits" fill="${glow}"`) : '');
const title = (x, y, words, size, more = '') => words.split('|').map((w, i) => text(x, y + i * size * 0.95, w, size, `text-anchor="start" ${more} ${more.includes('font-weight') ? '' : 'font-weight="700"'}`)).join('');

const spread = (ids, x0, step, y, o) => ids.map((id, k) => [id, +(x0 + step * k).toFixed(1), y, o]);

const cream = (tab, glow, tabs = ['Hall', 'Ambience', 'Plate', 'Room', 'Chamber']) => ({
  h: 155, ink: '#2a2620', pages: 6, glow, cap: 'white',
  at: spread([0, 1, 2, 3, 4, 5], 36, 97.6, 46, { k: 'fader', len: 78, l: -29, v: -18 }),
  art: plate(155, '#f3ead3', 'soft') + '<rect width="560" height="155" fill="url(#middle)"/>' + box(5, 7, 550, 30, 3, '#060707', 'stroke="#3d1613" stroke-width="2"')
    + Array.from({ length: 5 }, (_, i) => line(Array.from({ length: 9 }, (_, k) => `M${56 + i * 97.6} ${51 + k * 8.4}h58`).join(''), '#1b1916', 1.4)).join('')
    + tabs.map((t, i) => box(12 + i * 117, 133, 72, 17, 2, t === tab ? '#8d8674' : '#dcd2ba', 'stroke="#a49b85"') + text(48 + i * 117, 145, t.toUpperCase(), 8, `fill="${t === tab ? '#0d0c0a' : '#a89f8a'}" font-weight="700"`)).join(''),
});
const blue = (words, at) => ({
  h: 155, glow: '#4fb7ff', at,
  art: plate(155, '#303236') + box(84, 45, 385, 25, 0, '#12a5d6') + lcd(91, 18, 175, 40, '#07107c', '#4fb7ff', words) + line('M0 79H560', '#08090a', 2) + line('M0 80.6H560', '#55585d', 0.8) + buttons(388, 24, 4, 2, 17, 9) + screws(155),
});
const pair = (words, first) => blue(words, [[5, 51, 42], [10, 302, 42], [11, 355, 42], ...spread(first, 51, 50.8, 118), ...spread([6, 7, 8, 9], 355, 51, 118)]);
const green = (words, ids, x0, top = 5, step = 54.8) => ({
  h: 155, art: plate(155, '#1b1c1e') + box(112, 10, 268, 58, 3, '#050505') + lcd(196, 25, 176, 35, '#35d468', '#0b5c28', words) + text(284, 20, 'REVERB', 7, 'font-weight="700" fill="#fff"') + buttons(395, 18, 4, 2, 21, 20) + box(24, 14, 26, 46, 2, 'url(#key)', 'stroke="#000"') + line('M0 76H560', '#000', 2)
    + '<circle cx="518" cy="26" r="7" fill="#050505" stroke="#ddd"/><circle cx="518" cy="52" r="7" fill="#050505" stroke="#ddd"/>' + screws(155),
  at: [[top, 80, 40], ...spread(ids, x0, step, 116)],
});
const pedal = (colour, words, at, ink = '#06181f') => ({
  h: 155, at, art: plate(155, colour, 'gloss') + title(3, 72, words, 14, `fill="${ink}"`) + [0, 1, 2, 3].map((i) => box(66, 64 + i * 5.5, 36, i ? 2 : 4, 0, ink) + box(461, 64 + i * 5.5, 96, i ? 2 : 4, 0, ink)).join('') + box(103, 6, 353, 143, 9, '#3f4144', 'stroke="#111" stroke-width="1.5"') + screws(155),
});
const six = [136, 57.4];
const twoFx = (words, second) => ({
  h: 155, glow: '#063d10', art: plate(155, '#26272a') + title(34, 20, words, 13, 'font-style="italic" fill="#fff"') + box(23, 31, 468, 39, 2, '#3fe04a', 'stroke="#000" stroke-width="2.5"') + line('M0 78H560', '#e8e8e4', 1) + box(28, 133, 162, 14, 3, '#55575b') + text(109, 143, 'DELAY', 9, 'fill="#1b1c1e" font-weight="700"') + box(285, 133, 162, 14, 3, '#55575b') + text(366, 143, second, 9, 'fill="#1b1c1e" font-weight="700"') + screws(155),
  at: [...spread([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 45, 42.4, 105, { l: -62, v: -46, glow: true }), [11, 525, 105, { l: 24, v: 33 }]],
});
const xtec = (words, at) => ({ h: 160, r: 17, l: 25, v: 34, at, art: plate(160, '#2f7488') + title(9, 145, words, 9, 'fill="#dff1f5"') + screws(160) });
const tapInk = { l: 21, v: 30, cap: 'teal' };

const PANELS = {
  HALL: cream('Hall', '#ff4a3d'), AMBI: cream('Ambience', '#38e0ea'), RPLT: cream('Plate', '#49e85a'), ROOM: cream('Room', '#ffb52e'), CHAM: cream('Chamber', '#f1e534'),
  PLAT: blue('PLATE', [[5, 53, 40], ...spread([0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11], 53, 45.6, 118)]),
  PIT: blue('STEREO PITCH', [[5, 53, 40], ...spread([0, 1, 2, 3, 4], 98, 60, 118)]),
  'D/RV': pair('DELAY + CHAMBER', [0, 1, 2, 3, 4]), 'CR/R': pair('CHORUS + CHAMBER', [0, 1, 2, 3, 4]), 'FL/R': pair('FLANGER + CHAMBER', [0, 1, 2, 3, 4]),
  VREV: {
    h: 155, cap: 'silver', at: [...[[1, 108], [0, 150], [8, 212], [6, 250], [9, 316], [7, 354], [2, 420], [5, 458]].map(([i, x]) => [i, x, 30, { k: 'fader', len: 92, l: 102, v: 111, cap: i === 1 ? 'redcap' : 'silver' }]), [3, 42, 42, { k: 'led', l: 13 }], [4, 42, 90, { k: 'col', w: 38, l: -19 }]],
    art: plate(155, '#1c1d1f') + title(214, 19, 'Vintage reverb', 12, 'fill="#fff"') + frame(18, 22, 48, 92) + [108, 150, 212, 250, 316, 354, 420, 458].map((x) => box(x - 5, 28, 10, 96, 3, '#060606', 'stroke="#55585d" stroke-width=".8"') + Array.from({ length: 10 }, (_, k) => `<circle cx="${x + 13}" cy="${36 + k * 8.8}" r="1.5" fill="${x === 108 ? '#e2362b' : '#2fbf55'}" opacity=".45"/>`).join('')).join('') + box(508, 0, 52, 155, 0, '#9d1c26') + box(515, 6, 30, 143, 1, '#0b0b0c') + box(534, 6, 4, 143, 0, '#b9bcc0'),
  },
  VRM: {
    h: 155, glow: '#ff3b30', meters: true,
    at: [...[0, 1, 2, 3].map((id, k) => [id, 172, 24 + 35 * k, { k: 'read' }]), ...[6, 7, 10, 11].map((id, k) => [id, 385, 24 + 35 * k, { k: 'read' }]), ...[8, 9, 4, 5].map((id, k) => [id, 487, 24 + 35 * k, { k: 'read' }]), [1, 278, 74, { r: 28, cap: 'silver', l: -48, v: 41 }], [12, 278, 133, { k: 'led', l: 12 }]],
    art: plate(155, '#3b4353') + box(20, 5, 96, 145, 7, '#5d6678', 'stroke="#f1f2f4" stroke-width="1.5"') + text(47, 16, 'INPUT', 6, 'fill="#fff"') + text(90, 16, 'OUTPUT', 6, 'fill="#fff"') + [122, 335, 437].map((x) => box(x, 5, 100, 145, 7, '#5d6678', 'stroke="#f1f2f4" stroke-width="1.5"')).join('') + box(230, 5, 97, 145, 4, '#5d6678') + screws(155),
  },
  GATE: green('GATED', [0, 1, 2, 3, 4, 6, 7, 8, 9], 80), RVRS: green('REVERSE', [0, 1, 2, 3, 4, 6, 7, 8], 135),
  DLY: {
    h: 155, cap: 'ring', at: [[0, 96, 45], [1, 152, 45], [6, 96, 114], [7, 152, 114], [2, 243, 90, { k: 'col', w: 74, l: -34 }], [3, 352, 45], [4, 422, 45], [5, 492, 45], ...spread([8, 9, 10, 11], 338, 55, 114)],
    art: plate(155, '#2a2b2e') + title(9, 76, 'Stereo|delay', 16, 'font-style="italic" fill="#fff"') + box(190, 40, 106, 84, 3, '#2fc23a', 'stroke="#0a0a0a" stroke-width="3"') + line('M190 30V22H296V30M190 134V142H296V134M308 7H536M308 149H536') + screws(155),
  },
  '3TAP': {
    h: 155, ...tapInk, at: [[0, 130, 38], [3, 251, 38], [12, 184, 28, { k: 'led', side: true }], [13, 184, 42, { k: 'led', side: true }], [14, 40, 106, { k: 'led', side: true }], ...spread([1, 2, 4, 5], 104, 57, 106), [6, 364, 38], [7, 335, 106], [8, 391, 106], [9, 476, 38], [10, 447, 106], [11, 503, 106]],
    art: plate(155, '#35373a') + title(19, 21, '3-TAP|DELAY', 13, 'fill="#e8e8e4"') + line('M70 9H303V145H26V40H62Q70 40 70 32Z', '#d8d8d4', 1.2) + frame(309, 9, 109, 136) + frame(422, 9, 109, 136) + screws(155),
  },
  '4TAP': {
    h: 155, ...tapInk, at: [[12, 36, 62, { k: 'led', side: true }], [13, 36, 77, { k: 'led', side: true }], [14, 36, 98, { k: 'led', side: true }], ...spread([0, 2, 5], 126, 74, 38), ...spread([1, 3, 4], 126, 74, 106), ...[6, 8, 10].map((id, k) => [id, 350 + 74 * k, 38]), ...[7, 9, 11].map((id, k) => [id, 350 + 74 * k, 106])],
    art: plate(155, '#35373a') + title(19, 21, '4-TAP|DELAY', 13, 'fill="#e8e8e4"') + line('M70 9H86V145H26V40H62Q70 40 70 32Z', '#d8d8d4', 1.2) + frame(91, 9, 220, 136) + [315, 389, 463].map((x) => frame(x, 9, 70, 136)).join('') + screws(155),
  },
  CRS: pedal('#22a3cb', 'Stereo|chorus', [...spread([0, 1, 2, 3, 4, 5], ...six, 46), ...spread([6, 7, 8, 9, 10], ...six, 116)]),
  FLNG: pedal('#a413b4', 'Stereo|flanger', [...spread([0, 1, 2, 3, 4, 5], ...six, 46), ...spread([6, 7, 8, 9, 10, 11], ...six, 116)], '#1d0221'),
  PHAS: pedal('#1f8a22', 'Stereo|phaser', [...spread([0, 1, 2, 3, 4, 5], ...six, 46), ...spread([6, 7, 8, 9, 10, 11], ...six, 116)], '#031a04'),
  PAN: pedal('#25a878', 'Stereo|tremolo', [...spread([0, 1, 2, 3], ...six, 46), ...spread([4, 5, 6, 7, 8], ...six, 116)], '#fff'),
  SUB: { ...pedal('#8d4f48', 'Sub|octaver', [0, 1].flatMap((k) => [[5 * k, 130, 42 + 68 * k, { k: 'led', l: 12 }], [5 * k + 2, 203, 42 + 68 * k], [5 * k + 1, 268, 42 + 68 * k], [5 * k + 3, 333, 42 + 68 * k], [5 * k + 4, 398, 42 + 68 * k]]), '#170605'), more: text(160, 47, 'A', 15, 'fill="#fff" font-weight="700"') + text(160, 115, 'B', 15, 'fill="#fff" font-weight="700"') },
  DIMC: {
    h: 97, at: [[1, 82, 24, { k: 'col', w: 40, l: 24 }], [2, 82, 68, { k: 'led', l: 13 }], ...[3, 4, 5, 6].map((id, k) => [id, 164 + 34 * k, 34, { k: 'led', big: true, l: 20 }]), [0, 488, 46, { k: 'led', big: true, l: 20 }]],
    art: plate(97, '#17181a') + [0, 527].map((x) => box(x + 8, 8, 16, 81, 4, '#050505', 'stroke="#3b3d40"')).join('') + line('M52 2V95M112 2V95M462 2V95M516 2V95', '#77797d', 1.6) + title(330, 66, 'Dimensional|chorus', 16, 'fill="#e0562f" font-weight="400"'),
  },
  FILT: {
    h: 155, cap: 'silver', r: 13, l: -29, v: 22, ink: '#6fd3ef', at: [...spread([0, 1, 2, 3, 4, 5], 60, 74, 47), ...spread([6, 7, 8, 9, 10, 11], 60, 74, 118), [12, 505, 78, { k: 'keys', w: 40, l: 13 }], [13, 505, 118, { k: 'led', l: 13 }]].map(([i, x, y, o]) => [i, x, y, o ?? { dark: true }]),
    art: plate(155, '#2b2d30') + box(23, 11, 430, 14, 2, '#2aa6c9') + box(23, 82, 430, 14, 0, '#2aa6c9') + line('M24 20V148M452 20V148', '#2aa6c9', 2.5) + title(472, 38, 'Mood|filter', 21, 'fill="#4cc4e4" font-weight="400"') + screws(155),
  },
  ROTA: {
    h: 155, cap: 'black', r: 14, l: -30, v: 24, at: [...spread([0, 1, 2, 3, 4, 5], 142, 55.5, 52), [6, 215, 122, { k: 'keys', w: 74, l: -15 }], [7, 345, 122, { k: 'keys', w: 74, l: -15 }]],
    art: plate(155, '#5a1e10') + Array.from({ length: 19 }, (_, i) => line(`M0 ${6 + i * 8}H560`, '#2f0d06', 2.2)).join('') + box(103, 8, 354, 139, 6, '#47484b', 'stroke="#111" stroke-width="1.5"') + title(9, 72, 'Rotary|speaker', 17, 'fill="#ffe3c2" font-family="Georgia,serif"') + screws(155),
  },
  'D/CR': twoFx('delay + chorus', 'CHORUS'), 'D/FL': twoFx('delay + flanger', 'FLANGER'),
  MODD: {
    h: 155, r: 14, l: 25, v: 34, at: [[11, 84, 38], [12, 482, 38], [1, 176, 28, { k: 'keys', w: 96, l: -14 }], [7, 145, 62, { k: 'keys', w: 62, l: -12 }], [8, 209, 62, { k: 'keys', w: 62, l: -12 }], [0, 292, 44, { k: 'read', glow: true }], [6, 372, 44, { k: 'read', glow: true }], ...spread([0, 2, 3, 4], 55, 55, 110), [5, 305, 110], [6, 360, 110], [9, 448, 110], [10, 503, 110]],
    glow: '#0a4a17', art: plate(155, '#1a1b1d') + box(24, 12, 26, 48, 2, 'url(#key)', 'stroke="#000"') + box(246, 8, 184, 62, 3, '#050505') + box(252, 20, 172, 44, 2, '#43e053') + text(338, 17, 'MODULATION DELAY', 6.5, 'fill="#fff" font-weight="700"') + line('M233 110H285M380 110H428', '#8b8e92', 1) + screws(155),
  },
  DES2: {
    h: 97, r: 18, cap: 'white', l: -28, v: 27, at: [[0, 92, 49], [1, 210, 49], [2, 350, 49], [3, 468, 49], [4, 151, 58, { k: 'col', w: 40, l: -24 }], [5, 409, 58, { k: 'col', w: 40, l: -24 }]],
    art: plate(97, '#17181a') + box(26, 1, 508, 95, 34, '#d3d5d8') + '<rect x="26" y="1" width="508" height="95" rx="34" fill="url(#sheen)"/>' + box(52, 7, 200, 84, 36, '#0d0d0e') + box(308, 7, 200, 84, 36, '#0d0d0e') + text(280, 45, 'DUAL', 11, 'fill="#111" font-weight="700"') + text(280, 58, 'DE-ESSER', 9, 'fill="#111" font-weight="700"'),
  },
  WAVD: {
    h: 97, r: 13, l: 34, v: 23, at: [...spread([0, 1, 2], 116, 62, 36), ...spread([3, 4, 5], 359, 62, 36)],
    art: plate(97, '#101a7c') + title(4, 42, 'Wave|designer', 12, 'font-family="Georgia,serif" fill="#fff"') + [61, 304].map((x) => line(`M${x + 14} 6H${x + 236}V78L${x + 222} 90H${x}V22Z`, '#fff', 1.4)).join('') + text(76, 82, 'A', 16, 'fill="#fff" font-weight="700"') + text(319, 82, 'B', 16, 'fill="#fff" font-weight="700"') + screws(97),
  },
  P1A: xtec('PROGRAM EQ', [[1, 78, 34], [2, 153, 34], [4, 226, 34], [6, 335, 34], [8, 408, 34], [9, 490, 34, { r: 13 }], [0, 78, 108, { k: 'led', l: 13 }], [3, 188, 110, { r: 13 }], [5, 281, 110], [7, 370, 110, { r: 13 }], [10, 497, 112, { k: 'led', l: 13 }]]),
  PQ5: xtec('MIDRANGE EQ', [[1, 78, 34], [2, 195, 34, { r: 13 }], [4, 281, 34, { r: 13 }], [6, 366, 34, { r: 13 }], [0, 78, 108, { k: 'led', l: 13 }], [3, 195, 110], [5, 281, 110], [7, 366, 110], [8, 497, 112, { k: 'led', l: 13 }]]),
  LIM: {
    h: 155, cap: 'silver', ink: '#101216', at: [[6, 84, 46, { k: 'led', l: 14 }], [7, 84, 102, { k: 'led', l: 14 }], ...[[0, 145], [1, 215], [2, 300], [3, 365], [4, 430], [5, 495]].map(([i, x]) => [i, x, 18, { k: 'fader', len: 98, l: 122, v: 110 }])],
    art: plate(155, '#c6c9cd') + title(8, 74, 'Precision|limiter', 11, 'fill="#101216"') + box(58, 7, 200, 141, 4, 'none', 'stroke="#80848a"') + box(262, 7, 272, 141, 4, '#9fb4dc', 'stroke="#5f74a0"') + [145, 215, 300, 365, 430, 495].map((x) => box(x - 12, 14, 24, 106, 5, '#74777c', 'stroke="#33363a"')).join('') + screws(155),
  },
  CMB: {
    h: 155, r: 11, at: [...spread([2, 3, 4, 6, 8, 10], 64, 43, 38), [11, 64, 108], [12, 107, 108], [0, 143, 90, { k: 'led', side: true }], [5, 143, 105, { k: 'led', side: true }], [7, 143, 120, { k: 'led', side: true }], [1, 216, 108, { r: 9 }], [9, 250, 108, { r: 9, name: 'Slope' }], [28, 285, 108, { r: 9 }],
      ...[0, 1, 2, 3, 4].flatMap((b) => [[13 + 3 * b, 330 + 47 * b, 45, { name: 'Threshold', l: -21 }], [14 + 3 * b, 330 + 47 * b, 99, { name: 'Gain', l: -21 }], [15 + 3 * b, 330 + 47 * b, 138, { k: 'keys', w: 34, name: '' }]])],
    art: plate(155, '#dcdee1') + title(5, 72, 'Combi-|nator', 9, 'fill="#101216"') + box(42, 6, 263, 143, 7, '#303236') + box(308, 3, 236, 149, 6, '#050505') + ['#a83b3b', '#a8803b', '#8a56a8', '#4f5fb5', '#2a9a94'].map((c, b) => box(309.5 + 47 * b, 6, 44, 143, 4, c, 'opacity=".55"') + text(330 + 47 * b, 15, `BAND ${b + 1}`, 6, 'fill="#fff" font-weight="700"')).join(''),
  },
  FAC: {
    h: 155, cap: 'scallop', r: 27, l: -46, v: 41, needle: [94, 20, 104], at: [[0, 52, 78, { k: 'led', l: 14 }], [1, 254, 62], [2, 352, 62], [3, 438, 50, { r: 15, l: -29, v: 26 }], [5, 510, 50, { r: 15, l: -29, v: 26 }], [4, 438, 114, { r: 9, l: 21, v: 30 }], [6, 510, 114, { r: 9, l: 21, v: 30 }]],
    art: plate(155, '#1d3438') + title(18, 142, 'Fair compressor', 17, 'font-style="italic" font-weight="400" fill="#cfe0e0"') + screws(155),
  },
  LEC: {
    h: 155, r: 19, l: 32, v: -32, ink: '#141517', needle: [222, 22, 124], at: [[0, 70, 100, { k: 'led', l: 14 }], [1, 158, 98], [2, 408, 98], [4, 476, 38, { r: 14, l: -25, v: 26 }], [3, 492, 108, { k: 'col', w: 46, l: 24 }]],
    art: plate(155, '#a7aaad', 'brush') + title(52, 30, 'Leisure|compressor', 15, 'font-style="italic" fill="#c01d1d"') + line('M24 0V155M536 0V155', '#5c5f63', 1.2) + screws(155, 12),
  },
  ULC: {
    h: 155, cap: 'black', r: 27, l: 52, v: 41, needle: [398, 34, 108], at: [[1, 88, 64], [2, 206, 64], [3, 296, 38, { r: 11, cap: 'silver', l: -21, v: 20 }], [4, 296, 108, { r: 11, cap: 'silver', l: -21, v: 20 }], [5, 356, 78, { k: 'col', w: 28, l: -57 }], [0, 530, 66, { k: 'led', l: 14 }]],
    art: plate(155, '#141516', 'brush') + title(398, 128, 'Ultimo', 15, 'fill="#e8e8e4"') + title(398, 140, 'LIMITING AMPLIFIER', 7, 'fill="#b9bbbe" font-weight="400"') + screws(155),
  },
  ENH: {
    h: 97, r: 13, l: 34, v: 23, ink: '#241c06', at: [[8, 66, 50, { k: 'led', l: 14 }], ...spread([0, 1, 2, 3, 4, 5, 6, 7], 118, 53, 42)],
    art: plate(97, '#dcc678') + title(48, 18, 'Stereo enhancer', 13, 'font-style="italic" fill="#241c06"') + screws(97),
  },
  EXC: {
    h: 97, r: 15, l: -26, v: 25, cap: 'white', ink: '#17191c', at: [[6, 86, 52, { k: 'led', l: 14 }], ...spread([0, 1, 2, 3, 4, 5], 154, 65, 50)],
    art: plate(97, '#c3c6ca') + box(28, 5, 504, 9, 2, '#26282b') + box(28, 84, 504, 8, 2, '#26282b') + title(36, 30, 'Exciter', 12, 'fill="#17191c"') + screws(97, 13),
  },
  IMG: {
    h: 97, l: 33, v: 22, at: spread([0, 1, 2, 3, 4, 5, 6], 92, 64.5, 42), art: plate(97, '#e4e6e8') + title(6, 46, 'STEREO|IMAGER', 9, 'fill="#101216"') + box(56, 5, 460, 87, 1, '#2d2f33') + line('M253 7V90M447 7V90') + screws(97),
  },
  EDI: {
    h: 97, l: 33, v: 22, at: [[0, 88, 20, { k: 'led', l: 13 }], [1, 88, 65, { k: 'col', w: 44, l: -20 }], ...spread([3, 4, 5, 6, 7], 156, 68, 42), [2, 484, 56, { k: 'col', w: 44, l: -20 }]],
    art: plate(97, '#e4e6e8') + title(6, 46, 'EDISON|EX1', 9, 'fill="#101216"') + box(54, 5, 462, 87, 1, '#2d2f33') + screws(97),
  },
  SON: {
    h: 97, r: 14, l: 34, v: 24, cap: 'silver', at: [0, 1].flatMap((k) => [[4 * k, 84 + 218 * k, 48, { k: 'led', l: 13 }], ...spread([4 * k + 1, 4 * k + 2, 4 * k + 3], 134 + 218 * k, 60, 42)]),
    art: plate(97, '#b4b7bb', 'brush') + title(5, 46, 'SOUND|MAXER', 10, 'fill="#96150f"') + box(60, 6, 446, 85, 8, '#b01c14') + text(76, 24, 'A', 11, 'fill="#fff" font-weight="700"') + text(294, 24, 'B', 11, 'fill="#fff" font-weight="700"') + screws(97),
  },
  AMP: {
    h: 97, l: -26, v: 21, at: [...spread([0, 1, 2, 3, 4, 5, 6, 7], 80, 46.5, 52), [8, 462, 40, { k: 'led', l: 14 }]],
    art: plate(97, '#1c1d1f') + box(50, 8, 462, 81, 9, '#3c3e42', 'stroke="#eee" stroke-width="1.6"') + [24, 526].map((x) => box(x, 20, 12, 56, 4, '#c9ccd0', 'stroke="#555"')).join('') + title(424, 82, 'Guitar amp', 13, 'font-family="Georgia,serif" fill="#fff"') + screws(97, 10),
  },
  DRV: {
    h: 155, ink: '#a51a1f', at: [...spread([0, 1, 2, 3], 112, 57, 46), [4, 397, 46], [5, 455, 46], ...spread([6, 7, 8, 9], 283, 57.4, 116)],
    art: plate(155, '#bd2027') + [0, 1, 2, 3].map((i) => line(`M${470 + i * 34} -10L${400 + i * 34} 165`, '#f2efe9', 12)).join('') + box(72, 7, 415, 141, 9, '#f2efe9', 'stroke="#bd2027" stroke-width="2"') + [22, 516].map((x) => box(x, 48, 15, 58, 6, '#26282b', 'stroke="#8a8d92"')).join('') + title(84, 118, 'Tube stage', 28, 'font-style="italic" font-family="Georgia,serif" fill="#bd2027"') + screws(155),
  },
  PIT2: {
    h: 155, r: 13, l: 25, v: 33, at: [[11, 62, 78], [5, 502, 78], ...spread([0, 1, 2, 3, 4], 134, 73, 33), ...spread([6, 7, 8, 9, 10], 134, 73, 105)],
    art: plate(155, '#34363a') + title(28, 24, 'DUAL|PITCH', 15, 'fill="#e8e8e4" font-weight="400"') + frame(100, 9, 356, 65) + frame(100, 81, 356, 65) + screws(155),
  },
};
PANELS.DES = { ...PANELS.DES2, at: [...PANELS.DES2.at.slice(0, 4), [4, 151, 58, { k: 'col', w: 40, l: -24 }], [5, 409, 58, { k: 'col', w: 44, l: -24 }]], art: PANELS.DES2.art.replace('>DUAL<', '>STEREO<') };
PANELS.ENH2 = { ...PANELS.ENH, at: [[7, 66, 50, { k: 'led', l: 14 }], ...spread([0, 1, 2, 3, 4, 5, 6], 128, 58, 42)], art: PANELS.ENH.art.replace('Stereo enhancer', 'Dual enhancer') };
// ---- The WING and the SQ ----
// A panel made of boxes. zones: [x, width, colour, title, options, ...rows of controls]. A control is its index, or [index, options].
const led = (id, o) => [id, { k: 'led', l: 14, ...o }], keys = (id, w, o) => [id, { k: 'keys', w, l: -14, ...o }], col = (id, w, n, o) => [id, { k: 'col', w, l: -8 * n - 6, ...o }], fade = (id, o) => [id, { k: 'fader', len: 92, l: 104, v: 112, ...o }];
const MIX = [0, { name: 'Rack mix' }];
const row = (x, w, y, ids, o) => ids.map((e, i) => { const [id, own] = [].concat(e); return [id, +(x + (w * (i + 0.5)) / ids.length).toFixed(1), y, { ...o, ...own }]; });
const unit = (colour, zones, { sheen, h = 155, under = '', art = '', ty = 15, ys = [52, 118], one = 84, round = 5, ...more } = {}) => ({
  h, ...more, at: zones.flatMap(([x, w, , , o, ...rows]) => rows.flatMap((ids, k) => row(x, w, o.y ?? (rows.length > 1 ? ys[k] : one), ids, o.all))),
  art: plate(h, colour, sheen) + under + zones.map(([x, w, fill, words, o]) => (fill ? box(x, 5, w, h - 10, round, fill, `stroke="${o.edge ?? '#0009'}" stroke-width="1.2"`) : '') + (words ? text(x + w / 2, ty, words, 8, `fill="${o.ink ?? more.ink ?? '#fff'}" font-weight="700"`) : '')).join('') + art + screws(h),
});
const cap = (c, o) => ({ all: { cap: c }, ...o });
const wood = (colour = '#4a2817') => Array.from({ length: 13 }, (_, i) => line(`M0 ${6 + i * 12}Q180 ${i % 3 + 1 + i * 12} 330 ${8 + i * 12}T560 ${5 + i * 12}`, colour, 1.6)).join('');
/** Pedals on a wooden board, joined by a lead. */
const board = (...zones) => unit('#5d3620', zones, { under: wood('#3d2212') + line('M0 74H560', '#0a0a0a', 7) + line('M0 73H560', '#4b4d52', 1.5), ty: 147, ys: [40, 104], one: 72, round: 9 });
/** A guitar amp: its cloth or grille, its controls on a strip above or below, its name on the cloth. */
const amp = (cloth, weave, strip, ink, words, ids, { top, caps = 'black', name = '#fff', font = 'Georgia,serif' } = {}) => ({
  h: 155, ink, r: 10, l: -20, v: 19, cap: caps, at: row(16, 528, top ? 38 : 116, ids),
  art: plate(155, '#141416') + box(8, top ? 72 : 7, 544, 76, 4, cloth) + Array.from({ length: 90 }, (_, i) => line(`M${11 + i * 6} ${top ? 73 : 8}v74`, weave, 1.3)).join('') + Array.from({ length: 12 }, (_, i) => line(`M9 ${(top ? 76 : 11) + i * 6}h542`, weave, 1)).join('')
    + box(8, top ? 7 : 87, 544, 61, 3, strip, 'stroke="#000"') + box(190, top ? 92 : 27, 180, 36, 4, '#0c0c0d', 'stroke="#c9ccd0" stroke-width=".8"') + text(280, top ? 116 : 51, words, 18, `fill="${name}" font-style="italic" font-weight="700" font-family="${font}"`),
});
const reel = (x) => `<circle cx="${x}" cy="28" r="42" fill="#17181a" stroke="#8a8d92"/><circle cx="${x}" cy="28" r="14" fill="#b9bcc0"/>` + [0, 1, 2].map((i) => `<circle cx="${x + Math.cos(i * 2.1) * 27}" cy="${(28 + Math.sin(i * 2.1) * 27).toFixed(1)}" r="8" fill="#3a3c40"/>`).join('');

// The EQs are on a panel of their own and in a channel strip, where they start o places later.
const soul = (o, first, last) => [
  [22, 98, '#4a4c50', 'LOW', cap('silver'), [2 + o, 3 + o], [first]], [124, 146, '#4a4c50', 'LOW MID', cap('blue'), [4 + o, 7 + o], [6 + o, led(5 + o)]],
  [274, 146, '#4a4c50', 'HIGH MID', cap('green'), [8 + o, 11 + o], [10 + o, led(9 + o)]], [424, 114, '#4a4c50', 'HIGH', cap('purple'), [12 + o, 13 + o], last]];
const even88 = (o, first, last) => [
  [22, 128, '#25292c', 'LOW', cap('black'), [2 + o, 3 + o], [[4 + o, { name: 'Q' }], [5 + o, { name: 'Type' }]]], [154, 98, '#25292c', 'LOW MID', cap('sky'), [6 + o, 7 + o], [8 + o]], [256, 98, '#25292c', 'HIGH MID', cap('blue'), [9 + o, 10 + o], [11 + o]],
  [358, 116, '#25292c', 'HIGH', cap('green'), [12 + o, 13 + o], [[14 + o, { name: 'Q' }], [15 + o, { name: 'Type' }]]], [478, 60, '#25292c', '', cap('silver'), first, last]];
const even84 = (o, first, last) => [
  [22, 76, '', '', cap('red', { all: { cap: 'red', r: 17, l: -30, v: 27 } }), [2 + o]], [102, 108, '#2b3036', 'LOW', cap('sky'), [3 + o, 4 + o]], [214, 150, '#2b3036', 'MID', cap('sky'), [5 + o, 6 + o, 7 + o]], [368, 108, '#2b3036', 'HIGH', cap('sky'), [8 + o, 9 + o]], [480, 58, '#2b3036', '', cap('silver'), first, last]];
const pulsar = (o, end) => [
  [22, 276, '#46565c', 'EQ1', {}, [led(2 + o, { name: 'On' }), 3 + o, 4 + o, 7 + o, 9 + o], [5 + o, 6 + o, 8 + o, 10 + o]],
  [302, end ? 236 : 178, '#46565c', 'EQ5', {}, [led(11 + o, { name: 'On' }), 12 + o, 14 + o, 16 + o], [13 + o, 15 + o, 17 + o]], ...(end ? [] : [[484, 54, '', '', cap('silver'), [1], [MIX]]])];
const mach = (o, last) => [[22, 408, '', '', {}, [[2 + o, { cap: 'black' }], [3 + o, { cap: 'sky' }], [4 + o, { cap: 'green' }], [5 + o, { cap: 'red' }], [6 + o, { cap: 'orange' }], [7 + o, { cap: 'yellow' }]]], [434, 104, '', '', cap('blue'), [8 + o], last]];
const ultra = (o, p, first, last) => [
  [22, 170, '#d9a95c', 'STEREO AND MONO', {}, [1 + o, 3 + o, 2 + o], [4 + o, 5 + o]], [196, 268, '#d9a95c', 'BASS, MID AND HIGH', cap('white'), [6 + o, 7 + o, 8 + o], [10 + p, 11 + p, 12 + p]], [468, 70, '#d9a95c', '', {}, first, last]];
const limit = (o, first, last) => [
  [22, 210, '#b4b8bd', '', cap('white', { all: { cap: 'white', r: 17, l: -30, v: 28 } }), [1 + o, 2 + o, 3 + o]], [236, 210, '#b4b8bd', '', cap('white'), [4 + o, 6 + o, 7 + o]], [450, 88, '#b4b8bd', '', cap('white'), first, last]];
const DARK = { ink: '#141517' };
const twins = (zones) => unit('#1a2430', zones, { under: box(12, 2, 536, 151, 4, '#0b0c0e'), l: -25 });
const lilac = (ids) => [446, 100, '#8f74d6', 'FILTER', { ink: '#150a33' }, ...ids];

const smr = (words, gone = []) => {
  const at = (ids) => ids.filter((i) => !gone.includes(i)).map((i) => i - gone.filter((g) => g < i).length), dim = '#36184f', o = { edge: '#8d63b5' };
  const brand = (...rows) => [22, 150, dim, words, { ...o, y: 116 }, ...rows], make = (...zones) => unit('#4b1f6b', zones, { cap: 'black', ink: '#eadcf7', art: zones[0][3] === words ? text(97, 66, 'SMR', 40, 'fill="#d9c2ee" font-weight="700"') : '' });
  return { tabs: [['Reverb', make(brand(at([0, 1])), [176, 362, dim, 'DECAY', o, at([2, 3, 4, 5]), at([6, 7, 8, 9])])],
    ['Echoes', make(brand(), [176, 362, dim, 'ECHOES', o, at([10, 11, 12, 13])])],
    ['Tail', make([22, 150, dim, 'LEVELS', o, at([22, 23])], [176, 362, dim, 'TAIL', o, at([14, 15, 18, 19]), at([20, 21, 16, 17])])]] };
};
const TINTS = ['#17606b', '#71306f', '#6b6a1c', '#234f86'];
/** Bands side by side, then what they share. The desk counts one setting for every band, then the next setting. */
const multi = (n) => {
  const of = (k, b) => k * n + b, shared = 4 * n + n - 1, w = 516 / n, after = shared + 5;
  return { tabs: [['Bands', { ...unit('#24272b', Array.from({ length: n }, (_, b) => [22 + b * w, w - 4, TINTS[b], `BAND ${b + 1}`, {}, [of(0, b), of(3, b), of(2, b)], [after + b, after + n + b, led(of(1, b))]])), cut: /^Band \d / }],
    ['Shared', unit('#24272b', [[22, 200, '#3a3e44', 'CROSSOVER', {}, Array.from({ length: n - 1 }, (_, i) => 4 * n + i), [shared]], [226, 312, '#3a3e44', 'ALL BANDS', {}, [shared + 1, shared + 2], [led(shared + 3), led(shared + 4)]]])]] };
};

Object.assign(PANELS, {
  'w-HALL': cream('Hall', '#ff4a3d'), 'w-ROOM': cream('Room', '#ffb52e'), 'w-CHAMBER': cream('Chamber', '#f1e534'), 'w-PLATE': cream('Plate', '#49e85a'), 'w-AMBI': cream('Ambience', '#38e0ea'), 'w-CONCERT': cream('Concert', '#c78bff', ['Hall', 'Ambience', 'Plate', 'Room', 'Concert']),
  'w-V-ROOM': { ...PANELS.VRM, at: [...[[1, 2, 4, 5], [6, 7, 8, 9], [11, 12, 14, 0]].flatMap((l, c) => l.map((id, k) => [id, [172, 385, 487][c], 24 + 35 * k, { k: 'read' }])), [3, 278, 74, { r: 28, cap: 'silver', l: -48, v: 41 }], [10, 257, 133, { k: 'led', l: 12 }], [13, 299, 133, { k: 'led', l: 12 }]] },
  'w-V-REV': { ...PANELS.VREV, at: [...[[1], [2], [3, 'Low mult.'], [4, 'High mult.'], [5], [6], [7], [0]].map(([i, name], k) => [i, [108, 150, 212, 250, 316, 354, 420, 458][k], 30, { k: 'fader', len: 92, l: 102, v: 111, name, cap: k ? 'silver' : 'redcap' }]), [9, 42, 42, { k: 'led', l: 13 }], [8, 42, 90, { k: 'col', w: 38, l: -19 }]] },
  'w-V-PLATE': { h: 155, ...DARK, cap: 'scallop', needle: [398, 30, 100], at: [[1, 52, 24, { k: 'fader', len: 92, l: -14, v: 104, cap: 'silver' }], [3, 106, 24, { k: 'fader', len: 92, l: -14, v: 104, cap: 'silver' }], [4, 176, 78], [2, 280, 76, { r: 30, l: -46, v: 43 }], [0, 522, 78]], art: plate(155, '#b9bcc0', 'brush') + frame(24, 5, 110, 143) + title(400, 122, 'Vintage plate', 14, 'fill="#141517" font-style="italic"') + screws(155) },
  'w-GATED': green('GATED', [1, 2, 3, 4, 5, 6, 7, 8, 9], 62, 0, 55.5), 'w-REVERSE': green('REVERSE', [1, 2, 3, 4, 5, 6, 7, 8], 80, 0),
  'w-DEL/REV': blue('DELAY + REVERB', [[0, 51, 42], [10, 302, 42, { name: 'Low cut' }], [11, 355, 42, { name: 'To reverb' }], ...spread([1, 2, 3, 4], 51, 50.8, 118), [5, 254, 118, { name: 'To reverb' }], ...spread([6, 7, 8, 9], 355, 51, 118)]),
  'w-BPLATE': blue('BLUE PLATE', [[0, 53, 40], ...spread([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 53, 45.6, 118)]),
  'w-PITCH': blue('STEREO PITCH', [[0, 53, 40, { name: 'Rack mix' }], ...spread([1, 2, 3, 4, 5, 6], 98, 72, 118)]),
  'w-D-PITCH': { ...PANELS.PIT2, at: [[11, 55, 62], [12, 55, 118], [0, 502, 78], ...spread([1, 2, 3, 4, 5], 134, 73, 33), ...spread([6, 7, 8, 9, 10], 134, 73, 105)] },
  'w-VSS3': { tabs: [['Early', 'EARLY REFLECTIONS', [1, 2, 3, 4], [5, 6, 7, 8]], ['Reverb', 'REVERB', [9, 10, 11, 12], [13, 14, 15, 0]], ['Tail', 'DECAY AND MODULATION', [16, 17, 18, 19, 20, 24, 25], [21, 22, 23, 26, 27, 28, 29]]].map(([t, words, ...rows]) => [t, unit('#a9acb0', [[22, 516, '#c9ccd0', words, { edge: '#6d7075' }, ...rows]], { ...DARK, sheen: 'brush', cap: 'black' })]) },
  'w-SHIMMER': board([14, 112, '#7a1d6e', 'SHIMMER', cap('black'), [7], [8]], [150, 260, '#1f3fa8', 'REVERB', cap('silver'), [1, 2, 3], [6, 0]], lilac([[4], [5]])),
  'w-SPRING': unit('#e4e4de', [[60, 440, '', '', { y: 108 }, [1, 2, 3, 4, 0]]], { ...DARK, cap: 'white', r: 14, l: -28, v: 25, under: box(0, 0, 40, 155, 0, '#6b3a20') + box(520, 0, 40, 155, 0, '#6b3a20') + box(70, 12, 420, 48, 3, '#07140a', 'stroke="#3b3d40" stroke-width="2"') + [26, 46].map((y) => line(`M84 ${y}${'q3 -12 6 0t6 0'.repeat(33)}`, '#3fd06a', 1)).join('') }),
  'w-DIMCRS': { ...PANELS.DIMC, at: [[5, 82, 24, { k: 'col', w: 40, l: 24 }], [6, 82, 68, { k: 'led', l: 13 }], ...[1, 2, 3, 4].map((id, k) => [id, 164 + 34 * k, 34, { k: 'led', big: true, l: 20 }]), [0, 489, 48]] },
  'w-CHORUS': board([14, 122, '#2a62b8', 'MODULATOR', cap('silver'), [11, 3], [4, 10]], [160, 262, '#2fb9c9', 'CHORUS', { ink: '#04272c' }, [6, 7, 8], [9, 5, MIX]], lilac([[1], [2]])),
  'w-FLANGER': board([14, 122, '#1f7a48', 'SWEEP', {}, [11, 10], [12]], [160, 262, '#c98f12', 'FLANGER', cap('white'), [6, 7, 5, 3], [8, 9, MIX, 4]], lilac([[1], [2]])),
  'w-ST-DL': unit('#1f7d38', [[22, 120, '#17632b', 'DELAY', { all: { r: 20, l: -34, v: 31 } }, [1]], [146, 150, '#17632b', 'PATTERN', {}, [2, 3], [4, 5]], [300, 126, '#17632b', 'FEEDBACK', {}, [6], [7, 8]], [430, 108, '#17632b', 'FILTER', {}, [9, 10], [0]]]),
  'w-TAP-DL': unit('#2b2c2f', [[22, 170, '#1d1e20', 'TAPS', cap('orange'), [1, 2], [4, 5]], [196, 170, '#1d1e20', 'SHAPE', cap('yellow'), [3, 8], [6, 7]], [370, 168, '#1d1e20', 'FILTER', cap('black'), [9, 10], [0]]]),
  'w-TAPE-DL': unit('#c4c7ca', [[30, 170, '', '', {}, [1, 2]], [360, 170, '', '', {}, [3, 4]], [200, 160, '', '', { y: 116 }, [0]]], { cap: 'silver', r: 16, l: -29, v: 27, needle: [228, 26, 104], under: box(14, 18, 532, 130, 5, '#1c3326', 'stroke="#0b140f" stroke-width="2"') + title(24, 13, 'TAPE DELAY', 9, 'fill="#1b1c1e"') }),
  'w-OILCAN': unit('#d2d3d0', [[50, 460, '', '', { y: 100 }, [1, 2, 3, 4, 0]]], { ...DARK, cap: 'ring', r: 17, l: -31, v: 28, under: box(0, 0, 34, 155, 0, '#5b2e1a') + box(526, 0, 34, 155, 0, '#5b2e1a') + box(196, 10, 168, 34, 3, '#141517') + text(280, 33, 'OIL · CAN', 17, 'fill="#eceae4" font-weight="700" letter-spacing="3"') }),
  'w-BBD-DL': board([170, 330, '#a51fd0', 'BUCKET BRIGADE DELAY', { all: { r: 17, l: -31, v: 28 } }, [1, 2, 0]]),
  'w-PIA': unit('#17262b', [[70, 360, '#101c20', '', { y: 18, all: { cap: 'silver' } }, [3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => fade(i))], [440, 98, '#101c20', '', cap('blue'), [2, 1], [MIX]]], { under: title(26, 26, 'PIA|560', 13, 'fill="#59b8ea"') }),
  'w-DOUBLE': unit('#232527', [[60, 440, '', '', { y: 90 }, [[1, { cap: 'orange' }], 2, 3, MIX]]], { cap: 'ring', r: 19, l: -34, v: 31, ink: '#f0a040', under: box(0, 0, 560, 34, 0, '#3a4650') + box(0, 0, 34, 34, 0, '#ee7d44') + title(44, 23, 'DOUBLE VOCAL', 14, 'fill="#e8e8e4" font-weight="400"') }),
  'w-PCORR': { h: 155, ink: '#a9dfe2', cap: 'ring', at: [...row(50, 460, 48, [1, 2, 3, 0], { r: 16, l: -29, v: 27 }), ...row(20, 520, 118, [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], { k: 'led', big: true, l: 20 })], art: plate(155, '#15282b') + line('M0 8Q280 -6 560 8M0 92H560', '#2f8f96', 2) + screws(155) },
  'w-LIMITER': unit('#d3d6d9', limit(0, [led(5)], [0]), { ...DARK, sheen: 'brush' }),
  'w-DE-S2': { ...PANELS.DES2, at: [[1, 92, 49], [2, 210, 49], [3, 350, 49], [4, 468, 49], [5, 151, 58, { k: 'col', w: 40, l: -24 }], [6, 409, 58, { k: 'col', w: 40, l: -24 }], [0, 280, 46, { r: 11, l: -20, v: 18, dark: true }]], art: PANELS.DES2.art.split('<text')[0] + text(280, 86, 'DE-ESSER', 8, 'fill="#111" font-weight="700"') },
  'w-ENHANCE': unit('#a8742a', ultra(0, 0, [led(9)], [0]), { ink: '#241a06' }),
  'w-EXCITER': { ...PANELS.EXC, cap: 'green', at: [[7, 86, 52, { k: 'led', l: 14 }], ...spread([1, 2, 3, 4, 5, 6], 140, 58, 50), [0, 500, 50, { name: 'Rack mix', cap: 'black' }]] },
  'w-P-BASS': unit('#161b40', [[40, 480, '', '', { y: 116 }, [1, 2, 3, led(4), 0]]], { cap: 'silver', r: 14, l: -27, v: 25, needle: [228, 8, 104], under: wood('#0f1330') + title(30, 40, 'PSYCHO BASS', 15, 'fill="#8fa2ff" font-weight="400"') }),
  'w-ROTARY': { ...PANELS.ROTA, at: [...row(108, 344, 52, [2, 3, 4, 5, 6, MIX]), [1, 178, 120, { k: 'keys', w: 112, l: -15 }], [7, 306, 116, { name: 'Drum accel.' }], [8, 390, 116, { name: 'Horn accel.' }]] },
  'w-PHASER': twins([[20, 236, '#3a6ea8', 'PHASER', cap('silver'), [1, 4, 5, 10], [11, 12, MIX]], [260, 108, '#6e7378', 'WAVE', {}, [2], [3]], [372, 168, '#b5714c', 'ENVELOPE', {}, [6, 7], [8, 9]]]),
  'w-PANNER': twins([[20, 236, '#74787c', 'TREMOLO', cap('silver'), [6, 9], [0]], [260, 108, '#5a5e63', 'WAVE', {}, [7], [8]], [372, 168, '#b5714c', 'ENVELOPE', {}, [4, 5], [1, 2, 3]]]),
  'w-TAPE': unit('#d5d2c8', [[40, 480, '', '', { y: 116 }, [1, 2, led(3), led(4), 5, 0]]], { ...DARK, needle: [234, 8, 92], under: box(0, 0, 560, 74, 0, '#8d9095') + reel(110) + reel(450) }),
  'w-MOOD': { ...PANELS.FILT, at: [...row(27, 422, 47, [1, 4, 2, 5, 6, 11, 12], { dark: true }), ...row(27, 422, 118, [7, 8, 9, 13, 14, 10, MIX], { dark: true }), [3, 505, 90, { k: 'keys', w: 56, l: 13 }]] },
  'w-SUB': board([120, 320, '#7a2f22', 'SUB OCTAVER', { all: { r: 15, l: -28, v: 26 } }, [1, 2, 3, 0]]),
  'w-SUB-M': unit('#5b6b78', [[24, 300, '#46545f', '', { y: 18, all: { cap: 'silver' } }, [3, 4, 5, 6, 7].map((i) => fade(i))], [330, 208, '', '', cap('white', { y: 100, all: { cap: 'white', r: 16, l: -29, v: 27 } }), [2, 1, MIX]]], { under: title(352, 42, 'Sub monster', 20, 'font-style="italic" fill="#12181d"') }),
  'w-RACKAMP': board([14, 414, '#4d5140', 'RACK AMP', cap('black', { edge: '#c4cf4a' }), [1, 2, 3, 4, 5], [7, 8, 6, led(9)]], [446, 100, '#2fa03c', 'BLEND', {}, [0]]),
  'w-UKROCK': amp('#17171a', '#26262b', '#c9a552', '#1f1605', 'UK rock', [1, 2, 3, 4, 5, 6, 7, 8, led(9), 0], { caps: 'silver' }),
  'w-ANGEL': amp('#2a2c2f', '#6b6f74', '#1c1d1f', '#e8e8e4', 'ANGEL', [1, 2, 3, 4, 5, 6, 7, 8, led(9), led(10), led(11), led(12), 0], { font: 'inherit' }),
  'w-JAZZC': amp('#22252a', '#4e545c', '#2a3a48', '#e8f0f4', 'Jazz clean', [led(6), 1, 2, 3, 4, 5, led(7), 0], { top: true, caps: 'silver', name: '#9fd0ea', font: 'inherit' }),
  'w-DELUXE': amp('#8f938f', '#c9ccc6', '#101113', '#f2f2ee', 'Deluxe', [1, 2, 3, 4, 5, led(6), 0], { top: true, caps: 'silver' }),
  'w-BODY': board([110, 340, '#1c1d20', 'BODY RESONANCE', {}, [[1, { r: 26, l: -40, v: 38, cap: 'scallop' }], 0]]),
  'w-SOUL': unit('#3b3d40', soul(0, 1, [MIX])),
  'w-E88': unit('#1a1d1f', even88(0, [1], [MIX])), 'w-E84': unit('#1d2126', even84(0, [1], [MIX]), { sheen: 'brush' }),
  'w-F110': unit('#1e2c78', [
    [22, 246, '#a9abae', 'MID BANDS', {}, [led(2, { name: 'On' }), [3, { cap: 'yellow' }], [4, { cap: 'white' }], [5, { cap: 'yellow' }], led(6)], [[7, { cap: 'yellow' }], [8, { cap: 'white' }], [9, { cap: 'yellow' }], led(10)]],
    [272, 176, '#a9abae', 'SHELVES', {}, [led(11, { name: 'On' }), [12, { cap: 'yellow' }], [13, { cap: 'white' }]], [[14, { cap: 'yellow' }], [15, { cap: 'white' }]]], [452, 86, '#a9abae', 'OUTPUT', {}, [16], [1, MIX]]], DARK),
  'w-PULSAR': { ...unit('#39474c', pulsar(0)), cut: /^EQ\d / }, 'w-MACH4': unit('#3f93d6', mach(0, [led(9), 1, MIX]), { ink: '#04182a', r: 14, l: -27, v: 25 }),
  'w-C5-CMB': { ...unit('#a9acb0', [[14, 200, '#2b2d31', 'ALL BANDS', {}, [1, 3, 2, 5, 6], [led(7), led(9), 8, 4, 30, MIX]], ...['#7d2d2d', '#7d5f2d', '#6a4183', '#3b4a8c', '#1f7470'].map((c, b) => [218 + 66 * b, 64, c, `BAND ${b + 1}`, { all: { r: 10 } }, [10 + b, 15 + b], [25 + b, led(20 + b)]])]), cut: /^Band \d / },
  'w-V-IMG': unit('#8d1230', [[30, 330, '#6f0c24', 'IMAGE', { all: { cap: 'silver', r: 20, l: -34, v: 31 } }, [1, 2, 3]], [366, 164, '#6f0c24', '', {}, [col(4, 46, 2), led(5), 0]]]),
  'w-SPKMAN': { tabs: [['Speaker', unit('#1c2f4e', [[22, 170, '#142238', 'FILTERS', {}, [1, 2], [3, 4]], [196, 170, '#142238', 'TILT AND PHASE', {}, [5, 6], [7, led(8)]], [370, 168, '#142238', 'PLACE', {}, [9, 10], [0]]], { cap: 'white' })],
    ['Dynamic EQ', unit('#1c2f4e', [[22, 516, '#142238', 'DYNAMIC EQ', {}, [[11, { k: 'led', l: 14, name: 'On' }], 12, 13, 14, 15], [16, 18, 17, 19, 20]]], { cap: 'white' })], ['Limiter', unit('#1c2f4e', [[22, 516, '#142238', 'LIMITER', {}, [led(21, { name: 'On' }), 22, led(23), 24]]], { cap: 'white' })]] },
  'w-DEQ3': { tabs: [1, 2, 3].map((b) => { const i = (k) => (b - 1) * 9 + k; return [`Band ${b}`, unit('#4b4d38', [[22, 516, '#33201c', `BAND ${b}`, {}, [i(5), i(7), i(6), i(8), i(9)], [i(1), i(2), i(3), i(4), ...(b > 1 ? [] : [0])]]], { cap: 'white' })]; }) },
  'w-*EVEN*': { tabs: [['Gate', unit('#5a1614', [[22, 330, '#46100f', 'GATE', cap('red'), [1, 2, 3, 4]], [356, 182, '#46100f', '', {}, [led(7, { name: 'On' }), led(5), led(6)], [MIX]]])], ['EQ', unit('#3a1d63', even88(7, [led(8)], [23]))],
    ['Comp', unit('#1d5560', [[22, 200, '#164049', 'LIMITER', {}, [led(24, { name: 'On' }), 25], [26, led(27)]], [226, 312, '#164049', 'COMPRESSOR', {}, [led(28, { name: 'On' }), 29, 30], [31, led(32), 33]]])]] },
  'w-*SOUL*': { tabs: [['Gate', unit('#8d1f5f', [[22, 330, '#6f174b', 'GATE', cap('silver'), [1, 2, 3, 4]], [356, 182, '#6f174b', '', {}, [led(7, { name: 'On' }), led(5)], [6, MIX]]])], ['EQ', unit('#1f5a66', soul(7, 21, [led(8)]))],
    ['Comp', unit('#4f6b1f', [[22, 330, '#3c5217', 'COMPRESSOR', cap('silver'), [23, 24, 26]], [356, 182, '#3c5217', '', {}, [led(22, { name: 'On' }), led(25), led(27)]]])]] },
  'w-*VINTAGE*': { tabs: [['Comp', unit('#143a1c', [[22, 220, '#0e2a14', 'COMPRESSOR', { all: { cap: 'green', r: 20, l: -34, v: 31 } }, [1, 2]], [246, 292, '#0e2a14', '', cap('green'), [3, 4, 5], [led(6, { name: 'On' }), MIX]]])], ['EQ', { ...unit('#7c2426', pulsar(5, true)), cut: /^EQ\d / }],
    ['Limiter', unit('#a9a2d6', [[22, 330, '#8f87c4', 'LIMITER', { all: { cap: 'blue', r: 22, l: -36, v: 33 } }, [23, 24]], [356, 182, '#8f87c4', '', {}, [col(25, 44, 2), led(26, { name: 'On' })]]], DARK)]] },
  'w-*BUS*': { tabs: [['Warmth', unit('#3a2f16', [[22, 400, '#2b2310', 'WARMTH', cap('yellow'), [1, 2, 3, 4, 5]], [426, 112, '#2b2310', '', {}, [led(6, { name: 'On' })], [MIX]]])], ['EQ', unit('#1d4a26', even84(6, [led(7)], [16]))],
    ['Comp', unit('#5e1422', [[22, 420, '#470e19', 'COMPRESSOR', cap('purple'), [17, 18, 19, 20, 21]], [446, 92, '#470e19', '', {}, [led(22, { name: 'On' })]]])]] },
  'w-*MASTER*': { tabs: [['Tape', unit('#a33a3a', [[22, 330, '#8a2e2e', 'TAPE', { all: { cap: 'white', r: 18, l: -32, v: 29 } }, [1, 2, MIX]], [356, 182, '#8a2e2e', '', {}, [led(5, { name: 'On' }), led(3), led(4)]]])], ['EQ', unit('#7d8f7a', mach(4, [led(13)]), { ...DARK, r: 14, l: -27, v: 25 })],
    ['Enhancer', unit('#a8972a', ultra(13, 12, [led(25, { name: 'On' })], []), { ink: '#241a06' })], ['Limiter', unit('#a9b6cc', limit(25, [led(33, { name: 'On' })], [led(30)]), DARK)]] },

  SMR: smr('SMR REVERB'), SMRH: smr('SMR HALL', [8]), SMRR: smr('SMR ROOM', [8]), SMRE: smr('SMR EMT', [6, 7, 9]),
  GVRB: unit('#1b1c1e', [[22, 118, '#141516', 'GATED REVERB', { edge: '#e8e8e4' }, [7, 8]], [144, 270, '#141516', 'GATE', { edge: '#e8e8e4', all: { r: 15, l: -28, v: 26 } }, [0, 2, 3, 4]], [418, 120, '#141516', '', { edge: '#e8e8e4' }, [col(1, 34, 3), col(5, 34, 3)], [6]]], { cap: 'silver', ys: [44, 118] }),
  TAPD: unit('#1d5488', [[22, 116, '#1a4a78', 'INPUT FILTERS', { edge: '#dfe9f2' }, [9, 10]], [142, 240, '', 'STEREO TAP DELAY', {}, [[0, { r: 16, l: -29, v: 27 }], led(2), [1, { r: 16, l: -29, v: 27 }]], [4, 3, 5]], [386, 152, '#1a4a78', 'FEEDBACK', { edge: '#dfe9f2' }, [11, 12, led(8)], [6, 7]]], { sheen: 'brush' }),
  ADT: unit('#4a4b4d', [[60, 130, '#434446', 'ADT DOUBLER', { edge: '#e8e8e4' }, [keys(0, 84)]], [194, 210, '#434446', 'DOUBLING', { edge: '#e8e8e4', all: { cap: 'red', r: 16, l: -29, v: 27 } }, [1, 2, led(3)]], [408, 92, '#434446', 'AUTO PAN', { edge: '#e8e8e4', all: { r: 12 } }, [[4, { cap: 'red' }]], [[5, { cap: 'blue' }]]]], { under: box(0, 0, 46, 155, 0, '#141516') + box(514, 0, 46, 155, 0, '#141516') }),
  FLGR: unit('#c3c5c8', [[22, 210, '#a637a0', 'LFO', {}, [keys(0, 110)], [1, [2, { r: 16, l: -28, v: 27 }], 9]], [236, 90, '#a637a0', 'DEPTH', {}, [3], [led(4)]], [330, 208, '#a637a0', 'FLANGER', {}, [[5, { r: 16, l: -28, v: 27 }], 8], [6, 7]]], { sheen: 'brush' }),
  CHOR: unit('#7accc8', [[22, 180, '#8ad8d4', 'STEREO FIELD', { edge: '#0c2a2a' }, [1, led(4), 5]], [206, 200, '#8ad8d4', 'CHORUS', { edge: '#0c2a2a', all: { cap: 'silver' } }, [[2, { r: 16, l: -28, v: 27 }], [3, { r: 16, l: -28, v: 27 }]], [keys(0, 90), 8]], [410, 128, '#8ad8d4', 'AUTO PAN', { edge: '#0c2a2a', all: { cap: 'silver' } }, [6], [7]]], { ink: '#0c2a2a' }),
  SYMP: unit('#2a2b2d', [[22, 236, '', '', { y: 116 }, [keys(0, 90), 1, 5]], [262, 276, '', '', {}, [[2, { r: 16, l: -28, v: 27 }], [3, { r: 16, l: -28, v: 27 }], led(4)], [6, 7, 8]]], { sheen: 'brush', under: box(28, 14, 226, 58, 1, '#0d0d0a', 'stroke="#9a9da1" stroke-width="3"') + text(141, 40, 'SYMPHONIC', 19, 'fill="#2fc7ac"') + text(141, 60, 'CHORUS', 16, 'fill="#f4f4f0" font-weight="700"') }),
  SUBH: unit('#5b5c5e', [[40, 130, '', '', { all: { cap: 'red', r: 17, l: -31, v: 28 }, y: 100 }, [0]], [190, 210, '#505153', 'SUB LEVELS', { edge: '#e8e8e4', all: { cap: 'red', r: 17, l: -31, v: 28 } }, [1, 2]], [404, 134, '#505153', 'UPPER', { edge: '#e8e8e4' }, [[3, { cap: 'blue', r: 17, l: -31, v: 28 }], col(4, 30, 2)]]], { sheen: 'brush', under: title(38, 28, 'Sub|harmonics', 17, 'fill="#ff7a6c" font-weight="400"') }),
  PHSR: unit('#55585b', [[22, 110, '#494c4f', 'PHASER', { edge: '#d8d8d4' }, [keys(0, 84)], [1]], [136, 190, '#494c4f', 'STAGES', { edge: '#d8d8d4' }, [6, 7], [3]], [330, 208, '#494c4f', 'SWEEP', { edge: '#d8d8d4' }, [[2, { r: 16, l: -28, v: 27 }], [8, { r: 16, l: -28, v: 27 }]], [4, 5, 9]]], { sheen: 'brush', cap: 'silver' }),
  DSSR: unit('#3c3e41', [[22, 118, '', '', {}, [led(6)]], ...[0, 1].map((s) => [144 + 199 * s, 195, '#4a4d50', `DE-ESSER ${s + 1}`, { edge: '#8d9196' }, [[3 * s, { cap: 'red' }], [3 * s + 1, { cap: 'green' }], 3 * s + 2]])], { sheen: 'brush', r: 16, l: -29, v: 27, under: title(30, 40, 'De-esser', 19, 'fill="#e8e8e4" font-weight="400" font-family="Georgia,serif"') }),
  BBDL: unit('#2c2c2c', [[22, 130, '#383838', 'FILTER', {}, [5, 6], [3]], [156, 214, '#383838', 'BUCKET BRIGADE', {}, [[0, { cap: 'red' }], led(4), [1, { cap: 'red' }], 16], [13, 12, 14, 15]], [374, 164, '#383838', 'FEEDBACK', {}, [8, 7, 9], [2, 10, 11]]], { cap: 'silver', ink: '#d9cfae' }),
  SQEC: unit('#1a1b1c', [[30, 130, '', '', { y: 86 }, [0, led(7)]], [164, 110, '', '', { y: 82, all: { r: 23, l: -38, v: 34 } }, [2]], [278, 150, '', '', {}, [4, 5], [1, 3]], [432, 100, '', '', { y: 86, all: { r: 17, l: -31, v: 28 } }, [6]]], { cap: 'silver', ys: [53, 110], under: Array.from({ length: 28 }, (_, i) => line(`M${i * 20} 0l20 155M${i * 20 + 20} 0l-20 155`, '#2b2c2b', 1)).join('') + box(16, 8, 528, 139, 3, '#121314') + box(16, 8, 528, 11, 0, '#c4c7ca') + box(16, 136, 528, 11, 0, '#c4c7ca') + line('M162 24V131M276 24V131M430 24V131', '#6fae3f', 1) + title(28, 145, 'ECHO', 10, 'fill="#17181a"') }),
  DYEQ: { ...unit('#1b2027', [...[0, 1, 2, 3].map((b) => [14 + 118 * b, 115, TINTS[b], `BAND ${b + 1}`, {}, [4 + b, b, 8 + b], [12 + b, [16 + b, { name: 'Side' }], 20 + b]]), [486, 60, '#2c323b', '', {}, [29], [led(28)]]]), cut: /^Band \d / },
  MBC4: multi(4), MBC3: multi(3),
});
PANELS.DYEQ.at.push(...[0, 1, 2, 3].map((b) => [24 + b, 120 + 118 * b, 13, { k: 'led', name: '' }]));

// Two of the same device: one panel for each side.
const DOUBLE = { P1A2: 'P1A', PQ5S: 'PQ5', CMB2: 'CMB', FAC1M: 'FAC', FAC2: 'FAC', LEC2: 'LEC', ULC2: 'ULC', ENH2: 'ENH2', EXC2: 'EXC', AMP2: 'AMP', DRV2: 'DRV' };

const filled = (p, title) => ({ ink: '#eceae4', cap: 'black', r: 12, l: -26, v: 21, glow: '#ddd', more: '', title, ...p });
/** The panel of an effect, or undefined for the graphic EQs and the empty racks. twice: it has a side A and a side B with the same controls. tabs: it has a panel for each of its parts, and the first one is its picture. */
export const panelOf = (code) => { const p = PANELS[DOUBLE[code] ?? code]; return p && { ...filled(p.tabs?.[0][1] ?? p, p.tabs?.[0][0]), twice: code in DOUBLE, split: code.startsWith('w-*'), tabs: p.tabs?.map(([t, part]) => filled(part, t)) }; };
/** The picture of a panel for the rack and the effect list. A channel strip shows a slice of each of its parts. */
export const faceOf = (p, list) => (!p.split ? plateOf(p) + stillOf(p, list) : p.tabs.map((t, i, { length }) => { const w = 560 / length; return `<svg x="${i * w}" width="${w}" height="155" viewBox="${i * w} 0 ${w} 155">${plateOf(t)}${stillOf(t, list)}</svg>${i ? line(`M${i * w} 0V155`, '#fff', 3) : ''}`; }).join(''));
/** What a panel calls a control: "Gate range" is only "Range" on the Gate tab. */
export const nameOn = (p, c, label) => { const s = (label.startsWith(`${p.title} `) ? label.slice(p.title.length + 1) : label).replace(p.cut ?? '', ''); return c.name ?? s[0].toUpperCase() + s.slice(1); };
/** Picture of an effect that has no drawn panel: its name, and a glyph of 80 × 56 if there is one. */
export const wordsOf = (name, glyph) => plate(155, '#15171b') + screws(155) + text(280, 26, name.toUpperCase(), 15, 'fill="#8d939c" font-style="italic" font-weight="700"') + (glyph ? `<path d="${glyph}" transform="translate(180 38) scale(2.5 2)" fill="none" stroke="#7fd4ff" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` : '');
/** Picture of a graphic EQ, whose working page is all faders. */
export const bandsOf = (name) => plate(155, '#15171b') + screws(155) + text(280, 26, name.toUpperCase(), 15, 'fill="#8d939c" font-style="italic" font-weight="700"')
  + Array.from({ length: 32 }, (_, i) => { const x = 28 + i * 15.6 + (i === 31 ? 8 : 0); return line(`M${x} 42V138`, '#000', 2.5) + box(x - 4.5, 86, 9, 8, 1, '#d6d9dd'); }).join('');
const needleBox = (x, y, w) => box(x + 2, y + 2, w - 4, w * 0.6, 3, '#e9c56a', 'stroke="#0c0c0c" stroke-width="4"') + line(`M${x + w * 0.18} ${y + w * 0.32}Q${x + w / 2} ${y + w * 0.08} ${x + w * 0.82} ${y + w * 0.32}`, '#1a1208', 1.2) + line(`M${x + w / 2} ${y + w * 0.58}L${x + w * 0.24} ${y + w * 0.24}`, '#1a1208', 1.4);
/** Every option of one placed control filled in. */
export const placed = (p, [id, x, y, o = {}]) => ({ k: 'knob', r: p.r, l: p.l, v: p.v, cap: p.cap, ...(o.k === 'read' ? { l: 15, v: 0 } : {}), id, x, y, ...o });
/** Shades shared by all pictures. */
export const SHADES = `<linearGradient id="sheen" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".22"/><stop offset=".12" stop-color="#fff" stop-opacity=".07"/><stop offset=".6" stop-opacity="0"/><stop offset="1" stop-opacity=".35"/></linearGradient>
<linearGradient id="soft" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".3"/><stop offset=".8" stop-opacity="0"/><stop offset="1" stop-opacity=".3"/></linearGradient>
<linearGradient id="gloss" x2=".35" y2="1"><stop stop-color="#fff" stop-opacity=".75"/><stop offset=".42" stop-color="#fff" stop-opacity=".08"/><stop offset="1" stop-opacity=".3"/></linearGradient>
<linearGradient id="middle"><stop stop-color="#7a6b45" stop-opacity=".16"/><stop offset=".5" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#7a6b45" stop-opacity=".16"/></linearGradient>
<linearGradient id="brush" x2="1" y2=".3"><stop stop-color="#fff" stop-opacity=".18"/><stop offset=".3" stop-opacity=".12"/><stop offset=".55" stop-color="#fff" stop-opacity=".16"/><stop offset="1" stop-opacity=".25"/></linearGradient>
<linearGradient id="key" x2="0" y2="1"><stop stop-color="#74777c"/><stop offset=".5" stop-color="#3a3c40"/><stop offset="1" stop-color="#1d1e20"/></linearGradient>`;
const turn = (x, y, a, r) => { const t = ((a - 90) * Math.PI) / 180; return `${(x + Math.cos(t) * r).toFixed(1)} ${(y + Math.sin(t) * r).toFixed(1)}`; };
/** The plate with everything that never moves. */
export const plateOf = (p) => p.art + p.more + p.at.map((c) => placed(p, c)).filter((c) => c.k === 'knob').map((c) =>
  `<path d="${Array.from({ length: 11 }, (_, i) => `M${turn(c.x, c.y, i * 27 - 135, c.r + 2.5)}L${turn(c.x, c.y, i * 27 - 135, c.r + 5)}`).join('')}" stroke="${p.ink}" stroke-width=".9" fill="none"/>`).join('');
/** A still picture of the controls, for the rack and the effect list. list has each control's [name, spec]. */
export const stillOf = (p, list) => (p.needle ? needleBox(...p.needle) : '') + (p.meters ? [38, 54, 78, 94].map((x) => box(x - 4, 24, 11, 116, 1, '#5a1512')).join('') : '') + p.at.map((c, i) => {
  const { id, k, x, y, r, cap, len, w, l, side, big, dark, glow } = placed(p, c), at = (i * 7) % 5, n = list[id][1].names?.length;
  const words = text(side ? x + 11 : x, side ? y + 2.4 : y + l + 2.4, nameOn(p, placed(p, c), list[id][0]), 6.5, `font-weight="600" fill="${dark ? '#06222b' : glow || p.pages ? p.glow : p.ink}"${side ? ' text-anchor="start"' : ''}`);
  const key = (kx, ky, kw, kh, on) => box(kx - kw / 2, ky - kh / 2, kw, kh, 1.5, 'url(#key)', `stroke="${on ? '#3ecf5a' : '#000'}"`);
  if (k === 'fader') return `${words}${line(`M${x} ${y}V${y + len}`, '#0a0a0a', 3)}${box(x - 12, y + 8 + at * 13, 24, 13, 1.5, cap === 'redcap' ? '#d42a20' : '#d9dbde', 'stroke="#222"')}${line(`M${x - 12} ${y + 14.5 + at * 13}h24`, '#1a1b1d', 1.5)}`;
  if (k === 'read') return `${words}${box(x - 44, y - 10, 88, 20, 3, glow ? 'none' : '#0a0303')}${text(x, y + 4, ['100', '1.41', '51.0', '2.00', '0.50'][at], glow ? 10 : 13, `class="digits" fill="${p.glow}" font-weight="700"`)}`;
  if (k === 'keys') return words + Array.from({ length: n }, (_, j) => key(x - w / 2 + (w / n) * (j + 0.5), y, w / n - 1.5, 14, !j)).join('');
  if (k === 'col') return words + Array.from({ length: n }, (_, j) => key(x, y + (j - (n - 1) / 2) * 15.5, w, 14, !j)).join('');
  if (k === 'led') return words + key(x, y, big ? 28 : 15, big ? 20 : 12) + box(x - 3, y - 2.5, 6, 5, 1, '#101112');
  return `${words}<circle cx="${x}" cy="${y}" r="${r}" class="cap-${cap}"/><path d="M${turn(x, y, at * 45 - 100, r * 0.25)}L${turn(x, y, at * 45 - 100, r * 0.88)}" class="mark-${cap}"/>`;
}).join('');
