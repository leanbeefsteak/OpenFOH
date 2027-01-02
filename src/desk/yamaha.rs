//! Yamaha DM3, DM5, DM7, CL, QL and TF: lines of text over TCP ("RCP"). Yamaha describes the settings but not this way in, and no real desk has been tried.
//! Where every fact comes from, and which are guesses: docs/desks/yamaha.md. The pretend mixer is test/fake-yamaha.mjs.

use super::{Desk, Event, Order, Port, Then, Val, db_to_level, level_to_db};
use serde_json::Value;
use std::{
    cell::RefCell,
    collections::{BTreeSet, HashMap, VecDeque},
    time::{Duration, Instant},
};

#[derive(Default)]
pub struct Yamaha {
    /// The start of a line whose end hasn't arrived yet.
    rest: Vec<u8>,
    name: String,
    size: Option<Size>,
    /// Every setting this model has, by the page's address, and back from "path x y" to that address and which cell of it that is.
    spots: HashMap<String, Spot>,
    back: HashMap<String, (String, usize)>,
    /// What the desk last said about settings that are more than one cell there.
    cells: HashMap<String, String>,
    /// Stereo strips whose halves were the same, by address.
    paired: HashMap<String, bool>,
    /// When we last changed those.
    wrote: RefCell<HashMap<String, Instant>>,
    /// Link group per strip ("/ch/01"), on the DM3.
    links: HashMap<String, i32>,
    /// What the DM5 and DM7 call 1 dB of mic gain: 1 or 100. A real DM7 said 1, and Yamaha's newer document says 100. The gains themselves tell,
    /// and none can be changed before that. Those at 0 dB mean the same in both and wait here.
    per_db: Option<i32>,
    zero: BTreeSet<String>,
    /// The scenes whose names were asked for and not answered yet, in that order: an error doesn't say which scene it is about.
    asked: RefCell<VecDeque<String>>,
}

#[derive(Clone, Copy, PartialEq)]
enum Series {
    Dm3,
    /// DM5 and DM7.
    Dm,
    /// CL and QL.
    Cl,
    Tf,
}

#[derive(Clone, Copy, PartialEq)]
struct Size {
    series: Series,
    inputs: usize,
    /// Pairs, like the effect returns and the stereo masters.
    stereo_inputs: usize,
    returns: usize,
    mixes: usize,
    matrices: usize,
    stereos: usize,
    dcas: usize,
    mutes: usize,
    monitors: usize,
}

/// One setting of the page. Stereo strips have a left and a right cell on the desk, and a strip's DCAs are a switch each.
struct Spot {
    cells: Vec<String>,
    kind: Kind,
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Level,
    Switch,
    /// The desk's number at the bottom and at the top of the page's scale, in equal steps or in equal ratios.
    Lin(f32, f32),
    Log(f32, f32),
    /// Mic gain between these, in whole dB.
    Gain(f32, f32),
    /// 6, 12, 18 or 24 dB per octave.
    Slope,
    Name,
    Colour,
    Bits,
    Link,
    /// The kind of dynamics a CL or QL has in a place, as a number in `DYNA`. Only to look at.
    Dyna,
    /// One of these words, as its place in the list. Only to look at.
    Word(&'static [&'static str]),
    /// The name of a scene. Its cell is the desk's list and number, and it is asked for with `ssinfo_ex`.
    Scene,
}

/// The names of the mute groups. Only to look at.
const MUTE_NAME: &str = "/config/mutename/";
/// The name of the socket that an input plays, after the strip. Only to look at.
const PATCH: &str = "/config/patch";
const OFF: i32 = -32768;
/// What a CL or QL can have in a place for dynamics: the long word and the short one. Which of them it sends isn't known, so both are read.
const DYNA: [(&str, &str); 7] = [("GATE", "GATE"), ("DUCKING", "DUCK"), ("COMPRESSOR", "COMP"), ("EXPANDER", "EXP"), ("COMPANDER-H", "CPDH"), ("COMPANDER-S", "CPDS"), ("DE-ESSER", "DeES")];
/// The kinds of EQ, by the desks' own words. Another word shows nothing.
const DM3_EQ: &[&str] = &["BOLD", "CLASSIC", "LEGACY"];
const DM_EQ: &[&str] = &["PRECISE", "AGGRESSIVE", "SMOOTH", "LEGACY"];
const LONGEST_LINE: usize = 4096;
/// This long after our own change, only the read-back decides whether two halves are still the same: they can be reported one at a time.
const OURS: Duration = Duration::from_secs(1);
/// Meter sets on the page are numbered in this order, from 1. The last word is the point where the desk measures.
const BANKS: [&str; 7] = ["InCh/PreFader", "StInCh/PreFader", "FxRtnCh/PreFader", "Mix/PostOn", "Mtrx/PostOn", "St/PostOn", "Mono/PostOn"];

const fn cl(inputs: usize, mixes: usize) -> Size {
    Size { series: Series::Cl, inputs, stereo_inputs: 8, returns: 0, mixes, matrices: 8, stereos: 1, dcas: 16, mutes: 8, monitors: 1 }
}
const fn tf(inputs: usize) -> Size {
    Size { series: Series::Tf, inputs, stereo_inputs: 2, returns: 2, mixes: 20, matrices: 4, stereos: 1, dcas: 8, mutes: 6, monitors: 0 }
}
/// By the names that ui/yamaha.js uses too.
const CL_QL_TF: [(&str, Size); 9] = [
    ("CL1", cl(48, 24)),
    ("CL3", cl(64, 24)),
    ("CL5", cl(72, 24)),
    ("QL1", cl(32, 16)),
    ("QL5", cl(64, 16)),
    ("TF1", tf(32)),
    ("TF3", tf(40)),
    ("TF5", tf(40)),
    ("TF-RACK", tf(32)),
];

/// The model for the page and its size. How a CL, QL or TF writes its name isn't known, so capitals, spaces, dashes and a YAMAHA in front don't matter.
/// Everything else has to fit: a wrong size would show strips that aren't there.
fn known(said: &str) -> Option<(String, Size)> {
    let plain: String = said.to_uppercase().chars().filter(char::is_ascii_alphanumeric).collect();
    let plain = plain.strip_prefix("YAMAHA").unwrap_or(&plain);
    let other = CL_QL_TF.iter().find(|(name, _)| name.replace('-', "") == plain);
    other.map(|(name, size)| (name.to_string(), *size)).or_else(|| Some((said.into(), size_of(said)?)))
}

/// The DMs. "DM7 Compact" or "DM7C".
fn size_of(model: &str) -> Option<Size> {
    let model = model.to_uppercase();
    let rest = model.split_once("DM")?.1;
    let compact = rest.contains('C');
    let big = |inputs, mixes, dcas, monitors| Size { series: Series::Dm, inputs, stereo_inputs: 0, returns: 0, mixes, matrices: 12, stereos: 2, dcas, mutes: 12, monitors };
    match rest.chars().next()? {
        '3' => Some(Size { series: Series::Dm3, inputs: 16, stereo_inputs: 1, returns: 2, mixes: 6, matrices: 2, stereos: 1, dcas: 0, mutes: 6, monitors: 1 }),
        '5' => Some(big(if compact { 48 } else { 60 }, 24, 12, 1)),
        '7' => Some(big(if compact { 72 } else { 120 }, 48, 24, 2)),
        _ => None,
    }
}

