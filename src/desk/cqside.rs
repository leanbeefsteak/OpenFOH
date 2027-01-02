//! The second connection of an Allen & Heath CQ, on TCP port 51326, the one that CQ-MixPad uses: names, colours, preamps, low cut, gate, EQ, compressor, limiters, delays, the graphic EQ, the feedback assistant, the automixer, the effects, the scenes' names, groups, links, meters and the analyser. The mix itself goes over MIDI, in sq.rs and cq.rs.
//! Allen & Heath publishes nothing about it. The facts come from markoboskoauroville/cq_mixpad_protocol (MIT), measured on a real CQ-12T, from DigiMixer (Apache 2.0), used on a real CQ-20B, from watching what another remote app sends to a pretend desk, and from watching what CQ-MixPad itself sends to one and draws for it.
//! What is certain, what is a guess and what is left out is in docs/desks/cq.md. The pretend desk is test/fake-cqside.mjs. It is a cousin of the SQ's in sqside.rs, with other parts, places and scales.

use super::{
    SidePlan, Val,
    sqside::{ASK, Act, Edit, NAME, Said, changed, frame},
};
use std::{collections::HashMap, sync::LazyLock, time::Duration};

pub static PLAN: SidePlan = SidePlan {
    new: |port| Box::new(Side { port, ..Side::default() }),
    ask: &ASK,
    look: Duration::from_secs(30),
    // The mixer takes one app here. CQ-MixPad on a phone that sleeps for a moment must get its place back before we take it.
    again: Duration::from_secs(60),
    stated: |a| a != ANALYSER && !a.starts_with("/-snap/") && a != LIBRARY_AT,
    scenes: &SCENES,
    effect,
    direct: Some(edit),
    named_first: false,
    full: NOBODY,
    strange: "This mixer keeps its settings in an order that OpenFOH doesn’t know, probably because of its firmware. Names, preamps, EQ, dynamics, meters and everything else but the mix stay empty. The mix works.",
    silent: NOBODY,
};
const NOBODY: &str = "Names, preamps, EQ, dynamics, meters and everything else but the mix stay empty: the mixer gives them to one app at a time, and it didn’t answer. If CQ-MixPad or another app has it, close that. OpenFOH tries again every minute. The mix works.";

/// In the state. If one isn't there, it is another layout.
const MARKS: [(usize, [u8; 4]); 3] = [(380, [2, 0xa5, 0xa5, 0xa5]), (19_816, [5, 0xa5, 0xa5, 0xa5]), (31_244, [6, 0xa5, 0xa5, 0xa5])];
const RECORDS: usize = 384;
const RECORD: usize = 280;
const PREAMPS: usize = 31_248;
/// Longer than anything it sends. Such a length means that we lost our place.
const TOO_LONG: usize = 1 << 20;

