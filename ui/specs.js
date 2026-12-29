// The building blocks every mixer's tables are made of. A setting is [address, label, spec], and the spec says how it scales and shows.
// Numbers come from the server as 0..1.

export const range = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
export const nn = (i) => String(i).padStart(2, '0');

export const lin = (a, b, unit = '') => ({ kind: 'num', unit, to: (v) => a + (b - a) * v, from: (x) => (x - a) / (b - a) });
export const log = (a, b, unit = '') => ({
  kind: 'num', unit, to: (v) => a * (b / a) ** v, from: (x) => Math.log(x / a) / Math.log(b / a),
});
export const level = {
  kind: 'num', unit: 'dB', step: 0.005,
  to: (v) => (v <= 0 ? -Infinity : v >= 0.5 ? v * 40 - 30 : v >= 0.25 ? v * 80 - 50 : v >= 0.0625 ? v * 160 - 70 : v * 480 - 90),
  from: (d) => (d >= -10 ? (d + 30) / 40 : d >= -30 ? (d + 50) / 80 : d >= -60 ? (d + 70) / 160 : Math.max(0, (d + 90) / 480)),
};
export const pan = {
  kind: 'num', centre: true, to: (v) => v * 200 - 100, from: (x) => (x + 100) / 200,
  text: (v) => { const p = Math.round(v * 200 - 100); return p === 0 ? 'C' : p < 0 ? `L${-p}` : `R${p}`; },
};
export const pick = (...names) => ({ kind: 'enum', names: names.flat() });
export const toggle = (on = 'On', off = on) => ({ kind: 'toggle', on, off });
export const text = { kind: 'text' };
/** How far one arrow key press moves. The mixer rounds to its own steps, so anything under half a step would spring back. */
export const keyStep = (spec) => spec.step ?? 0.01;

export function show(spec, v) {
  if (v === undefined) return '–';
  if (spec.text) return spec.text(v);
  const x = spec.to(v);
  if (x === -Infinity) return '−∞ dB';
  const a = Math.abs(x);
  if (spec.unit === 'Hz' && a >= 1000) return `${(x / 1000).toFixed(a >= 10000 ? 1 : 2)} kHz`;
  const s = x.toFixed(a >= 100 ? 0 : a >= 10 || spec.unit === 'dB' ? 1 : 2).replace(/^-(?=0\.?0*$)/, '').replace('-', '−');
  return spec.unit ? `${s} ${spec.unit}` : s;
}

/** The number of a send as the mixer counts them. A strip can bring its own, where buses and matrices would have the same. */
export const sendNo = (t) => t.send ?? (t.type === 'fxsend' ? 6 + t.n : t.n);