fn spots(z: Size) -> HashMap<String, Spot> {
    let mut all = HashMap::new();
    // `x` is the first cell and `halves` how many cells belong together.
    let mut put = |address: String, path: String, x: usize, y: usize, halves: usize, kind| {
        let path = if path.contains(':') { path } else { format!("MIXER:Current/{path}") };
        all.insert(address, Spot { cells: (0..halves).map(|h| format!("{path} {} {y}", x + h)).collect(), kind });
    };
    let (dm3, cl, tf) = (z.series == Series::Dm3, z.series == Series::Cl, z.series == Series::Tf);
    // On the CL and QL the mono master comes after the two halves of the stereo one.
    let (mono, mono_at) = if cl { ("St", 2) } else { ("Mono", 0) };
    let strips = [
        ("ch", "InCh", 0, z.inputs, 1),
        ("auxin", "StInCh", 0, z.stereo_inputs, 2),
        ("fxrtn", "FxRtnCh", 0, z.returns, 2),
        ("bus", "Mix", 0, z.mixes, 1),
        ("mtx", "Mtrx", 0, z.matrices, 1),
        ("main", "St", 0, z.stereos, 2),
        ("mono", mono, mono_at, usize::from(cl || tf), 1),
        ("dca", "DCA", 0, z.dcas, 1),
    ];
    let (mut solo, all_solos) = (0, strips.iter().map(|s| s.3).sum::<usize>());
    for (page, desk, first, count, halves) in strips {
        let input = matches!(page, "ch" | "auxin" | "fxrtn");
        let matrix_feed = !matches!(page, "mtx" | "dca") && !(tf && input);
        let processed = z.series == Series::Dm && matches!(page, "ch" | "bus" | "mtx");
        for i in 0..count {
            let (at, x, mix) = (format!("/{page}/{:02}", i + 1), first + i * halves, if page == "dca" { "" } else { "mix/" });
            if !tf {
                solo += 1;
                put(format!("/-stat/solosw/{solo:02}"), format!("Cue/{desk}/On"), x, 0, halves, Kind::Switch);
                if z.series == Series::Dm && z.monitors == 2 {
                    put(format!("/-stat/solosw/{}", all_solos + solo), format!("Cue/{desk}/On"), x, 1, halves, Kind::Switch); // cue B, counted on after all of cue A
                }
            }
            put(format!("{at}/{mix}fader"), format!("{desk}/Fader/Level"), x, 0, halves, Kind::Level);
            put(format!("{at}/{mix}on"), format!("{desk}/Fader/On"), x, 0, halves, Kind::Switch);
            put(format!("{at}/config/name"), format!("{desk}/Label/Name"), x, 0, halves, Kind::Name);
            put(format!("{at}/config/color"), format!("{desk}/Label/Color"), x, 0, halves, Kind::Colour);
            let mut sends = |to: &str, path: &str, n: usize, pan: bool| {
                for y in 0..n {
                    put(format!("{at}/{to}/{:02}/level", y + 1), format!("{desk}/{path}/Level"), x, y, halves, Kind::Level);
                    put(format!("{at}/{to}/{:02}/on", y + 1), format!("{desk}/{path}/On"), x, y, halves, Kind::Switch);
                    // The TF has none on its sends to Mono and the matrices. On the CL and QL the address has two sources, the desk's own list and firmware 5.91, but which of 0 and 1 is pre has one, the CL5's firmware: unproven.
                    if dm3 || z.series == Series::Dm || tf && matches!(path, "ToMix" | "ToFx") || cl && matches!(path, "ToMix" | "ToMtrx") {
                        put(format!("{at}/{to}/{:02}/pre", y + 1), format!("{desk}/{path}/PrePost"), x, y, halves, Kind::Switch);
                    }
                    if pan && halves == 1 {
                        put(format!("{at}/{to}/{:02}/pan", y + 1), format!("{desk}/{path}/Pan"), x, y, 1, Kind::Lin(-63.0, 63.0));
                    }
                }
            };
            if input {
                sends("mix", "ToMix", z.mixes, true);
            }
            if matrix_feed {
                sends("mtx", "ToMtrx", z.matrices, !tf);
            }
            if (dm3 || tf) && matches!(page, "ch" | "auxin") {
                sends("fx", "ToFx", 2, false); // not from the effect returns, because that can feed back
            }
            if tf && input {
                sends("mono", "ToMono", 1, false);
            }
            if input || page == "bus" && !tf {
                for y in 0..if cl || tf { 0 } else { z.stereos } {
                    put(format!("{at}/mix/st{}", y + 1), format!("{desk}/ToSt/On"), x, y, halves, Kind::Switch);
                }
                if halves == 1 {
                    put(format!("{at}/mix/pan"), format!("{desk}/ToSt/Pan"), x, 0, 1, Kind::Lin(-63.0, 63.0));
                }
            }
            if (dm3 && input) || processed || (cl && matches!(page, "ch" | "auxin" | "bus")) {
                let side = if input { "Input" } else { "Output" };
                put(format!("{at}/link"), format!("{side}ChLink/{desk}/Assign"), x, 0, 1, Kind::Link); // the DM5 and DM7 before firmware 2.0, and the CL and QL, may not answer for their inputs
            }
            // Beside the pan that a mix has on its way to the stereo bus. The mono master of a CL or QL has none.
            if matches!(page, "bus" | "main") || page == "mtx" && !tf || page == "auxin" && cl {
                put(format!("{at}/mix/balance"), format!("{desk}/Out/Balance"), x, 0, halves, Kind::Lin(-63.0, 63.0));
            }
            if processed {
                for (what, path, kind) in [
                    ("preamp/hpon", "HPF/On", Kind::Switch),
                    ("preamp/hpf", "HPF/Freq", Kind::Log(200.0, 20_000.0)),
                    ("preamp/hpslope", "HPF/Slope", Kind::Slope),
                    ("preamp/lpon", "LPF/On", Kind::Switch),
                    ("preamp/lpf", "LPF/Freq", Kind::Log(200.0, 200_000.0)),
                    ("preamp/lpslope", "LPF/Slope", Kind::Slope),
                    ("eq/1/type", "PEQ/LowShelving/On", Kind::Switch),
                    (if page == "ch" { "eq/4/type" } else { "eq/8/type" }, "PEQ/HighShelving/On", Kind::Switch),
                ] {
                    put(format!("{at}/{what}"), format!("{desk}/{path}"), x, 0, 1, kind);
                }
            }
            // On the DM3's inputs these are only read in its firmware and editor, so they are unproven: see `unproven` below.
            if dm3 && page == "ch" {
                put(format!("{at}/preamp/hpon"), format!("{desk}/HPF/On"), x, 0, 1, Kind::Switch);
                put(format!("{at}/preamp/hpf"), format!("{desk}/HPF/Freq"), x, 0, 1, Kind::Log(200.0, 6000.0));
                put(format!("{at}/preamp/lpon"), format!("{desk}/LPF/On"), x, 0, 1, Kind::Switch); // only the switch: nobody gives its frequency
                put(format!("{at}/eq/1/type"), format!("{desk}/PEQ/LowShelving/On"), x, 0, 1, Kind::Switch);
                put(format!("{at}/eq/4/type"), format!("{desk}/PEQ/HighShelving/On"), x, 0, 1, Kind::Switch);
            }
            // A DM3's own list has these two switches for its mixes and matrices, and no frequency for them.
            if dm3 && matches!(page, "bus" | "mtx") {
                put(format!("{at}/preamp/hpon"), format!("{desk}/HPF/On"), x, 0, 1, Kind::Switch);
                put(format!("{at}/preamp/lpon"), format!("{desk}/LPF/On"), x, 0, 1, Kind::Switch);
            }
            // The inputs of a CL or QL have two places for dynamics, and a threshold of −72 dB in the first. Everything else has one, from −54 dB. In tenths of a dB.
            if cl && page != "dca" {
                let two = matches!(page, "ch" | "auxin");
                for n in 1..=if two { 2 } else { 1 } {
                    let low = if two && n == 1 { -720.0 } else { -540.0 };
                    put(format!("{at}/dyn{n}/thr"), format!("{desk}/Dyna{n}/Threshold"), x, 0, halves, Kind::Lin(low, 0.0));
                    put(format!("{at}/dyn{n}/type"), format!("{desk}/Dyna{n}/Type"), x, 0, 1, Kind::Dyna);
                }
            }
            let bands = if processed { if page == "ch" { 4 } else { 8 } } else if dm3 && matches!(page, "ch" | "bus" | "mtx") { 4 } else { 0 };
            if bands > 0 {
                put(format!("{at}/eq/on"), format!("{desk}/PEQ/On"), x, 0, 1, Kind::Switch);
                put(format!("{at}/eq/model"), format!("{desk}/PEQ/Type"), x, 0, 1, Kind::Word(if dm3 { DM3_EQ } else { DM_EQ }));
            }
            for y in 0..bands {
                for (what, path, kind) in [
                    ("f", "Freq", Kind::Log(200.0, 200_000.0)),
                    ("g", "Gain", Kind::Lin(-1800.0, 1800.0)),
                    ("q", "Q", Kind::Log(100.0, 16_000.0)),
                    ("bypass", "Bypass", Kind::Switch),
                ] {
                    // A DM3's mixes and matrices have no bypass in the desk's own list. Its inputs have one in the firmware: unproven, as their whole EQ.
                    if processed || what != "bypass" || page == "ch" {
                        put(format!("{at}/eq/{}/{what}", y + 1), format!("{desk}/PEQ/Band/{path}"), x, y, 1, kind);
                    }
                }
            }
            if cl && matches!(page, "ch" | "auxin") {
                put(format!("{at}/preamp/gain"), format!("{desk}/Port/HA/Gain"), x, 0, halves, Kind::Lin(-600.0, 6600.0));
                put(format!("{at}{PATCH}"), format!("{desk}/Patch"), x, 0, 1, Kind::Name);
            }
        }
        if page == "ch" {
            for i in (0..count).filter(|_| z.series == Series::Dm) {
                let (at, (min, max)) = (format!("/ch/{:02}/preamp", i + 1), if z.monitors == 2 { (-6.0, 66.0) } else { (0.0, 64.0) });
                put(format!("{at}/gain"), "InCh/Port/HA/Gain".into(), i, 0, 1, Kind::Gain(min, max));
                put(format!("{at}/invert"), "InCh/Phase".into(), i, 0, 1, Kind::Switch);
                put(format!("{at}/trim"), "InCh/DigitalGain".into(), i, 0, 1, Kind::Lin(-9600.0, 2400.0));
                // Which of its two input patches a channel plays. That 0 is A is a guess: unproven.
                put(format!("{at}/ab"), "InCh/PatchSelect".into(), i, 0, 1, Kind::Switch);
            }
            // The DM3 counts these by input socket.
            for i in (0..count).filter(|_| dm3) {
                let at = format!("/headamp/{:02}", i + 1);
                put(format!("{at}/gain"), "IO:Current/InCh/HAGain".into(), i, 0, 1, Kind::Lin(0.0, 64.0));
                put(format!("{at}/phantom"), "IO:Current/InCh/48VOn".into(), i, 0, 1, Kind::Switch);
            }
        }
    }
    for i in 0..z.mutes {
        let group = if cl || tf { "MuteMaster" } else { "MuteGrpCtrl" };
        put(format!("/config/mute/{}", i + 1), format!("{group}/On"), i, 0, 1, Kind::Switch);
        put(format!("{MUTE_NAME}{}", i + 1), format!("{group}/Label/Name"), i, 0, 1, Kind::Name);
    }
    for i in 0..z.monitors {
        let at = format!("/config/monitor/{}", i + 1);
        put(format!("{at}/on"), "Monitor/On".into(), i, 0, 1, Kind::Switch);
        put(format!("{at}/level"), "Monitor/Fader/Level".into(), i, 0, 1, Kind::Level);
        put(format!("{at}/interrupt"), "Monitor/CueInterruption".into(), i, 0, 1, Kind::Switch);
        if !dm3 {
            let (on, level) = if cl { ("Cue/Output", "Cue/OutputLevel") } else { ("Cue/Out/On", "Cue/Out/Level") };
            put(format!("{at}/dimmer"), "Monitor/DimmerOn".into(), i, 0, 1, Kind::Switch);
            put(format!("/config/cue/{}/on", i + 1), on.into(), i, 0, 1, Kind::Switch);
            put(format!("/config/cue/{}/level", i + 1), level.into(), i, 0, 1, Kind::Level);
            if cl {
                put(format!("/config/cue/{}/release", i + 1), "Cue/FaderCueRelease".into(), i, 0, 1, Kind::Switch);
            }
        }
        if z.series == Series::Dm {
            put(format!("{at}/phones"), "Monitor/PhonesLevelLink".into(), i, 0, 1, Kind::Switch);
        }
    }
    if dm3 {
        put("/config/monitor/1/mono".into(), "Monitor/St/MonoMonitor".into(), 0, 0, 1, Kind::Switch);
        for (what, from, n, halves) in [("mix", "Mix", 6, 1), ("mtx", "Mtrx", 2, 1), ("main", "St", 1, 2), ("rec", "Rec", 1, 1), ("usb", "USB", 1, 1)] {
            for i in 0..n {
                put(format!("/config/monitor/1/{what}{}", i + 1), format!("Monitor/St/SourceCh/{from}"), i, 0, halves, Kind::Switch);
            }
        }
    }
    for (page, desk, first, count, halves) in strips {
        let assigned = match z.series {
            Series::Dm => matches!(page, "ch" | "bus" | "mtx" | "main"),
            Series::Cl => page != "dca",
            Series::Dm3 | Series::Tf => false,
        };
        for i in (0..count).filter(|_| assigned) {
            let x = first + i * halves;
            let cells = (x..x + halves).flat_map(|x| (0..z.dcas).map(move |dca| format!("MIXER:Current/{desk}/DCA/Assign {x} {dca}"))).collect();
            all.insert(format!("/{page}/{:02}/grp/dca", i + 1), Spot { cells, kind: Kind::Bits });
        }
    }
    // The page has one list of names that starts at 1, so it gets those of list A. Scene 0 and list B are loaded by number.
    for n in (1..=99).filter(|_| dm3) {
        all.insert(format!("/-snap/{n:02}/name"), Spot { cells: vec![format!("scene_a {n}")], kind: Kind::Scene });
    }
    all
}

