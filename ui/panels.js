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

const cream = (tab, glow) => ({
  h: 155, ink: '#2a2620', pages: 6, glow, cap: 'white',
  at: spread([0, 1, 2, 3, 4, 5], 36, 97.6, 46, { k: 'fader', len: 78, l: -29, v: -18 }),
  art: plate(155, '#f3ead3', 'soft') + '<rect width="560" height="155" fill="url(#middle)"/>' + box(5, 7, 550, 30, 3, '#060707', 'stroke="#3d1613" stroke-width="2"')
    + Array.from({ length: 5 }, (_, i) => line(Array.from({ length: 9 }, (_, k) => `M${56 + i * 97.6} ${51 + k * 8.4}h58`).join(''), '#1b1916', 1.4)).join('')
    + ['Hall', 'Ambience', 'Plate', 'Room', 'Chamber'].map((t, i) => box(12 + i * 117, 133, 72, 17, 2, t === tab ? '#8d8674' : '#dcd2ba', 'stroke="#a49b85"') + text(48 + i * 117, 145, t.toUpperCase(), 8, `fill="${t === tab ? '#0d0c0a' : '#a89f8a'}" font-weight="700"`)).join(''),
});
const blue = (words, at) => ({
  h: 155, glow: '#4fb7ff', at,
  art: plate(155, '#303236') + box(84, 45, 385, 25, 0, '#12a5d6') + lcd(91, 18, 175, 40, '#07107c', '#4fb7ff', words) + line('M0 79H560', '#08090a', 2) + line('M0 80.6H560', '#55585d', 0.8) + buttons(388, 24, 4, 2, 17, 9) + screws(155),
});
const pair = (words, first) => blue(words, [[5, 51, 42], [10, 302, 42], [11, 355, 42], ...spread(first, 51, 50.8, 118), ...spread([6, 7, 8, 9], 355, 51, 118)]);
const green = (words, ids, x0) => ({
  h: 155, art: plate(155, '#1b1c1e') + box(112, 10, 268, 58, 3, '#050505') + lcd(196, 25, 176, 35, '#35d468', '#0b5c28', words) + text(284, 20, 'REVERB', 7, 'font-weight="700" fill="#fff"') + buttons(395, 18, 4, 2, 21, 20) + box(24, 14, 26, 46, 2, 'url(#key)', 'stroke="#000"') + line('M0 76H560', '#000', 2)
    + '<circle cx="518" cy="26" r="7" fill="#050505" stroke="#ddd"/><circle cx="518" cy="52" r="7" fill="#050505" stroke="#ddd"/>' + screws(155),
  at: [[5, 80, 40], ...spread(ids, x0, 54.8, 116)],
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
// Two of the same device: one panel for each side.
const DOUBLE = { P1A2: 'P1A', PQ5S: 'PQ5', CMB2: 'CMB', FAC1M: 'FAC', FAC2: 'FAC', LEC2: 'LEC', ULC2: 'ULC', ENH2: 'ENH2', EXC2: 'EXC', AMP2: 'AMP', DRV2: 'DRV' };

/** The panel of an effect, or undefined for the graphic EQs. twice: it has a side A and a side B with the same controls. */
export const panelOf = (code) => { const p = PANELS[DOUBLE[code] ?? code]; return p && { ink: '#eceae4', cap: 'black', r: 12, l: -26, v: 21, glow: '#ddd', more: '', ...p, twice: code in DOUBLE }; };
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
  const { id, k, x, y, r, cap, len, w, l, name, side, big, dark, glow } = placed(p, c), at = (i * 7) % 5, n = list[id][1].names?.length;
  const words = text(side ? x + 11 : x, side ? y + 2.4 : y + l + 2.4, name ?? list[id][0], 6.5, `font-weight="600" fill="${dark ? '#06222b' : glow || p.pages ? p.glow : p.ink}"${side ? ' text-anchor="start"' : ''}`);
  const key = (kx, ky, kw, kh, on) => box(kx - kw / 2, ky - kh / 2, kw, kh, 1.5, 'url(#key)', `stroke="${on ? '#3ecf5a' : '#000'}"`);
  if (k === 'fader') return `${words}${line(`M${x} ${y}V${y + len}`, '#0a0a0a', 3)}${box(x - 12, y + 8 + at * 13, 24, 13, 1.5, cap === 'redcap' ? '#d42a20' : '#d9dbde', 'stroke="#222"')}${line(`M${x - 12} ${y + 14.5 + at * 13}h24`, '#1a1b1d', 1.5)}`;
  if (k === 'read') return `${words}${box(x - 44, y - 10, 88, 20, 3, glow ? 'none' : '#0a0303')}${text(x, y + 4, ['100', '1.41', '51.0', '2.00', '0.50'][at], glow ? 10 : 13, `class="digits" fill="${p.glow}" font-weight="700"`)}`;
  if (k === 'keys') return words + Array.from({ length: n }, (_, j) => key(x - w / 2 + (w / n) * (j + 0.5), y, w / n - 1.5, 14, !j)).join('');
  if (k === 'col') return words + Array.from({ length: n }, (_, j) => key(x, y + (j - (n - 1) / 2) * 15.5, w, 14, !j)).join('');
  if (k === 'led') return words + key(x, y, big ? 28 : 15, big ? 20 : 12) + box(x - 3, y - 2.5, 6, 5, 1, '#101112');
  return `${words}<circle cx="${x}" cy="${y}" r="${r}" class="cap-${cap}"/><path d="M${turn(x, y, at * 45 - 100, r * 0.25)}L${turn(x, y, at * 45 - 100, r * 0.88)}" class="mark-${cap}"/>`;
}).join('');
