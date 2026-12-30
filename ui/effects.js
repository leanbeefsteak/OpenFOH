// The effects of the X32 and X Air, their controls, and which of our front panels each one gets.
import { lin, log, pick, range, toggle } from './specs.js';

// "Name a:b unit" is linear, "a~b" is logarithmic, "[x;y]" is a list.
export const parse = (s) => s.trim().split(/\s*\|\s*/).map((p) => {
  const list = p.match(/^(.*?) \[(.*)\]$/);
  if (list) return list[2] === 'on' ? [list[1], toggle()] : [list[1], pick(list[2].split(';'))];
  const [, name, a, mode, b, unit] = p.match(/^(.*) (-?[\d.]+)([:~])(-?[\d.]+) ?(\D*)$/);
  return [name, (mode === ':' ? lin : log)(+a, +b, unit)];
});
const dual = (s, extra = '') => [...['A', 'B'].flatMap((x) => parse(s).map(([n, k]) => [`${n} ${x}`, k])), ...(extra ? parse(extra) : [])];
const FACTOR = '[1/4;3/8;1/2;2/3;1;4/3;3/2;2;3]';
const PATTERN = '[1/4;1/3;3/8;1/2;2/3;3/4;1;1/4X;1/3X;3/8X;1/2X;2/3X;3/4X;1X]';
const plate = 'Lo cut 10~500 Hz | Hi cut 200~20000 Hz';
const big = (size, a, b, c, d) => parse(`Pre delay 0:200 ms | Decay 0.3~29 s | Size 4:${size} m | Damping 1000~20000 Hz | Diffuse 0:100 % | Level -12:12 dB | ${plate} |
  Bass multi 0.25~4 | Spread 0:50 | ${a} | Spin 0:100 | ${b} L ${c} | ${b} R ${c} | ${d}`);
const DELAY = `Time 1:3000 ms | Pattern ${PATTERN} | Feed hi cut 1000~20000 Hz | Feedback 0:100 % | Cross feed 0:100 % | Balance -100:100`;
const EQ1 = 'Active [on] | Gain -12:12 dB | Lo boost 0:10 | Lo freq [20;30;60;100] | Lo att 0:10 | Hi width 0:10 | Hi boost 0:10 | Hi freq [3k;4k;5k;8k;10k;12k;16k] | Hi att 0:10 | Hi att freq [5k;10k;20k] | Transformer [on]';
const EQ5 = 'Active [on] | Gain -12:12 dB | Lo freq [200;300;500;700;1k] | Lo boost 0:10 | Mid freq [200;300;500;700;1k;1k5;2k;3k;4k;5k;7k] | Mid cut 0:10 | Hi freq [1k5;2k;3k;4k;5k] | Hi boost 0:10 | Transformer [on]';
const CMB = `Active [on] | Band solo [Off;Band 1;Band 2;Band 3;Band 4;Band 5] | Mix 0:100 % | Attack 0:19 | Release 20~3000 ms | Auto release [on] | SBC speed 1:10 | SBC [on] |
  Crossover -50:50 | Crossover slope [12;48] | Ratio [1.1;1.2;1.3;1.5;1.7;2;2.5;3;3.5;4;5;7;10;Limit] | Threshold -40:0 dB | Gain -10:10 dB |
  ${range(5, (b) => `Band ${b} threshold -10:10 dB | Band ${b} gain -10:10 dB | Band ${b} state [On;Off]`).join(' | ')} | Meter [GR;Peak;SBC]`;