/// The page has the X32's colours: off, red, green, yellow, blue, magenta, cyan, white. The nearest one is shown.
fn colour(word: &str) -> i32 {
    match word.to_lowercase().as_str() {
        "red" => 1,
        "green" | "lightgreen" => 2,
        "yellow" | "orange" => 3,
        "blue" => 4,
        "purple" | "magenta" | "pink" => 5,
        "cyan" | "skyblue" => 6,
        "white" => 7,
        _ => 0,
    }
}
fn colour_word(n: i32, series: Series) -> Option<&'static str> {
    Some(match n.rem_euclid(8) {
        1 => "Red",
        2 => "Green",
        3 => "Yellow",
        4 => "Blue",
        5 => "Purple",
        6 => if matches!(series, Series::Dm3 | Series::Cl) { "Cyan" } else { "SkyBlue" },
        7 if series != Series::Dm => return None,
        7 => "White",
        _ => "Off",
    })
}

/// "/ch/01/mix/03/on" -> ("/ch/01", "/mix/03/on")
fn split(addr: &str) -> Option<(&str, &str)> {
    Some(addr.split_at(addr.match_indices('/').nth(2)?.0))
}

fn neighbours(a: &str, b: &str) -> bool {
    matches!((a.parse::<u16>(), b.parse::<u16>()), (Ok(a), Ok(b)) if a > 0 && b > 0 && a != b && (a - 1) / 2 == (b - 1) / 2)
}
/// "/mix/03/level" and "/mix/04/level"
fn next_send(a: &str, b: &str) -> bool {
    let part = |s: &str, i: usize| s.split('/').nth(i).unwrap_or("").to_string();
    matches!(part(a, 1).as_str(), "mix" | "mtx") && part(a, 1) == part(b, 1) && part(a, 3) == part(b, 3) && neighbours(&part(a, 2), &part(b, 2))
}

/// What a line says after "path x y": a number that may be followed by the same in words, or a text in quotes.
fn value(rest: &str) -> Option<&str> {
    let rest = rest.trim();
    match rest.strip_prefix('"') {
        Some(text) => Some(&text[..text.find("\" \"").or_else(|| text.rfind('"'))?]),
        None => rest.split(' ').next().filter(|n| !n.is_empty()),
    }
}

fn to_page(kind: Kind, said: &str) -> Option<Val> {
    let number = || said.parse::<i32>().ok();
    let scaled = |v: f32| Some(Val::Float(v.clamp(0.0, 1.0)));
    match kind {
        Kind::Level => scaled(db_to_level(number()? as f32 / 100.0)),
        Kind::Switch => Some(Val::Int(i32::from(number()? != 0))),
        Kind::Lin(a, b) => scaled((number()? as f32 - a) / (b - a)),
        Kind::Log(a, b) => scaled((number()?.max(1) as f32 / a).ln() / (b / a).ln()),
        Kind::Slope => Some(Val::Int((number()? / 6 - 1).clamp(0, 3))),
        Kind::Name => Some(Val::Text(said.into())),
        Kind::Colour => Some(Val::Int(colour(said))),
        Kind::Link => Some(Val::Int(number()?)),
        Kind::Dyna => Some(Val::Int(DYNA.iter().position(|(long, short)| said.eq_ignore_ascii_case(long) || said.eq_ignore_ascii_case(short))? as i32)),
        Kind::Word(words) => Some(Val::Int(words.iter().position(|w| said.eq_ignore_ascii_case(w))? as i32)),
        Kind::Bits | Kind::Gain(..) | Kind::Scene => None,
    }
}

impl Yamaha {
    /// Sets up the tables for the model that answered, and gives its name for the page.
    fn is_a(&mut self, said: &str) -> Option<String> {
        let (model, size) = known(said).unzip();
        if size != self.size {
            self.size = size;
            self.spots = size.map(spots).unwrap_or_default();
            self.back = self.spots.iter().flat_map(|(a, s)| s.cells.iter().enumerate().map(|(i, c)| (c.clone(), (a.clone(), i)))).collect();
            self.cells.clear();
            self.paired.clear();
            self.links.clear();
            self.per_db = None;
            self.zero.clear();
        }
        model
    }
    /// How many cells one half of a stereo strip has for this setting.
    fn half(&self, spot: &Spot) -> usize {
        if spot.kind == Kind::Bits { self.size.map_or(0, |z| z.dcas) } else { 1 }
    }

    fn line(&mut self, line: &str) -> Option<Event> {
        let (status, rest) = line.split_once(' ')?;
        let (verb, rest) = rest.split_once(' ')?;
        let told = status == "NOTIFY";
        match (status, verb) {
            ("OK" | "OKm", "devinfo") => {
                let (what, rest) = rest.split_once(' ')?;
                let text = value(rest)?;
                match what {
                    "devicename" => self.name = text.into(),
                    "productname" => {
                        let Some(model) = self.is_a(text) else { return Some(Event::Stranger(text.chars().take(40).collect())) };
                        let name = if self.name.is_empty() { model.clone() } else { self.name.clone() };
                        return Some(Event::Who { name, model });
                    }
                    _ => {}
                }
                None
            }
            // Answers to our own "set" are left out: every change is read back anyway, and by then the page may have moved on.
            ("OK" | "OKm", "get") | ("NOTIFY", "set") => self.setting(rest, told),
            ("NOTIFY", "mtr") => meters(rest, self.size?.series),
            // scene_a 20 "A20" "GAME" "" user: the list, the number, that number as the desk shows it, the name, a comment and the kind.
            // The name ends at the first `" "` after it starts, so it may have a quote in it.
            ("OK" | "OKm", "ssinfo_ex") => {
                let (key, fields) = rest.split_once(" \"")?;
                let (addr, _) = self.back.get(key.trim())?;
                let mut asked = self.asked.borrow_mut();
                if let Some(i) = asked.iter().position(|k| k == key.trim()) {
                    asked.drain(..=i); // answers come in the order of the questions, so those before it got none
                }
                let name = fields.split_once("\" \"")?.1;
                Some(Event::Value(addr.clone(), Val::Text(name[..name.find("\" \"").or_else(|| name.rfind('"'))?].into())))
            }
            // What a scene that was never stored answers isn't known. An error doesn't name the scene, so it is taken for the oldest question, and for an empty name: asking again wouldn't help.
            // shortcut: a desk that errors and also answers later than we ask again can blank the wrong name until the next reload; count questions and answers if a real DM3 does that.
            ("ERROR", "ssinfo_ex") => {
                let key = self.asked.borrow_mut().pop_front()?;
                Some(Event::Value(self.back.get(&key)?.0.clone(), Val::Text(String::new())))
            }
            ("OK" | "OKm" | "ERROR", v) if v.starts_with("ssrecall") => Some(Event::Done("load", status != "ERROR")),
            // A scene was recalled. "modified" only says that something was changed since, and mustn't stop the hand that did it.
            ("NOTIFY", v) if (v.starts_with("sscurrent") || v.starts_with("ssrecall")) && rest.split(['"', ' ']).rfind(|w| !w.is_empty()) != Some("modified") => Some(Event::Reload { hold: true }),
            _ => None,
        }
    }

    fn setting(&mut self, rest: &str, told: bool) -> Option<Event> {
        let end = rest.match_indices(' ').nth(2)?.0;
        let (key, said) = (&rest[..end], value(&rest[end..])?);
        let (addr, i) = self.back.get(key)?;
        let spot = &self.spots[addr];
        let half = self.half(spot);
        if spot.cells.len() > 1 {
            self.cells.insert(key.into(), said.into());
            let ours = self.wrote.borrow().get(addr).is_some_and(|t| t.elapsed() < OURS);
            if spot.cells.len() > half && if told { !ours } else { *i == 0 } {
                let (left, right) = spot.cells.split_at(half);
                self.paired.insert(addr.clone(), left.iter().zip(right).all(|(l, r)| self.cells.get(l) == self.cells.get(r)));
            }
        }
        // `read` asks for the first cell last, so when that comes all of them are known.
        let val = if spot.kind == Kind::Bits {
            if !told && *i > 0 || *i >= half {
                return None;
            }
            let bits = spot.cells.iter().take(half).enumerate().map(|(i, c)| Some(i32::from(self.cells.get(c)? != "0") << i));
            Val::Int(bits.sum::<Option<i32>>()?)
        } else if *i > 0 {
            return None;
        } else if let Kind::Gain(min, max) = spot.kind {
            // 1 dB is 100 in one unit, and no preamp reaches 100 dB in the other. Taking hundredths for whole dB only makes our moves too small.
            let n = said.parse::<i32>().ok()?;
            // A number that fits neither unit says nothing about it.
            match n.unsigned_abs() {
                0 => {}
                1..=66 => self.per_db = Some(1),
                100..=6600 => self.per_db = Some(100),
                _ => return None,
            }
            if n != 0 {
                self.zero.remove(addr);
            }
            let Some(unit) = self.per_db else {
                self.zero.insert(addr.clone());
                return None;
            };
            Val::Float(((n as f32 / unit as f32 - min) / (max - min)).clamp(0.0, 1.0))
        } else {
            to_page(spot.kind, said)?
        };
        if let (Kind::Link, Val::Int(group), Some((strip, _))) = (spot.kind, &val, split(addr)) {
            self.links.insert(strip.into(), *group);
        }
        Some(Event::Value(addr.clone(), val))
    }