/// Every number is 2 bytes and every switch one. What is outside of the range stays unknown.
#[derive(Clone, Copy, Debug)]
enum Kind {
    Switch,
    /// A switch that is this bit of its byte in the state.
    Bit(u8),
    /// 0x8000 is 0 dB, 256 steps per dB.
    Db(f32, f32),
    /// 4608 steps per octave, and 0 is 4 Hz.
    Hz(f32, f32),
    /// 1793.44 steps per doubling, and 0 is a millionth of a second.
    Ms(f32, f32),
    /// One byte or number: the place in the mixer's list of ratios, from 0 to 40.
    Ratio,
    /// One byte or number, from 1 to 25: from 1.5 octaves to a ninth of one.
    Width,
    /// One byte or number: the place in this list.
    Code(&'static [u16]),
    /// Evenly from one number to another. What they mean is up to the page.
    Raw(u16, u16),
    /// A list, or a switch with 2: 0x8000 is the first and then every 16.
    Steps(u16),
    /// 96 steps per ms, up to this many ms.
    Delay(f32),
}
impl Kind {
    fn is_byte(self) -> bool {
        !matches!(self, Kind::Db(..) | Kind::Hz(..) | Kind::Ms(..) | Kind::Raw(..) | Kind::Steps(_) | Kind::Delay(_))
    }
    fn ends(self) -> Option<(f32, f32)> {
        match self {
            Kind::Db(a, b) => Some((32768.0 + 256.0 * a, 32768.0 + 256.0 * b)),
            Kind::Hz(a, b) => Some((4608.0 * (a / 4.0).log2(), 4608.0 * (b / 4.0).log2())),
            Kind::Ms(a, b) => Some((1793.44 * (1000.0 * a).log2(), 1793.44 * (1000.0 * b).log2())),
            Kind::Width => Some((1.0, 25.0)),
            Kind::Raw(a, b) => Some((a.into(), b.into())),
            Kind::Delay(max) => Some((0.0, 96.0 * max)),
            _ => None,
        }
    }
    fn read(self, n: u16) -> Option<Val> {
        if let Some((a, b)) = self.ends() {
            let x = f32::from(n);
            // Half a step more on either side, because the ends aren't whole numbers.
            return (a - 0.6..=b + 0.6).contains(&x).then(|| Val::Float(((x - a) / (b - a)).clamp(0.0, 1.0)));
        }
        Some(Val::Int(match self {
            Kind::Code(list) => list.iter().position(|c| *c == n)? as i32,
            Kind::Steps(many) => n.checked_sub(0x8000).map(|i| i / 16).filter(|i| *i < many)?.into(),
            _ => (n <= if matches!(self, Kind::Ratio) { 40 } else { 1 }).then_some(n)?.into(),
        }))
    }
    fn out(self, v: &Val) -> Option<u16> {
        match (self, v) {
            (Kind::Switch | Kind::Bit(_), Val::Int(on)) => Some((*on != 0).into()),
            (Kind::Ratio, Val::Int(i)) => u16::try_from(*i).ok().filter(|i| *i <= 40),
            (Kind::Code(list), Val::Int(i)) => list.get(usize::try_from(*i).ok()?).copied(),
            (Kind::Steps(many), Val::Int(i)) => u16::try_from(*i).ok().filter(|i| *i < many).map(|i| 0x8000 + 16 * i),
            (_, Val::Float(f)) => self.ends().map(|(a, b)| (a + (b - a) * f.clamp(0.0, 1.0)).round() as u16),
            _ => None,
        }
    }
}

/// Address, the part of the desk, the setting's number there, where it is in a strip's record, and how it counts.
type Setting = (&'static str, u8, u8, usize, Kind);
const INPUT: &[Setting] = &[
    ("preamp/trim", 0x0a, 0x0f, 272, Kind::Db(-24., 24.)),
    ("preamp/invert", 0x0a, 0x10, 279, Kind::Bit(0)),
    ("preamp/autogain", 0x33, 0x0c, 279, Kind::Bit(3)),
    ("preamp/hpon", 0x0c, 0x0c, 103, Kind::Switch),
    ("preamp/hpf", 0x0c, 0x0d, 100, Kind::Hz(20., 2000.)),
];
const GATE: &[Setting] = &[
    ("gate/on", 0x0d, 0x0c, 133, Kind::Switch),
    ("gate/thr", 0x0d, 0x0e, 110, Kind::Db(-72., 18.)),
    ("gate/range", 0x0d, 0x0f, 112, Kind::Db(0., 60.)),
    ("gate/attack", 0x0d, 0x10, 104, Kind::Ms(0.05, 300.)),
    ("gate/release", 0x0d, 0x11, 106, Kind::Ms(10., 1000.)),
    ("gate/hold", 0x0d, 0x12, 108, Kind::Ms(10., 5000.)),
    ("eq/on", IN_EQ, 0x10, EQ_ON, Kind::Switch),
];
const COMP: &[Setting] = &[
    ("dyn/on", 0x10, 0x0c, 226, Kind::Switch),
    ("dyn/thr", 0x10, 0x0e, 192, Kind::Db(-46., 18.)),
    ("dyn/ratio", 0x10, 0x0f, 196, Kind::Ratio),
    ("dyn/mgain", 0x10, 0x10, 194, Kind::Db(0., 18.)),
    // From 0.03 ms: the other remote app and CQ-MixPad itself both go that far down.
    ("dyn/attack", 0x10, 0x11, 188, Kind::Ms(0.03, 300.)),
    ("dyn/release", 0x10, 0x12, 190, Kind::Ms(50., 2000.)),
    ("dyn/det", 0x10, 0x0d, 225, Kind::Switch),
    ("dyn/knee", 0x10, 0x13, 197, Kind::Switch),
];
const LIMITER: &[Setting] = &[
    ("limiter/on", 0x29, 0x0c, 253, Kind::Switch),
    ("limiter/thr", 0x29, 0x0d, 228, Kind::Db(-23.8, 17.8)),
    ("limiter/speed", 0x29, 0x0e, 230, Kind::Switch),
];
/// The EQ of an input, and that of an output or LR. The band is the message's fifth byte.
const IN_EQ: u8 = 0x0f;
const OUT_EQ: u8 = 0x28;
/// Where a strip's record has its EQ switch. CQ-MixPad draws it from here, for inputs and outputs.
const EQ_ON: usize = 185;
const BAND: [Setting; 3] = [("g", 0, 0x0c, 136, Kind::Db(-15., 15.)), ("f", 0, 0x0d, 138, Kind::Hz(20., 20000.)), ("q", 0, 0x0e, 140, Kind::Width)];
const TYPES: [(u8, Kind); 2] = [(0, Kind::Code(&[0, 6, 11])), (3, Kind::Code(&[0, 7, 10]))];
/// Our name, how many, the desk's number of the first one, how far they are apart, and what they have besides the EQ and the compressor.
const STRIPS: [(&str, u8, u8, u8, &[&[Setting]]); 4] = [("ch", 16, 0, 1, &[INPUT, GATE]), ("auxin", 4, 0x18, 2, &[GATE]), ("bus", 6, 0x30, 1, &[LIMITER, DELAY]), ("main", 1, LR, 1, &[LIMITER])];
/// An output's delay. Allen & Heath's data sheets give 682 ms as the longest.
const DELAY: &[Setting] = &[("delay/time", 0x1e, 0x0d, 258, Kind::Delay(682.)), ("config/point", 0x06, 0x12, 276, Kind::Switch)];
/// An output's EQ stack: 248 bytes for each, and the one of strip number 0x28 starts here. A graphic EQ's 20 bands are 6 bytes apart from its start. At 244 is 1 for the graphic EQ,
/// and at 245 the switch of the graphic EQ or of the feedback assistant, whichever of the two the output has.
const STACK: usize = 31_380;
const GEQ_BANDS: u8 = 20;
/// With the feedback assistant, the same bytes are its 16 filters, 8 bytes each: the cut, the frequency, and at 7 a 1 for "Live". How deep a cut can be isn't known: 30 dB is a guess that only decides what is still shown.
const FILTERS: u8 = 16;
const FILTER: [(&str, usize, Kind); 3] = [("g", 0, Kind::Db(-30., 0.)), ("f", 2, Kind::Hz(20., 20000.)), ("live", 7, Kind::Switch)];
/// The sends: 168 bytes for each strip, 6 for each mix in those, and bit 0 of the byte at 4 is 1 for a send that is taken before the fader. Output 1 is mix 8.
const SENDS: usize = 19_820;
/// A strip's colour in its record: 4 bytes, and it only counts if the 4 after them aren't 0. Ours are off, red, green, yellow, blue, purple and orange.
const COLOUR: (usize, Kind) = (16, Kind::Code(&[0, 1, 4, 3, 5, 6, 2]));
/// The DCAs' and the mute groups' masters: 4 of each, 24 bytes each, and where the name is in one.
const DCA_NAMES: (usize, usize) = (19_428, 11);
const MUTE_NAMES: (usize, usize) = (19_632, 1);
/// The automixer: a bit for each input that is in it, the same bits again for those that are on, each input's priority, and whether it follows the faders.
const AUTOMIX: (usize, usize, usize, usize) = (41_616, 41_624, 41_632, 41_686);
/// Where the page finds the desk's list of factory effects.
const LIBRARY_AT: &str = "/fx/library";
const SCENE_COUNT: usize = 100;
/// Asks for the names of the scenes.
const SCENES: [u8; 8] = [0xf7, 2, 2, 0x1a, 0, 0, 0, 0];

/// 4 effects: 170 bytes each, the kind at 1, and from 22 on 2 bytes for each control.
const EFFECTS: (usize, usize) = (40_256, 170);
const DIAL: Kind = Kind::Raw(0x8010, 0x8140);
const SWITCH: Kind = Kind::Steps(2);
/// A delay time in ms: the ends of CQ-MixPad's slider.
const TIME: Kind = Kind::Raw(40, 2400);
/// The desk's number of each kind, our code, and its controls in the order of the page: a control's number, or the numbers of the choices of one that has a number for each.
/// The page counts the kinds like this: 0 is an empty slot, then these.
type Control = (&'static [u8], Kind);
const KINDS: [(u8, &str, &[Control]); 11] = [
    (2, "FLG", &[(&[2], DIAL), (&[3], DIAL), (&[5], Kind::Raw(0x8010, 0x80f8)), (&[9, 10, 11], SWITCH), (&[6, 7, 8], SWITCH)]),
    (3, "CHO", &[(&[1], Kind::Raw(0x801f, 0x8140)), (&[2], DIAL), (&[7], SWITCH), (&[0], SWITCH)]),
    (4, "ADT", &[(&[3], DIAL), (&[1], DIAL), (&[4], SWITCH), (&[2], SWITCH)]),
    (5, "PHS", &[(&[2], DIAL), (&[4], Kind::Raw(0x8030, 0x9040)), (&[3], DIAL), (&[1], SWITCH), (&[9, 10, 11], SWITCH)]),
    (6, "TAP", &[(&[0], TIME), (&[2], Kind::Raw(0x8010, 0x81b0)), (&[4], Kind::Raw(0x8000, 0x8140)), (&[3], SWITCH), (&[8], SWITCH), (&[9], SWITCH)]),
    (7, "ECH", &[(&[1], Kind::Raw(0x8000, 0x85ce)), (&[3], Kind::Raw(0x8010, 0x8150)), (&[4], Kind::Raw(0x8000, 0x80a0)), (&[5], Kind::Raw(0x8000, 0x80a0))]),
    (8, "EZV", &[(&[8], Kind::Raw(2, 20)), (&[9], Kind::Code(&[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]))]),
    (9, "ECV", &[(&[8], Kind::Raw(0, 20)), (&[10], Kind::Raw(0, 20)), (&[11], Kind::Raw(0, 20)), (&[12], Kind::Raw(0, 20)), (&[14, 15, 16], SWITCH), (&[9], TIME)]),
    // 0.1 to 10 s, on the SQ's scale.
    (10, "SPV", &[(&[0], Kind::Raw(0x745e, 0xa2e9)), (&[5], Kind::Code(&[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]))]),
    (11, "STD", &[(&[0], TIME), (&[1], TIME), (&[4], SWITCH), (&[2], Kind::Raw(0x8010, 0x81b0)), (&[3], DIAL), (&[5], Kind::Raw(0x8000, 0x8140)), (&[13], SWITCH), (&[14], SWITCH), (&[15], SWITCH)]),
    // The beat in ms. CQ-MixPad only has a button to tap it, so the ends are the other delays'.
    (12, "BTD", &[(&[0], TIME), (&[2], Kind::Raw(0x8010, 0x81b0)), (&[3], DIAL), (&[4], SWITCH), (&[5], Kind::Raw(0x8000, 0x8140)), (&[10], Kind::Steps(15)), (&[11], Kind::Steps(15)), (&[14], SWITCH), (&[15], SWITCH)]),
];
fn kind_of(byte: u8) -> i32 {
    KINDS.iter().position(|k| k.0 == byte).map_or(0, |i| i as i32 + 1)
}
/// What a moved control is, now that the kind of the effect in that slot is known. A choice tells each of its numbers: only the one that went on counts.
pub fn effect(slot: u8, kind: &Val, control: u8, n: u16) -> Option<(String, Val)> {
    let Val::Int(kind) = kind else { return None };
    let (_, code, controls) = KINDS.get(usize::try_from(kind.checked_sub(1)?).ok()?)?;
    let (i, (numbers, kind)) = controls.iter().enumerate().find(|(_, c)| c.0.contains(&control))?;
    let val = if numbers.len() > 1 { (n == 0x8010).then(|| Val::Int(numbers.iter().position(|c| *c == control).unwrap_or(0) as i32))? } else { kind.read(n)? };
    Some((format!("/fx/{}/par/{code}/{:02}", slot + 1, i + 1), val))
}
const LR: u8 = 0x38;
const DCAS: u8 = 0x1d;
const MUTE_GROUPS: u8 = 0x1b;
/// Which strip the analyser shows: LR or an input. It isn't in the state.
const ANALYSER: &str = "/-stat/rta/source";

#[derive(Clone, Copy, Debug)]
struct Place {
    part: u8,
    number: u8,
    strip: u8,
    sub: u8,
    at: usize,
    kind: Kind,
}
enum What {
    Set(Place),
    Name(u8),
    /// Which of 4 mute groups or DCAs a strip is in: the strip, the setting, and where the bits are.
    Groups(u8, u8, usize),
    /// Where an input comes from: 1 is its preamp, 2 the SD card or USB, and 0 what we don't know. The input from 0, and where it is.
    Source(u8, usize),
    /// What a pair of headphones gets: 0 is A and 1 is B.
    Phones(u8),
    /// The pair that a strip is linked in, or 0: the byte, its bit, and our number of the pair.
    Linked(usize, u8, i32),
    /// Whether a pair is linked, by the X32's name for it: the same byte and bit. The desk takes the whole byte, so `Side::out` fills in the other pairs.
    Link(usize, u8),
    /// An output has a graphic EQ and not the other one with the feedback assistant: the strip. The message counts the other way round.
    Graphic(u8),
    /// Whether every send to an output is taken before the fader: the output's number for the desk, which is also its mix in SENDS. CQ-MixPad sends this message and draws no state for it.
    /// What is shown comes from the inputs' sends in the state: 2 if all are before the fader, 1 if none is, 0 if they differ. Only one source has that place.
    Taps(u8),
    /// One number of a filter of the feedback assistant, which only the desk sets: where the state says which EQ the output has, where the number is, and how it counts.
    Filter(usize, usize, Kind),
    /// Starts the feedback assistant's search on an output: the strip. Unproven: CQ-MixPad sends it, and nothing is known that could show what it did.
    Detect(u8),
    /// Which model the desk says it is, 1 to 3 for the CQ-12T, 18T and 20B, and whether its firmware is 1.2 (1) or another (2). Both are 0 as long as nobody knows, and come with the state.
    Model,
    Firmware,
    Analyser,
    Colour(u8, usize),
    /// The name of a DCA (1) or a mute group (2): which of the two, its number from 0, and where it is.
    Label(u8, u8, usize),
    /// The automixer as a whole. The state has 1 where CQ-MixPad draws "Out".
    AutomixIn,
    /// An input in the automixer: the input from 0.
    Automix(usize),
    /// The automixer follows the faders. Its message has the value where the others have the strip.
    Follow,
    /// The kind of effect in a slot: where it is.
    EffectKind(usize),
    /// A control of the effect in a slot, if that is this one of KINDS: the slot, and where its values start.
    Effect(i32, u8, usize, Control),
    /// Loads an entry of the desk's own factory library into a slot: 1 is its first entry. Unproven: CQ-MixPad sends this, but nobody has seen what a desk then does.
    Load(u8),
    /// The desk's list of factory effects, one name a line, an empty line for a place that isn't used. Only there once it was asked for.
    Library,
    /// Asks for that list, as CQ-MixPad does. Unproven with the loading: no real desk's answer was seen.
    Ask,
    Scene,
}
static ALL: LazyLock<HashMap<String, What>> = LazyLock::new(|| {
    let mut all = HashMap::from([(ANALYSER.to_string(), What::Analyser)]);
    for (name, many, first, apart, has) in STRIPS {
        for i in 0..many {
            let (base, strip) = (if name == "main" { "/main/st".to_string() } else { format!("/{name}/{:02}", i + 1) }, first + i * apart);
            let record = RECORDS + usize::from(strip) * RECORD;
            let place = |&(_, part, number, at, kind): &Setting, sub| Place { part, number, strip, sub, at: record + at, kind };
            for s in has.iter().copied().flatten().chain(COMP) {
                all.insert(format!("{base}/{}", s.0), What::Set(place(s, 0)));
            }
            let output = ["bus", "main"].contains(&name);
            let eq = if output { OUT_EQ } else { IN_EQ };
            for band in 0..4u8 {
                let at = 6 * usize::from(band);
                all.extend(BAND.iter().map(|&(p, _, number, first, kind)| (format!("{base}/eq/{}/{p}", band + 1), What::Set(place(&("", eq, number, first + at, kind), band)))));
            }
            if output {
                let stack = STACK + 248 * usize::from(strip - 0x28);
                all.insert(format!("{base}/fba/on"), What::Set(Place { at: stack + 245, ..place(&("", 0x28, 0x18, 0, Kind::Switch), 0) }));
                all.insert(format!("{base}/geq/on"), What::Set(Place { at: stack + 245, ..place(&("", 0x28, 0x17, 0, Kind::Switch), 0) }));
                all.insert(format!("{base}/eq/mode"), What::Graphic(strip));
                all.insert(format!("{base}/fba/detect"), What::Detect(strip));
                for filter in 0..FILTERS {
                    all.extend(FILTER.iter().map(|&(p, at, kind)| (format!("{base}/fba/{:02}/{p}", filter + 1), What::Filter(stack + 244, stack + 8 * usize::from(filter) + at, kind))));
                }
                all.extend((0..GEQ_BANDS).map(|band| (format!("{base}/geq/{:02}", band + 1), What::Set(Place { at: stack + 6 * usize::from(band), ..place(&("", 0x28, 0x10, 0, Kind::Db(-12., 12.)), band) }))));
                all.insert(format!("{base}/eq/on"), What::Set(place(&("", OUT_EQ, 0x16, EQ_ON, Kind::Switch), 0)));
            } else {
                all.extend(TYPES.iter().map(|&(band, kind)| (format!("{base}/eq/{}/type", band + 1), What::Set(place(&("", eq, 0x0f, 141 + 6 * usize::from(band), kind), band)))));
            }
            if name != "main" {
                if name == "bus" {
                    all.insert(format!("{base}/config/pre"), What::Taps(strip - 0x28));
                }
                all.insert(format!("{base}/grp/dca"), What::Groups(strip, DCAS, record + 264));
                all.insert(format!("{base}/grp/mute"), What::Groups(strip, MUTE_GROUPS, record + 268));
            }
            // USB, Bluetooth and LR aren't known to have a name.
            if name != "main" && (name != "auxin" || i < 2) {
                all.insert(format!("{base}/config/name"), What::Name(strip));
                all.insert(format!("{base}/config/color"), What::Colour(strip, record + COLOUR.0));
            }
            match name {
                "ch" => {
                    all.insert(format!("{base}/config/linked"), What::Linked(68, i / 2, 1 + i32::from(i / 2)));
                    all.insert(format!("/config/chlink/{}-{}", i / 2 * 2 + 1, i / 2 * 2 + 2), What::Link(68, i / 2));
                    all.insert(format!("{base}/config/source"), What::Source(i, record + 26));
                    all.insert(format!("{base}/automix/on"), What::Automix(i.into()));
                    all.insert(format!("{base}/automix/weight"), What::Set(Place { part: 0x2a, number: 0x0f, strip, sub: 0, at: AUTOMIX.2 + 2 * usize::from(i), kind: Kind::Db(-15., 15.) }));
                    let amp = |number, at, kind| Place { part: 0x0a, number, strip, sub: 1, at: PREAMPS + 4 * usize::from(i) + at, kind };
                    all.insert(format!("/headamp/{:03}/gain", i + 1), What::Set(amp(0x0c, 0, Kind::Db(0., 60.))));
                    all.insert(format!("/headamp/{:03}/phantom", i + 1), What::Set(amp(0x0d, 2, Kind::Switch)));
                }
                "bus" => {
                    all.insert(format!("{base}/config/linked"), What::Linked(76, 4 + i / 2, 9 + i32::from(i / 2)));
                    all.insert(format!("/config/buslink/{}-{}", i / 2 * 2 + 1, i / 2 * 2 + 2), What::Link(76, 4 + i / 2));
                }
                _ => {}
            }
        }
    }
    for i in 0..4usize {
        all.insert(format!("/dca/{}/config/name", i + 1), What::Label(1, i as u8, DCA_NAMES.0 + 24 * i + DCA_NAMES.1));
        all.insert(format!("/config/mutename/{}", i + 1), What::Label(2, i as u8, MUTE_NAMES.0 + 24 * i + MUTE_NAMES.1));
        let slot = EFFECTS.0 + i * EFFECTS.1;
        all.insert(format!("/fx/{}/type", i + 1), What::EffectKind(slot + 1));
        all.insert(format!("/fx/{}/load", i + 1), What::Load(i as u8));
        for (k, (_, code, controls)) in KINDS.iter().enumerate() {
            all.extend(controls.iter().enumerate().map(|(c, control)| (format!("/fx/{}/par/{code}/{:02}", i + 1, c + 1), What::Effect(k as i32 + 1, i as u8, slot + 22, *control))));
        }
    }
    all.insert("/config/automix/follow".into(), What::Follow);
    all.insert("/config/automix/on".into(), What::AutomixIn);
    all.insert("/config/phones/a".into(), What::Phones(0));
    all.insert("/config/phones/b".into(), What::Phones(1));
    all.insert(MODEL_AT.into(), What::Model);
    all.insert(FIRMWARE_AT.into(), What::Firmware);
    all.insert(LIBRARY_AT.into(), What::Library);
    all.insert(format!("{LIBRARY_AT}/ask"), What::Ask);
    all.extend((1..=SCENE_COUNT).map(|i| (super::sqside::scene(i), What::Scene)));
    all
});
/// The other way round: part of the desk, number there, strip and fifth byte.
static BY_NUMBER: LazyLock<HashMap<[u8; 4], (&'static str, Kind)>> =
    LazyLock::new(|| ALL.iter().filter_map(|(a, what)| if let What::Set(p) = what { Some(([p.part, p.number, p.strip, p.sub], (a.as_str(), p.kind))) } else { None }).collect());
static NAMES: LazyLock<HashMap<u8, &'static str>> = LazyLock::new(|| ALL.iter().filter_map(|(a, what)| if let What::Name(strip) = what { Some((*strip, a.as_str())) } else { None }).collect());
static GROUPS: LazyLock<HashMap<[u8; 2], &'static str>> = LazyLock::new(|| ALL.iter().filter_map(|(a, what)| if let What::Groups(strip, number, _) = what { Some(([*number, *strip], a.as_str())) } else { None }).collect());

pub fn has(addr: &str) -> bool {
    ALL.contains_key(addr)
}
/// CQ-MixPad was seen sending every message that this file sends. Loading an effect is still a guess: the pretend desk it was watched on loads nothing, so nobody has seen what follows.
pub fn unproven(addr: &str) -> bool {
    matches!(ALL.get(addr), Some(What::Load(_) | What::Ask | What::Detect(_)))
}
/// Can only be changed at the desk.
pub fn fixed(addr: &str) -> bool {
    matches!(ALL.get(addr), Some(What::Linked(..) | What::EffectKind(_) | What::Scene | What::Library | What::Filter(..) | What::Model | What::Firmware))
}
/// The state has every strip of the biggest model. Only what MIDI has answered for is there. Every model has the DCAs, the mute groups, the effects and the scenes.
pub fn told_by(addr: &str) -> Option<String> {
    let mut parts = addr.split('/').skip(1);
    Some(match (parts.next()?, parts.next()?) {
        ("headamp", n) => format!("/ch/{}/mix/fader", n.get(1..)?),
        (kind @ ("ch" | "auxin" | "bus" | "main"), n) => format!("/{kind}/{n}/mix/fader"),
        _ => return None,
    })
}

/// The part goes in twice, because CQ-MixPad puts it where the SQ's has the sender.
fn short(part: u8, number: u8, strip: u8, sub: u8, n: u16) -> Vec<u8> {
    let [low, high] = n.to_le_bytes();
    vec![0xf7, part, part, number, strip, sub, low, high]
}
pub fn write(addr: &str, old: &Val, v: &Val) -> Vec<Vec<u8>> {
    match (ALL.get(addr), old, v) {
        (Some(&(What::Name(i) | What::Label(_, i, _))), _, Val::Text(name)) => {
            let mut p = vec![0x23, 0x23, 0x0c, if let Some(What::Label(of, ..)) = ALL.get(addr) { *of } else { 0 }, i, 0, 0];
            p.extend(name.bytes().take(NAME));
            p.resize(14, 0);
            vec![frame(7, &p)]
        }
        // Only what changed: where the state has the others isn't certain, and a wrong one would take the strip out of a group.
        (Some(What::Groups(strip, number, _)), Val::Int(old), Val::Int(new)) => (0..4).filter(|i| (old ^ new) >> i & 1 == 1).map(|i| short(0x06, *number, *strip, i, (new >> i & 1) as u16)).collect(),
        (Some(What::Set(p)), _, v) => p.kind.out(v).map_or(vec![], |n| vec![short(p.part, p.number, p.strip, p.sub, n)]),
        // 1 is after the fader and 2 before it: 0 is what we show as long as nobody chose.
        (Some(What::Taps(bus)), _, Val::Int(i @ 1..=2)) => vec![short(0x06, 0x20, 0, *bus, (*i - 1) as u16)],
        // No colour is all zeros, as CQ-MixPad sends it.
        (Some(What::Colour(strip, _)), _, v) => COLOUR.1.out(v).map_or(vec![], |c| vec![frame(7, &[0x23, 0x23, 0x0d, 0, *strip, 0, 0, c as u8, 0, 0, 0, (c != 0).into(), 0, 0, 0])]),
        (Some(What::Automix(i)), _, Val::Int(on @ 0..=1)) => vec![short(0x2a, 0x0e, *i as u8, 0, *on as u16)],
        // The desk takes a place below 128. CQ-MixPad has a leftover where the part goes twice elsewhere.
        (Some(What::Load(slot)), _, Val::Int(i @ 1..=128)) => vec![short(0x04, 0x0f, *slot, 1, (*i - 1) as u16)],
        // As CQ-MixPad sent it for "Detect".
        (Some(What::Detect(strip)), _, Val::Int(1)) => vec![short(0x1f, 0x0c, *strip, 1, 0)],
        (Some(What::Ask), _, Val::Int(1)) => vec![vec![0xf7, 4, 4, 0x2a, 0xff, 0xff, 0xff, 0xff]],
        (Some(What::AutomixIn), _, Val::Int(on @ 0..=1)) => vec![short(0x2a, 0x0c, 0, 0, 1 - *on as u16)],
        (Some(What::Follow), _, Val::Int(on @ 0..=1)) => vec![short(0x2a, 0x12, *on as u8, 0, 0)],
        (Some(What::Effect(_, slot, _, (numbers, kind))), _, v) => match (numbers, v) {
            ([number], v) => kind.out(v).map_or(vec![], |n| vec![short(0x20, 0x0c, *slot, *number, n)]),
            (numbers, Val::Int(i)) if usize::try_from(*i).is_ok_and(|i| i < numbers.len()) => numbers.iter().zip(0..).map(|(number, c)| short(0x20, 0x0c, *slot, *number, if c == *i { 0x8010 } else { 0x8000 })).collect(),
            _ => vec![],
        },
        (Some(What::Analyser), _, Val::Int(strip)) => shown(*strip).map_or(vec![], |strip| vec![short(0x2f, 0x0f, 0, strip, 1)]),
        // The input is there twice: CQ-MixPad has it again where a socket could go. 0x17 says that it is an input's source.
        (Some(What::Source(input, _)), _, Val::Int(kind @ 1..=2)) => vec![vec![0xf7, 9, 9, 0x0d, *input, *kind as u8, *input, 0x17]],
        // One message for each of the two sockets. 0x13 says that it is what a socket of the headphones gets.
        (Some(What::Phones(pair)), _, Val::Int(i @ 1..=8)) => {
            let (source, sides) = PHONES[*i as usize - 1];
            sides.iter().zip(0x10 + 2 * pair..).map(|(side, socket)| vec![0xf7, 9, 9, 0x0d, source, *side, socket, 0x13]).collect()
        }
        (Some(What::Graphic(strip)), _, Val::Int(on @ 0..=1)) => vec![short(0x04, 0x0c, *strip, 1, 1 - *on as u16)],
        // Not yet the desk's message: `Side::out` makes the whole byte of it.
        (Some(What::Link(at, bit)), _, Val::Int(on @ 0..=1)) => vec![vec![0xf7, 1, 1, link_number(*at), *bit, *on as u8, 0xff, 0xff]],
        _ => vec![],
    }
}
/// What headphones can get, in the order of CQ-MixPad's list: outputs 1 to 6, LR and what is being listened to. The source's number, and which side of it goes left and right.
const PHONES: [(u8, [u8; 2]); 8] = [(0x30, [7, 7]), (0x31, [7, 7]), (0x32, [7, 7]), (0x33, [7, 7]), (0x34, [7, 7]), (0x35, [7, 7]), (0x38, [7, 8]), (0x39, [0x0b, 0x0c])];
/// Where the state has what the headphones' four sockets get: 4 bytes each, the source and then the side.
const PHONES_AT: usize = 38_392;
/// The place in CQ-MixPad's list, from 1, of what a left socket gets. 0 is something that the list doesn't have.
fn phones(source: u8, side: u8) -> i32 {
    PHONES.iter().position(|(s, sides)| (*s, sides[0]) == (source, side)).map_or(0, |i| i as i32 + 1)
}
/// The same for a pair of sockets as the state has them, 4 bytes each. 0 also if the right one gets something else than the list has next to the left one.
fn phones_pair(p: &[u8]) -> i32 {
    let &[source, 0, left, _, again, 0, right, _] = p else { return 0 };
    PHONES.iter().position(|(s, sides)| (*s, *s, *sides) == (source, again, [left, right])).map_or(0, |i| i as i32 + 1)
}
const MODEL_AT: &str = "/config/model";
const FIRMWARE_AT: &str = "/config/firmware";
/// The number of the message that links inputs, or outputs: by where the state has them.
fn link_number(at: usize) -> u8 {
    if at == 68 { 0x0d } else { 0x0e }
}
/// Stores the mix in a scene, deletes one or names one, as CQ-MixPad 1.2.2 was seen doing it. The desk counts the scenes from 0.
fn edit(e: &Edit) -> Option<Vec<u8>> {
    let n = u8::try_from(e.scene.checked_sub(1)?).ok().filter(|n| usize::from(*n) < SCENE_COUNT)?;
    Some(match &e.act {
        Act::Save(_) => vec![0xf7, 2, 2, 0x0c, 0, 0, n, 0],
        Act::Delete => vec![0xf7, 2, 2, 0x11, 0, 0, n, 0],
        Act::Rename(name) if name.len() <= 16 => {
            let mut p = [&[2, 2, 0x12, 0, 0, n, 0][..], name.as_bytes()].concat();
            p.resize(24, 0);
            frame(7, &p)
        }
        Act::Rename(_) => return None,
    })
}
fn shown(strip: i32) -> Option<u8> {
    u8::try_from(strip).ok().filter(|s| *s < 16 || *s == LR)
}

#[derive(Default)]
struct Side {
    /// Where we listen for the meters, and where the desk does for our sign of life.
    port: u16,
    theirs: u16,
    rest: Vec<u8>,
    /// How many answers of the opening have come. The same ones come again as signs of life.
    opened: u8,
    beats: u32,
    /// Which pairs of inputs and of outputs are linked, as the desk last said: the state's bytes 68 and 76.
    links: Option<[u8; 2]>,
    /// The model and the firmware, as What::Model and What::Firmware count them.
    who: [i32; 2],
}
impl super::Side for Side {
    fn open(&self) -> Vec<u8> {
        frame(0, &self.port.to_le_bytes())
    }
    fn alive(&mut self) -> (Vec<u8>, Option<(u16, Vec<u8>)>) {
        self.beats += 1;
        if self.beats.is_multiple_of(2) {
            return (frame(1, &[]), None);
        }
        ([frame(1, &[]), self.open()].concat(), (self.theirs != 0).then(|| (self.theirs, frame(5, &[]))))
    }
    fn decode(&mut self, bytes: &[u8]) -> Option<Vec<Said>> {
        self.rest.extend(bytes);
        let rest = std::mem::take(&mut self.rest);
        let (mut said, mut b) = (vec![], &rest[..]);
        while !b.is_empty() {
            let (kind, head, len) = match b[0] {
                0xf7 if b.len() < 4 => break,
                0xf7 => (7, 1, if (b[1], b[3]) == (0x12, 0x23) || (b[1], b[3]) == (0x13, 0x16) { 8 } else { 7 }),
                0x7f if b.len() < 6 => break,
                0x7f => (b[1], 6, u32::from_le_bytes([b[2], b[3], b[4], b[5]]) as usize),
                _ => {
                    b = &b[1..];
                    continue;
                }
            };
            if len > TOO_LONG {
                return None;
            }
            let Some(p) = b.get(head..head + len) else { break };
            said.extend(self.message(kind, p));
            b = &b[head + len..];
        }
        self.rest = b.to_vec();
        Some(said)
    }
    fn out(&mut self, bytes: Vec<u8>) -> Option<Vec<u8>> {
        let [0xf7, 1, 1, number @ 0x0d..=0x0e, bit, on, 0xff, 0xff] = bytes[..] else { return Some(bytes) };
        let map = &mut self.links.as_mut()?[usize::from(number - 0x0d)];
        *map = *map & !(1 << bit) | on << bit;
        Some(vec![0xf7, 1, 1, number, *map, 0, 0, 0])
    }
    fn meters(&mut self, packet: &[u8], on: &dyn Fn(&str) -> bool) -> Vec<Said> {
        let [0x7f, kind, a, b, c, d, p @ ..] = packet else { return vec![] };
        if u32::from_le_bytes([*a, *b, *c, *d]) as usize != p.len() {
            return vec![];
        }
        // The desk counts from its normal level, and 18 dB above that is the most. The page counts from the most.
        let level = |at: usize| ((i32::from(u16::from_le_bytes([p[at], p[at + 1]])) - 0x8000) as i16).saturating_sub(18 * 256);
        let set = |id, levels: Vec<i16>| vec![Said::Meters([id, 1, 0, 0].into_iter().chain(levels.into_iter().flat_map(i16::to_le_bytes)).collect())];
        // How far a gate or a compressor turns its strip down: 0x8000 is not at all, and 256 less for each dB. Nothing while it is switched off.
        let taken = |at: usize, switch: String| if on(&switch) { ((i32::from(u16::from_le_bytes([p[at], p[at + 1]])) - 0x8000) as i16).min(0) } else { 0 };
        let output = |i: usize| if i < 6 { format!("/bus/{:02}", i + 1) } else { "/main/st".into() };
        match kind {
            0x08 if p.len() >= 16 * 20 => {
                let reduced = (0..16).flat_map(|i| [taken(i * 20 + 4, format!("/ch/{:02}/gate/on", i + 1)), taken(i * 20 + 12, format!("/ch/{:02}/dyn/on", i + 1))]).collect();
                set(LEVELS, (0..16).map(|i| level(i * 20 + 14)).collect()).into_iter().chain(set(REDUCTIONS, reduced)).collect()
            }
            0x09 if p.len() >= 8 * 16 => {
                let limited = (0..6).map(|i| taken(i * 16 + 12, format!("{}/limiter/on", output(i))));
                set(OUTPUTS, (0..8).map(|i| level(i * 16 + 14)).collect()).into_iter().chain(set(OUT_REDUCTIONS, (0..7).map(|i| taken(i * 16 + 4, format!("{}/dyn/on", output(i)))).chain(limited).collect())).collect()
            }
            // The page has 100 points for the same three decades, so each of the 31 bands is there about three times.
            0x17 if p.len() >= BANDS + 62 => set(SPECTRUM, (0..100).map(|i| level(BANDS + 2 * ((i * 60 + 99) / 198))).collect()),
            _ => vec![],
        }
    }
}
/// Sets of levels for the page: the inputs, outputs 1 to 6 with LR's left and right, and the spectrum.
const LEVELS: u8 = 1;
const OUTPUTS: u8 = 3;
/// How far each input's gate and compressor turn it down, and then the compressors of outputs 1 to 6 and LR, followed by the limiters of outputs 1 to 6.
const REDUCTIONS: u8 = 2;
const OUT_REDUCTIONS: u8 = 5;
const SPECTRUM: u8 = 4;
/// Where the analyser's levels start in its packet, after the length.
const BANDS: usize = 624;

impl Side {
    fn message(&mut self, kind: u8, p: &[u8]) -> Option<Said> {
        let answer = match (self.opened, kind, p) {
            (_, 0x00, [low, high]) => {
                self.theirs = u16::from_le_bytes([*low, *high]);
                frame(1, &[])
            }
            (1, 0x02, _) => {
                // The model, then the version in 3 bytes. CQ-MixPad takes 4, 5 and 6 for the three models, and wants 1.2.
                self.who = [p.first().map_or(0, |m| if (4..=6).contains(m) { i32::from(*m) - 3 } else { 0 }), p.get(1..3).map_or(0, |v| if v == [1, 2] { 1 } else { 2 })];
                frame(0x0c, &[2, 0])
            }
            (2, 0x0d, [0, ..]) => return Some(Said::Full),
            (2, 0x0d, _) => [&SCENES[..], &ASK[..]].concat(), // the state doesn't have the scenes' names
            (3, 0x04, _) => {
                self.links = p.get(76).map(|outputs| [p[68], *outputs]);
                let who = [(MODEL_AT.to_string(), Val::Int(self.who[0])), (FIRMWARE_AT.to_string(), Val::Int(self.who[1]))];
                return Some(Said::State(state(p).map(|all| all.into_iter().chain(who).collect())));
            }
            (_, 0x07, [_, 1, number @ 0x0d..=0x0e, map, 0, 0, 0]) => {
                if let Some(links) = &mut self.links {
                    links[usize::from(number - 0x0d)] = *map;
                }
                return told(p);
            }
            (_, 0x07, _) => return told(p),
            _ => return None,
        };
        // The handshake is also answered while connected.
        if kind == 0 && self.opened > 0 {
            return None;
        }
        self.opened += 1;
        Some(Said::Reply(answer))
    }
}
/// What someone changed at the desk. Mutes and levels come here too, but MIDI tells those.
fn told(p: &[u8]) -> Option<Said> {
    Some(match p {
        [_, 0x23, 0x0c, 0, strip, _, _, name @ ..] | [0x23, 0, 0x0a, 0, strip, _, _, name @ ..] if !name.is_empty() => Said::Value(NAMES.get(strip)?.to_string(), Val::Text(text(name))),
        [_, 0x06, number, strip, bit @ 0..4, on @ 0..2, 0] if [DCAS, MUTE_GROUPS].contains(number) => Said::Bit(GROUPS.get(&[*number, *strip])?.to_string(), *bit, *on == 1),
        [_, 0x23, 0x0c, of @ 1..=2, i @ 0..4, _, _, name @ ..] if !name.is_empty() => Said::Value(if *of == 1 { format!("/dca/{}/config/name", i + 1) } else { format!("/config/mutename/{}", i + 1) }, Val::Text(text(name))),
        [_, 0x2a, 0x0c, 0, 0, out @ 0..2, 0] => Said::Value("/config/automix/on".into(), Val::Int((1 - *out).into())),
        [2, 2, 0x1b, ..] => Said::Values(scenes(p)?),
        // One scene was stored, named or emptied at the desk: a flag that is 1 if it is there, its number from 0, and its name.
        [_, 2, 0x13, _, there, low, high, name @ ..] if name.len() >= 16 => {
            let n = usize::from(u16::from_le_bytes([*low, *high]));
            Said::Values(vec![(super::sqside::scene(Some(n + 1).filter(|n| *n <= SCENE_COUNT)?), Val::Text(scene_name(*there, &name[..16])))])
        }
        // The factory effects: 40 bytes each, first if the place is used, then two bytes we don't need, then 18 of name.
        [4, 4, 0x2b, _, _, _, _, list @ ..] => Said::Values(vec![(LIBRARY_AT.into(), Val::Text(list.chunks_exact(40).map(|r| if r[0] == 0 { String::new() } else { text(&r[3..21]) }).collect::<Vec<_>>().join("\n")))]),
        [_, 0x23, 0x0d, 0, strip, _, _, c, _, _, _, on, ..] => Said::Value(NAMES.get(strip)?.replace("/name", "/color"), if *on == 0 { Val::Int(0) } else { COLOUR.1.read((*c).into())? }),
        [_, 0x2a, 0x0e, input @ 0..16, 0, on @ 0..2, 0] => Said::Value(format!("/ch/{:02}/automix/on", input + 1), Val::Int((*on).into())),
        [_, 0x2a, 0x12, on @ 0..2, 0, 0, 0] => Said::Value("/config/automix/follow".into(), Val::Int((*on).into())),
        [_, 0x20, 0x0c, slot @ 0..4, control, low, high] => Said::Effect(*slot, *control, u16::from_le_bytes([*low, *high])),
        [_, 0x2f, 0x0f, 0, strip, 1, 0] => Said::Value(ANALYSER.into(), Val::Int(shown(i32::from(*strip))?.into())),
        [_, 0x09, 0x0d, source, side, socket @ (0x10 | 0x12), 0x13] => Said::Value(format!("/config/phones/{}", if *socket == 0x10 { 'a' } else { 'b' }), Val::Int(phones(*source, *side))),
        [_, 0x09, 0x0d, _, kind @ 1..=2, input @ 0..16, 0x17] => Said::Value(format!("/ch/{:02}/config/source", input + 1), Val::Int((*kind).into())),
        [_, 0x04, 0x0c, strip, 1, peq @ 0..2, 0] => Said::Value(ALL.iter().find(|(_, what)| matches!(what, What::Graphic(s) if s == strip))?.0.clone(), Val::Int((1 - *peq).into())),
        // The whole byte: every pair that it has.
        [_, 1, number @ 0x0d..=0x0e, map, 0, 0, 0] => Said::Values(ALL.iter().filter_map(|(a, what)| linked(what, |at| (link_number(at) == *number).then_some(*map)).map(|v| (a.clone(), v))).collect()),
        [_, part, number, strip, sub, low, high] => {
            let (addr, kind) = BY_NUMBER.get(&[*part, *number, *strip, *sub])?;
            changed(addr, kind.read(u16::from_le_bytes([*low, *high])))
        }
        _ => return None,
    })
}
fn state(p: &[u8]) -> Option<Vec<(String, Val)>> {
    if p.len() < PREAMPS + 4 * 16 || MARKS.iter().any(|(at, mark)| p.get(*at..*at + 4) != Some(mark)) {
        return None;
    }
    let value = |(addr, what): (&String, &What)| {
        let number = |at: usize| Some(u16::from_le_bytes([*p.get(at)?, *p.get(at + 1)?]));
        let val = match what {
            What::Colour(_, at) => if p[*at + 4..*at + 8] == [0; 4] { Val::Int(0) } else { COLOUR.1.read(p[*at].into())? },
            What::Label(.., at) => Val::Text(text(p.get(*at..*at + NAME)?)),
            What::AutomixIn => Val::Int((*p.get(AUTOMIX.3 - 1)? == 0).into()),
            // CQ-MixPad drew an input as on with both bits. One alone didn't light it.
            What::Automix(i) => Val::Int(((p.get(AUTOMIX.0 + i / 8)? & p.get(AUTOMIX.1 + i / 8)?) >> (i % 8) & 1).into()),
            What::Follow => Val::Int((*p.get(AUTOMIX.3)?).min(1).into()),
            What::EffectKind(at) => Val::Int(kind_of(*p.get(*at)?)),
            What::Effect(kind, _, _, _) if kind_of(*p.get(EFFECTS.0 + usize::from(effect_slot(what)) * EFFECTS.1 + 1)?) != *kind => return None,
            What::Effect(_, _, at, ([control], kind)) => kind.read(number(at + 2 * usize::from(*control))?)?,
            What::Effect(_, _, at, (numbers, _)) => Val::Int(numbers.iter().position(|c| number(at + 2 * usize::from(*c)) == Some(0x8010))? as i32),
            What::Set(Place { at, .. }) if p.len() < at + 2 => return None,
            What::Set(Place { at, kind: Kind::Bit(bit), .. }) => Val::Int((p[*at] >> bit & 1).into()),
            What::Set(Place { at, kind, .. }) => kind.read(if kind.is_byte() { p[*at].into() } else { u16::from_le_bytes([p[*at], p[*at + 1]]) })?,
            What::Name(strip) => Val::Text(text(&p[RECORDS + usize::from(*strip) * RECORD..][..NAME])),
            What::Groups(.., at) => Val::Int((p[*at] & 15).into()),
            What::Source(_, at) => Val::Int(if p[*at] <= 2 { p[*at].into() } else { 0 }),
            What::Phones(pair) => Val::Int(phones_pair(p.get(PHONES_AT + 8 * usize::from(*pair)..)?.get(..8)?)),
            What::Linked(..) | What::Link(..) => linked(what, |at| p.get(at).copied())?,
            What::Graphic(strip) => Val::Int((*p.get(STACK + 248 * usize::from(*strip - 0x28) + 244)? == 1).into()),
            What::Taps(mix) => {
                let before = (0..16).filter(|input| p[SENDS + 168 * input + 6 * usize::from(*mix) + 4] & 1 == 1).count();
                Val::Int(match before { 16 => 2, 0 => 1, _ => 0 })
            }
            // The graphic EQ has its bands in these bytes.
            What::Filter(mode, ..) if *p.get(*mode)? != 0 => return None,
            What::Filter(_, at, kind) => kind.read(if kind.is_byte() { (*p.get(*at)?).into() } else { number(*at)? })?,
            What::Detect(_) => Val::Int(0),
            // Nothing is loaded or asked until the page says so, and the desk never says which entry a slot has.
            What::Load(_) | What::Ask => Val::Int(0),
            // The model and the firmware are added by the one who heard them.
            What::Analyser | What::Scene | What::Library | What::Model | What::Firmware => return None,
        };
        Some((addr.clone(), val))
    };
    Some(ALL.iter().filter_map(value).collect())
}
/// What a strip's link is, with the byte that has it.
fn linked(what: &What, byte: impl Fn(usize) -> Option<u8>) -> Option<Val> {
    match what {
        What::Linked(at, bit, pair) => Some(Val::Int(if byte(*at)? >> bit & 1 == 1 { *pair } else { 0 })),
        What::Link(at, bit) => Some(Val::Int((byte(*at)? >> bit & 1).into())),
        _ => None,
    }
}
fn effect_slot(what: &What) -> u8 {
    if let What::Effect(_, slot, ..) = what { *slot } else { 0 }
}
/// The list of scenes: 18 bytes each, first if there is one, then its name. None: not that list.
fn scenes(p: &[u8]) -> Option<Vec<(String, Val)>> {
    let list = p.get(7..7 + SCENE_COUNT * 18)?;
    Some(list.chunks(18).zip(1..).map(|(r, i)| (super::sqside::scene(i), Val::Text(scene_name(r[0], &r[1..17])))).collect())
}
/// The name of a scene that is there. One without a name still has to show.
fn scene_name(there: u8, name: &[u8]) -> String {
    if there & 1 == 0 { String::new() } else { Some(text(name)).filter(|n| !n.trim().is_empty()).unwrap_or("No name".into()) }
}
fn text(b: &[u8]) -> String {
    b.iter().take_while(|c| **c != 0).filter(|c| (b' '..=b'~').contains(c)).map(|c| char::from(*c)).collect()
}

#[cfg(test)]
mod tests {
    use super::{super::Side as _, *};

    fn hex(text: &str) -> Vec<u8> {
        text.split(' ').map(|b| u8::from_str_radix(b, 16).unwrap()).collect()
    }
    fn one(bytes: &str) -> Option<Said> {
        Side::default().decode(&hex(bytes)).unwrap().pop()
    }
    fn send(addr: &str, v: Val) -> Vec<u8> {
        write(addr, &Val::Int(0), &v).concat()
    }

    #[test]
    fn messages_are_as_published() {
        // P1's tables, with values worked out from its scales
        assert_eq!(send("/headamp/003/gain", Val::Float(0.5)), hex("F7 0A 0A 0C 02 01 00 9E"));
        assert_eq!(send("/ch/01/preamp/trim", Val::Float(0.5)), hex("F7 0A 0A 0F 00 00 00 80"));
        assert_eq!(send("/ch/10/preamp/invert", Val::Int(1)), hex("F7 0A 0A 10 09 00 01 00"));
        assert_eq!(send("/ch/01/preamp/hpon", Val::Int(1)), hex("F7 0C 0C 0C 00 00 01 00"));
        assert_eq!(send("/ch/01/preamp/hpf", Val::Float(0.0)), hex("F7 0C 0C 0D 00 00 CB 29")); // 20 Hz is 10699
        assert_eq!(send("/auxin/03/gate/hold", Val::Float(1.0)), hex("F7 0D 0D 12 1C 00 E6 9B"));
        assert_eq!(send("/ch/04/eq/4/type", Val::Int(2)), hex("F7 0F 0F 0F 03 03 0A 00"));
        assert_eq!(send("/ch/04/eq/on", Val::Int(0)), hex("F7 0F 0F 10 03 00 00 00"));
        assert_eq!(send("/main/st/eq/1/g", Val::Float(1.0)), hex("F7 28 28 0C 38 00 00 8F"));
        assert_eq!(send("/bus/06/eq/3/q", Val::Float(15.0 / 24.0)), hex("F7 28 28 0E 35 02 10 00")); // half an octave is 16
        assert_eq!(send("/main/st/dyn/ratio", Val::Int(40)), hex("F7 10 10 0F 38 00 28 00"));
        assert_eq!(send("/main/st/limiter/speed", Val::Int(1)), hex("F7 29 29 0E 38 00 01 00"));
        assert_eq!(send(ANALYSER, Val::Int(0x38)), hex("F7 2F 2F 0F 00 38 01 00"));
        assert_eq!(write("/ch/02/config/name", &Val::Text("x".into()), &Val::Text("Vocal Low".into())).concat(), hex("7F 07 0E 00 00 00 23 23 0C 00 01 00 00 56 6F 63 61 6C 20 00"));
        // Only the group that changed
        assert_eq!(write("/auxin/01/grp/dca", &Val::Int(0b0011), &Val::Int(0b1010)), [hex("F7 06 06 1D 18 00 00 00"), hex("F7 06 06 1D 18 03 01 00")]);
        assert!(write("/ch/01/grp/mute", &Val::Int(5), &Val::Int(5)).is_empty());
    }

    #[test]
    fn what_isnt_proven_is_never_sent() {
        for a in ["/ch/01/config/linked", "/bus/01/config/linked"] {
            assert!(fixed(a) && send(a, Val::Int(1)).is_empty(), "{a}");
        }
        for a in ["/ch/17/gate/on", "/headamp/017/gain", "/auxin/03/config/name", "/auxin/01/preamp/trim", "/bus/01/gate/on", "/bus/01/eq/1/type", "/main/st/grp/dca", "/auxin/03/config/color", "/main/st/delay/time", "/ch/01/limiter/on", "/fx/5/type", "/dca/5/config/name", "/-snap/101/name", "/ch/01/mix/fader", "/ch/01/mix/on"] {
            assert!(!has(a), "{a}");
        }
        for (a, what) in ALL.iter() {
            if let What::Set(p) = what {
                assert!([0x06, 0x0a, 0x0c, 0x0d, 0x0f, 0x10, 0x1e, 0x28, 0x29, 0x2a, 0x33].contains(&p.part) && (p.part != 0x06 || p.number == 0x12) && (p.sub == 1 || p.part != 0x0a || p.number > 0x0d), "{a}");
            }
        }
        for v in [Val::Int(17), Val::Int(0x30), Val::Int(-1), Val::Float(0.5)] {
            assert!(send(ANALYSER, v).is_empty());
        }
        assert_eq!((send("/bus/01/config/pre", Val::Int(2)), send("/bus/06/config/pre", Val::Int(1))), (hex("F7 06 06 20 00 08 01 00"), hex("F7 06 06 20 00 0D 00 00")));
        assert!(!unproven("/bus/01/config/pre") && !has("/main/st/config/pre") && send("/bus/01/config/pre", Val::Int(0)).is_empty() && send("/bus/01/config/pre", Val::Int(3)).is_empty());
        assert!(send("/ch/01/dyn/ratio", Val::Int(41)).is_empty() && send("/ch/01/eq/1/type", Val::Int(3)).is_empty());
    }

    #[test]
    fn what_is_out_of_range_stays_unknown() {
        assert_eq!((Kind::Db(-24., 24.).read(0), Kind::Db(-24., 24.).read(0xffff), Kind::Hz(20., 2000.).read(0)), (None, None, None));
        assert_eq!((Kind::Width.read(0), Kind::Width.read(26), Kind::Ratio.read(41), Kind::Switch.read(2), Kind::Code(&[0, 6, 11]).read(7)), (None, None, None, None, None));
        for what in ALL.values() {
            let What::Set(p) = what else { continue };
            // Both ends come back as they went out.
            let there = |v: Val| p.kind.read(p.kind.out(&v).unwrap());
            for end in [0u8, 1] {
                match there(if p.kind.ends().is_some() { Val::Float(end.into()) } else { Val::Int(end.into()) }) {
                    Some(Val::Float(f)) => assert!((f - f32::from(end)).abs() < 0.001, "{p:?}"),
                    back => assert_eq!(back, Some(Val::Int(end.into()))),
                }
            }
        }
    }

    /// As cq.md has it, for one strip of each kind.
    fn pretend() -> Vec<u8> {
        let mut p = vec![0; 42_824];
        for (at, mark) in [(380, 2), (19_816, 5), (31_244, 6)] {
            p[at..at + 4].copy_from_slice(&[mark, 0xa5, 0xa5, 0xa5]);
        }
        p
    }
    fn find(all: &[(String, Val)], addr: &str) -> Option<Val> {
        all.iter().find(|(a, _)| a == addr).map(|(_, v)| v.clone())
    }

    #[test]
    fn the_state_is_read_at_the_published_places() {
        let mut p = pretend();
        p[384 + 280..][..5].copy_from_slice(b"Kick\0");
        p[656..658].copy_from_slice(&[0, 0x80]); // trim of input 1
        p[520..526].copy_from_slice(&[0, 0x85, 0xa4, 0x5e, 0x10, 0x07 - 1]); // its low band: +5 dB, a shelf, half an octave
        p[31_252..31_255].copy_from_slice(&[0, 0x9e, 1]); // preamp 2
        p[16_292..16_294].copy_from_slice(&[0, 0x7d]); // LR's limiter at -3 dB
        p[384 + 280 * 0x30 + 264] = 0b0101;
        (p[68], p[76], p[384 + 26], p[384 + 279]) = (0b10, 0b100_0000, 2, 0xf9);
        let all = state(&p).unwrap();
        let at = |a| find(&all, a);
        assert_eq!((at("/ch/02/config/name"), at("/ch/01/preamp/trim"), at("/headamp/002/gain"), at("/headamp/002/phantom")), (Some(Val::Text("Kick".into())), Some(Val::Float(0.5)), Some(Val::Float(0.5)), Some(Val::Int(1))));
        assert_eq!((at("/ch/01/eq/1/type"), at("/ch/01/eq/1/q"), at("/ch/01/eq/1/g")), (Some(Val::Int(1)), Some(Val::Float(0.625)), Some(Val::Float(20.0 / 30.0))));
        assert_eq!((at("/bus/01/grp/dca"), at("/ch/01/config/linked"), at("/ch/03/config/linked"), at("/ch/04/config/linked"), at("/bus/06/config/linked"), at("/bus/01/config/linked")), (Some(Val::Int(5)), Some(Val::Int(0)), Some(Val::Int(2)), Some(Val::Int(2)), Some(Val::Int(11)), Some(Val::Int(0))));
        assert_eq!((at("/ch/01/config/source"), at("/ch/01/preamp/invert"), at(ANALYSER), at("/ch/01/eq/2/g")), (Some(Val::Int(2)), Some(Val::Int(1)), None, None)); // 0 isn't a gain
        assert!(matches!(at("/main/st/limiter/thr"), Some(Val::Float(f)) if (f - 20.8 / 41.6).abs() < 0.001));
        for spoil in [380, 19_816, 31_244] {
            let mut p = p.clone();
            p[spoil] ^= 1;
            assert_eq!(state(&p), None);
        }
        assert_eq!((state(&p[..31_311]), state(&[])), (None, None));
        assert!(state(&p[..31_312]).is_some());
    }

    /// Seen on 1 January 2027: CQ-MixPad 1.2.2 sent these, and drew each switch from a state that had only that byte changed.
    #[test]
    fn switches_are_sent_and_read_as_the_makers_app_does() {
        assert_eq!(send("/headamp/001/phantom", Val::Int(1)), hex("F7 0A 0A 0D 00 01 01 00"));
        assert_eq!(send("/bus/01/eq/on", Val::Int(1)), hex("F7 28 28 16 30 00 01 00"));
        assert_eq!(send("/bus/01/dyn/det", Val::Int(1)), hex("F7 10 10 0D 30 00 01 00"));
        assert_eq!(send("/bus/01/dyn/knee", Val::Int(1)), hex("F7 10 10 13 30 00 01 00"));
        assert_eq!(send("/ch/01/gate/on", Val::Int(1)), hex("F7 0D 0D 0C 00 00 01 00"));
        let places = [("/ch/02/preamp/hpon", 103), ("/ch/02/gate/on", 133), ("/ch/02/eq/on", 185), ("/ch/02/dyn/knee", 197), ("/ch/02/dyn/det", 225), ("/ch/02/dyn/on", 226), ("/ch/02/preamp/invert", 279)];
        let outs = [("/bus/02/eq/on", 0x31, 185), ("/main/st/limiter/speed", 0x38, 230), ("/main/st/limiter/on", 0x38, 253)];
        for (addr, strip, at) in places.iter().map(|(a, at)| (*a, 1, *at)).chain(outs) {
            let mut p = pretend();
            assert_eq!(find(&state(&p).unwrap(), addr), Some(Val::Int(0)), "{addr}");
            p[384 + 280 * strip + at] = 1;
            assert_eq!(find(&state(&p).unwrap(), addr), Some(Val::Int(1)), "{addr}");
            // The byte before it is not the switch.
            (p[384 + 280 * strip + at], p[384 + 280 * strip + at - 1]) = (0, 1);
            assert_eq!(find(&state(&p).unwrap(), addr), Some(Val::Int(0)), "{addr}");
        }
    }

    /// Seen on 1 and 2 January 2027: CQ-MixPad 1.2.2 sent these, and drew each one from a state with only these places changed.
    #[test]
    fn the_rest_of_the_makers_app_is_sent_and_read_the_same() {
        assert_eq!(send("/ch/02/config/color", Val::Int(6)), hex("7F 07 0F 00 00 00 23 23 0D 00 01 00 00 02 00 00 00 01 00 00 00")); // orange
        assert_eq!(send("/ch/02/config/color", Val::Int(0)), hex("7F 07 0F 00 00 00 23 23 0D 00 01 00 00 00 00 00 00 00 00 00 00"));
        assert_eq!(send("/bus/01/delay/time", Val::Float(10.0 / 682.0)), hex("F7 1E 1E 0D 30 00 C0 03")); // 10 ms
        assert_eq!(send("/bus/01/limiter/on", Val::Int(1)), hex("F7 29 29 0C 30 00 01 00"));
        assert_eq!((send("/ch/01/automix/on", Val::Int(1)), send("/ch/01/automix/on", Val::Int(0))), (hex("F7 2A 2A 0E 00 00 01 00"), hex("F7 2A 2A 0E 00 00 00 00")));
        assert_eq!(send("/ch/02/automix/weight", Val::Float(1.0)), hex("F7 2A 2A 0F 01 00 00 8F")); // +15 dB
        assert_eq!(send("/config/automix/follow", Val::Int(1)), hex("F7 2A 2A 12 01 00 00 00"));
        assert_eq!(send("/ch/02/preamp/autogain", Val::Int(1)), hex("F7 33 33 0C 01 00 01 00"));
        assert_eq!(send("/fx/1/par/PHS/02", Val::Float(1.0)), hex("F7 20 20 0C 00 04 40 90"));
        assert_eq!(send("/fx/2/par/STD/01", Val::Float(0.0)), hex("F7 20 20 0C 01 00 28 00")); // 40 ms
        assert_eq!(write("/fx/1/par/PHS/05", &Val::Int(0), &Val::Int(1)), [hex("F7 20 20 0C 00 09 00 80"), hex("F7 20 20 0C 00 0A 10 80"), hex("F7 20 20 0C 00 0B 00 80")]);
        assert_eq!(write("/dca/3/config/name", &Val::Text(String::new()), &Val::Text("Keys".into())), [frame(7, &hex("23 23 0C 01 02 00 00 4B 65 79 73 00 00 00"))]);
        assert_eq!(write("/config/mutename/1", &Val::Text(String::new()), &Val::Text("Drums".into())), [frame(7, &hex("23 23 0C 02 00 00 00 44 72 75 6D 73 00 00"))]);
        assert_eq!((send("/config/automix/on", Val::Int(1)), send("/bus/01/fba/on", Val::Int(1)), send("/main/st/fba/on", Val::Int(0))), (hex("F7 2A 2A 0C 00 00 00 00"), hex("F7 28 28 18 30 00 01 00"), hex("F7 28 28 18 38 00 00 00")));
        assert_eq!((send("/fx/4/load", Val::Int(8)), send("/fx/library/ask", Val::Int(1))), (hex("F7 04 04 0F 03 01 07 00"), hex("F7 04 04 2A FF FF FF FF")));
        assert!(send("/fx/1/load", Val::Int(0)).is_empty() && send("/fx/1/load", Val::Int(129)).is_empty() && unproven("/fx/1/load") && unproven("/fx/library/ask") && !unproven("/fx/1/type") && fixed("/fx/library") && !fixed("/fx/1/load"));
        let mut list = vec![4, 4, 0x2b, 0, 0, 0, 0];
        for (used, name) in [(1, "Hall"), (0, "gone"), (1, "Eighteen letters ok")] {
            let mut r = vec![used, 0x0a, 8];
            r.extend(name.bytes().take(18));
            r.resize(40, 0);
            list.extend(r);
        }
        assert_eq!(told(&list), Some(Said::Values(vec![("/fx/library".into(), Val::Text("Hall\n\nEighteen letters o".into()))])));
        for a in ["/fx/1/type", "/-snap/01/name"] {
            assert!(fixed(a) && write(a, &Val::Int(0), &Val::Int(1)).is_empty() && write(a, &Val::Text("a".into()), &Val::Text("b".into())).is_empty(), "{a}");
        }
        assert!(!fixed("/ch/01/automix/on") && !fixed("/ch/01/automix/weight") && send("/ch/01/automix/on", Val::Int(2)).is_empty() && send("/fx/1/par/PHS/05", Val::Int(3)).is_empty());

        let mut p = pretend();
        let record = 384 + 280;
        (p[record + 16], p[record + 20], p[record + 279]) = (2, 1, 0b1000);
        p[384 + 280 * 0x30 + 258..][..2].copy_from_slice(&960u16.to_le_bytes());
        p[19_428 + 24 + 11..][..5].copy_from_slice(b"Drums");
        p[19_632 + 1..][..4].copy_from_slice(b"Band");
        (p[41_616], p[41_624], p[41_686], p[41_617], p[41_625]) = (0b11, 0b01, 1, 0b10, 0b10);
        p[41_632 + 2..][..2].copy_from_slice(&(0x8000u16 + 5 * 256).to_le_bytes());
        p[40_256 + 1] = 5;
        p[40_256 + 22 + 2 * 4..][..2].copy_from_slice(&0x9040u16.to_le_bytes());
        p[40_256 + 22 + 2 * 10..][..2].copy_from_slice(&0x8010u16.to_le_bytes());
        p[40_256 + 170 + 1] = 11;
        p[40_256 + 170 + 22..][..2].copy_from_slice(&2400u16.to_le_bytes());
        let all = state(&p).unwrap();
        let at = |a| find(&all, a);
        assert_eq!((at("/ch/02/config/color"), at("/ch/01/config/color"), at("/ch/02/preamp/autogain"), at("/ch/02/preamp/invert")), (Some(Val::Int(6)), Some(Val::Int(0)), Some(Val::Int(1)), Some(Val::Int(0))));
        assert!(matches!(at("/bus/01/delay/time"), Some(Val::Float(f)) if (f - 10.0 / 682.0).abs() < 0.0001));
        assert_eq!((at("/dca/2/config/name"), at("/config/mutename/1"), at("/config/mutename/2")), (Some(Val::Text("Drums".into())), Some(Val::Text("Band".into())), Some(Val::Text(String::new()))));
        // Input 2 has only one of its two bits.
        assert_eq!((at("/ch/01/automix/on"), at("/ch/02/automix/on"), at("/ch/10/automix/on"), at("/ch/09/automix/on"), at("/config/automix/follow")), (Some(Val::Int(1)), Some(Val::Int(0)), Some(Val::Int(1)), Some(Val::Int(0)), Some(Val::Int(1))));
        assert!(matches!(at("/ch/02/automix/weight"), Some(Val::Float(f)) if (f - 20.0 / 30.0).abs() < 0.001));
        assert_eq!((at("/fx/1/type"), at("/fx/2/type"), at("/fx/3/type")), (Some(Val::Int(4)), Some(Val::Int(10)), Some(Val::Int(0))));
        // Only the controls of the kind that is loaded
        assert_eq!((at("/fx/1/par/PHS/02"), at("/fx/1/par/PHS/05"), at("/fx/1/par/FLG/01"), at("/fx/2/par/STD/01"), at("/fx/3/par/PHS/02")), (Some(Val::Float(1.0)), Some(Val::Int(1)), None, Some(Val::Float(1.0)), None));
        p[record + 20] = 0;
        assert_eq!(find(&state(&p).unwrap(), "/ch/02/config/color"), Some(Val::Int(0))); // the number alone isn't a colour

        assert_eq!(one("F7 2A 2A 0E 03 00 01 00"), Some(Said::Value("/ch/04/automix/on".into(), Val::Int(1))));
        p[33_609] = 1;
        p[41_685] = 1;
        let all = state(&p).unwrap();
        assert_eq!((find(&all, "/bus/01/fba/on"), find(&all, "/bus/02/fba/on"), find(&all, "/config/automix/on")), (Some(Val::Int(1)), Some(Val::Int(0)), Some(Val::Int(0))));
        assert_eq!(one("F7 2A 2A 0C 00 00 00 00"), Some(Said::Value("/config/automix/on".into(), Val::Int(1))));
        assert_eq!(told(&hex("23 23 0C 01 02 00 00 4B 65 79 73 00 00 00")), Some(Said::Value("/dca/3/config/name".into(), Val::Text("Keys".into()))));
        assert_eq!(one("F7 2A 2A 12 01 00 00 00"), Some(Said::Value("/config/automix/follow".into(), Val::Int(1))));
        assert_eq!(one("F7 33 33 0C 01 00 01 00"), Some(Said::Value("/ch/02/preamp/autogain".into(), Val::Int(1))));
        assert_eq!(one("7F 07 0F 00 00 00 23 23 0D 00 01 00 00 04 00 00 00 01 00 00 00"), Some(Said::Value("/ch/02/config/color".into(), Val::Int(2))));
        assert_eq!(one("F7 20 20 0C 01 00 60 09"), Some(Said::Effect(1, 0, 2400)));
        assert_eq!((effect(1, &Val::Int(10), 0, 2400), effect(0, &Val::Int(4), 10, 0x8010), effect(0, &Val::Int(4), 10, 0x8000), effect(0, &Val::Int(0), 0, 0)),
            (Some(("/fx/2/par/STD/01".into(), Val::Float(1.0))), Some(("/fx/1/par/PHS/05".into(), Val::Int(1))), None, None));
        let mut list = vec![2, 2, 0x1b, 0, 0, 0, 0];
        list.resize(7 + 100 * 18, 0);
        (list[7], list[7 + 18]) = (1, 1);
        list[8..13].copy_from_slice(b"Intro");
        let Some(Said::Values(names)) = told(&list) else { panic!() };
        assert_eq!((names.len(), find(&names, "/-snap/01/name"), find(&names, "/-snap/02/name"), find(&names, "/-snap/03/name")), (100, Some(Val::Text("Intro".into())), Some(Val::Text("No name".into())), Some(Val::Text(String::new()))));
        assert_eq!(told(&list[..100]), None);
    }

    #[test]
    fn it_opens_step_by_step_and_later_answers_nothing() {
        let mut s = Side { port: 0xCF96, ..Side::default() };
        assert_eq!(s.open(), hex("7F 00 02 00 00 00 96 CF"));
        let says = |s: &mut Side, bytes: &str| s.decode(&hex(bytes)).unwrap();
        assert_eq!(says(&mut s, "7F 04 01 00 00 00 00"), []); // nobody asked
        assert_eq!(says(&mut s, "7F 00 02 00 00 00 7C C8"), [Said::Reply(hex("7F 01 00 00 00 00"))]);
        assert_eq!(says(&mut s, "7F 02 06 00 00 00 04 01 02 03 A8 10"), [Said::Reply(hex("7F 0C 02 00 00 00 02 00"))]);
        assert_eq!(says(&mut s, "7F 0D 02 00 00 00 01 00"), [Said::Reply([&SCENES[..], &ASK[..]].concat())]);
        assert_eq!(says(&mut s, "7F 04 01 00 00 00 00"), [Said::State(None)]);
        assert_eq!(says(&mut s, "7F 00 02 00 00 00 7C C8 7F 02 06 00 00 00 04 01 02 03 A8 10 7F 0D 02 00 00 00 00 00"), []);
        assert_eq!(s.alive(), (hex("7F 01 00 00 00 00 7F 00 02 00 00 00 96 CF"), Some((51_324, hex("7F 05 00 00 00 00")))));
        assert_eq!(s.alive(), (hex("7F 01 00 00 00 00"), None));
        assert_eq!(Side { opened: 2, ..Side::default() }.decode(&hex("7F 0D 02 00 00 00 00 00")), Some(vec![Said::Full]));
        assert_eq!(Side::default().decode(&hex("7F 04 FF FF FF 7F")), None);
    }

    #[test]
    fn changes_at_the_desk_are_understood_in_any_pieces() {
        let value = |a: &str, v| Some(Said::Value(a.into(), v));
        assert_eq!(one("F7 0D 0D 0C 02 00 01 00"), value("/ch/03/gate/on", Val::Int(1)));
        assert_eq!(one("F7 15 10 13 38 00 01 00"), value("/main/st/dyn/knee", Val::Int(1))); // whoever sends it
        assert_eq!(one("F7 06 06 1B 18 02 01 00"), Some(Said::Bit("/auxin/01/grp/mute".into(), 2, true)));
        assert_eq!(one("F7 2F 2F 0F 00 38 01 00"), value(ANALYSER, Val::Int(0x38)));
        for name in ["7F 07 0E 00 00 00 23 23 0C 00 31 00 00 42 61 73 73 00 00 00", "7F 07 0E 00 00 00 23 00 0A 00 31 00 00 42 61 73 73 00 00 00"] {
            assert_eq!(one(name), value("/bus/02/config/name", Val::Text("Bass".into())));
        }
        assert_eq!(one("F7 0A 0A 0F 00 00 00 00"), Some(Said::Odd("/ch/01/preamp/trim".into()))); // out of range
        // The headphones, as CQ-MixPad sent them: output 3 for A, LR and what is listened to for B, and back from the desk
        assert_eq!((send("/config/phones/a", Val::Int(3)), send("/config/phones/b", Val::Int(7)), send("/config/phones/b", Val::Int(8))), (hex("F7 09 09 0D 32 07 10 13 F7 09 09 0D 32 07 11 13"), hex("F7 09 09 0D 38 07 12 13 F7 09 09 0D 38 08 13 13"), hex("F7 09 09 0D 39 0B 12 13 F7 09 09 0D 39 0C 13 13")));
        assert!(send("/config/phones/a", Val::Int(0)).is_empty() && send("/config/phones/a", Val::Int(9)).is_empty());
        assert_eq!((one("F7 09 09 0D 39 0B 12 13"), one("F7 09 09 0D 40 07 10 13")), (value("/config/phones/b", Val::Int(8)), value("/config/phones/a", Val::Int(0))));
        // MIDI's own, a strip that isn't there, a right socket of the headphones, and the recorder
        for nothing in ["F7 06 06 0E 02 10 00 80", "F7 06 06 0C 02 00 01 00", "F7 0D 0D 0C 10 00 01 00", "F7 09 09 0D 32 07 11 13", "F7 12 12 0D 05 00 00 00", "7F 07 03 00 00 00 11 12 1C"] {
            assert_eq!(one(nothing), None, "{nothing}");
        }
        // Two with 8 bytes after F7, a stray zero, and one more: in every cut
        let bytes = hex("F7 12 12 23 00 00 F7 F7 00 F7 13 13 16 00 00 00 00 00 00 F7 0F 0F 10 01 00 01 00");
        for cut in 0..bytes.len() {
            let mut s = Side::default();
            let said = [s.decode(&bytes[..cut]).unwrap(), s.decode(&bytes[cut..]).unwrap()].into_iter().flatten().collect::<Vec<_>>();
            assert_eq!(said, [Said::Value("/ch/02/eq/on".into(), Val::Int(1))], "{cut}");
        }
    }

    #[test]
    fn meters_are_read_from_their_places() {
        let packet = |kind, len: usize, at: usize, db: i32| {
            let mut p = vec![0; len];
            p[at..at + 2].copy_from_slice(&((0x8000 + 256 * db) as u16).to_le_bytes());
            frame(kind, &p)
        };
        let heard = |p: &[u8]| match Side::default().meters(p, &|_| true).into_iter().next() {
            Some(Said::Meters(m)) => (m[0], m[4..].chunks(2).map(|c| i16::from_le_bytes([c[0], c[1]]) / 256).collect::<Vec<_>>()),
            _ => (0, vec![]),
        };
        let (id, inputs) = heard(&packet(8, 640, 20 * 6 + 14, -10));
        assert_eq!((id, inputs.len(), inputs[6]), (LEVELS, 16, -28));
        let (id, outputs) = heard(&packet(9, 808, 16 * 7 + 14, 18));
        assert_eq!((id, outputs.len(), outputs[7]), (OUTPUTS, 8, 0));
        // 1 kHz is the 18th band, and 57 % along the page's axis
        let (id, bands) = heard(&packet(0x17, 754, 624 + 2 * 17, 0));
        assert_eq!((id, bands.len(), bands[56]), (SPECTRUM, 100, -18));
        assert_eq!(bands.iter().filter(|b| **b == -18).count(), 3);
        assert_eq!((heard(&packet(8, 300, 14, 0)).0, heard(&packet(0x17, 640, 0, 0)).0, heard(&packet(8, 640, 14, 0)[..600]).0, heard(&[]).0), (0, 0, 0, 0));
    }

    #[test]
    fn what_cq_mixpad_was_seen_sending_in_run_16() {
        // An input's source, an output's tap and kind of EQ, a graphic band and its switch
        assert_eq!((send("/ch/03/config/source", Val::Int(1)), send("/ch/03/config/source", Val::Int(2))), (hex("F7 09 09 0D 02 01 02 17"), hex("F7 09 09 0D 02 02 02 17")));
        assert!(send("/ch/03/config/source", Val::Int(0)).is_empty() && send("/ch/03/config/source", Val::Int(3)).is_empty() && !has("/auxin/01/config/source"));
        assert_eq!((send("/bus/02/config/point", Val::Int(1)), send("/bus/01/eq/mode", Val::Int(1)), send("/main/st/eq/mode", Val::Int(0))), (hex("F7 06 06 12 31 00 01 00"), hex("F7 04 04 0C 30 01 00 00"), hex("F7 04 04 0C 38 01 01 00")));
        assert_eq!((send("/bus/01/geq/12", Val::Float(0.75)), send("/main/st/geq/20", Val::Float(0.0)), send("/bus/01/geq/on", Val::Int(1))), (hex("F7 28 28 10 30 0B 00 86"), hex("F7 28 28 10 38 13 00 74"), hex("F7 28 28 17 30 00 01 00")));
        assert!(!has("/bus/01/geq/21") && !has("/ch/01/geq/01") && !has("/main/st/config/point") && !has("/ch/01/eq/mode"));
        let value = |a: &str, v| Some(Said::Value(a.into(), v));
        assert_eq!((one("F7 09 09 0D 00 02 01 17"), one("F7 04 04 0C 30 01 00 00"), one("F7 28 28 10 30 0B 00 86")), (value("/ch/02/config/source", Val::Int(2)), value("/bus/01/eq/mode", Val::Int(1)), value("/bus/01/geq/12", Val::Float(0.75))));
        // The state has 1 for the graphic EQ, and one switch for it and the feedback assistant
        let mut p = pretend();
        let stack = STACK + 248 * 8;
        (p[stack + 244], p[stack + 245], p[384 + 280 * 0x30 + 276], p[68], p[76]) = (1, 1, 1, 0b10, 0b1_0000);
        p[stack + 6..stack + 8].copy_from_slice(&[0, 0x74]);
        let all = state(&p).unwrap();
        let at = |a| find(&all, a);
        assert_eq!((at("/bus/01/eq/mode"), at("/bus/02/eq/mode"), at("/bus/01/geq/on"), at("/bus/01/fba/on"), at("/bus/01/geq/02"), at("/bus/01/config/point")), (Some(Val::Int(1)), Some(Val::Int(0)), Some(Val::Int(1)), Some(Val::Int(1)), Some(Val::Float(0.0)), Some(Val::Int(1))));
        assert_eq!((at("/config/chlink/3-4"), at("/config/chlink/1-2"), at("/config/buslink/1-2"), at("/config/buslink/3-4"), at("/config/chlink/17-18"), at("/config/buslink/7-8")), (Some(Val::Int(1)), Some(Val::Int(0)), Some(Val::Int(1)), Some(Val::Int(0)), None, None));

        // A link goes out as the whole byte, so not before the desk has said what the other pairs are
        let mut side = Side::default();
        let link = |side: &mut Side, a: &str, on| side.out(send(a, Val::Int(on)));
        assert_eq!(link(&mut side, "/config/chlink/1-2", 1), None);
        side.links = Some([0b10, 0b1_0000]);
        assert_eq!((link(&mut side, "/config/chlink/1-2", 1), link(&mut side, "/config/chlink/3-4", 0), link(&mut side, "/config/buslink/3-4", 1), link(&mut side, "/config/buslink/1-2", 0)),
            (Some(hex("F7 01 01 0D 03 00 00 00")), Some(hex("F7 01 01 0D 01 00 00 00")), Some(hex("F7 01 01 0E 30 00 00 00")), Some(hex("F7 01 01 0E 20 00 00 00"))));
        assert_eq!(side.out(hex("F7 0A 0A 0F 00 00 00 80")), Some(hex("F7 0A 0A 0F 00 00 00 80")));
        // Someone else links outputs 5 and 6 only
        let Some(Said::Values(told)) = side.decode(&hex("F7 01 01 0E 40 00 00 00")).unwrap().pop() else { panic!() };
        assert_eq!((find(&told, "/config/buslink/5-6"), find(&told, "/bus/06/config/linked"), find(&told, "/config/buslink/3-4"), find(&told, "/config/chlink/1-2"), told.len()), (Some(Val::Int(1)), Some(Val::Int(11)), Some(Val::Int(0)), None, 9));
        assert_eq!(link(&mut side, "/config/buslink/1-2", 1), Some(hex("F7 01 01 0E 50 00 00 00")));

        // Scenes: the desk counts them from 0
        let scene = |scene, act| edit(&Edit { scene, old: String::new(), act });
        assert_eq!((scene(4, Act::Save("x".into())), scene(100, Act::Delete), scene(101, Act::Delete), scene(0, Act::Delete)), (Some(hex("F7 02 02 0C 00 00 03 00")), Some(hex("F7 02 02 11 00 00 63 00")), None, None));
        assert_eq!(scene(4, Act::Rename("Scene03".into())), Some(hex("7F 07 18 00 00 00 02 02 12 00 00 03 00 53 63 65 6E 65 30 33 00 00 00 00 00 00 00 00 00 00")));
        assert_eq!(scene(4, Act::Rename("x".repeat(17))), None);

        // A gate and a compressor that take 6 and 3 dB off input 2, and the compressor of LR. Nothing from one that is off.
        let mut p = [0, 0x80].repeat(320);
        (p[25], p[33]) = (0x7a, 0x7d);
        let reduced = |p: &[u8], on: bool| match Side::default().meters(&frame(8, p), &|_| on).pop() { Some(Said::Meters(m)) => (m[0], m[4..].chunks(2).map(|c| i16::from_le_bytes([c[0], c[1]]) / 256).collect::<Vec<_>>()), _ => panic!() };
        assert_eq!((reduced(&p, true), reduced(&p, false).1[2..4].to_vec()), ((REDUCTIONS, [vec![0, 0, -6, -3], vec![0; 28]].concat()), vec![0, 0]));
    }

    /// The desk's model, the feedback assistant's filters, sends before the fader as the state has them, "Detect", the outputs' limiters and a scene that the desk tells about.
    #[test]
    fn what_the_review_of_2_january_2027_added() {
        let mut s = Side { opened: 1, ..Side::default() };
        s.decode(&hex("7F 02 06 00 00 00 05 01 02 03 A8 10")).unwrap();
        s.opened = 3;
        let Some(Said::State(Some(all))) = s.decode(&frame(4, &pretend())).unwrap().pop() else { panic!() };
        assert_eq!((find(&all, MODEL_AT), find(&all, FIRMWARE_AT)), (Some(Val::Int(2)), Some(Val::Int(1))));
        let mut s = Side { opened: 1, ..Side::default() };
        s.decode(&hex("7F 02 06 00 00 00 01 01 03 00 A8 10")).unwrap();
        assert_eq!(s.who, [0, 2]);
        assert!(fixed(MODEL_AT) && fixed(FIRMWARE_AT) && send(MODEL_AT, Val::Int(1)).is_empty() && state(&pretend()).is_some_and(|all| find(&all, MODEL_AT).is_none()));

        // Filter 2 of output 1 takes 6 dB off and is "Live". Filter 1 isn't used. With the graphic EQ the same bytes are bands.
        let mut p = pretend();
        let stack = STACK + 248 * 8;
        p[stack + 8..stack + 12].copy_from_slice(&[0, 0x7a, 0xa4, 0x5e]);
        p[stack + 15] = 1;
        let all = state(&p).unwrap();
        assert!(matches!(find(&all, "/bus/01/fba/02/g"), Some(Val::Float(f)) if (f - 0.8).abs() < 0.001) && matches!(find(&all, "/bus/01/fba/02/f"), Some(Val::Float(_))));
        assert_eq!((find(&all, "/bus/01/fba/02/live"), find(&all, "/bus/01/fba/01/live"), find(&all, "/bus/01/fba/01/g"), find(&all, "/main/st/fba/16/g")), (Some(Val::Int(1)), Some(Val::Int(0)), None, None));
        p[stack + 244] = 1;
        assert_eq!(find(&state(&p).unwrap(), "/bus/01/fba/02/g"), None);
        assert!(fixed("/bus/01/fba/02/g") && !unproven("/bus/01/fba/02/g") && send("/bus/01/fba/02/g", Val::Float(0.5)).is_empty() && !has("/bus/01/fba/17/g") && !has("/ch/01/fba/01/g"));

        // Every input's send to output 1 is before the fader, none to output 2, and one to output 3
        let mut p = pretend();
        for input in 0..16 {
            p[SENDS + 168 * input + 6 * 8 + 4] = 1;
        }
        p[SENDS + 168 * 4 + 6 * 10 + 4] = 0xff;
        let all = state(&p).unwrap();
        assert_eq!((find(&all, "/bus/01/config/pre"), find(&all, "/bus/02/config/pre"), find(&all, "/bus/03/config/pre")), (Some(Val::Int(2)), Some(Val::Int(1)), Some(Val::Int(0))));

        assert_eq!((send("/main/st/fba/detect", Val::Int(1)), send("/bus/02/fba/detect", Val::Int(1))), (hex("F7 1F 1F 0C 38 01 00 00"), hex("F7 1F 1F 0C 31 01 00 00")));
        assert!(unproven("/bus/01/fba/detect") && !fixed("/bus/01/fba/detect") && send("/bus/01/fba/detect", Val::Int(0)).is_empty() && !has("/ch/01/fba/detect") && find(&all, "/bus/01/fba/detect") == Some(Val::Int(0)));

        // The limiter of output 3 takes 3 dB off: after the 7 compressors
        let mut p = [0, 0x80].repeat(404);
        p[2 * 16 + 13] = 0x7d;
        let Some(Said::Meters(m)) = Side::default().meters(&frame(9, &p), &|_| true).pop() else { panic!() };
        assert_eq!((m[0], m[4..].chunks(2).map(|c| i16::from_le_bytes([c[0], c[1]]) / 256).collect::<Vec<_>>()), (OUT_REDUCTIONS, [vec![0; 9], vec![-3], vec![0; 3]].concat()));

        // The desk tells that scene 4 was stored, and that it is gone again
        let scene = |there: u8| told(&[&[0x15, 2, 0x13, 0, there, 3, 0][..], &b"Chorus\0\0\0\0\0\0\0\0\0\0\0"[..]].concat());
        assert_eq!((scene(1), scene(0)), (Some(Said::Values(vec![("/-snap/04/name".into(), Val::Text("Chorus".into()))])), Some(Said::Values(vec![("/-snap/04/name".into(), Val::Text(String::new()))]))));
        assert_eq!((told(&hex("15 02 13 00 01 64 00 41 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00")), told(&hex("15 02 13 00 01 03 00 41"))), (None, None));

        // Headphones: LR on both sockets of A, then another right one, and a state that stops in the middle of them
        let mut p = pretend();
        p[PHONES_AT..PHONES_AT + 8].copy_from_slice(&[0x38, 0, 7, 0, 0x38, 0, 8, 0]);
        assert_eq!(find(&state(&p).unwrap(), "/config/phones/a"), Some(Val::Int(7)));
        p[PHONES_AT + 4] = 0x32;
        assert_eq!((find(&state(&p).unwrap(), "/config/phones/a"), find(&state(&p[..PHONES_AT + 2]).unwrap(), "/config/phones/a")), (Some(Val::Int(0)), None));
        // A compressor's attack goes down to 0.03 ms
        assert_eq!(send("/ch/01/dyn/attack", Val::Float(0.0)), hex("F7 10 10 11 00 00 60 22"));
    }

    #[test]
    fn a_strip_counts_once_midi_has_told_its_fader() {
        for (a, first) in [("/ch/11/eq/1/g", "/ch/11/mix/fader"), ("/headamp/011/gain", "/ch/11/mix/fader"), ("/auxin/02/config/name", "/auxin/02/mix/fader"), ("/main/st/limiter/on", "/main/st/mix/fader")] {
            assert_eq!(told_by(a).as_deref(), Some(first));
        }
        assert_eq!(told_by(ANALYSER), None);
        let strip = |a: &&String| ["/ch/", "/auxin/", "/bus/", "/main/", "/headamp/"].iter().any(|s| a.starts_with(s));
        assert!(ALL.keys().filter(strip).all(|a| told_by(a).is_some()) && ALL.keys().filter(|a| !strip(a)).all(|a| told_by(a).is_none()));
    }
}