const FAC = 'Active [on] | Input gain -20:0 dB | Threshold 0:10 | Time 1:6 | Bias 0:100 | Gain -18:6 dB | Balance -100:100';
const LEC = 'Active [on] | Gain 0:100 | Peak 0:100 | Mode [Comp;Limit] | Out gain -18:6 dB';
const ULC = 'Active [on] | Input gain -48:0 dB | Out gain -48:0 dB | Attack 1:7 | Release 1:7 | Ratio [4;8;12;20;All]';
const TONE = 'Bass gain 0:100 | Bass freq 1:50 | Mid gain 0:100 | Mid Q 1:50 | Hi gain 0:100 | Hi freq 1:50 | Solo [on]';
const EXC = 'Tune 1000~10000 Hz | Peak 0:100 | Zero fill 0:100 | Timbre -50:50 | Harmonics 0:100 | Mix 0:100 % | Solo [on]';
const AMP = 'Preamp 0:10 | Buzz 0:10 | Punch 0:10 | Crunch 0:10 | Drive 0:10 | Level 0:10 | Low 0:10 | High 0:10 | Cabinet [on]';
const DRV = 'Drive 0:100 | Even harmonics 0:50 | Odd harmonics 0:50 | Gain -12:12 dB | Lo cut 20~200 Hz | Hi cut 4000~20000 Hz | Lo gain -12:12 dB | Lo freq 50~400 Hz | Hi gain -12:12 dB | Hi freq 1000~10000 Hz';
const PIT = 'Semitones -12:12 | Cents -50:50 | Delay 1~500 ms';
const VOICE = (x) => 'Semitones -12:12 | Cents -50:50 | Delay 1~500 ms | Gain 0:100 | Pan -100:100'.replace(/ (?=-?\d+[:~])/g, ` ${x} `);
const SON = 'Active [on] | Lo contour 0:10 | Process 0:10 | Out gain -12:12 dB';
export const THIRDS = '20 25 31.5 40 50 63 80 100 125 160 200 250 315 400 500 630 800 1k 1k25 1k6 2k 2k5 3k15 4k 5k 6k3 8k 10k 12k5 16k 20k'.split(' ');
const GEQ = [...THIRDS.map((f) => [f, lin(-15, 15, 'dB')]), ['Master', lin(-15, 15, 'dB')]];
const GEQ2 = ['A', 'B'].flatMap((x) => GEQ.map(([n, k]) => [`${n} ${x}`, k]));
const T4 = (withPan) => ['A', 'B', 'C'].slice(0, withPan ? 2 : 3).map((t) => `Factor ${t} ${FACTOR} | Gain ${t} 0:100 %${withPan ? ` | Pan ${t} -100:100` : ''}`).join(' | ');