    fn to_desk(&self, kind: Kind, v: &Val) -> Option<String> {
        Some(match (kind, v) {
            (Kind::Level, Val::Float(f)) if *f <= 0.0 => OFF.to_string(),
            (Kind::Level, Val::Float(f)) => ((level_to_db(*f) * 100.0).round() as i32).to_string(), // {:.0} would write −0
            (Kind::Lin(a, b), Val::Float(f)) => ((a + (b - a) * f).round() as i32).to_string(),
            (Kind::Gain(a, b), Val::Float(f)) => ((a + (b - a) * f).round() as i32 * self.per_db?).to_string(),
            (Kind::Log(a, b), Val::Float(f)) => format!("{:.0}", a * (b / a).powf(*f)),
            (Kind::Switch, Val::Int(n)) => i32::from(*n != 0).to_string(),
            (Kind::Slope, Val::Int(n)) => (n.clamp(&0, &3) * 6 + 6).to_string(),
            (Kind::Name, Val::Text(s)) => format!("\"{}\"", s.replace(['"', '\\'], "'")),
            (Kind::Colour, Val::Int(n)) => format!("\"{}\"", colour_word(*n, self.size?.series)?),
            _ => return None,
        })
    }
}

/// What the DM5 and DM7 say for a level, and that in dB. In between it is a straight line. 255 is "over", which has no level of its own.
const DM_METER: [(f32, f32); 12] = [(0.0, -190.0), (4.0, -130.0), (7.0, -100.0), (11.0, -80.0), (21.0, -60.0), (36.0, -45.0), (66.0, -30.0), (231.0, 3.0), (237.0, 6.0), (243.0, 12.0), (254.0, 34.0), (255.0, 34.0)];

fn meter_db(v: u8, series: Series) -> f32 {
    if series != Series::Dm {
        return f32::from(v & 0x7f) - 126.0;
    }
    let v = f32::from(v);
    let i = DM_METER.iter().skip(1).position(|p| v <= p.0).unwrap_or(0);
    let ((a, low), (b, high)) = (DM_METER[i], DM_METER[i + 1]);
    (low + (high - low) * (v - a) / (b - a)).max(-126.0) // the page's number can't go below −128
}

/// "MIXER:Current/InCh/PreFader level 7E 40": two hexadecimal digits per strip. 0 dB is 7E, and D8 on the DM5 and DM7.
fn meters(rest: &str, series: Series) -> Option<Event> {
    let (bank, levels) = rest.split_once(" level ")?;
    let set = BANKS.iter().position(|b| bank.strip_prefix("MIXER:Current/") == Some(b))? as u8 + 1;
    let levels = levels.split_whitespace().map(|hex| u8::from_str_radix(hex, 16).ok()).collect::<Option<Vec<_>>>()?;
    let dbs = levels.iter().flat_map(|v| ((meter_db(*v, series) * 256.0).round() as i16).to_le_bytes());
    Some(Event::Meters([set, 1, 0, 0].into_iter().chain(dbs).collect()))
}

