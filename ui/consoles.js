// Small pictures of the consoles for the mixer menu, 240 × 144. All drawn by us from how the desks are laid out: no maker's logos, photos or artwork.
// PANELS has what is on each desk, seen flat from above. SHAPES has how the desk is bent. project() folds the first over the second.

const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
const pick = (c, ...at) => (typeof c === 'function' ? c(...at) : c);
const box = (x, y, w, h, fill, r = 1, more = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${more}/>`;
/** Rows of little boxes: buttons, lamps, name displays. fill can be (column, row) => colour. */
const keys = (x, y, cols, rows, dx, dy, w, h, fill) => many(rows, (r) => many(cols, (c) => box(+(x + c * dx).toFixed(1), y + r * dy, w, h, pick(fill, c, r), 0.6)));
const knobs = (x, y, cols, rows, dx, dy, r, fill = '#15171a', ring = '#8b919b') => many(rows, (j) => many(cols, (i) => `<circle cx="${+(x + i * dx).toFixed(1)}" cy="${y + j * dy}" r="${r}" fill="${pick(fill, i, j)}" stroke="${pick(ring, i, j)}" stroke-width=".9"/>`));
/** A bank of n faders in the width w. */
const faders = (x, y, n, w, h, cap = '#d9dce1', slot = '#050607') => {
  const dx = w / n, at = (i) => x + dx * (i + 0.5);
  return `<path d="${many(n, (i) => `M${at(i).toFixed(1)} ${y}v${h}`)}" stroke="${slot}" stroke-width="1.3"/>` + many(n, (i) => box(+(at(i) - dx * 0.3).toFixed(1), +(y + h * (0.3 + 0.22 * Math.sin(i * 0.9 + x))).toFixed(1), +(dx * 0.6).toFixed(1), 6.5, pick(cap, i), 0.8));
};
/** One name display above each fader of a bank. */
const names = (x, y, n, w, h, fill) => keys(x + 0.4, y, n, 1, w / n, 0, +(w / n - 0.8).toFixed(1), h, fill);
const screen = (x, y, w, h, back, inside = '') => box(x - 1.5, y - 1.5, w + 3, h + 3, '#050607', 1.5, 'stroke="#6a707a" stroke-width=".6"') + box(x, y, w, h, back, 0.5) + inside;
/** What is on a screen: channel strips, or an EQ curve. */
const strips = (x, y, w, h, n, a, b) => many(n, (i) => box(+(x + 1 + (i * (w - 1)) / n).toFixed(1), y + 2, +((w - 1) / n - 1).toFixed(1), h * 0.28, pick(a, i), 0.3) + box(+(x + 1 + (i * (w - 1)) / n).toFixed(1), +(y + h * (0.5 + ((i * 7) % 5) * 0.06)).toFixed(1), +((w - 1) / n - 1).toFixed(1), +(h * (0.42 - ((i * 7) % 5) * 0.06)).toFixed(1), pick(b, i), 0.3));
const curve = (x, y, w, h, colour) => `<path d="M${x + 1} ${y + h * 0.7}q${w * 0.12} ${-h * 0.4} ${w * 0.26} ${-h * 0.25}t${w * 0.24} ${h * 0.1}t${w * 0.26} ${-h * 0.15}t${w * 0.2} ${h * 0.35}" fill="none" stroke="${colour}" stroke-width="1.4"/>`;
/** The model's name in plain letters, where the desk has it. */
const label = (x, y, size, t, fill = '#aeb4bd', more = '') => `<text x="${x}" y="${y}" font-size="${size}" font-family="sans-serif" font-weight="700" fill="${fill}" ${more}>${t}</text>`;
const cycle = (...list) => (i) => list[i % list.length];
/** Colours in runs, as on a real layer: blocks([8, green], [4, blue]). */
const blocks = (...runs) => { const all = runs.flatMap(([n, c]) => Array(n).fill(c)); return (i) => all[i % all.length]; };

const GREEN = '#2fc46b', TEAL = '#25b5a5', BLUE = '#3b82e0', CYAN = '#35bfe6', RED = '#e0413c', AMBER = '#f0a02c', YELLOW = '#ead94c', PURPLE = '#9a5fe0', PINK = '#e06aa8', WHITE = '#e6e8ec', GREY = '#5a606a';

const sq = (screenOf, line, soft, name) => label(42, 20, 7, name)
  + knobs(47, 30, 5, 3, 9.5, 11, 3) + keys(45, 62, 11, 1, 4.6, 0, 3, 3, (i) => [RED, GREEN, GREY][i % 3])
  + screen(98, 14, 52, 36, ...screenOf) + knobs(103, 59, 6, 1, 8.5, 0, 2.6)
  + keys(160, 15, 5, 4, 8, 9, 5, 4, (c, r) => (c > 2 ? soft : r ? GREY : AMBER)) + knobs(163, 57, 4, 1, 9, 0, 3)
  + box(30, 69, 170, 2, line) + names(30, 73, 24, 170, 6, line) + keys(31.5, 82, 24, 2, 7.08, 4.5, 4, 2.6, (c, r) => (r ? RED : '#c9cdd4')) + faders(28, 93, 24, 172, 38) + keys(204, 76, 1, 8, 0, 6.6, 5, 4, soft);

/** A stage box with sockets on its front: X Air and M Air. */
const stagebox = (name) => box(31, 40, 11, 9, '#c9cdd4') + box(33, 42, 7, 6, '#0b0c0e') + knobs(58, 45, 2, 1, 14, 0, 5, '#0b0c0e', '#c9cdd4') + box(86, 41, 8, 8, '#c9cdd4') + box(88, 43, 4, 4, '#0b0c0e') + box(102, 40, 11, 9, '#c9cdd4') + box(104, 42, 7, 6, '#0b0c0e')
  + label(134, 49, 12, name, '#e6e8ec')
  + many(3, (r) => many(8, (c) => { const x = 36 + c * 17.4, y = 64 + r * 21.5; return `<circle cx="${x.toFixed(1)}" cy="${y}" r="7.2" fill="#08090b" stroke="#7d838d"/>` + (r < 2 ? `<circle cx="${x.toFixed(1)}" cy="${y}" r="2.6" fill="#33373e"/>` : many(3, (k) => `<circle cx="${(x + [-2.6, 2.6, 0][k]).toFixed(1)}" cy="${y + [-1.4, -1.4, 2.6][k]}" r="1.1" fill="#d9dce1"/>`)); }))
  + knobs(180, 85, 2, 1, 18, 0, 5, '#0b0c0e', '#e6e8ec') + knobs(180, 107, 1, 1, 0, 0, 5, '#0b0c0e', '#e6e8ec') + knobs(198, 107, 1, 1, 0, 0, 5.5, '#26292e');

/** What is on the panels, seen flat. */
const PANELS = {
  dlive: screen(66, 15, 44, 34, '#12305f', strips(66, 15, 44, 34, 8, '#3f74c4', '#7fa8e6')) + screen(124, 15, 44, 34, '#12305f', curve(124, 15, 44, 34, '#9cc4ff'))
    + knobs(41, 18, 2, 4, 9, 10, 2.8, '#22252a', TEAL) + knobs(117, 18, 1, 4, 0, 10, 2.4, '#22252a', TEAL) + knobs(69, 56, 11, 1, 9.8, 0, 2.5, '#22252a', TEAL)
    + keys(177, 14, 5, 6, 6, 6, 4, 3, (c, r) => (r === 1 ? RED : c > 2 ? '#c9cdd4' : GREY)) + knobs(180, 56, 3, 1, 10, 0, 3)
    + many(3, (b) => { const x = 23 + b * 66, c = [TEAL, GREEN, PURPLE][b]; return names(x, 67, 12, 61, 6, c) + knobs(x + 2.5, 79, 12, 1, 5.08, 0, 1.7, '#22252a', c) + keys(x + 1, 84, 12, 2, 5.08, 4, 3, 2.4, (i, r) => (r ? RED : '#c9cdd4')) + faders(x - 1, 94, 12, 62, 32); }),
  avantis: many(4, (i) => box([24, 214, 20.5, 217.5][i], 20 + (i >> 1) * 50, 2, 22, RED))
    + screen(35, 14, 78, 42, '#0d1512', strips(35, 14, 78, 42, 12, blocks([11, '#2b5a48'], [1, TEAL]), blocks([8, GREEN], [4, TEAL]))) + screen(121, 14, 72, 42, '#0d1512', strips(121, 14, 72, 42, 11, blocks([7, '#2b5a48'], [4, PURPLE]), blocks([6, TEAL], [2, YELLOW], [3, PURPLE])))
    + knobs(202, 18, 1, 4, 0, 11, 3.2)
    + many(2, (b) => { const x = 31 + b * 96; return names(x, 62, 12, 80, 5, b ? PURPLE : TEAL) + knobs(x + 3.3, 73, 12, 1, 6.67, 0, 2, '#0c0d0f', '#c9cdd4') + keys(x + 1.3, 79, 12, 3, 6.67, 4.4, 4, 2.6, (c, r) => [GREEN, '#c9cdd4', RED][r]) + faders(x, 95, 12, 80, 36); })
    + keys(114, 64, 2, 9, 6, 7, 4, 4, '#c9cdd4') + keys(210.5, 90, 1, 5, 0, 8, 5, 4, GREY),
  sq: sq(['#1e7fb8', strips(98, 14, 52, 36, 10, '#8fd6f5', '#c8ecfb')], CYAN, BLUE, 'SQ'),
  sqplus: sq(['#0f2a18', strips(98, 14, 52, 36, 10, GREEN, '#7be3a2')], GREEN, '#b98a52', 'SQ+'),
  qu: knobs(46, 24, 6, 3, 12, 14, 4.2, '#26292e', '#b8bdc6') + label(43, 66, 6.5, 'Qu')
    + screen(122, 17, 48, 34, '#0e1613', curve(122, 17, 48, 34, GREEN) + strips(122, 41, 48, 10, 12, TEAL, AMBER)) + knobs(126, 60, 6, 1, 8, 0, 2.6)
    + keys(179, 17, 3, 6, 8, 8, 5, 4, (c, r) => (r < 2 ? TEAL : c === 2 ? AMBER : GREY))
    + names(32, 72, 22, 168, 5, blocks([12, TEAL], [6, BLUE], [4, PURPLE])) + keys(34, 80, 22, 3, 7.64, 4.4, 4.2, 2.6, (c, r) => [RED, '#c9cdd4', GREEN][r]) + faders(32, 95, 22, 168, 34, '#8b919b') + keys(203, 74, 1, 8, 0, 7, 5, 4, TEAL),
  quold: box(26, 13, 58, 40, '#0c0d10', 1, `stroke="${CYAN}" stroke-width=".7"`) + label(55, 37, 12, 'Qu', '#c9cdd4', 'text-anchor="middle"')
    + knobs(94, 20, 6, 3, 9.5, 14, 3.2, (c) => (c < 1 ? '#7a2622' : '#26292e'), '#c9cdd4') + screen(156, 15, 34, 24, '#25459a', strips(156, 15, 34, 24, 8, CYAN, '#d4e6ff')) + keys(156, 45, 6, 1, 6, 0, 4, 4, (i) => (i === 3 ? RED : GREY))
    + keys(198, 14, 2, 8, 9, 6, 6, 3.4, (c, r) => (c ? [GREEN, GREEN, GREEN, GREEN, GREEN, YELLOW, YELLOW, RED][7 - r] : CYAN))
    + keys(24, 60, 24, 2, 7.1, 5, 4.4, 3, (c, r) => (r ? GREEN : '#c9cdd4')) + box(20, 72, 174, 9, '#123c4a') + names(22, 74, 24, 170, 5, CYAN) + faders(22, 87, 25, 178, 42, blocks([24, WHITE], [1, RED])) + keys(203, 70, 2, 8, 8, 7.4, 5, 4, (c, r) => (r > 4 ? BLUE : c ? CYAN : '#c9cdd4')),
  cq: box(38, 11, 164, 34, '#202226') + many(2, (r) => many(8, (c) => `<circle cx="${49 + c * 12.6}" cy="${20 + r * 15}" r="5.6" fill="#08090b" stroke="#7d838d"/><circle cx="${49 + c * 12.6}" cy="${20 + r * 15}" r="2" fill="#3a3e45"/>`)) + knobs(153, 18, 3, 3, 9.5, 9.5, 2.8, '#08090b', '#c9cdd4') + knobs(188, 20, 1, 2, 0, 15, 5.2, '#08090b', '#c9cdd4')
    + screen(68, 54, 98, 58, '#14181c', many(5, (c) => many(3, (r) => box(71 + c * 13, 65 + r * 15, 11, 12, [['#2f8f56', '#2b3a55', '#2f8f56'], ['#2f8f56', '#7a2f35', '#2b3a55'], ['#3a4a86', '#2b3a55', '#7a2f35']][r][c % 3]))) + box(68, 54, 98, 7, '#333a44', 0) + box(148, 54, 18, 58, '#c4353a', 0) + `<path d="M157 66v40" stroke="#5e1215" stroke-width="2"/>` + box(152, 78, 10, 7, '#f3d24c'))
    + many(3, (i) => `<circle cx="${50 + i * 3}" cy="${62 + i * 19}" r="6.5" fill="#0e0f11" stroke="#5a606a"/><circle cx="${50 + i * 3}" cy="${62 + i * 19}" r="2" fill="${[WHITE, CYAN, YELLOW][i]}"/>`)
    + keys(178, 56, 1, 3, 0, 13, 13, 8, '#c9cdd4') + `<circle cx="184" cy="108" r="8" fill="#0e0f11" stroke="#5a606a"/>` + knobs(86, 124, 5, 1, 15.5, 0, 4.4, (i) => (i === 1 ? BLUE : '#c9cdd4'), '#0e0f11') + label(178, 132, 8, 'CQ'),
  gld: box(24, 15, 66, 34, '#0a0b0d', 2, 'stroke="#4a4f58"') + label(33, 27, 9, 'GLD')
    + box(97, 14, 58, 38, '#2a2140', 2, `stroke="${PURPLE}" stroke-width=".8"`) + knobs(104, 21, 6, 3, 9, 12, 3, (c, r) => (r === 1 ? AMBER : c < 1 ? RED : '#15171a'), '#c9cdd4')
    + box(161, 13, 47, 40, '#2a2140', 2, `stroke="${PURPLE}" stroke-width=".8"`) + screen(165, 17, 39, 28, '#3d6fb8', strips(165, 17, 39, 28, 8, '#a8c9f5', '#e0edff')) + keys(166, 48, 6, 1, 6.6, 0, 4.5, 3, '#c9cdd4') + knobs(215, 20, 1, 4, 0, 9, 2.6)
    + [[20, 12, GREEN], [103, 8, BLUE], [164, 8, PINK]].map(([x, n, c]) => { const w = n * 6.6; return names(x, 59, n, w, 8, c) + knobs(x + 3.3, 73, n, 1, 6.6, 0, 2, CYAN, '#15171a') + keys(x + 1.4, 78, n, 2, 6.6, 5, 3.8, 3, (i, r) => (r ? RED : BLUE)) + faders(x, 90, n, w, 34, WHITE); }).join('')
    + keys(158, 72, 1, 7, 0, 7, 4, 4, (c, r) => (r > 4 ? RED : '#c9cdd4')) + keys(218, 60, 1, 9, 0, 7, 4, 4, GREEN),
  ilive: [[33, 3], [69, 6], [131, 3]].map(([x, n]) => box(x, 16, n * 9.4 + 3, 42, '#34383f', 1.5, 'stroke="#6a707a" stroke-width=".6"') + knobs(x + 6, 24, n, 3, 9.4, 13, 3, '#121316', (c, r) => [YELLOW, RED, GREEN][(c + r) % 3])).join('')
    + screen(170, 18, 32, 28, '#8a7fc0', curve(170, 18, 32, 28, '#fff')) + keys(171, 51, 5, 1, 6.4, 0, 4.4, 4, '#c9cdd4') + keys(206, 20, 1, 6, 0, 6, 3.4, 3.4, (c, r) => (r ? GREEN : RED))
    + [[26, 12, blocks([12, GREEN])], [103, 8, blocks([2, RED], [3, CYAN], [3, BLUE])], [157, 8, blocks([3, CYAN], [2, YELLOW], [3, PINK])]].map(([x, n, c]) => { const w = n * 6.1; return names(x, 67, n, w, 8, c) + keys(x + 1.2, 79, n, 2, 6.1, 5, 3.6, 3, (i, r) => (r ? RED : '#c9cdd4')) + faders(x, 91, n, w, 34, '#17191c'); }).join('')
    + keys(208.5, 70, 1, 7, 0, 8, 5, 4, '#c9cdd4'),
  x32: many(3, (i) => box(24 + i * 34, 14, 31, 44, '#26292f', 1.5, 'stroke="#50565f" stroke-width=".6"')) + knobs(31, 21, 3, 4, 8.5, 10, 2.8, '#111215', (c, r) => (r === 1 ? AMBER : '#aeb4bd')) + knobs(65, 21, 3, 4, 8.5, 10, 2.8, '#111215', (c, r) => (c === 1 ? AMBER : '#aeb4bd')) + knobs(101, 21, 3, 4, 8.5, 10, 2.8, (c, r) => (r === 2 ? RED : '#111215'), '#aeb4bd')
    + box(130, 11, 82, 49, '#30343b', 3, 'stroke="#6a707a"') + screen(136, 16, 48, 29, '#7fb8e8', strips(136, 16, 48, 29, 10, '#dff0ff', '#2b5f94')) + keys(189, 16, 2, 9, 4.5, 3.4, 3.4, 2.4, (c, r) => (r < 1 ? RED : r < 3 ? YELLOW : GREEN)) + knobs(141, 53, 6, 1, 8, 0, 2.8) + keys(202, 17, 1, 6, 0, 6.6, 6, 4, GREY)
    + [[16, 16, blocks([4, GREEN], [4, CYAN], [4, YELLOW], [4, PINK])], [129, 9, blocks([8, BLUE], [1, RED])]].map(([x, n, c]) => { const w = n * 6.6; return keys(x + 1.2, 66, n, 2, 6.6, 5, 4.2, 3.2, (i, r) => (r ? YELLOW : GREEN)) + names(x, 77, n, w, 7, c) + keys(x + 1.2, 86, n, 1, 6.6, 0, 4.2, 3.2, RED) + faders(x, 92, n, w, 38, WHITE); }).join('')
    + keys(122.5, 76, 1, 6, 0, 9, 4, 5, (c, r) => (r < 1 ? GREEN : GREY)) + knobs(197, 70, 4, 1, 8, 0, 2.8) + keys(194, 78, 4, 3, 8, 7, 5.5, 4.5, (c, r) => [GREEN, AMBER, '#c9cdd4'][r]) + keys(194, 104, 2, 3, 8.5, 9, 6.5, 6.5, RED) + keys(213, 104, 2, 3, 8, 9, 6, 6, '#c9cdd4'),
  m32: box(39, 10, 162, 46, '#1b1d21', 2, 'stroke="#3a3e45"')
    + knobs(47, 18, 7, 4, 9.4, 10, 3, (c, r) => (c === 3 ? '#8e2a28' : '#2b2f35'), WHITE) + screen(115, 15, 44, 27, '#2a4fa8', strips(115, 15, 44, 27, 10, '#dfe8ff', AMBER)) + keys(162, 15, 1, 8, 0, 3.4, 3.4, 2.4, (c, r) => (r < 1 ? RED : GREEN)) + knobs(119, 50, 5, 1, 9, 0, 2.6) + knobs(174, 19, 3, 3, 9.5, 13, 3.2, '#2b2f35', WHITE)
    + [[27, 16, blocks([8, YELLOW], [8, WHITE])], [128, 9, blocks([8, PURPLE], [1, WHITE])]].map(([x, n, c]) => { const w = n * 6; return keys(x + 1, 67, n, 2, 6, 5, 3.8, 3, (i, r) => (r ? AMBER : WHITE)) + names(x, 78, n, w, 6, c) + faders(x, 89, n, w, 42, '#9aa0aa'); }).join('')
    + knobs(188, 70, 4, 1, 6.4, 0, 2.6, '#2b2f35', WHITE) + keys(185.5, 77, 4, 1, 6.4, 0, 5, 5, CYAN) + keys(186, 87, 4, 5, 7.4, 9, 5, 5, '#c9cdd4'),
  wing: label(27, 20, 8, 'WING', '#4a4f58')
    + box(26, 25, 34, 27, '#24272c', 2) + knobs(33, 32, 3, 2, 10, 12, 3, '#0c0d0f', '#c9cdd4')
    + box(65, 5, 72, 50, '#17191c', 2, 'stroke="#6a707a"') + screen(70, 9, 62, 34, '#10131c', box(70, 9, 62, 5, '#b14a1c', 0) + curve(70, 13, 62, 30, YELLOW) + box(72, 34, 58, 7, '#2a5fae')) + knobs(75, 50, 6, 1, 10.4, 0, 2.6, '#dcdfe3', '#0c0d0f')
    + box(143, 11, 46, 42, '#24272c', 2) + knobs(150, 18, 5, 3, 8, 13, 2.8, '#0c0d0f', (c, r) => [CYAN, GREEN, AMBER][r]) + keys(194, 13, 3, 5, 8, 8, 6, 5, (c, r) => (r === 1 ? RED : '#24272c'))
    + [[20, 12], [102, 8], [186, 4]].map(([x, n], b) => { const w = n * 6.5; return box(x - 1, 58, w + 2, 8, '#101114') + names(x, 59.5, n, w, 5, [BLUE, PURPLE, AMBER][b]) + keys(x + 1, 69, n, 3, 6.5, 4.6, 4.4, 3, (i, r) => [AMBER, '#24272c', RED][r]) + faders(x, 84, n, w, 30, '#24272c', '#6a707a'); }).join('')
    + box(158, 58, 24, 40, '#24272c', 2) + keys(161, 61, 3, 4, 6.6, 6, 5, 4, (c, r) => (r ? '#c9cdd4' : AMBER)) + knobs(163, 90, 3, 1, 7, 0, 2.4) + `<circle cx="170" cy="107" r="7" fill="#17191c" stroke="#5a606a"/><circle cx="168" cy="105" r="2" fill="#3a3e45"/>`,
  xair: stagebox('X AIR'),
  mair: stagebox('M AIR'),
  quantum: many(3, (b) => { const x = 20 + b * 70, c = [PURPLE, CYAN, RED][b]; return screen(x + 5, 37, 48, 28, ['#8d90c4', '#0d1014', '#b86a70'][b], b === 1 ? curve(x + 5, 37, 48, 28, WHITE) : strips(x + 5, 37, 48, 28, 12, ['#c9cbea', '', '#e8b4b8'][b], ['#4a4d80', '', '#7a2f35'][b]))
      + keys(x + 57, 37, 1, 6, 0, 5, 4, 3, (k, r) => [GREEN, AMBER, RED][r % 3]) + knobs(x + 2.4, 72, 12, 2, 4.9, 6, 1.7, '#0c0d0f', (i, r) => (r ? GREEN : c)) + names(x, 82, 12, 59, 4, c) + faders(x, 89, 12, 59, 32, WHITE); }),
  sd: many(8, (i) => box(14 + (i % 2) * 206, [10, 46, 63, 122][i >> 1], 6, 13, '#d3222b'))
    + label(40, 20, 8, 'SD', '#c9cdd4') + keys(40, 28, 6, 4, 6.4, 9, 4.2, 4.2, (c, r) => (c > 2 ? '#c9cdd4' : r === 3 ? RED : GREY)) + box(84, 11, 78, 48, '#c8a8b2', 1.5) + screen(87, 14, 72, 42, '#2f86cf', strips(87, 14, 72, 42, 12, '#a6d6f7', '#bfe2fa'))
    + knobs(170, 17, 4, 5, 9, 10, 2.8, '#0c0d0f', (c, r) => (c === 3 ? AMBER : '#c9cdd4')) + knobs(42, 69, 18, 1, 9.2, 0, 2.6, '#0c0d0f', '#c9cdd4')
    + names(28, 77, 24, 180, 5, PINK) + keys(29.6, 85, 24, 1, 7.5, 0, 4.4, 3, WHITE) + faders(28, 91, 25, 184, 38, '#f0dde4', '#e06a8a'),
  hd: screen(37, 14, 86, 48, '#1c2c5c', box(37, 14, 86, 6, '#5b78c8', 0) + strips(37, 20, 80, 42, 16, '#c0a8f0', '#6d8fe8') + box(118, 20, 5, 42, PINK, 0))
    + knobs(134, 17, 5, 5, 9, 11, 2.7, '#0e1a2c', (c, r) => [GREEN, RED, WHITE, AMBER][(c + r * 2) % 4]) + keys(180, 14, 4, 9, 7, 5.5, 4.4, 3, (c, r) => [GREEN, WHITE, AMBER][(c + r) % 3])
    + [[26, 12], [135, 12]].map(([x, n], b) => { const w = n * 6.6; return names(x, 72, n, w, 6, b ? cycle(CYAN, GREEN) : cycle(PINK, AMBER)) + keys(x + 1.3, 81, n, 2, 6.6, 5, 4, 3, (i, r) => (r ? RED : WHITE)) + faders(x, 92, n, w, 31, '#e6e8ec'); }).join('') + many(3, (i) => screen(108, 74 + i * 17, 24, 11, '#2f8f86')),
  dm7: box(20, 13, 200, 46, '#0c0d0f', 1.5)
    + screen(25, 17, 80, 38, '#15181c', strips(25, 17, 80, 38, 12, '#46505e', blocks([4, BLUE], [4, GREEN], [4, AMBER]))) + screen(118, 17, 60, 38, '#15201c', curve(118, 17, 60, 24, YELLOW) + strips(118, 42, 60, 12, 12, TEAL, PURPLE)) + screen(190, 17, 26, 38, '#1c222a', keys(192, 20, 3, 5, 8, 7, 6, 5, (c, r) => (r === 1 ? GREEN : '#4a5a70')))
    + knobs(111.5, 22, 1, 4, 0, 9, 2.2, '#212327', PURPLE) + knobs(184.5, 22, 1, 4, 0, 9, 2.2, '#212327', PURPLE)
    + [[17, 12, blocks([12, AMBER])], [108, 12, blocks([6, CYAN], [6, PINK])], [199, 4, blocks([4, WHITE])]].map(([x, n, c]) => { const w = n * 6.4; return knobs(x + 3.2, 66, n, 1, 6.4, 0, 2, '#0c0d0f', '#c9cdd4') + keys(x + 1.2, 71, n, 2, 6.4, 4.6, 4, 3, (i, r) => (r ? RED : GREEN)) + names(x, 81, n, w, 5, c) + faders(x, 90, n, w, 40, WHITE); }).join('')
    + many(2, (b) => keys(96.5 + b * 91, 82, 1, 5, 0, 10, 8, 6, (c, r) => (r === 2 ? CYAN : '#c9cdd4'))),
  dm5: many(2, (b) => { const x = 20 + b * 104; return screen(x, 28, 74, 40, '#101418', b ? curve(x, 28, 74, 22, GREEN) + strips(x, 50, 74, 18, 12, '#8e2a28', BLUE) : strips(x, 28, 74, 40, 12, '#3f6f5a', blocks([8, AMBER], [4, BLUE])))
    + knobs(x + 85, 33, 1, 4, 0, 10, 3.4, '#0c0d0f', (c, r) => [WHITE, CYAN, YELLOW, RED][r]) + keys(x + 1, 74, 12, 2, 6.2, 4.6, 4, 3, (i, r) => (r ? RED : WHITE)) + faders(x, 85, 12, 74, 33, WHITE) + screen(x + 79, 76, 15, 18, '#15403a', keys(x + 81, 78, 2, 3, 6, 5.4, 5, 4, GREEN)) + keys(x + 79, 99, 2, 3, 8, 6.4, 6, 4.4, (c, r) => (r < 1 ? AMBER : '#c9cdd4')); }),
  dm3: screen(69, 11, 78, 47, '#14181c', strips(69, 11, 78, 24, 9, '#2f8f56', TEAL) + curve(69, 28, 78, 22, YELLOW) + box(69, 50, 78, 8, PINK, 0)) + knobs(163, 18, 1, 3, 0, 13, 4.4, '#0c0d0f', '#c9cdd4')
    + label(153, 57, 7, 'DM3') + keys(63, 65, 9, 3, 9.6, 6, 6, 4, (c, r) => [GREEN, '#c9cdd4', AMBER][r]) + faders(61, 85, 9, 87, 48, blocks([8, WHITE], [1, RED]))
    + `<circle cx="166" cy="72" r="6.5" fill="#e6e8ec" stroke="#0c0d0f"/>` + keys(154, 84, 3, 2, 9, 7, 7, 5, (c, r) => (r ? GREEN : '#c9cdd4')) + box(154, 99, 25, 7, CYAN) + keys(154, 111, 3, 3, 9, 8, 7, 5.5, AMBER),
  cl: box(26, 25, 60, 42, '#17191c', 1.5) + label(33, 50, 13, 'CL', '#5f6570') + box(90, 23, 66, 47, '#565b63', 2) + knobs(96, 29, 3, 5, 7.5, 8.6, 2.6, '#1b1d21', (c, r) => [RED, GREEN, CYAN, WHITE, AMBER][r]) + screen(118, 27, 34, 38, '#1f3f66', strips(118, 27, 34, 38, 8, '#a8d0f2', CYAN))
    + box(161, 25, 53, 19, '#0c0d0f', 1) + strips(161, 25, 53, 19, 16, PINK, GREEN)
    + box(86, 74, 48, 44, '#565b63', 1)
    + [[16, blocks([8, CYAN])], [51, blocks([8, GREEN])], [87.5, blocks([8, PINK])], [140, blocks([8, AMBER])], [180, blocks([8, RED])]].map(([x, c]) => { const w = x === 87.5 ? 45 : 33; return keys(x + 0.6, 78, 8, 2, w / 8, 4.6, 2.8, 3, (i, r) => (r ? '#c9cdd4' : GREY)) + names(x, 88, 8, w, 5, c) + faders(x, 95, 8, w, 22, WHITE); }).join('') + keys(216, 80, 1, 5, 0, 7, 5, 4, '#c9cdd4'),
  ql: box(24, 15, 84, 42, '#121316', 1.5, 'stroke="#3a3e45"') + label(38, 42, 16, 'QL', '#5f6570')
    + keys(114, 17, 3, 7, 6, 5.6, 4, 3.4, (c, r) => (r === 2 ? AMBER : '#c9cdd4')) + screen(135, 15, 46, 40, '#1f4a86', strips(135, 15, 46, 40, 8, CYAN, '#a8d0f2')) + knobs(192, 20, 3, 2, 10, 11, 3.2, '#0c0d0f', '#c9cdd4') + keys(189, 41, 4, 3, 7, 5.6, 5, 3.6, (c, r) => (r === 2 && c > 1 ? RED : '#c9cdd4'))
    + keys(19.8, 65, 32, 2, 6.1, 5, 3.6, 3, (c, r) => (r ? AMBER : GREY)) + box(17, 75, 199, 8, '#0c0d0f') + names(18.5, 76.5, 32, 195, 5, blocks([8, CYAN], [8, WHITE], [8, BLUE], [8, WHITE])) + faders(18.5, 88, 32, 195, 40, WHITE) + faders(216, 88, 1, 7, 40, RED),
  tf: label(52, 38, 14, 'TF', '#4a4f58')
    + knobs(105, 20, 2, 1, 10, 0, 3, '#33373e', AMBER) + keys(101, 29, 3, 4, 6, 6, 4, 4, (c, r) => (r > 2 ? AMBER : GREY)) + screen(127, 15, 48, 28, '#d5dbe2', box(127, 15, 48, 5, '#2a3038', 0) + strips(127, 20, 48, 23, 10, '#8fb4d8', '#5a6a7c')) + knobs(132, 51, 4, 1, 12, 0, 2.6, '#33373e') + `<circle cx="184" cy="50" r="4.5" fill="#d5dbe2"/>`
    + keys(182, 16, 3, 3, 8, 7, 5.5, 4, (c, r) => (r ? AMBER : GREY)) + knobs(192, 41, 2, 1, 10, 0, 3, '#33373e', AMBER) + keys(210, 16, 1, 9, 0, 4, 4, 2.6, (c, r) => (r < 1 ? RED : r < 3 ? AMBER : GREEN))
    + keys(19.5, 63, 32, 2, 6.1, 5, 3.8, 3.2, (c, r) => (r ? '#fff' : '#6a707a')) + box(18, 73.5, 200, 7, '#17181c') + names(18.5, 74.5, 32, 195, 4, blocks([4, BLUE], [4, PINK], [4, RED], [4, AMBER], [4, GREEN], [4, CYAN], [4, PURPLE], [4, YELLOW])) + faders(18.5, 85, 32, 195, 46, '#fff', '#5a606a') + faders(215, 85, 1, 8, 46, RED, '#5a606a'),
  rack: box(24, 37, 192, 70, '#3c4047', 2) + many(4, (i) => box(11 + (i % 2) * 210, 42 + (i >> 1) * 53, 8, 5, '#50565f', 2.5))
    + box(84, 42, 74, 60, '#1a1c20', 2) + screen(90, 48, 56, 36, '#7fb8e8', strips(90, 48, 56, 36, 10, '#dff0ff', '#2b5f94')) + keys(150, 48, 1, 9, 0, 4, 4, 2.8, (c, r) => (r < 1 ? RED : r < 3 ? YELLOW : GREEN)) + knobs(94, 94, 6, 1, 10, 0, 3.4)
    + knobs(42, 54, 1, 1, 0, 0, 7, '#15171a') + knobs(66, 54, 1, 1, 0, 0, 5, '#15171a', AMBER) + keys(34, 74, 4, 3, 11, 9, 8, 5, (c, r) => (r ? '#c9cdd4' : GREEN)) + knobs(176, 54, 1, 1, 0, 0, 7, '#15171a', AMBER) + knobs(200, 54, 1, 2, 0, 22, 5, '#0b0c0e', '#c9cdd4') + keys(167, 74, 2, 3, 11, 9, 8, 5, (c, r) => (r === 2 ? RED : '#c9cdd4')),
};

/** x: the left and right edge in PANELS. fold: the panels from the front to the back, each [its bottom and top in PANELS, colour if not `face`],
 *  and the corners of the side between them, each [how far back, how high, how much narrower]. Those are read from photos of the sides.
 *  lip: colour of the front edge. rest: an armrest of that colour. bow: how far the front curves out. hood: colour of a roof. rear: another colour for the side behind the bend. open: hollow underneath, with a leg at the back.
 *  raised: a screen that stands up from the panel, as [left, right, bottom, top] in PANELS and how high. box: a rack unit, seen from its front. */
const SIDE = '#454b55';
const SHAPES = {
  dlive: { x: [10, 230], face: '#1d1f24', fold: [[130, 64], [62, 10]], side: [[0, 8], [68, 16, 6], [92, 62, 12]] },
  avantis: { x: [18, 222], face: '#202226', fold: [[134, 60], [59, 9]], side: [[0, 8], [74, 16, 2], [114, 50, 5]] },
  sq: { x: [24, 216], face: '#1f2125', fold: [[134, 67], [66, 10]], open: 1, side: [[0, 8], [66, 19], [112, 50]] },
  sqplus: { x: [24, 216], face: '#1f2125', fold: [[134, 67], [66, 10]], open: 1, side: [[0, 8], [66, 19], [112, 50]] },
  qu: { x: [26, 214], face: '#1b1d21', open: 1, fold: [[132, 13]], side: [[0, 7], [114, 42]] },
  quold: { x: [16, 224], face: '#1b1d21', open: 1, fold: [[133, 10]], side: [[0, 7], [118, 42]] },
  cq: { x: [32, 208], face: '#34373c', fold: [[136, 48], [47, 9, '#202226']], side: [[0, 10], [80, 46], [120, 43]] },
  gld: { x: [12, 228], face: '#1c1e22', lip: '#b9bec7', fold: [[128, 56], [55, 12]], side: [[0, 10], [72, 21], [113, 36]] },
  ilive: { x: [14, 226], face: '#4b5058', cheek: '#6a717c', lip: '#15171a', fold: [[130, 64], [62, 12]], side: [[0, 8], [66, 18], [101, 54]] },
  x32: { x: [10, 230], face: '#24272c', raised: [129, 213, 60, 10, 11], fold: [[134, 9]], side: [[0, 12], [120, 46]] },
  m32: { x: [8, 232], face: '#191b1f', fold: [[136, 63], [59, 8]], side: [[0, 6], [74, 16, 18], [105, 58, 22]] },
  wing: { x: [14, 226], face: '#dcdfe3', cheek: '#5a606a', lip: '#a8481f', rest: '#b9531f', raised: [64, 138, 55, 4, 17], fold: [[116, 4]], side: [[14, 16], [122, 44]] },
  xair: { x: [14, 226], face: '#33363c', box: 1, handles: '#d9dce1', fold: [[126, 34]], side: [[0, 0], [0, 92], [62, 92]] },
  mair: { x: [14, 226], face: '#1c1e23', box: 1, handles: '#aeb4bd', fold: [[126, 34]], side: [[0, 0], [0, 92], [62, 92]] },
  quantum: { x: [14, 226], face: '#1b2027', cheek: '#3f7ba3', lip: '#2f6186', rest: '#2f6186', hood: '#2f6186', fold: [[123, 68], [67, 34]], side: [[14, 16], [72, 24], [92, 56]] },
  sd: { x: [14, 226], face: '#1a1b1f', fold: [[136, 62], [61, 9]], cheek: '#c4232b', side: [[0, 10], [72, 21], [117, 47]] },
  hd: { x: [14, 226], face: '#1f4a80', cheek: '#3668a8', lip: '#4a2a1a', rest: '#5d3622', fold: [[126, 66], [65, 11]], side: [[10, 13], [70, 21], [98, 68]] },
  dm7: { x: [12, 228], face: '#212327', fold: [[134, 62], [61, 10]], side: [[0, 8], [72, 18], [104, 58]] },
  dm5: { x: [14, 226], face: '#25272b', fold: [[122, 72], [71, 25]], side: [[0, 8], [52, 16], [84, 50]] },
  dm3: { x: [54, 186], face: '#25272b', fold: [[137, 62], [61, 7]], open: 1, side: [[0, 8], [74, 20], [122, 46]] },
  cl: { x: [8, 232], face: '#30343a', lip: '#0f1012', rest: '#191b1f', bow: 9, fold: [[118, 74], [72, 21]], side: [[12, 12], [60, 18, 6], [84, 64, 10]] },
  ql: { x: [12, 228], face: '#26282c', fold: [[133, 62], [61, 12]], side: [[0, 8], [72, 18], [110, 52]] },
  tf: { x: [12, 228], face: '#c5c9cf', cheek: '#7d838d', fold: [[134, 60], [58, 10, '#17181c']], rear: '#33363d', side: [[0, 8], [74, 22], [112, 54]] },
  rack: { x: [6, 234], face: '#101114', box: 1, fold: [[110, 34]], side: [[0, 0], [0, 76], [62, 76]] },
};
const YAW = (-22 * Math.PI) / 180, PITCH = (18 * Math.PI) / 180;
/** Where a point of the desk lands: x along its front, y towards its back, z up. No vanishing point, so every panel is one matrix(). */
const spot = ([x, y, z]) => [x * Math.cos(YAW) + y * Math.sin(YAW), -z * Math.cos(PITCH) + (x * Math.sin(YAW) - y * Math.cos(YAW)) * Math.sin(PITCH)];
/** The parts of a flat drawing that start inside a box. */
const within = (left, right, low, high) => (el) => { const [, x, y] = el.match(/d="M([\d.]+) ([\d.]+)/) ?? [0, el.match(/ c?x="([\d.]+)"/)[1], el.match(/ c?y="([\d.]+)"/)[1]]; return x >= left && x < right && y >= high && y < low; };
/** The matrix that lays a flat drawing between two corners of the side. */
const onto = (a, b, left, low, high) => { const o = spot([0, ...a]), r = spot([1, ...a]), t = spot([0, ...b]), m = [r[0] - o[0], r[1] - o[1], (o[0] - t[0]) / (low - high), (o[1] - t[1]) / (low - high)]; return `transform="matrix(${[...m, o[0] - m[0] * left - m[2] * low, o[1] - m[1] * left - m[3] * low].map((v) => v.toFixed(4)).join(' ')})"`; };
function project(art, { x: [left, right], face, cheek = SIDE, lip = face, rest, hood, bow = 0, box: rack, handles, open, rear, raised, fold, side }) {
  const parts = art.match(/<text.*?<\/text>|<[^>]+>/g), up = raised ? within(...raised) : () => false;
  const w = right - left, seen = [], line = 'stroke="#6a717c" stroke-linejoin="round"';
  const path = (points, more) => { const all = points.map(spot); seen.push(...all); return `<path d="M${all.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join('L')}" ${more}/>`; };
  const area = (points, fill, more = line) => path([...points, points[0]], `fill="${fill}" ${more}`);
  /** A corner of the side, drawn along the whole front. */
  const along = ([y, z, less = 0], out = 0) => Array.from({ length: out ? 13 : 2 }, (_, i, n = out ? 12 : 1) => [less + ((w - 2 * less) * i) / n, y - (out * 4 * i * (n - i)) / n / n, z]);
  const strip = (a, b, fill, more, outA, outB) => area([...along(a, outA), ...along(b, outB).reverse()], fill, more);
  const front = side[0], back = side.at(-1), edge = rest ? [0, front[1] - 4] : front, end = [back[0] + 6, back[1] - 4, back[2]];
  let out = rack ? '' : strip([edge[0], 0], edge, lip, line, bow, bow) + strip([edge[0], 0], edge, '#000', 'opacity=".25"', bow, bow);
  if (rest) out += strip(edge, front, rest, line, bow) + strip(edge, front, '#fff', 'opacity=".08"', bow);
  if (rack) out += strip(side[1], side[2], '#24272c');
  fold.forEach(([low, high, colour = face], i) => {
    const [a, b] = [side[i], side[i + 1]];
    out += strip(a, b, colour) + strip(a, b, i ? '#fff' : '#000', 'opacity=".05"')
      + `<g ${onto(a, b, left, low, high)}>${parts.filter(within(-1, 999, low, high)).filter((el) => !up(el)).join('')}</g>`;
  });
  if (raised) {
    const [x0, x1, y0, y1, lift] = raised, [[low, high]] = fold, on = (y, more) => { const t = (low - y) / (low - high); return [front[0] + t * (back[0] - front[0]), front[1] + t * (back[1] - front[1]) + more]; };
    const [l, r] = [x0 - left, x1 - left], [a, b, c, d] = [on(y0, 0), on(y0, 3), on(y1, lift), on(y1, 0)];
    out += area([[l, ...a], [r, ...a], [r, ...b], [l, ...b]], '#17191c') + area([a, b, c, d].map((p) => [l, ...p]), '#50565f') + area([[l, ...b], [r, ...b], [r, ...c], [l, ...c]], '#23262b') + `<g ${onto(b, c, left, y0, y1)}>${parts.filter(up).join('')}</g>`;
  }
  const at = ([y, z, less = 0]) => [less, y, z];
  // The leg starts two thirds back, and the panel in front of it is thin.
  const last = side.at(-2), t = 0.66, leg = open ? [[end[0] * 0.72, 0], [last[0] + (back[0] - last[0]) * (fold.length > 1 ? 0.2 : t), last[1] + (back[1] - last[1]) * (fold.length > 1 ? 0.2 : t) - 12]] : [];
  out += area((rack ? [...side, [side[2][0], 0]] : [[edge[0], 0], ...(rest ? [edge] : []), ...side, end, [end[0], 0], ...leg]).map(at), cheek);
  if (rear) out += area([side[1], back, end, [end[0], 0], [side[1][0] - 6, 0]].map(at), rear);
  if (hood) {
    const [y, z] = back, low = [y - 16, z + 3], up = [y - 16, z + 7], far = [y + 10, z + 15];
    out += strip(low, up, '#17364c') + strip(up, far, hood) + area([low, up, far, [y + 10, z - 8], [y - 1, z - 2]].map(at), cheek);
  }
  if (handles) {
    out += [5, w - 5].map((x) => path([[x, 0, 8], [x, -6, 8], [x, -6, 84], [x, 0, 84]], `fill="none" stroke="${handles}" stroke-width="3.5" stroke-linejoin="round"`)).join('');
    for (const [colour, width] of [['#0a0b0d', 6], ['#3a3e45', 1.5]]) out += path([[182, 0, 83], [182, -3, 122]], `stroke="${colour}" stroke-width="${width}" stroke-linecap="round"`);
  }
  const [xs, ys] = [0, 1].map((i) => seen.map((p) => p[i])), [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], k = Math.min(232 / (x1 - x0), 136 / (y1 - y0));
  return `<g transform="translate(${(120 - (k * (x0 + x1)) / 2).toFixed(1)} ${(72 - (k * (y0 + y1)) / 2).toFixed(1)}) scale(${k.toFixed(3)})">${out}</g>`;
}
export const CONSOLES = Object.fromEntries(Object.entries(PANELS).map(([name, art]) => [name, project(art, SHAPES[name])]));