/** code: [name, parameters in the mixer's order] */
export const EFFECTS = {
  HALL: ['Hall reverb', parse(`Pre delay 0:200 ms | Decay 0.2~5 s | Size 2:100 | Damping 1000~20000 Hz | Diffuse 1:30 | Level -12:12 dB | ${plate} | Bass multi 0.5~2 | Spread 0:50 | Shape 0:250 | Mod speed 0:100`)],
  AMBI: ['Ambience', parse(`Pre delay 0:200 ms | Decay 0.2~7.3 s | Size 2:100 | Damping 1000~20000 Hz | Diffuse 1:30 | Level -12:12 dB | ${plate} | Modulate 0:100 | Tail gain 0:100`)],
  RPLT: ['Rich plate reverb', big(39, 'Attack 0:100', 'Echo', '0:1200 ms', 'Echo feed L -100:100 | Echo feed R -100:100')],
  ROOM: ['Room reverb', big(76, 'Shape 0:250', 'Echo', '0:1200 ms', 'Echo feed L -100:100 | Echo feed R -100:100')],
  CHAM: ['Chamber reverb', big(76, 'Shape 0:250', 'Reflection', '0:500 ms', 'Reflection gain L 0:100 | Reflection gain R 0:100')],
  PLAT: ['Plate reverb', parse(`Pre delay 0:200 ms | Decay 0.5~10 s | Size 2:100 | Damping 1000~20000 Hz | Diffuse 1:30 | Level -12:12 dB | ${plate} | Bass multi 0.5~2 | Crossover 10~500 Hz | Mod depth 1:50 | Mod speed 0:100`)],
  VREV: ['Vintage reverb', parse('Pre delay 0:120 ms | Decay 0.4:4.5 s | Modulate 0:100 | Vintage [on] | Position [Front;Rear] | Level -12:12 dB | Lo cut 10~500 Hz | Hi cut 10000~20000 Hz | Lo multiply 0.5~2 | Hi multiply 0.25~1')],
  VRM: ['Vintage room', parse(`Reverb delay 0:200 ms | Decay 0.1~20 s | Size 2:100 | Density 1:30 | Early level 0:100 | Level -12:12 dB | Lo multiply 0.1~10 | Hi multiply 0.1~10 | ${plate} | Early left 0:200 | Early right 0:200 | Freeze [on]`)],
  GATE: ['Gated reverb', parse('Pre delay 0:200 ms | Decay 140:1000 ms | Attack 0:30 | Density 1:50 | Spread 0:100 | Level -12:12 dB | Lo cut 10~500 Hz | Hi shelf freq 200~20000 Hz | Hi shelf gain -30:0 dB | Diffuse 1:30')],
  RVRS: ['Reverse reverb', parse('Pre delay 0:200 ms | Decay 140~1000 ms | Rise 0:50 | Diffuse 1:30 | Spread 0:100 | Level -12:12 dB | Lo cut 10~500 Hz | Hi shelf freq 200~20000 Hz | Hi shelf gain -30:0 dB')],
  DLY: ['Stereo delay', parse(`Mix 0:100 % | Time 1:3000 ms | Mode [Stereo;Cross;Mono] | Factor L ${FACTOR} | Factor R ${FACTOR} | Offset L/R -100:100 | ${plate} | Feed lo cut 10~500 Hz | Feed left 0:100 % | Feed right 0:100 % | Feed hi cut 200~20000 Hz`)],
  '3TAP': ['3-tap delay', parse(`Time 1:3000 ms | Gain base 0:100 % | Pan base -100:100 | Feedback 0:100 % | ${plate} | ${T4(true)} | Cross feed [on] | Mono [on] | Dry [on]`)],
  '4TAP': ['4-tap delay', parse(`Time 1:3000 ms | Gain base 0:100 % | Feedback 0:100 % | ${plate} | Spread 0:6 | ${T4(false)} | Cross feed [on] | Mono [on] | Dry [on]`)],
  CRS: ['Stereo chorus', parse(`Speed 0.05~5 Hz | Depth L 0:100 % | Depth R 0:100 % | Delay L 0.5~50 ms | Delay R 0.5~50 ms | Mix 0:100 % | ${plate} | Phase 0:180 | Wave 0:100 | Spread 0:100`)],
  FLNG: ['Stereo flanger', parse(`Speed 0.05~5 Hz | Depth L 0:100 % | Depth R 0:100 % | Delay L 0.5~20 ms | Delay R 0.5~20 ms | Mix 0:100 % | ${plate} | Phase 0:180 | Feed lo cut 10~500 Hz | Feed hi cut 200~20000 Hz | Feed -90:90 %`)],
  PHAS: ['Stereo phaser', parse('Speed 0.05~5 Hz | Depth 0:100 % | Resonance 0:80 | Base 0:50 | Stages 2:12 | Mix 0:100 % | Wave -50:50 | Phase 0:180 | Env modulation -100:100 | Attack 10~1000 ms | Hold 1~2000 ms | Release 10~1000 ms')],
  DIMC: ['Dimensional chorus', parse('Active [on] | Mode [Mono;Stereo] | Dry [on] | Mode 1 [on] | Mode 2 [on] | Mode 3 [on] | Mode 4 [on]')],
  FILT: ['Mood filter', parse('Speed 0.05~20 Hz | Depth 0:100 % | Resonance 0:100 | Base 20~15000 Hz | Mode [Low pass;High pass;Band pass;Notch] | Mix 0:100 % | Wave [Triangle;Sine;Saw;Saw −;Ramp;Square;Random] | Phase 0:180 | Env modulation -100:100 | Attack 10~250 ms | Release 10~500 ms | Drive 0:100 | Poles [2;4] | Side chain [on]')],
  ROTA: ['Rotary speaker', parse('Lo speed 0.1~4 Hz | Hi speed 2~10 Hz | Accelerate 0:100 | Distance 0:100 | Balance -100:100 | Mix 0:100 % | Motor [Run;Stop] | Speed [Slow;Fast]')],
  PAN: ['Tremolo / panner', parse('Speed 0.05~5 Hz | Phase 0:180 | Wave -50:50 | Depth 0:100 % | Env speed 0:100 | Env depth 0:100 | Attack 10~1000 ms | Hold 1~2000 ms | Release 10~1000 ms')],
  SUB: ['Sub octaver', dual('Active [on] | Range [Low;Mid;High] | Dry 0:100 % | Octave −1 0:100 % | Octave −2 0:100 %')],
  'D/RV': ['Delay + chamber', parse(`${DELAY} | Pre delay 0:200 ms | Decay 0.1~5 s | Size 2:100 | Damping 1000~20000 Hz | Lo cut 10~500 Hz | Mix 0:100 %`)],
  'CR/R': ['Chorus + chamber', parse('Speed 0.05~4 Hz | Depth 0:100 % | Delay 0.5~50 ms | Phase 0:180 | Wave 0:100 | Balance -100:100 | Pre delay 0:200 ms | Decay 0.1~5 s | Size 2:100 | Damping 1000~20000 Hz | Lo cut 10~500 Hz | Mix 0:100 %')],
  'FL/R': ['Flanger + chamber', parse('Speed 0.05~4 Hz | Depth 0:100 % | Delay 0.5~20 ms | Phase 0:180 | Feed -90:90 % | Balance -100:100 | Pre delay 0:200 ms | Decay 0.1~5 s | Size 2:100 | Damping 1000~20000 Hz | Lo cut 10~500 Hz | Mix 0:100 %')],
  'D/CR': ['Delay + chorus', parse(`${DELAY} | Speed 0.05~4 Hz | Depth 0:100 % | Delay 0.5~50 ms | Phase 0:180 | Wave 0:100 | Mix 0:100 %`)],
  'D/FL': ['Delay + flanger', parse(`${DELAY} | Speed 0.05~4 Hz | Depth 0:100 % | Delay 0.5~20 ms | Phase 0:180 | Feed -90:90 % | Mix 0:100 %`)],
  MODD: ['Modulation delay', parse(`Time 1:3000 ms | Delay [1;1/2;2/3;3/2] | Feed 0:100 % | ${plate} | Depth 0:100 % | Rate 0.05~10 Hz | Setup [Parallel;Serial] | Type [Ambience;Club;Hall] | Decay 1:10 | Damping 1000~20000 Hz | Balance -100:100 | Mix 0:100 %`)],
  GEQ2: ['Dual graphic EQ', GEQ2], GEQ: ['Stereo graphic EQ', GEQ], TEQ2: ['Dual true EQ', GEQ2], TEQ: ['Stereo true EQ', GEQ],
  DES2: ['Dual de-esser', parse('Lo band A 0:50 | Hi band A 0:50 | Lo band B 0:50 | Hi band B 0:50 | Voice A [Female;Male] | Voice B [Female;Male]')],
  DES: ['Stereo de-esser', parse('Lo band L 0:50 | Hi band L 0:50 | Lo band R 0:50 | Hi band R 0:50 | Voice [Female;Male] | Mode [Stereo;Mid/side]')],
  P1A: ['Stereo Xtec EQ1', parse(EQ1)], P1A2: ['Dual Xtec EQ1', dual(EQ1)], PQ5: ['Stereo Xtec EQ5', parse(EQ5)], PQ5S: ['Dual Xtec EQ5', dual(EQ5)],
  WAVD: ['Wave designer', dual('Attack -100:100 | Sustain -100:100 | Gain -24:24 dB')],
  LIM: ['Precision limiter', parse('Input gain 0:18 dB | Out gain -18:0 dB | Squeeze 0:100 | Knee 0:10 | Attack 0.05~1 ms | Release 20~2000 ms | Stereo link [on] | Auto gain [on]')],
  CMB: ['Combinator', parse(CMB)], CMB2: ['Dual combinator', dual(CMB)],
  FAC: ['Fair comp', parse(FAC)], FAC1M: ['Mid/side fair comp', [...parse('Active [on]'), ...dual(FAC.replace('Active [on] | ', ''))]], FAC2: ['Dual fair comp', dual(FAC)],
  LEC: ['Leisure comp', parse(LEC)], LEC2: ['Dual leisure comp', dual(LEC)], ULC: ['Ultimo comp', parse(ULC)], ULC2: ['Dual ultimo comp', dual(ULC)],
  ENH2: ['Dual enhancer', dual(`Out gain -12:12 dB | ${TONE}`)], ENH: ['Stereo enhancer', parse(`Out gain -12:12 dB | Spread 0:100 | ${TONE}`)],
  EXC2: ['Dual exciter', dual(EXC)], EXC: ['Stereo exciter', parse(EXC)],
  IMG: ['Stereo imager', parse('Balance -100:100 | Mono pan -100:100 | Stereo pan -100:100 | Shelf gain 0:12 dB | Shelf freq 100~1000 Hz | Shelf Q 1~10 | Out gain -12:12 dB')],
  EDI: ['Edison EX1', parse('Active [on] | Input [Stereo;Mid/side] | Output [Stereo;Mid/side] | Stereo spread -50:50 | LMF spread -50:50 | Balance -50:50 | Centre distance -50:50 | Out gain -12:12 dB')],
  SON: ['Sound maxer', dual(SON)], AMP2: ['Dual guitar amp', dual(AMP)], AMP: ['Stereo guitar amp', parse(AMP)],
  DRV2: ['Dual tube stage', dual(DRV)], DRV: ['Stereo tube stage', parse(DRV)],
  PIT2: ['Dual pitch shifter', parse(`${VOICE('A')} | Mix 0:100 % | ${VOICE('B')} | Hi cut 2000~20000 Hz`)], PIT: ['Stereo pitch shifter', parse(`${PIT} | Lo cut 10~500 Hz | Hi cut 2000~20000 Hz | Mix 0:100 %`)],
};
export const FX14 = 'HALL AMBI RPLT ROOM CHAM PLAT VREV VRM GATE RVRS DLY 3TAP 4TAP CRS FLNG PHAS DIMC FILT ROTA PAN SUB D/RV CR/R FL/R D/CR D/FL MODD GEQ2 GEQ TEQ2 TEQ DES2 DES P1A P1A2 PQ5 PQ5S WAVD LIM CMB CMB2 FAC FAC1M FAC2 LEC LEC2 ULC ULC2 ENH2 ENH EXC2 EXC IMG EDI SON AMP2 AMP DRV2 DRV PIT2 PIT'.split(' ');
export const FX58 = 'GEQ2 GEQ TEQ2 TEQ DES2 DES P1A P1A2 PQ5 PQ5S WAVD LIM FAC FAC1M FAC2 LEC LEC2 ULC ULC2 ENH2 ENH EXC2 EXC IMG EDI SON AMP2 AMP DRV2 DRV PHAS FILT PAN SUB'.split(' ');
/** The effect chooser's categories. */
export const KINDS = {
  Reverb: 'HALL AMBI RPLT ROOM CHAM PLAT VREV VRM RVRS', 'Gated reverb': 'GATE', Delay: 'DLY 3TAP 4TAP D/RV D/CR D/FL', EQ: 'GEQ2 GEQ TEQ2 TEQ P1A P1A2 PQ5 PQ5S', Filter: 'FILT', 'De-esser': 'DES2 DES',
  Dynamics: 'WAVD LIM FAC FAC1M FAC2 LEC LEC2 ULC ULC2', 'Multi-band comp': 'CMB CMB2', Pitch: 'PIT2 PIT', Distortion: 'DRV2 DRV', Guitar: 'AMP2 AMP', Modulation: 'CRS FLNG PHAS DIMC ROTA PAN CR/R FL/R MODD',
  Spatial: 'ENH2 ENH EXC2 EXC IMG EDI SON', Misc: 'SUB',
};
/** Front panels. look: [what it has besides knobs, the effects drawn with it] */
const LOOKS = {
  cream: ['pages', 'HALL AMBI RPLT ROOM CHAM'], night: ['faders', 'VREV'], silver: ['faders', 'LIM'], navy: ['screen', 'VRM'], blue: ['screen', 'PLAT D/RV CR/R FL/R PIT'], green: ['screen', 'GATE RVRS DLY D/CR D/FL MODD'],
  carbon: ['', '3TAP 4TAP PIT2'], sky: ['', 'CRS'], violet: ['', 'FLNG'], leaf: ['', 'PHAS'], mint: ['', 'PAN'], wood: ['', 'ROTA'], coal: ['', 'DIMC'], petrol: ['', 'FILT'], brick: ['', 'SUB'],
  slate: ['bands', 'GEQ2 GEQ TEQ2 TEQ w-GEQ'], teal: ['', 'P1A P1A2 PQ5 PQ5S'], ivory: ['', 'DES2 DES'], royal: ['', 'WAVD'], multi: ['', 'CMB CMB2'], valve: ['needle', 'FAC FAC1M FAC2'], chrome: ['needle', 'LEC LEC2'], black: ['needle', 'ULC ULC2'],
  gold: ['', 'ENH2 ENH'], steel: ['', 'EXC2 EXC'], white: ['', 'IMG EDI'], red: ['', 'SON'], rose: ['', 'DRV2 DRV'], amp: ['', 'AMP2 AMP'],
};
/** [look, what it has] */
export const lookOf = (code) => { const [look, [has]] = Object.entries(LOOKS).find(([, [, codes]]) => codes.split(' ').includes(code)) ?? ['steel', ['']]; return [look, has]; };