impl Desk for Yamaha {
    fn family(&self) -> &'static str {
        "yamaha"
    }
    fn unproven(&self, addr: &str) -> bool {
        self.size.is_some_and(|z| match z.series {
            Series::Cl => addr.ends_with("/pre"),
            Series::Dm => addr.ends_with("/preamp/ab"),
            Series::Dm3 => addr.starts_with("/ch/") && (addr.contains("/eq/") || addr.contains("/preamp/")),
            _ => false,
        })
    }
    fn port(&self) -> Port {
        Port::Tcp(49280)
    }
    /// The model comes last, because that answer is what counts as connected and the name must be known by then.
    fn probe(&self) -> Vec<Vec<u8>> {
        self.asked.borrow_mut().clear(); // a new connection owes no answers
        vec![b"devinfo devicename\ndevinfo productname\n".to_vec()]
    }
    fn keep_alive(&self) -> Vec<Vec<u8>> {
        let Some(Size { series, .. }) = self.size else { return vec![] };
        let has = |b: &str| match series {
            Series::Dm3 => !b.starts_with("Mono"),
            Series::Dm => !b.starts_with("Mono") && !b.starts_with("StIn") && !b.starts_with("Fx"),
            Series::Cl => b.starts_with("Mix") || b.starts_with("Mtrx"),
            Series::Tf => true,
        };
        BANKS.iter().filter(|b| has(b)).map(|b| format!("mtrstart MIXER:Current/{b} 100\n").into_bytes()).collect()
    }
    /// Only the link groups, and the gains to learn their unit. Everything else is asked for when a page wants it.
    fn read_all(&self) -> Vec<Vec<u8>> {
        self.spots.iter().filter(|(_, s)| matches!(s.kind, Kind::Link | Kind::Gain(..))).filter_map(|(a, _)| self.read(a)).collect()
    }
    fn read(&self, addr: &str) -> Option<Vec<u8>> {
        let spot = self.spots.get(addr)?;
        let ask = if spot.kind == Kind::Scene { "ssinfo_ex" } else { "get" };
        if spot.kind == Kind::Scene && !self.asked.borrow().contains(&spot.cells[0]) {
            self.asked.borrow_mut().push_back(spot.cells[0].clone());
        }
        Some(spot.cells.iter().rev().map(|c| format!("{ask} {c}\n")).collect::<String>().into_bytes())
    }
    fn write(&self, addr: &str, v: &Val) -> Vec<Vec<u8>> {
        let Some(spot) = self.spots.get(addr) else { return vec![] };
        let half = self.half(spot);
        let to: Option<Vec<String>> = match (spot.kind, v) {
            (Kind::Bits, Val::Int(bits)) => Some((0..half).map(|i| ((bits >> i) & 1).to_string()).collect()),
            _ => self.to_desk(spot.kind, v).map(|to| vec![to]),
        };
        let Some(to) = to else { return vec![] };
        // The right half follows only if both were the same. Two mono signals must not suddenly get each other's level.
        let same = self.paired.get(addr) == Some(&true);
        if spot.cells.len() > half {
            self.wrote.borrow_mut().insert(addr.into(), Instant::now());
        }
        let lines: String = spot.cells.iter().take(if same { 2 * half } else { half }).zip(to.iter().cycle()).map(|(c, to)| format!("set {c} {to}\n")).collect();
        vec![lines.into_bytes()]
    }
    fn decode(&mut self, bytes: &[u8]) -> Option<Vec<Event>> {
        self.rest.extend_from_slice(bytes);
        let mut events = vec![];
        while let Some(end) = self.rest.iter().position(|b| *b == b'\n') {
            let line: Vec<u8> = self.rest.drain(..=end).collect();
            // Not strictly: the words behind a fader at −∞ aren't proper text, and that line matters.
            events.extend(self.line(String::from_utf8_lossy(&line).trim_end()));
            if self.per_db.is_some() {
                for addr in std::mem::take(&mut self.zero) {
                    let Kind::Gain(min, max) = self.spots[&addr].kind else { continue };
                    events.push(Event::Value(addr, Val::Float(-min / (max - min))));
                }
            }
        }
        if self.rest.len() > LONGEST_LINE {
            self.rest.clear(); // not this mixer's language
        }
        Some(events)
    }
    fn writable(&self, addr: &str) -> bool {
        !addr.starts_with(MUTE_NAME) && !addr.ends_with(PATCH) && self.spots.get(addr).is_some_and(|s| !matches!(s.kind, Kind::Link | Kind::Dyna | Kind::Word(_) | Kind::Scene))
    }
    fn readable(&self, addr: &str) -> bool {
        self.spots.contains_key(addr)
    }
    fn longest_name(&self) -> usize {
        if self.size.is_some_and(|z| z.series == Series::Tf) { 64 } else { 8 }
    }
    // shortcut: about 200 questions a second, as nobody says what a desk can take. Raise it if screens fill too slowly.
    fn reads_per_tick(&self) -> usize {
        3
    }
    /// Strips in one link group move together, and so can the sends to a pair of mixes. Nobody says whether the desk then tells us about the others.
    fn also_changes(&self, changed: &str, other: &str) -> bool {
        let (Some((a, what)), Some((b, same))) = (split(changed), split(other)) else { return false };
        if a == b {
            return next_send(what, same);
        }
        // Neighbours up to 98 are read again for every family, but the DM7 has more.
        let far = a.starts_with("/ch/") && (a.len() > 6 || b.len() > 6) && neighbours(&a[4..], b.get(4..).unwrap_or(""));
        let input = |s: &str| ["/ch/", "/auxin/", "/fxrtn/"].iter().any(|t| s.starts_with(t)); // inputs and mixes count their groups apart
        what == same && (far || input(a) == input(b) && self.links.get(a).is_some_and(|g| *g > 0 && self.links.get(b) == Some(g)))
    }
    /// {"snap": ["load", 4.5, "A"]}. Only the DM5 and DM7 have numbers between whole ones, and the CL and QL have a single list: ["load", 5]. On the DM3 that means list A.
    fn order(&self, v: &Value) -> Option<Order> {
        let (a, series) = (v["snap"].as_array()?, self.size?.series);
        let list = match (a.first()?.as_str()?, a.get(2).map(Value::as_str)) {
            ("load", None) if series == Series::Cl => "MIXER:Lib/Scene",
            ("load", Some(Some("A"))) if series != Series::Cl => "scene_a",
            ("load", Some(Some("B"))) if series != Series::Cl => "scene_b",
            ("load", None) if series == Series::Dm3 => "scene_a", // from its list of names, which is list A
            _ => return None,
        };
        let n = a.get(1)?.as_f64()?;
        let whole = |first: f64, last: f64| Some(n).filter(|n| (first..=last).contains(n) && n.fract() == 0.0).map(|n| format!("ssrecall_ex {list} {n}\n"));
        let line = match series {
            Series::Dm3 => whole(0.0, 99.0)?,
            Series::Cl => whole(1.0, 300.0)?, // 0 is the factory settings: it would reset the whole mix
            Series::Tf => whole(1.0, 100.0)?, // the same may be true here
            Series::Dm => format!("ssrecallt_ex {list} \"{:.2}\"\n", Some(n).filter(|n| (1.0..=499.99).contains(n))?),
        };
        Some(Order { first: vec![], send: vec![line.into_bytes()], only_if: vec![], then: Then::Reload { hold: true } })
    }
    fn is_link(&self, addr: &str) -> bool {
        self.spots.get(addr).is_some_and(|s| s.kind == Kind::Link)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn desk(model: &str) -> Yamaha {
        let mut d = Yamaha::default();
        d.decode(format!("OK devinfo devicename \"Hall\"\nOK devinfo productname \"{model}\"\n").as_bytes());
        d
    }
    fn said(d: &mut Yamaha, line: &str) -> Vec<Event> {
        d.decode(format!("{line}\n").as_bytes()).unwrap()
    }
    fn sent(d: &Yamaha, addr: &str, v: Val) -> String {
        String::from_utf8(d.write(addr, &v).concat()).unwrap()
    }
    fn value_of(addr: &str, v: Val) -> Vec<Event> {
        vec![Event::Value(addr.into(), v)]
    }

    #[test]
    fn only_a_known_yamaha_counts_as_connected() {
        let mut d = Yamaha::default();
        assert_eq!(said(&mut d, "OK devinfo productname \"DM3\""), [Event::Who { name: "DM3".into(), model: "DM3".into() }]);
        said(&mut d, "OK devinfo devicename \"Main hall\"");
        assert_eq!(said(&mut d, "OK devinfo productname \"DM7 Compact\""), [Event::Who { name: "Main hall".into(), model: "DM7 Compact".into() }]);
        assert!(d.writable("/ch/72/mix/on") && !d.writable("/ch/73/mix/on"));
        for other in ["TF", "CL50", "CL2", "QL3", "TF1 Editor", "LS9", "RIVAGE PM", "DM", "DM2000", ""] {
            assert_eq!(said(&mut d, &format!("OK devinfo productname \"{other}\"")), [Event::Stranger(other.into())]);
            assert!(!d.writable("/ch/01/mix/on"), "{other}");
        }
        for (model, inputs) in [("DM3 STANDARD", 16), ("DM5", 60), ("DM5C", 48), ("DM7", 120), ("YAMAHA DM7C", 72)] {
            assert_eq!(size_of(model).map(|z| z.inputs), Some(inputs), "{model}");
        }
        for (says, model, inputs, mixes) in [("CL1", "CL1", 48, 24), ("Yamaha CL3", "CL3", 64, 24), ("cl-5", "CL5", 72, 24), ("QL1", "QL1", 32, 16), ("YAMAHA QL 5", "QL5", 64, 16), ("TF1", "TF1", 32, 20), ("Tf3", "TF3", 40, 20), ("TF5", "TF5", 40, 20),
            ("TF-RACK", "TF-RACK", 32, 20), ("TFRACK", "TF-RACK", 32, 20), ("Yamaha TF Rack", "TF-RACK", 32, 20)] {
            let mut d = Yamaha::default();
            assert_eq!(said(&mut d, &format!("OK devinfo productname \"{says}\"")), [Event::Who { name: model.into(), model: model.into() }], "{says}");
            assert!(d.readable(&format!("/ch/{inputs}/mix/{mixes}/on")) && !d.readable(&format!("/ch/{}/mix/on", inputs + 1)) && !d.readable(&format!("/ch/01/mix/{}/on", mixes + 1)), "{says}");
        }
    }

    #[test]
    fn only_the_dm7_has_a_second_cue() {
        // 72 inputs, 48 mixes, 12 matrices, 2 stereos and 24 DCAs.
        let d = desk("DM7 Compact");
        for (n, line) in [(1, "Cue/InCh/On 0 0 1"), (158, "Cue/DCA/On 23 0 1"), (159, "Cue/InCh/On 0 1 1"), (158 + 73, "Cue/Mix/On 0 1 1"), (316, "Cue/DCA/On 23 1 1")] {
            assert_eq!(sent(&d, &format!("/-stat/solosw/{n:02}"), Val::Int(1)), format!("set MIXER:Current/{line}\n"));
        }
        assert_eq!(sent(&d, &format!("/-stat/solosw/{}", 158 + 133), Val::Int(1)).lines().next(), Some("set MIXER:Current/Cue/St/On 0 1 1"));
        // 60 inputs, 24 mixes, 12 matrices, 2 stereos and 12 DCAs.
        assert!(!d.readable("/-stat/solosw/317") && desk("DM5").readable("/-stat/solosw/110") && !desk("DM5").readable("/-stat/solosw/111"));
    }

    #[test]
    fn the_name_of_a_mute_group_can_only_be_read() {
        for (model, last, path) in [("CL5", 8, "MuteMaster"), ("TF1", 6, "MuteMaster"), ("DM3", 6, "MuteGrpCtrl"), ("DM5", 12, "MuteGrpCtrl"), ("DM7", 12, "MuteGrpCtrl")] {
            let mut d = desk(model);
            let a = format!("/config/mutename/{last}");
            assert!(d.readable(&a) && !d.writable(&a) && !d.readable(&format!("/config/mutename/{}", last + 1)));
            assert_eq!(said(&mut d, &format!("OK get MIXER:Current/{path}/Label/Name {} 0 \"Drums\"", last - 1)), value_of(&a, Val::Text("Drums".into())));
        }
    }

    #[test]
    fn a_cl_and_a_tf_have_their_own_words() {
        for (model, a, v, line) in [
            ("CL5", "/ch/72/preamp/gain", Val::Float(0.5), "InCh/Port/HA/Gain 71 0 3000"),
            ("CL5", "/mono/01/mix/fader", Val::Float(0.75), "St/Fader/Level 2 0 0"),
            ("CL5", "/config/mute/8", Val::Int(1), "MuteMaster/On 7 0 1"),
            ("CL5", "/config/cue/1/on", Val::Int(1), "Cue/Output 0 0 1"),
            ("CL5", "/config/cue/1/level", Val::Float(0.5), "Cue/OutputLevel 0 0 -1000"),
            ("QL1", "/ch/01/config/color", Val::Int(6), "InCh/Label/Color 0 0 \"Cyan\""),
            ("QL1", "/-stat/solosw/66", Val::Int(1), "Cue/St/On 2 0 1"), // 32 channels, 8 stereo inputs, 16 mixes, 8 matrices, stereo, mono
            ("QL1", "/-stat/solosw/82", Val::Int(1), "Cue/DCA/On 15 0 1"),
            ("TF1", "/ch/01/mix/20/pre", Val::Int(1), "InCh/ToMix/PrePost 0 19 1"),
            ("TF1", "/ch/01/fx/02/pre", Val::Int(0), "InCh/ToFx/PrePost 0 1 0"),
            ("DM3", "/bus/06/mtx/02/pre", Val::Int(1), "Mix/ToMtrx/PrePost 5 1 1"),
            ("DM7", "/ch/01/mix/48/pre", Val::Int(1), "InCh/ToMix/PrePost 0 47 1"),
            ("CL5", "/bus/24/mtx/08/pre", Val::Int(1), "Mix/ToMtrx/PrePost 23 7 1"),
            ("DM3", "/bus/06/eq/4/f", Val::Float(0.0), "Mix/PEQ/Band/Freq 5 3 200"),
            ("DM3", "/ch/16/eq/4/g", Val::Float(0.0), "InCh/PEQ/Band/Gain 15 3 -1800"),
            ("DM3", "/ch/01/preamp/hpf", Val::Float(1.0), "InCh/HPF/Freq 0 0 6000"),
            ("DM3", "/ch/01/eq/on", Val::Int(0), "InCh/PEQ/On 0 0 0"),
            ("DM3", "/ch/16/eq/1/type", Val::Int(1), "InCh/PEQ/LowShelving/On 15 0 1"),
            ("DM3", "/ch/16/eq/4/type", Val::Int(0), "InCh/PEQ/HighShelving/On 15 0 0"),
            ("DM3", "/ch/16/eq/4/bypass", Val::Int(1), "InCh/PEQ/Band/Bypass 15 3 1"),
            ("DM3", "/ch/16/preamp/lpon", Val::Int(1), "InCh/LPF/On 15 0 1"),
            ("DM3", "/bus/06/preamp/hpon", Val::Int(1), "Mix/HPF/On 5 0 1"),
            ("DM3", "/bus/06/preamp/lpon", Val::Int(0), "Mix/LPF/On 5 0 0"),
            ("DM3", "/mtx/02/preamp/hpon", Val::Int(0), "Mtrx/HPF/On 1 0 0"),
            ("DM3", "/mtx/02/preamp/lpon", Val::Int(1), "Mtrx/LPF/On 1 0 1"),
            ("CL5", "/config/cue/1/release", Val::Int(1), "Cue/FaderCueRelease 0 0 1"),
            ("DM5", "/ch/60/preamp/trim", Val::Float(0.8), "InCh/DigitalGain 59 0 0"),
            ("DM7", "/ch/120/preamp/trim", Val::Float(0.0), "InCh/DigitalGain 119 0 -9600"),
            ("DM7", "/ch/120/preamp/ab", Val::Int(1), "InCh/PatchSelect 119 0 1"),
            ("CL5", "/ch/72/dyn1/thr", Val::Float(0.5), "InCh/Dyna1/Threshold 71 0 -360"),
            ("CL5", "/ch/72/dyn2/thr", Val::Float(0.5), "InCh/Dyna2/Threshold 71 0 -270"),
            ("QL1", "/bus/16/dyn1/thr", Val::Float(0.0), "Mix/Dyna1/Threshold 15 0 -540"),
            ("QL1", "/mono/01/dyn1/thr", Val::Float(1.0), "St/Dyna1/Threshold 2 0 0"),
            ("DM3", "/mtx/02/eq/1/g", Val::Float(1.0), "Mtrx/PEQ/Band/Gain 1 0 1800"),
            ("DM3", "/mtx/02/eq/on", Val::Int(0), "Mtrx/PEQ/On 1 0 0"),
            ("DM3", "/bus/06/mix/pan", Val::Float(0.0), "Mix/ToSt/Pan 5 0 -63"),
            ("DM3", "/bus/06/mix/balance", Val::Float(0.0), "Mix/Out/Balance 5 0 -63"),
            ("DM7", "/main/02/mix/balance", Val::Float(1.0), "St/Out/Balance 2 0 63"),
            ("CL5", "/auxin/08/mix/balance", Val::Float(0.5), "StInCh/Out/Balance 14 0 0"),
            ("TF1", "/bus/20/mix/balance", Val::Float(1.0), "Mix/Out/Balance 19 0 63"),
            ("TF1", "/ch/01/mono/01/level", Val::Float(1.0), "InCh/ToMono/Level 0 0 1000"),
            ("TF1", "/ch/01/fx/02/on", Val::Int(0), "InCh/ToFx/On 0 1 0"),
            ("TF1", "/mono/01/mtx/04/on", Val::Int(0), "Mono/ToMtrx/On 0 3 0"),
            ("TF1", "/ch/01/config/color", Val::Int(6), "InCh/Label/Color 0 0 \"SkyBlue\""),
        ] {
            assert_eq!(sent(&desk(model), a, v), format!("set MIXER:Current/{line}\n"));
        }
        for (model, bad) in [("CL5", "/ch/01/mix/st1"), ("CL5", "/ch/01/eq/on"), ("CL5", "/ch/01/preamp/hpon"), ("CL5", "/ch/01/preamp/invert"), ("CL5", "/config/monitor/1/phones"), ("CL5", "/bus/01/config/patch"), ("CL5", "/mono/01/mix/balance"), ("CL5", "/ch/01/mix/balance"), ("TF1", "/mtx/01/mix/balance"), ("TF1", "/auxin/01/mix/balance"), ("TF1", "/mono/01/mix/balance"), ("DM3", "/fxrtn/01/mix/balance"),
            ("DM3", "/bus/01/eq/1/bypass"), ("DM3", "/bus/01/eq/1/type"), ("DM3", "/bus/01/eq/5/f"), ("DM3", "/auxin/01/eq/on"), ("DM3", "/ch/01/preamp/hpslope"), ("DM3", "/main/01/eq/on"), ("DM3", "/bus/01/preamp/hpf"), ("DM3", "/main/01/preamp/hpon"), ("DM3", "/ch/01/preamp/lpf"), ("DM3", "/bus/01/eq/1/bypass"), ("DM3", "/main/01/eq/model"), ("CL5", "/ch/01/eq/model"), ("DM7", "/config/cue/1/release"), ("TF1", "/config/cue/1/release"), ("TF1", "/ch/01/mono/01/pre"), ("TF1", "/bus/01/mtx/01/pre"), ("TF1", "/ch/01/config/patch"), ("TF1", "/ch/01/link"), ("TF1", "/headamp/01/phantom"), ("CL5", "/main/02/mix/on"), ("CL5", "/dca/01/grp/dca"),
            ("CL5", "/ch/01/mono/01/on"), ("CL5", "/fxrtn/01/mix/on"), ("CL5", "/headamp/01/phantom"), ("TF1", "/-stat/solosw/01"), ("TF1", "/ch/01/preamp/gain"), ("TF1", "/ch/01/grp/dca"), ("TF1", "/ch/01/mtx/01/on"), ("TF1", "/bus/01/mix/pan"), ("TF1", "/bus/01/mtx/01/pan"),
            ("TF1", "/fxrtn/01/fx/01/on"), ("TF1", "/config/monitor/1/on"), ("TF1", "/bus/01/link"), ("TF1", "/ch/01/mix/st1"),
            ("CL5", "/bus/01/dyn2/thr"), ("CL5", "/dca/01/dyn1/thr"), ("TF1", "/ch/01/dyn1/thr"), ("DM7", "/ch/01/dyn1/thr"), ("DM3", "/ch/01/preamp/trim"), ("CL5", "/ch/01/preamp/ab"), ("DM7", "/bus/01/preamp/trim"), ("DM3", "/bus/01/eq/4/type"),
            ("DM3", "/-snap/00/name"), ("DM3", "/-snap/100/name"), ("DM7", "/-snap/01/name"), ("TF1", "/-snap/01/name"), ("CL5", "/-snap/01/name")] {
            assert!(!desk(model).readable(bad), "{model} {bad}");
        }
        assert_eq!(sent(&desk("CL5"), "/ch/01/config/color", Val::Int(7)) + &sent(&desk("TF1"), "/ch/01/config/color", Val::Int(7)), ""); // neither has white
        for link in ["/bus/01/link", "/ch/72/link", "/auxin/08/link"] {
            assert!(desk("CL5").is_link(link) && !desk("CL5").writable(link), "{link}");
        }
        for (patch, line) in [("/ch/72/config/patch", "InCh/Patch 71 0"), ("/auxin/02/config/patch", "StInCh/Patch 2 0")] {
            let mut d = desk("CL5");
            assert!(d.readable(patch) && !d.writable(patch), "{patch}");
            assert_eq!(said(&mut d, &format!("OK get MIXER:Current/{line} \"DANTE1\"")), value_of(patch, Val::Text("DANTE1".into())));
        }
        assert_eq!((desk("CL5").read_all().len(), desk("TF1").read_all().len()), (72 + 8 + 24, 0));
        assert_eq!((desk("CL5").longest_name(), desk("TF1").longest_name()), (8, 64));
        let mut cl = desk("CL5");
        assert_eq!(said(&mut cl, "OK get MIXER:Current/InCh/Port/HA/Gain 0 0 0"), value_of("/ch/01/preamp/gain", Val::Float(600.0 / 7200.0))); // no waiting for its unit
    }

    #[test]
    fn the_kind_of_dynamics_and_the_name_of_a_scene_can_only_be_read() {
        let mut d = desk("CL5");
        for (word, n) in [("\"GATE\"", 0), ("COMPRESSOR", 2), ("\"comp\"", 2), ("\"DeES\"", 6), ("\"COMPANDER-S\"", 5)] {
            assert_eq!(said(&mut d, &format!("OK get MIXER:Current/InCh/Dyna2/Type 71 0 {word}")), value_of("/ch/72/dyn2/type", Val::Int(n)), "{word}");
        }
        assert_eq!(said(&mut d, "OK get MIXER:Current/InCh/Dyna2/Type 71 0 \"LIMITER\""), []); // a word we don't know shows nothing
        assert!(d.readable("/ch/72/dyn2/type") && !d.writable("/ch/72/dyn2/type") && d.writable("/ch/72/dyn2/thr") && !d.unproven("/ch/72/dyn2/thr"));
        assert_eq!(sent(&d, "/ch/72/dyn2/type", Val::Int(1)), "");
        assert_eq!(d.read("/main/01/dyn1/thr").unwrap(), b"get MIXER:Current/St/Dyna1/Threshold 1 0\nget MIXER:Current/St/Dyna1/Threshold 0 0\n");

        // What kind of EQ a strip has, in the desk's own words. An input's is unproven on the DM3, as its whole EQ.
        for (model, a, line, word, n) in [("DM3", "/bus/06/eq/model", "Mix/PEQ/Type 5 0", "\"CLASSIC\"", 1), ("DM3", "/ch/16/eq/model", "InCh/PEQ/Type 15 0", "Legacy", 2), ("DM7", "/mtx/12/eq/model", "Mtrx/PEQ/Type 11 0", "\"SMOOTH\"", 2)] {
            let mut d = desk(model);
            assert_eq!(d.read(a).unwrap(), format!("get MIXER:Current/{line}\n").into_bytes());
            assert_eq!(said(&mut d, &format!("OK get MIXER:Current/{line} {word}")), value_of(a, Val::Int(n)), "{a}");
            assert_eq!(said(&mut d, &format!("OK get MIXER:Current/{line} \"VINTAGE\"")), [], "{a}"); // a word we don't know shows nothing
            assert!(d.readable(a) && !d.writable(a) && sent(&d, a, Val::Int(0)).is_empty() && d.unproven(a) == (model == "DM3" && a.starts_with("/ch/")), "{a}");
        }
        let d = desk("DM3");
        assert!(d.unproven("/ch/01/preamp/lpon") && d.unproven("/ch/01/eq/1/bypass") && !d.unproven("/bus/01/preamp/hpon") && !d.unproven("/bus/01/preamp/lpon") && !desk("CL5").unproven("/config/cue/1/release"));

        let mut d = desk("DM3");
        assert_eq!(d.read("/-snap/20/name").unwrap(), b"ssinfo_ex scene_a 20\n");
        assert_eq!(said(&mut d, "OK ssinfo_ex scene_a 20 \"A20\" \"GAME\" \"\" user"), value_of("/-snap/20/name", Val::Text("GAME".into())));
        assert_eq!(said(&mut d, "OK ssinfo_ex scene_a 99 \"A99\" \"\" \"\" user"), value_of("/-snap/99/name", Val::Text(String::new())));
        // A quote in the name or the comment doesn't cut the name short.
        for (fields, name) in [("\"12\" tom\" \"\" user", "12\" tom"), ("\"a\"b\"c\" \"x\" user", "a\"b\"c"), ("\"Band\" \"the \"big\" one\" user", "Band"), ("\"\" \"note\" user", "")] {
            assert_eq!(said(&mut d, &format!("OK ssinfo_ex scene_a 20 \"A20\" {fields}")), value_of("/-snap/20/name", Val::Text(name.into())), "{fields}");
        }
        // An error stands for the oldest question without an answer, and means no name. Nothing was asked for now, so this one means nothing.
        for bad in ["OK ssinfo_ex scene_b 20 \"B20\" \"GAME\" \"\" user", "OK ssinfo_ex scene_a 0 \"A00\" \"x\" \"\" user", "OK ssinfo_ex scene_a 20", "OK ssinfo_ex scene_a 20 \"A20\"", "ERROR ssinfo_ex WrongFormat", "OK ssinfo_ex"] {
            assert_eq!(said(&mut d, bad), [], "{bad}");
        }
        for n in [5, 6, 6, 7, 8] {
            d.read(&format!("/-snap/{n:02}/name")); // 6 is asked for again before its answer came
        }
        assert_eq!(said(&mut d, "ERROR ssinfo_ex WrongFormat"), value_of("/-snap/05/name", Val::Text(String::new())));
        assert_eq!(said(&mut d, "OK ssinfo_ex scene_a 7 \"A07\" \"Encore\" \"\" user"), value_of("/-snap/07/name", Val::Text("Encore".into()))); // 6 got no answer
        assert_eq!(said(&mut d, "ERROR ssinfo_ex WrongFormat"), value_of("/-snap/08/name", Val::Text(String::new())));
        assert_eq!(said(&mut d, "ERROR ssinfo_ex WrongFormat"), []);
        d.read("/-snap/09/name");
        d.probe(); // connected again
        assert_eq!(said(&mut d, "ERROR ssinfo_ex WrongFormat"), []);
        assert!(d.readable("/-snap/99/name") && !d.writable("/-snap/99/name"));
        assert_eq!(sent(&d, "/-snap/20/name", Val::Text("Mine".into())), "");
        assert!(d.unproven("/ch/01/eq/1/type") && desk("DM7").unproven("/ch/01/preamp/ab") && !desk("DM7").unproven("/ch/01/preamp/trim") && !desk("DM7").unproven("/ch/01/eq/1/type"));
    }

    #[test]
    fn the_right_half_of_a_dca_assignment_follows_only_if_it_was_the_same() {
        let mut d = desk("CL5");
        let hear = |d: &mut Yamaha, right: i32| {
            let line = |x: i32, dca: i32, on: i32| format!("OK get MIXER:Current/StInCh/DCA/Assign {x} {dca} {on}");
            (0..16).rev().for_each(|dca| assert_eq!(said(d, &line(3, dca, i32::from(dca == right))), []));
            (1..16).rev().for_each(|dca| assert_eq!(said(d, &line(2, dca, i32::from(dca == 4))), []));
            said(d, &line(2, 0, 0))
        };
        assert_eq!(hear(&mut d, 4), value_of("/auxin/02/grp/dca", Val::Int(16)));
        let both = sent(&d, "/auxin/02/grp/dca", Val::Int(17));
        assert!(both.lines().count() == 32 && both.contains("Assign 2 0 1\n") && both.contains("Assign 3 0 1\n") && both.contains("Assign 3 4 1\n") && both.contains("Assign 3 5 0\n"), "{both}");
        d.wrote.borrow_mut().clear();
        assert_eq!(said(&mut d, "NOTIFY set MIXER:Current/StInCh/DCA/Assign 3 9 1"), []); // someone changes only the right half
        assert_eq!(sent(&d, "/auxin/02/grp/dca", Val::Int(17)).lines().count(), 16);
        assert_eq!(hear(&mut d, 5), value_of("/auxin/02/grp/dca", Val::Int(16)));
        assert!(!sent(&d, "/auxin/02/grp/dca", Val::Int(17)).contains("Assign 3 "));
    }

    #[test]
    fn lines_can_arrive_in_pieces_or_together() {
        let mut d = desk("DM3");
        assert_eq!(d.decode(b"OK get MIXER:Current/InCh/Fader/Lev"), Some(vec![]));
        assert_eq!(d.decode(b"el 2 0 -1000 \"-10.00\"\nNOTIFY set MIXER:Current/InCh/Fader/On 15 0 0 \"OFF\"\r\nNOTIFY se"), Some(vec![
            Event::Value("/ch/03/mix/fader".into(), Val::Float(0.5)),
            Event::Value("/ch/16/mix/on".into(), Val::Int(0)),
        ]));
        // A fader pulled to −∞: what follows the number isn't proper text.
        assert_eq!(d.decode(b"t MIXER:Current/InCh/Fader/Level 0 0 -32768 \"-\x87\"\n"), Some(value_of("/ch/01/mix/fader", Val::Float(0.0))));
        for bad in ["OK get MIXER:Current/InCh/Fader/Level 16 0 0", "OK get MIXER:Current/InCh/Fader/Level 0 0", "OK get MIXER:Current/InCh/Fader/Level 0 0 loud", "OK get", "ERROR get WrongFormat", "", " ", "NOTIFY",
            "OK set MIXER:Current/InCh/Fader/Level 0 0 -1000", "OK get MIXER:Current/InCh/Label/Name 0 0 \"", "NOTIFY set MIXER:Setup/Unit/Split/On 0 0 1"] {
            assert!(said(&mut d, bad).is_empty(), "{bad}");
        }
        d.decode(&[b'x'; 5000]);
        assert_eq!(said(&mut d, "OK get MIXER:Current/InCh/Fader/On 0 0 1").len(), 1); // a flood without a line end is thrown away
    }

    #[test]
    fn names_and_colours() {
        let mut d = desk("DM7");
        for (line, name) in [("0 0 \"Lead Vox\"", "Lead Vox"), ("0 0  \"Kick\"", "Kick"), ("0 0 \"Kick\" \"Kick\"", "Kick"), ("0 0 \"12\" tom\"", "12\" tom"), ("0 0 \"\"", "")] {
            assert_eq!(said(&mut d, &format!("OK get MIXER:Current/InCh/Label/Name {line}")), value_of("/ch/01/config/name", Val::Text(name.into())), "{line}");
        }
        assert_eq!(sent(&d, "/ch/01/config/name", Val::Text("12\" \\om".into())), "set MIXER:Current/InCh/Label/Name 0 0 \"12' 'om\"\n");
        for (word, n) in [("OFF", 0), ("Red", 1), ("LightGreen", 2), ("Orange", 3), ("Pink", 5), ("SkyBlue", 6), ("White", 7)] {
            assert_eq!(said(&mut d, &format!("NOTIFY set MIXER:Current/DCA/Label/Color 23 0 \"{word}\"")), value_of("/dca/24/config/color", Val::Int(n)));
        }
        assert_eq!(sent(&d, "/ch/01/config/color", Val::Int(14)), "set MIXER:Current/InCh/Label/Color 0 0 \"SkyBlue\"\n");
        assert_eq!(sent(&desk("DM3"), "/ch/01/config/color", Val::Int(6)), "set MIXER:Current/InCh/Label/Color 0 0 \"Cyan\"\n");
        assert_eq!(sent(&desk("DM3"), "/ch/01/config/color", Val::Int(7)), ""); // it has no white
    }

    #[test]
    fn the_right_half_follows_only_if_it_was_the_same() {
        let mut d = desk("DM3");
        let level = |x, v| format!("OK get MIXER:Current/St/Fader/Level {x} 0 {v}");
        assert_eq!(d.read("/main/01/mix/fader").unwrap(), b"get MIXER:Current/St/Fader/Level 1 0\nget MIXER:Current/St/Fader/Level 0 0\n");
        assert_eq!(said(&mut d, &level(1, 0)), []);
        assert_eq!(said(&mut d, &level(0, 0)), value_of("/main/01/mix/fader", Val::Float(0.75)));
        assert_eq!(sent(&d, "/main/01/mix/fader", Val::Float(0.0)), "set MIXER:Current/St/Fader/Level 0 0 -32768\nset MIXER:Current/St/Fader/Level 1 0 -32768\n");
        said(&mut d, "NOTIFY set MIXER:Current/St/Fader/Level 0 0 -500"); // our own move told back, one half first
        assert_eq!(sent(&d, "/main/01/mix/fader", Val::Float(0.75)).lines().count(), 2);
        said(&mut d, &level(1, -2000));
        said(&mut d, &level(0, 0));
        assert_eq!(sent(&d, "/main/01/mix/fader", Val::Float(0.75)), "set MIXER:Current/St/Fader/Level 0 0 0\n");
        assert_eq!(sent(&d, "/fxrtn/02/mix/on", Val::Int(0)), "set MIXER:Current/FxRtnCh/Fader/On 2 0 0\n"); // not known yet
    }

    #[test]
    fn mic_gain_waits_until_its_unit_is_certain() {
        let gain = |ch: usize, v: i32| format!("OK get MIXER:Current/InCh/Port/HA/Gain {ch} 0 {v}");
        let db = |a: &str, db: f32| Event::Value(format!("/ch/{a}/preamp/gain"), Val::Float((db + 6.0) / 72.0));
        for (thirty, sent_ten) in [(30, "10"), (3000, "1000")] {
            let mut d = desk("DM7");
            assert_eq!(said(&mut d, &gain(0, 0)), []);
            assert_eq!(sent(&d, "/ch/01/preamp/gain", Val::Float(1.0)), "");
            assert_eq!(said(&mut d, &gain(1, thirty)), [db("02", 30.0), db("01", 0.0)]);
            assert_eq!(sent(&d, "/ch/01/preamp/gain", Val::Float(16.0 / 72.0)), format!("set MIXER:Current/InCh/Port/HA/Gain 0 0 {sent_ten}\n"));
            assert_eq!(said(&mut d, &gain(2, thirty / 30 * -6)), [db("03", -6.0)]);
            let mut d = desk("DM7");
            assert_eq!(said(&mut d, &gain(0, 0)), []);
            assert_eq!(said(&mut d, &gain(0, thirty)), [db("01", 30.0)]); // the same one turned up: its old 0 dB must not come after
        }
        assert_eq!(desk("DM5").read_all().len(), 60 + 60 + 24 + 12); // gains, and the links of every channel, mix and matrix
        assert!(!desk("DM5").readable("/config/monitor/2/on") && desk("DM7").readable("/config/monitor/2/on"));
    }

    #[test]
    fn scenes_are_loaded_by_number() {
        let line = |model: &str, snap: Value| desk(model).order(&json!({"snap": snap})).map(|o| (String::from_utf8(o.send.concat()).unwrap(), o.then));
        let hold = Then::Reload { hold: true };
        assert_eq!(line("DM3", json!(["load", 5, "A"])), Some(("ssrecall_ex scene_a 5\n".into(), Then::Reload { hold: true })));
        assert_eq!(line("DM3", json!(["load", 5])), Some(("ssrecall_ex scene_a 5\n".into(), Then::Reload { hold: true }))); // from the list of names
        assert_eq!(line("DM7", json!(["load", 4, "B"])), Some(("ssrecallt_ex scene_b \"4.00\"\n".into(), hold)));
        for (model, snap, words) in [("CL5", json!(["load", 300]), "MIXER:Lib/Scene 300"), ("QL1", json!(["load", 5]), "MIXER:Lib/Scene 5"), ("TF1", json!(["load", 100, "B"]), "scene_b 100")] {
            assert_eq!(line(model, snap), Some((format!("ssrecall_ex {words}\n"), Then::Reload { hold: true })));
        }
        for (model, bad) in [("CL5", json!(["load", 301])), ("CL5", json!(["load", 0])), ("TF1", json!(["load", 0, "A"])), ("CL5", json!(["load", 5, "A"])), ("CL5", json!(["load", 5, 1])), ("CL5", json!(["load"])), ("CL5", json!(["save", 5])), ("TF1", json!(["load", 101, "A"])), ("TF1", json!(["load", 5])),
            ("DM3", json!(["load", 100, "A"])), ("DM3", json!(["load", 1.5, "A"])), ("DM7", json!(["load", 0, "A"])), ("DM7", json!(["load", 500, "A"])),
            ("DM7", json!(["load", 4, "C"])), ("DM7", json!(["load", 4])), ("DM7", json!(["load", "4", "A"])), ("DM7", json!(["save", 4, "A"])), ("DM7", json!([]))] {
            assert_eq!(line(model, bad.clone()), None, "{model} {bad}");
        }
        let mut d = desk("DM7");
        assert_eq!(said(&mut d, "OK ssrecallt_ex scene_a \"4.00\""), [Event::Done("load", true)]);
        assert_eq!(said(&mut d, "ERROR ssrecallt_ex InvalidArgument"), [Event::Done("load", false)]);
    }

    #[test]
    fn dcas_are_a_switch_each() {
        let mut d = desk("DM5");
        assert_eq!(d.read("/ch/02/grp/dca").unwrap().iter().filter(|b| **b == b'\n').count(), 12);
        for dca in (1..12).rev() {
            assert_eq!(said(&mut d, &format!("OK get MIXER:Current/InCh/DCA/Assign 1 {dca} {}", i32::from(dca == 11))), []);
        }
        assert_eq!(said(&mut d, "OK get MIXER:Current/InCh/DCA/Assign 1 0 1"), value_of("/ch/02/grp/dca", Val::Int(0b1000_0000_0001)));
        assert_eq!(said(&mut d, "NOTIFY set MIXER:Current/InCh/DCA/Assign 1 11 0"), value_of("/ch/02/grp/dca", Val::Int(1)));
        let lines = sent(&d, "/ch/02/grp/dca", Val::Int(0b10));
        assert!(lines.starts_with("set MIXER:Current/InCh/DCA/Assign 1 0 0\nset MIXER:Current/InCh/DCA/Assign 1 1 1\n") && lines.lines().count() == 12);
    }

    #[test]
    fn a_link_group_is_read_again_and_a_new_link_reads_everything() {
        let mut d = desk("DM3");
        assert_eq!(d.read_all().len(), 19); // 16 channels, a stereo input and two effect returns
        for (x, group) in [(0, 2), (4, 2), (5, 0), (6, 0)] {
            said(&mut d, &format!("OK get MIXER:Current/InputChLink/InCh/Assign {x} 0 {group}"));
        }
        assert!(d.also_changes("/ch/01/mix/fader", "/ch/05/mix/fader"));
        assert!(!d.also_changes("/ch/01/mix/fader", "/ch/05/mix/on") && !d.also_changes("/ch/06/mix/fader", "/ch/07/mix/fader") && !d.also_changes("/ch/01/mix/fader", "/ch/01/mix/fader"));
        assert!(d.also_changes("/ch/09/mix/03/level", "/ch/09/mix/04/level") && !d.also_changes("/ch/09/mix/04/level", "/ch/09/mix/05/level") && !d.also_changes("/ch/09/mix/03/level", "/ch/09/mtx/04/level"));
        assert!(d.also_changes("/ch/101/mix/on", "/ch/102/mix/on") && d.also_changes("/ch/100/mix/on", "/ch/99/mix/on") && !d.also_changes("/ch/102/mix/on", "/ch/103/mix/on"));
        assert!(d.is_link("/ch/01/link") && !d.writable("/ch/01/link"));
        d = desk("DM7");
        for link in ["InputChLink/InCh/Assign 0", "OutputChLink/Mix/Assign 1", "OutputChLink/Mix/Assign 4"] {
            said(&mut d, &format!("OK get MIXER:Current/{link} 0 3"));
        }
        assert!(d.also_changes("/bus/02/mix/on", "/bus/05/mix/on") && !d.also_changes("/bus/02/mix/on", "/ch/01/mix/on"), "group 3 of the mixes isn't group 3 of the inputs");
    }

    #[test]
    fn a_scene_reads_everything_again_but_a_first_change_after_it_doesnt() {
        let mut d = desk("DM7");
        for recalled in ["sscurrent_ex scene_a 5 unmodified", "sscurrentt_ex scene_b \"8.00\"", "ssrecallt_ex MIXER:Lib/Scene \"8.00\"", "sscurrent_ex MIXER:Lib/Bank/Scene/A 0", "sscurrent_ex MIXER:Lib/Scene 5 unmodified"] {
            assert_eq!(said(&mut d, &format!("NOTIFY {recalled}")), [Event::Reload { hold: true }], "{recalled}");
        }
        for modified in ["modified", "\"modified\"", "modified "] {
            assert_eq!(said(&mut d, &format!("NOTIFY sscurrentt_ex scene_a \"8.00\" {modified}")), [], "{modified}");
        }
    }

    #[test]
    fn meters_are_decibels() {
        let mut d = desk("DM3");
        assert_eq!(said(&mut d, "NOTIFY mtr MIXER:Current/St/PostOn level 7E 6A 00"), [Event::Meters(vec![6, 1, 0, 0, 0, 0, 0, 236, 0, 130])]);
        assert_eq!(said(&mut d, "NOTIFY mtr MIXER:Current/St/PostOn level 7E x"), []);
        // Two people saw −126 go wrong on real DM7s: their meters began at −29 dB and were full at −17.
        for (v, db) in [(216, 0.0), (127, -17.8), (71, -29.0), (111, -21.0), (116, -20.0), (66, -30.0), (46, -40.0), (21, -60.0), (232, 3.5), (240, 9.0), (246, 18.0), (0, -126.0), (4, -126.0), (254, 34.0), (255, 34.0)] {
            assert!((meter_db(v, Series::Dm) - db).abs() < 0.01, "{v}: {}", meter_db(v, Series::Dm));
        }
        assert_eq!(said(&mut desk("DM5"), "NOTIFY mtr MIXER:Current/St/PostOn level D8 74 00"), [Event::Meters(vec![6, 1, 0, 0, 0, 0, 0, 236, 0, 130])]);
        assert_eq!((d.keep_alive().len(), desk("DM7").keep_alive().len()), (6, 4));
        assert_eq!((desk("QL5").keep_alive().concat(), desk("TF1").keep_alive().len()), (b"mtrstart MIXER:Current/Mix/PostOn 100\nmtrstart MIXER:Current/Mtrx/PostOn 100\n".to_vec(), 7));
    }

    /// Both ways for every setting of every model, and nothing ends up in two places.
    #[test]
    fn what_is_written_reads_back_the_same() {
        for model in ["DM3", "DM5", "DM7", "DM7C", "CL1", "CL5", "QL5", "TF5", "TF-RACK"] {
            let mut d = desk(model);
            d.per_db = Some(100);
            assert_eq!(d.back.len(), d.spots.values().map(|s| s.cells.len()).sum::<usize>(), "{model}");
            let all: Vec<String> = d.spots.keys().cloned().collect();
            for a in all {
                assert!(super::super::plain_address(&a), "{a}");
                let v = match d.spots[&a].kind {
                    Kind::Level | Kind::Lin(..) | Kind::Gain(..) => Val::Float(0.5),
                    Kind::Log(..) => Val::Float(1.0),
                    Kind::Name => Val::Text("Bass Gtr".into()),
                    Kind::Link | Kind::Dyna | Kind::Word(_) | Kind::Scene => continue,
                    _ => Val::Int(1),
                };
                d.paired.insert(a.clone(), true);
                let lines = sent(&d, &a, v.clone());
                let back: Vec<Event> = lines.lines().rev().flat_map(|l| d.decode(format!("{}\n", l.replacen("set", "OK get", 1)).as_bytes()).unwrap()).collect();
                assert_eq!(back, value_of(&a, v), "{lines}");
            }
        }
    }

    #[test]
    fn settings_are_written_the_way_the_desk_counts() {
        let d = desk("DM7");
        for (a, v, line) in [
            ("/ch/120/mix/fader", Val::Float(1.0), "InCh/Fader/Level 119 0 1000"),
            ("/ch/01/mix/48/pan", Val::Float(0.0), "InCh/ToMix/Pan 0 47 -63"),
            ("/bus/03/mtx/12/on", Val::Int(1), "Mix/ToMtrx/On 2 11 1"),
            ("/ch/02/mix/st2", Val::Int(0), "InCh/ToSt/On 1 1 0"),
            ("/ch/02/preamp/hpf", Val::Float(0.0), "InCh/HPF/Freq 1 0 200"),
            ("/ch/02/preamp/hpslope", Val::Int(3), "InCh/HPF/Slope 1 0 24"),
            ("/bus/01/eq/8/g", Val::Float(1.0), "Mix/PEQ/Band/Gain 0 7 1800"),
            ("/ch/01/mix/fader", Val::Float(0.749_99), "InCh/Fader/Level 0 0 0"), // not −0
            ("/config/mute/12", Val::Int(1), "MuteGrpCtrl/On 11 0 1"),
        ] {
            assert_eq!(sent(&d, a, v), format!("set MIXER:Current/{line}\n"));
        }
        assert_eq!(sent(&desk("DM3"), "/headamp/03/phantom", Val::Int(1)), "set IO:Current/InCh/48VOn 2 0 1\n");
        for bad in ["/ch/121/mix/on", "/ch/00/mix/on", "/ch/1/mix/on", "/ch/001/mix/on", "/headamp/01/phantom", "/headamp/01/gain", "/ch/01/gate/on", "/config/mute/13", "/fxrtn/01/mix/on", "/main/03/mix/on", "/-snap/load", "/ch/01/mix"] {
            assert!(!d.readable(bad), "{bad}");
        }
        assert!(!desk("DM3").writable("/fxrtn/01/fx/01/level"));
    }
}
