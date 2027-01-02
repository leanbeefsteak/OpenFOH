//! Behringer WING, WING Compact and WING Rack: OSC on UDP 2223, with real values in dB, Hz and ms. Facts and sources: docs/desks/wing.md.

use super::{Desk, Event, Order, Port, Then, Val, db_to_level, level_to_db, osc, plain_address};
use rosc::{OscMessage, OscType};
use serde_json::{Value, json};
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;
use std::time::{Duration, Instant};

#[derive(Default)]
pub struct Wing {
    /// The last text the desk sent for each of its addresses. Some settings only mean something together with another one.
    seen: HashMap<String, String>,
    /// Whose turn it is to be read again. Goes on with each answer to a probe, so a lost one skips nobody.
    turn: usize,
    /// Addresses of models that were just changed from here. Until the desk says which one it has now, nobody knows what its controls are.
    changing: RefCell<HashSet<String>>,
    /// The last tags sent to a strip, and when. The next change builds on them, also before the desk has confirmed them.
    tags: RefCell<HashMap<String, (String, Instant)>>,
}

#[derive(Clone, Debug, PartialEq)]
enum Kind {
    Level,
    /// From one end to the other, evenly or logarithmic. `min` and `max` are what this setting takes of that.
    Num { from: f32, to: f32, log: bool, whole: bool, min: f32, max: f32 },
    Switch,
    /// Mute on the desk is On on the page, the other way round.
    NotMuted,
    /// The page's numbers in order. An empty one can't be chosen here.
    List(Vec<&'static str>),
    Text(usize),
    Colour,
    Solo,
    /// The name or colour of a strip that may borrow both from its source.
    Shown(Box<Kind>),
    /// The middle EQ bands are always bells.
    Bell,
    /// Two settings in one: a group and a number in it. Holds their names.
    Patch(&'static str, &'static str, bool),
    /// Always set in ms. Holds the name of the unit's setting.
    Delay(&'static str),
    Talk,
    GateMode,
    /// The DCAs ('D') or mute groups ('M') a strip is in, as bits, with how many there are. All are tags in one text, next to tags of the user's own.
    Member(char, usize),
    /// What a recorder does, as the page counts it: stop, pause, play, record, error. It is read where the row says. Orders go to this address, in these words, and an empty one is never sent.
    Does([&'static str; 5], &'static str, [&'static str; 4]),
    /// As it is.
    Number,
}
use Kind::*;

const fn lin(from: f32, to: f32) -> Kind {
    // Some scales run downwards.
    let (min, max) = if from < to { (from, to) } else { (to, from) };
    Num { from, to, log: false, whole: false, min, max }
}
const fn log(from: f32, to: f32) -> Kind {
    Num { from, to, log: true, whole: false, min: from, max: to }
}
const fn whole(from: f32, to: f32) -> Kind {
    Num { from, to, log: false, whole: true, min: from, max: to }
}
/// EQ frequencies share the page's 20 Hz to 20 kHz, but the outer bands don't go all the way.
const fn hertz(min: f32, max: f32) -> Kind {
    Num { from: 20.0, to: 20000.0, log: true, whole: false, min, max }
}
fn list(names: &[&'static str]) -> Kind {
    List(names.to_vec())
}

const MODELS: [(&str, &[&str]); 4] = [
    ("gate", &["GATE", "DUCK", "E88", "9000G", "D241", "DS902", "WAVE", "DEQ", "WARM", "76LA", "LA", "RIDE", "PSE", "CMB"]),
    (
        "dyn",
        &[
            "COMP", "EXP", "B160", "B560", "D241", "ECL33", "9000C", "SBUS", "RED3", "76LA", "LA", "F670", "BLISS", "NSTR", "WAVE", "RIDE",
            "2250", "L100", "CMB",
        ],
    ),
    ("eq", &["STD", "SOUL", "E88", "E84", "F110", "PULSAR"]),
    ("flt", &["TILT", "MAX", "AP1", "AP2"]),
];
const RATIOS: [&str; 17] =
    ["1.1", "1.2", "1.3", "1.5", "1.7", "2.0", "2.5", "3.0", "3.5", "4.0", "5.0", "6.0", "8.0", "10", "20", "50", "100"];
/// What a channel goes through first: G gate, E EQ, D compressor, I insert 1.
const ORDERS: [&str; 24] = [
    "GEDI", "GEID", "GIED", "IGED", "GDEI", "GDIE", "GIDE", "IGDE", "EGDI", "EGID", "EIGD", "IEGD", "EDGI", "EDIG", "EIDG", "IEDG", "DEGI", "DEIG", "DIEG", "IDEG",
    "DGEI", "DGIE", "DIGE", "IDGE",
];
const SLOPES: [&str; 10] = ["BW6", "BW12", "BS12", "LR12", "BW18", "BW24", "BS24", "LR24", "BW48", "LR48"];
/// In the order of `gate/mode` on the page. The fifth is another model.
const GATES: [&str; 6] = ["1:2", "1:3", "1:4", "gate", "", "1:1.5"];
/// Where a signal can come from, with how many there are. The page counts them through in this order, after Off. The last two only go to outputs.
const SOURCES: [(&str, i32); 18] = [
    ("LCL", 24), ("AUX", 8), ("A", 48), ("B", 48), ("C", 48), ("SC", 32), ("USB", 48), ("CRD", 64), ("MOD", 64), ("PLAY", 4), ("AES", 2),
    ("USR", 56), ("OSC", 2), ("BUS", 32), ("MAIN", 8), ("MTX", 16), ("SEND", 32), ("MON", 4),
];
const OUTPUTS: [(&str, usize); 11] =
    [("LCL", 8), ("AUX", 8), ("A", 48), ("B", 48), ("C", 48), ("SC", 32), ("USB", 48), ("CRD", 64), ("MOD", 64), ("REC", 4), ("AES", 2)];
/// The page's colours are off, red, green, yellow, blue, magenta, cyan, white. These are the nearest of the desk's 12.
const PAINT: [Option<i32>; 8] = [None, Some(9), Some(5), Some(7), Some(2), Some(11), Some(4), Some(1)];
const SEEN_AS: [i32; 12] = [7, 4, 4, 6, 2, 2, 3, 3, 1, 1, 5, 5];

/// The number of the scene that was loaded last. Only read.
const SCENE: &str = "/$ctl/lib/$actidx";
/// The number that the next GO loads, and its name on the page, which only the server uses.
const NEXT_SCENE: &str = "/$ctl/lib/$actionidx";
const WANTED: &str = "/-snap/wanted";
/// The file of the snapshot that was loaded last, also one that isn't in a show. Saving can change it too.
const ACTIVE: &str = "/$ctl/lib/$active";
/// Which strip the desk's one analyser listens to, and where in it. Read here; the strip is written at `POINT`, as an unproven control.
const ANALYSER: [&str; 2] = ["/cfg/rta/$src", "/cfg/rta/$tap"];
/// Where the analyser is told which strip to listen to. Unproven: nobody has checked on a desk which strip a number gives.
const POINT: &str = "/cfg/rta/rtasrc";
const POINTED: &str = "/-stat/rta/source";
const TAPS: [&str; 15] = ["IN", "POST", "FILT", "PREEQ", "POSTEQ", "PREFDR", "GATEK", "DYNK", "DYNXO", "PRETAP", "SOLO", "MON.PH", "MON.SPK", "FXIN", "FXOUT"];
/// The desk's limit for the tags of a strip, in bytes.
const TAGS_LONGEST: usize = 80;
/// What the desk says about tags so soon after they were changed here may be older than the change. No answer counts then, and it is asked again.
const TAGS_SETTLE: Duration = Duration::from_millis(600);

/// Everything with meters, in the page's order: how the desk's own protocol calls it, and how many there are.
const METERED: [(u8, usize, &str); 5] = [(0xa0, 40, "ch"), (0xa1, 8, "aux"), (0xa2, 16, "bus"), (0xa3, 4, "main"), (0xa4, 8, "mtx")];
const STRIPS: usize = 76;
const RACKS: usize = 16;
/// The spectrum: 12 bands to an octave, from 20 Hz up, in 1/128 dB.
const BANDS: usize = 120;
/// The desk's own protocol: channel 3 is for meters, and afterwards back to 2 as in the document's examples. DF starts a change of channel,
/// so where the data itself looks like one, DE goes between.
fn on_meter_channel(data: &[u8]) -> Vec<u8> {
    let mut out = vec![0xdf, 0xd3];
    for (i, b) in data.iter().enumerate() {
        if i > 0 && data[i - 1] == 0xdf && (0xd0..=0xde).contains(b) {
            out.push(0xde);
        }
        out.push(*b);
    }
    if data.last() == Some(&0xdf) {
        out.push(0xde);
    }
    out.extend([0xdf, 0xd1]);
    out
}

struct Row {
    page: String,
    /// One address, or the node that holds the settings of `Patch`, `Delay`, `Talk` and `GateMode`.
    desk: String,
    kind: Kind,
    /// Only while this model is loaded, because on another the name means something else.
    model: Option<(String, &'static [&'static str])>,
    fixed: bool,
}
struct Table {
    rows: Vec<Row>,
    page: HashMap<String, usize>,
    /// By every address of the desk that says something about it.
    desk: HashMap<String, Vec<usize>>,
}
static TABLE: LazyLock<Table> = LazyLock::new(table);

fn inside(node: &str, kind: &Kind) -> Vec<String> {
    let names: Vec<String> = match kind {
        Patch(group, number, _) => vec![group.to_string(), number.to_string()],
        Delay(unit) => vec![unit.to_string(), "dly".into()],
        Talk => talks().collect(),
        GateMode => vec!["mdl".into(), "ratio".into()],
        Shown(_) => {
            let (base, name) = node.split_once("/$").unwrap_or((node, ""));
            return vec![node.into(), format!("{base}/{name}")];
        }
        _ => return vec![node.into()],
    };
    names.into_iter().map(|n| format!("{node}/{n}")).collect()
}
fn talks() -> impl Iterator<Item = String> {
    [("B", 16), ("MX", 8), ("M", 4)].into_iter().flat_map(|(k, n)| (1..=n).map(move |i| format!("{k}{i}")))
}

fn table() -> Table {
    let mut t = Table { rows: vec![], page: HashMap::new(), desk: HashMap::new() };
    let mut put = |page: String, desk: String, kind: Kind, model: Option<(String, &'static [&'static str])>, fixed: bool| {
        let i = t.rows.len();
        for a in inside(&desk, &kind) {
            t.desk.entry(a).or_default().push(i);
        }
        t.page.insert(page.clone(), i);
        t.rows.push(Row { page, desk, kind, model, fixed });
    };
    let mut solo = 0;
    for (theirs, ours, count) in [("ch", "ch", 40), ("aux", "auxin", 8), ("bus", "bus", 16), ("main", "main", 4), ("mtx", "mtx", 8), ("dca", "dca", 16)] {
        let input = matches!(theirs, "ch" | "aux");
        for n in 1..=count {
            solo += 1;
            let (p, d) = (format!("/{ours}/{n:02}"), format!("/{theirs}/{n}"));
            let mut at = |page: &str, desk: &str, kind: Kind| put(format!("{p}/{page}"), format!("{d}/{desk}"), kind, None, false);
            if theirs == "dca" {
                at("fader", "fdr", Level);
                at("on", "mute", NotMuted);
                at("config/name", "name", Text(8));
                at("config/color", "col", Colour);
                put(format!("/-stat/solosw/{solo:02}"), format!("{d}/$solo"), Solo, None, false);
                continue;
            }
            at("mix/fader", "fdr", Level);
            at("mix/on", "mute", NotMuted);
            put(format!("{p}/mix/silent"), format!("{d}/$mute"), Switch, None, true); // also 1 or 2 when a DCA or mute group silences it
            let mut at = |page: &str, desk: &str, kind: Kind| put(format!("{p}/{page}"), format!("{d}/{desk}"), kind, None, false);
            at("mix/pan", "pan", lin(-100.0, 100.0));
            at("grp/dca", "tags", Member('D', 16));
            at("grp/mute", "tags", Member('M', 8));
            if input {
                at("config/name", "$name", Shown(Box::new(Text(16))));
                at("config/color", "$col", Shown(Box::new(Colour)));
                at("config/link", "clink", Switch);
                at("config/source", "in/conn", Patch("grp", "in", false));
                at("config/altsource", "in/conn", Patch("altgrp", "altin", false));
                at("config/alt", "in/set/altsrc", Switch);
                at("delay/on", "in/set/dlyon", Switch);
                at("delay/time", "in/set", Delay("dlymode"));
            } else {
                at("config/name", "name", Text(16));
                at("config/color", "col", Colour);
                at("delay/on", "dly/on", Switch);
                at("delay/time", "dly", Delay("mode"));
            }
            at("mix/width", "wid", lin(-150.0, 150.0));
            at("preamp/balance", "in/set/bal", lin(-9.0, 9.0));
            at("preamp/trim", "in/set/trim", lin(-18.0, 18.0));
            at("preamp/invert", "in/set/inv", Switch);
            let slots = list(&["NONE", "FX1", "FX2", "FX3", "FX4", "FX5", "FX6", "FX7", "FX8", "FX9", "FX10", "FX11", "FX12", "FX13", "FX14", "FX15", "FX16"]);
            at("insert/on", "preins/on", Switch);
            at("insert/sel", "preins/ins", slots.clone());
            if theirs != "aux" {
                at("insert/sel2", "postins/ins", slots);
                at("insert/on2", "postins/on", Switch);
            }
            if theirs != "main" && theirs != "mtx" {
                for m in 1..=4 {
                    at(&format!("main/{m}/level"), &format!("main/{m}/lvl"), Level);
                    at(&format!("main/{m}/on"), &format!("main/{m}/on"), Switch);
                }
            }
            if input {
                for s in 1..=16 {
                    at(&format!("mix/{s:02}/level"), &format!("send/{s}/lvl"), Level);
                    at(&format!("mix/{s:02}/on"), &format!("send/{s}/on"), Switch);
                    at(&format!("mix/{s:02}/type"), &format!("send/{s}/mode"), list(&["PRE", "POST", "GRP"]));
                    at(&format!("mix/{s:02}/pan"), &format!("send/{s}/pan"), lin(-100.0, 100.0));
                    at(&format!("mix/{s:02}/panlink"), &format!("send/{s}/plink"), Switch);
                }
            }
            for s in (1..=16).filter(|s| theirs == "bus" && *s != n) {
                at(&format!("mix/{s:02}/level"), &format!("send/{s}/lvl"), Level);
                at(&format!("mix/{s:02}/on"), &format!("send/{s}/on"), Switch);
                at(&format!("mix/{s:02}/pre"), &format!("send/{s}/pre"), Switch);
            }
            for s in (1..=8).filter(|_| theirs != "mtx") {
                at(&format!("mtx/{s:02}/level"), &format!("send/MX{s}/lvl"), Level);
                at(&format!("mtx/{s:02}/on"), &format!("send/MX{s}/on"), Switch);
                if input {
                    at(&format!("mtx/{s:02}/type"), &format!("send/MX{s}/mode"), list(&["PRE", "POST", "GRP"]));
                    at(&format!("mtx/{s:02}/pan"), &format!("send/MX{s}/pan"), lin(-100.0, 100.0));
                    at(&format!("mtx/{s:02}/panlink"), &format!("send/MX{s}/plink"), Switch);
                } else {
                    at(&format!("mtx/{s:02}/pre"), &format!("send/MX{s}/pre"), Switch);
                }
            }
            if theirs == "aux" {
                // Its compressor is one fixed kind, with controls of its own.
                for (page, desk, kind) in [
                    ("on", "on", Switch),
                    ("thr", "thr", lin(-36.0, 12.0)),
                    ("depth", "depth", lin(0.0, 20.0)),
                    ("fast", "fast", Switch),
                    ("peak", "peak", Switch),
                    ("gain", "ingain", lin(0.0, 100.0)),
                    ("reduce", "cpeak", lin(0.0, 100.0)),
                    ("limit", "cmode", list(&["COMP", "LIM"])),
                ] {
                    at(&format!("combo/{page}"), &format!("dyn/{desk}"), kind);
                }
            }
            if theirs == "ch" {
                at("insert/mode2", "postins/mode", list(&["FX", "AUTO_X", "AUTO_Y"]));
                at("automix/weight", "postins/w", lin(-12.0, 12.0));
                at("preamp/hpon", "flt/lc", Switch);
                at("preamp/hpf", "flt/lcf", log(20.0, 2000.0));
                at("preamp/hpslope", "flt/lcs", list(&["6", "12", "18", "24"]));
                at("preamp/lpon", "flt/hc", Switch);
                at("preamp/lpf", "flt/hcf", log(50.0, 20000.0));
                at("preamp/lpslope", "flt/hcs", list(&["6", "12"]));
                at("preamp/toolon", "flt/tf", Switch);
                at("config/order", "proc", list(&ORDERS));
            }
            put(format!("/-stat/solosw/{solo:02}"), format!("{d}/$solo"), Solo, None, false);
            if input {
                put(format!("{p}/config/autoalt"), format!("{d}/in/set/srcauto"), Switch, None, true);
            }

            // Everything that depends on the loaded model.
            let sections: &[&str] = match theirs {
                "ch" => &["gate", "eq", "dyn", "flt"],
                "aux" => &["eq"],
                _ => &["eq", "dyn"],
            };
            for (part, models) in MODELS.iter().filter(|(part, _)| sections.contains(part)) {
                let name = if *part == "flt" { "preamp/tool" } else { &format!("{part}/model") };
                let mut models = models.to_vec();
                match (*part, theirs) {
                    ("eq", "ch") => models.push("MACH4"),
                    ("eq", "bus" | "main" | "mtx") => models.push("PIA"),
                    _ => {}
                }
                put(format!("{p}/{name}"), format!("{d}/{part}/mdl"), List(models), None, false);
                if *part != "flt" {
                    put(format!("{p}/{part}/on"), format!("{d}/{part}/on"), Switch, None, false);
                }
                let mut on = |models: &'static [&'static str], page: &str, desk: &str, kind: Kind| {
                    put(format!("{p}/{page}"), format!("{d}/{part}/{desk}"), kind, Some((format!("{d}/{part}/mdl"), models)), false);
                };
                match *part {
                    "flt" => {
                        on(&["TILT"], "preamp/tilt", "tilt", lin(-6.0, 6.0));
                        on(&["MAX"], "preamp/maxlow", "low", lin(0.0, 100.0));
                        on(&["MAX"], "preamp/maxproc", "proc", lin(0.0, 100.0));
                        on(&["AP1"], "preamp/ap1f", "freq", log(100.0, 10000.0));
                        on(&["AP2"], "preamp/ap2f", "f", log(100.0, 10000.0));
                        on(&["AP2"], "preamp/ap2q", "q", log(0.442, 10.0));
                    }
                    "gate" => {
                        const BOTH: &[&str] = &["GATE", "DUCK"];
                        on(BOTH, "gate/thr", "thr", lin(-80.0, 0.0));
                        on(BOTH, "gate/range", "range", lin(3.0, 60.0));
                        on(BOTH, "gate/attack", "att", lin(0.0, 120.0));
                        on(BOTH, "gate/hold", "hld", lin(1.0, 200.0));
                        on(BOTH, "gate/release", "rel", log(4.0, 4000.0));
                        on(&["GATE"], "gate/accent", "acc", lin(0.0, 100.0));
                    }
                    "dyn" => {
                        const BOTH: &[&str] = &["COMP", "EXP"];
                        on(BOTH, "dyn/mode", "mdl", list(BOTH)); // the graph draws an expander by this
                        on(BOTH, "dyn/thr", "thr", lin(-60.0, 0.0));
                        on(BOTH, "dyn/ratio", "ratio", list(&RATIOS));
                        on(BOTH, "dyn/knee", "knee", whole(0.0, 5.0));
                        on(BOTH, "dyn/mgain", "gain", lin(-6.0, 12.0));
                        on(BOTH, "dyn/attack", "att", lin(0.0, 120.0));
                        on(BOTH, "dyn/hold", "hld", lin(1.0, 200.0));
                        on(BOTH, "dyn/release", "rel", log(4.0, 4000.0));
                        on(BOTH, "dyn/mix", "mix", lin(0.0, 100.0));
                        on(BOTH, "dyn/det", "det", list(&["PEAK", "RMS"]));
                        on(BOTH, "dyn/env", "env", list(&["LIN", "LOG"]));
                        on(BOTH, "dyn/auto", "auto", Switch);
                    }
                    _ => {
                        // The other models have a mix of their own, among their controls.
                        on(&["STD"], "eq/mix", "mix", lin(0.0, 125.0));
                        if !input {
                            on(&["STD"], "eq/tilt", "tilt", lin(-6.0, 6.0));
                        }
                        let last = if input { 6 } else { 8 };
                        for b in 1..=last {
                            let (key, kind, freq) = match b {
                                1 => ("l".into(), shelf(theirs, false), hertz(20.0, 2000.0)),
                                b if b == last => ("h".into(), shelf(theirs, true), hertz(50.0, 20000.0)),
                                b => ((b - 1).to_string(), Bell, hertz(20.0, 20000.0)),
                            };
                            let kind_at = if kind == Bell { format!("{key}g") } else { format!("{key}eq") };
                            on(&["STD"], &format!("eq/{b}/type"), &kind_at, kind);
                            on(&["STD"], &format!("eq/{b}/f"), &format!("{key}f"), freq);
                            on(&["STD"], &format!("eq/{b}/g"), &format!("{key}g"), lin(-15.0, 15.0));
                            on(&["STD"], &format!("eq/{b}/q"), &format!("{key}q"), log(0.442, 10.0));
                        }
                    }
                }
            }
            if theirs == "ch" {
                // Tied to the model like the rest of the gate, or it could undo a model that was only just chosen.
                put(format!("{p}/gate/mode"), format!("{d}/gate"), GateMode, Some((format!("{d}/gate/mdl"), &["GATE", "DUCK"])), false);
            }
            for (part, side) in [("gate", "gatesc"), ("dyn", "dynsc")] {
                if theirs == "ch" || (part == "dyn" && !input) {
                    for (page, desk, kind) in [("type", "type", list(&["OFF", "LP12", "HP12", "BP"])), ("f", "f", hertz(20.0, 20000.0)), ("q", "q", log(0.442, 10.0))] {
                        put(format!("{p}/{part}/filter/{page}"), format!("{d}/{side}/{desk}"), kind, None, false);
                    }
                }
            }
        }
    }

    let mut at = |page: String, desk: String, kind: Kind| put(page, desk, kind, None, false);
    for (x, theirs) in [("X", "x"), ("Y", "y")] {
        at(format!("/config/amixenable/{x}"), format!("/cfg/amix/{theirs}"), Switch);
    }
    for n in 1..=8 {
        at(format!("/config/mute/{n}"), format!("/mgrp/{n}/mute"), Switch);
    }
    // For the whole desk: whether a DCA's mute also mutes the strips in it.
    at("/config/dcamute".into(), "/cfg/dcamgrp".into(), Switch);
    let mut amp = 0;
    for (group, n) in &SOURCES[..5] {
        for i in (1..=*n).filter(|_| *group != "AUX") {
            at(format!("/headamp/{amp:03}/gain"), format!("/io/in/{group}/{i}/g"), lin(-3.0, 45.5));
            at(format!("/headamp/{amp:03}/phantom"), format!("/io/in/{group}/{i}/vph"), Switch);
            amp += 1;
        }
    }
    for (group, n) in OUTPUTS {
        for i in 1..=n {
            at(format!("/outputs/{group}/{i:02}/src"), format!("/io/out/{group}/{i}"), Patch("grp", "in", true));
        }
    }
    let feeds: Vec<&str> = "OFF MAIN.1 MAIN.2 MAIN.3 MAIN.4 MTX.1 MTX.2 MTX.3 MTX.4 MTX.5 MTX.6 MTX.7 MTX.8 BUS.1 BUS.2 BUS.3 BUS.4 BUS.5 BUS.6 BUS.7 BUS.8 BUS.9 BUS.10 \
        BUS.11 BUS.12 BUS.13 BUS.14 BUS.15 BUS.16 AUX.1 AUX.2 AUX.3 AUX.4 AUX.5 AUX.6 AUX.7 AUX.8"
        .split_whitespace()
        .collect();
    for n in 1..=2 {
        for (page, desk, kind) in [
            ("level", "$lvl", Level),
            ("source", "src", list(&feeds)),
            ("srclevel", "srclvl", Level),
            ("srcmix", "srcmix", Level),
            ("dim", "dim", lin(0.0, 40.0)),
            ("pfldim", "pfldim", lin(0.0, 40.0)),
            ("pan", "pan", lin(-100.0, 100.0)),
            ("limit", "lim", lin(-40.0, 0.0)),
            ("invert", "inv", Switch),
            ("delay", "dly/on", Switch),
            ("metres", "dly/m", lin(0.1, 100.0)),
        ] {
            at(format!("/config/mon/{n}/{page}"), format!("/cfg/mon/{n}/{desk}"), kind);
        }
    }
    for (page, desk) in [("mute", "mute"), ("dim", "$dim"), ("mono", "$mono"), ("swap", "$flip")] {
        at(format!("/config/solo/{page}"), format!("/cfg/solo/{desk}"), Switch);
    }
    at("/config/solo/out".into(), "/cfg/solo/mon".into(), list(&["PH", "SPK", "PH+SPK"]));
    for (page, desk) in [("chmode", "chtap"), ("busmode", "bustap"), ("mainmode", "maintap"), ("mtxmode", "mtxtap")] {
        at(format!("/config/solo/{page}"), format!("/cfg/solo/{desk}"), list(&["PFL", "AFL"]));
    }
    at("/config/talk/source".into(), "/cfg/talk/assign".into(), list(&["OFF", "CH40", "AUX8"]));
    for x in ["A", "B"] {
        at(format!("/-stat/talk/{x}"), format!("/cfg/talk/{x}/$on"), Switch);
        at(format!("/config/talk/{x}/mode"), format!("/cfg/talk/{x}/mode"), list(&["AUTO", "PUSH", "LATCH"]));
        at(format!("/config/talk/{x}/mondim"), format!("/cfg/talk/{x}/mondim"), lin(0.0, 40.0));
        at(format!("/config/talk/{x}/busdim"), format!("/cfg/talk/{x}/busdim"), lin(0.0, 40.0));
        at(format!("/config/talk/{x}/indiv"), format!("/cfg/talk/{x}/indiv"), Switch);
        at(format!("/config/talk/{x}/destmap"), format!("/cfg/talk/{x}"), Talk);
    }
    for n in 1..=16 {
        at(format!("/fx/{n}/type"), format!("/fx/{n}/mdl"), List(models_for(n)));
    }
    at("/-stat/rec/state".into(), "/rec/$actstate".into(), Does(["STOP", "PAUSE", "", "REC", "ERROR"], "/rec/$action", ["STOP", "PAUSE", "", "REC"]));
    at("/config/rec/resolution".into(), "/rec/resolution".into(), list(&["16", "24"]));
    at("/config/rec/channels".into(), "/rec/channels".into(), list(&["2", "4"]));
    at("/-stat/play/state".into(), "/play/$actstate".into(), Does(["STOP", "PAUSE", "PLAY", "", "ERROR"], "/play/$action", ["STOP", "PAUSE", "PLAY", ""]));
    at("/config/play/repeat".into(), "/play/repeat".into(), Switch);
    for n in 1..=2 {
        let (page, desk) = (format!("/-stat/card{n}"), format!("/cards/wlive/{n}"));
        at(format!("{page}/state"), format!("{desk}/$stat/state"), Does(["STOP", "PPAUSE", "PLAY", "REC", ""], CONTROL[n - 1], ["STOP", "PPAUSE", "PLAY", "REC"]));
        at(format!("/config/card{n}/tracks"), format!("{desk}/cfg/rectracks"), list(&["32", "16", "8"]));
        at(format!("/config/card{n}/mode"), format!("{desk}/cfg/playmode"), list(&["PLAY", "A->B", "LOOP"]));
    }
    for (page, desk, kind) in RECORDERS_SHOWN {
        put(page.to_string(), desk.to_string(), kind.clone(), None, true);
    }
    for n in 1..=2 {
        for (page, desk, kind) in [
            ("time", "etime", Number),
            ("length", "sessionlen", Number),
            ("ready", "sdstate", list(&["NONE", "READY", "PROTECT", "ERASE", "ERROR"])),
            ("sessions", "sessions", Number),
            ("session", "sessionpos", Number),
            ("markers", "markers", Number),
            ("marker", "markerpos", Number),
            ("error", "errormessage", Text(32)),
        ] {
            put(format!("/-stat/card{n}/{page}"), format!("/cards/wlive/{n}/$stat/{desk}"), kind, None, true);
        }
    }
    put("/config/alt".into(), "/io/altsw".into(), Switch, None, true);
    put(WANTED.into(), NEXT_SCENE.into(), Number, None, true);
    put(POINTED.into(), ANALYSER[0].into(), Number, None, false); // written at another address, see `write`
    put("/-stat/rta/pos".into(), ANALYSER[1].into(), list(&TAPS), None, true);
    t
}
/// Of the USB recorder and player: what is only looked at.
const RECORDERS_SHOWN: &[(&str, &str, Kind)] = &[
    ("/-stat/rec/time", "/rec/$time", Number),
    ("/-stat/rec/file", "/rec/$actfile", Text(256)),
    ("/-stat/play/time", "/play/$pos", Number),
    ("/-stat/play/length", "/play/$total", Number),
    ("/-stat/play/song", "/play/$song", Text(64)),
    ("/-stat/play/file", "/play/$actfile", Text(256)),
];
const CONTROL: [&str; 2] = ["/cards/wlive/1/$ctl/control", "/cards/wlive/2/$ctl/control"];

/// The lowest or highest EQ band's type. The page has one list for all bands: bell, low shelf, high shelf, low cut, high cut, and the crossover slopes.
fn shelf(strip: &str, high: bool) -> Kind {
    let mut names = if high { vec!["PEQ", "", "SHV", "", "CUT"] } else { vec!["PEQ", "SHV", "", "CUT", ""] };
    match strip {
        "ch" => names.truncate(3),
        "aux" => {}
        _ => names.extend(SLOPES),
    }
    List(names)
}

/// Control 1 of every rack, whatever is loaded.
const MIX: (&str, Kind) = ("fxmix", lin(0.0, 100.0));
/// An effect model and its other controls: the desk's name for each, and how it counts.
type Effect = (&'static str, Vec<(&'static str, Kind)>);
/// Read from the page's own table, so that the two can't differ.
static EFFECTS: LazyLock<Vec<Effect>> = LazyLock::new(|| {
    listed("const FX = `")
});
/// The same for the gates and compressors: "gate/E88". The other EQs have the controls of the effects with those codes.
static PLUGINS: LazyLock<Vec<Effect>> = LazyLock::new(|| listed("const PLUGINS = `"));
fn listed(from: &str) -> Vec<Effect> {
    let text = include_str!("../../ui/wing.js").split_once(from).and_then(|(_, rest)| rest.split_once('`')).map_or("", |(t, _)| t);
    text.lines().filter_map(effect).collect()
}
fn effect(line: &'static str) -> Option<Effect> {
    let (code, rest) = line.trim().split_once(": ")?;
    Some((code, rest.split(" | ").skip(1).filter_map(control).collect()))
}
fn control(text: &'static str) -> Option<(&'static str, Kind)> {
    let (name, text) = text.split_once('=')?;
    let kind = if text.ends_with(" level") {
        Level
    } else if let Some((_, names)) = text.strip_suffix(']').and_then(|t| t.rsplit_once('[')) {
        if names == "on" { Switch } else { List(names.split(';').collect()) }
    } else {
        text.split(' ').rev().find_map(|word| {
            let scales: [(&str, fn(f32, f32) -> Kind); 3] = [(":", lin), ("~", log), ("..", whole)];
            scales.iter().find_map(|(by, scale)| {
                let (a, b) = word.split_once(by)?;
                Some(scale(a.parse().ok()?, b.parse().ok()?))
            })
        })?
    };
    Some((name, kind))
}
/// Racks 9 to 16 only take the smaller effects, which the table has from GEQ on.
fn models_for(rack: usize) -> Vec<&'static str> {
    let all = || EFFECTS.iter().map(|(code, _)| *code);
    ["NONE"].into_iter().chain(all().filter(|c| rack < 9 || *c == "EXT" || all().position(|x| x == *c) >= all().position(|x| x == "GEQ"))).collect()
}

/// What the desk said about one setting. Numbers with decimals also come as a number, whole ones only count as text.
struct Said {
    text: String,
    real: Option<f32>,
}
impl Said {
    fn from(msg: &OscMessage) -> Option<Said> {
        match msg.args.as_slice() {
            [OscType::String(text), OscType::Float(_), OscType::Float(real)] => Some(Said { text: text.clone(), real: Some(*real) }),
            [OscType::String(text), ..] => Some(Said { text: text.clone(), real: None }),
            [OscType::Float(real)] => Some(Said { text: real.to_string(), real: Some(*real) }),
            [OscType::Int(i)] => Some(Said { text: i.to_string(), real: None }),
            _ => None,
        }
    }
    fn number(&self) -> Option<f32> {
        self.real.or_else(|| self.text.parse().ok()).filter(|x| x.is_finite())
    }
}

impl Kind {
    fn val(&self, said: &Said) -> Option<Val> {
        Some(match self {
            Level => Val::Float(if said.text == "-oo" { 0.0 } else { db_to_level(said.number()?) }),
            Num { from, to, log, min, max, .. } => {
                let x = said.number()?;
                // A number outside the documented range means we have the scale wrong. Better to show nothing than to send that scale back.
                let slack = (max - min) * 0.01;
                if x < min - slack || x > max + slack {
                    return None;
                }
                let x = x.clamp(*min, *max);
                Val::Float((if *log { (x / from).ln() / (to / from).ln() } else { (x - from) / (to - from) }).clamp(0.0, 1.0))
            }
            Switch | Solo => Val::Int((said.number()? != 0.0) as i32),
            NotMuted => Val::Int((said.number()? == 0.0) as i32),
            List(names) => {
                let same = |n: &&str| n.eq_ignore_ascii_case(&said.text) || (!n.is_empty() && n.parse::<f32>().ok().zip(said.number()).is_some_and(|(a, b)| (a - b).abs() < 1e-3));
                Val::Int(names.iter().position(|n| !n.is_empty() && same(n))? as i32)
            }
            Number => Val::Int(said.number()? as i32),
            Does(states, ..) => Val::Int(states.iter().position(|s| !s.is_empty() && s.eq_ignore_ascii_case(&said.text))? as i32),
            Text(_) => Val::Text(said.text.clone()),
            Member(kind, n) => Val::Int(said.text.split(',').filter_map(|t| group(t, *kind, *n)).fold(0, |bits, i| bits | 1 << i)),
            Colour => Val::Int(*SEEN_AS.get((said.number()? as usize).checked_sub(1)?).unwrap_or(&7)),
            _ => return None,
        })
    }
    fn arg(&self, v: &Val) -> Option<OscType> {
        Some(match (self, v) {
            (Level, Val::Float(v)) => OscType::Float(level_to_db(*v).max(-144.0)),
            (Num { from, to, log, whole, min, max }, Val::Float(v)) => {
                let x = (if *log { from * (to / from).powf(*v) } else { from + (to - from) * v }).clamp(*min, *max);
                if *whole { osc::text(format!("{}", x.round() as i32)) } else { OscType::Float(x) }
            }
            (Switch | Solo, Val::Int(i @ (0 | 1))) => OscType::Int(*i),
            (NotMuted, Val::Int(i @ (0 | 1))) => OscType::Int(1 - i),
            (List(names), Val::Int(i)) => osc::text(*names.get(usize::try_from(*i).ok()?).filter(|n| !n.is_empty())?),
            (Text(longest), Val::Text(t)) => osc::text(t.chars().take(*longest).collect::<String>()),
            (Colour, Val::Int(i)) => OscType::Int((*PAINT.get(usize::try_from(*i).ok()?)?)?),
            _ => return None,
        })
    }
}

/// Which group a tag stands for: "#D3" is the third DCA. The count starts at 0.
fn group(tag: &str, kind: char, n: usize) -> Option<usize> {
    (0..n).find(|i| tag.trim() == format!("#{kind}{}", i + 1))
}

/// The page's number for a source: 0 is off, and one past the last is something it can't name.
fn source_number(group: &str, number: &str, outputs: bool) -> i32 {
    let mut before = 1;
    let (mut found, wanted) = (None, number.parse::<i32>().unwrap_or(0));
    for (name, n) in &SOURCES[..if outputs { 18 } else { 16 }] {
        if name.eq_ignore_ascii_case(group) && (1..=*n).contains(&wanted) {
            found = Some(before + wanted - 1);
        }
        before += n;
    }
    if group.eq_ignore_ascii_case("OFF") { 0 } else { found.unwrap_or(before) }
}
fn source_name(mut i: i32, outputs: bool) -> Option<(&'static str, i32)> {
    if i == 0 {
        return Some(("OFF", 1));
    }
    for (name, n) in &SOURCES[..if outputs { 18 } else { 16 }] {
        if (1..=*n).contains(&i) {
            return Some((name, i));
        }
        i -= n;
    }
    None
}

/// An address of the page, looked up.
struct Hit {
    desk: String,
    kind: &'static Kind,
    model: Option<&'static (String, &'static [&'static str])>,
}

impl Wing {
    fn find(&self, page: &str) -> Option<Hit> {
        if let Some((slot, i)) = control_at(page) {
            static FIRST: (&str, Kind) = MIX;
            let (name, kind) = if i == 0 { &FIRST } else { self.controls(slot)?.get(i - 1)? };
            return Some(Hit { desk: format!("/fx/{slot}/{name}"), kind, model: None });
        }
        if let Some((node, i)) = plugin_at(page) {
            let (name, kind) = self.plugin(node)?.get(i)?;
            return Some(Hit { desk: format!("{node}/{name}"), kind, model: None });
        }
        let row = &TABLE.rows[*TABLE.page.get(page)?];
        Some(Hit { desk: row.desk.clone(), kind: &row.kind, model: row.model.as_ref() })
    }
    fn model(&self, at: &str) -> Option<&String> {
        self.seen.get(at).filter(|_| !self.changing.borrow().contains(at))
    }
    /// Of the effect that is loaded in a rack.
    fn controls(&self, rack: impl std::fmt::Display) -> Option<&'static [(&'static str, Kind)]> {
        let model = self.model(&format!("/fx/{rack}/mdl"))?;
        EFFECTS.iter().find(|(code, _)| code.eq_ignore_ascii_case(model)).map(|(_, controls)| &controls[..])
    }
    /// Of another model than the usual ones, in a strip's gate, EQ or compressor, such as "/ch/1/gate".
    fn plugin(&self, node: &str) -> Option<&'static [(&'static str, Kind)]> {
        let (model, part) = (self.model(&format!("{node}/mdl"))?, node.rsplit('/').next()?);
        let (from, code) = if part == "eq" { (&EFFECTS, model.clone()) } else { (&PLUGINS, format!("{part}/{model}")) };
        from.iter().find(|(c, _)| c.eq_ignore_ascii_case(&code)).map(|(_, controls)| &controls[..])
    }
    fn fits(&self, model: Option<&(String, &'static [&'static str])>) -> bool {
        model.is_none_or(|(at, names)| self.model(at).is_some_and(|m| names.iter().any(|n| n.eq_ignore_ascii_case(m))))
    }
    fn is(&self, addr: &str, value: &str) -> bool {
        self.seen.get(addr).is_some_and(|v| v.eq_ignore_ascii_case(value))
    }
    fn val(&self, addr: &str, desk: &str, kind: &Kind, said: &Said) -> Option<Val> {
        let seen = |name: &str| self.seen.get(&format!("{desk}/{name}"));
        match kind {
            Bell => Some(Val::Int(0)),
            Patch(group, number, outputs) => Some(Val::Int(source_number(seen(group)?, seen(number)?, *outputs))),
            Delay(unit) => {
                let x: f32 = seen("dly")?.parse().ok()?;
                // Only to show it: distances at 343 m/s, samples at 48 kHz. What is set here is in ms.
                let ms = match seen(unit)?.to_ascii_uppercase().as_str() {
                    "MS" => x,
                    "M" => x / 0.343,
                    "FT" => x / 1.125,
                    "SMP" => x / 48.0,
                    _ => return None,
                };
                Some(Val::Float((ms.clamp(0.5, 500.0) - 0.5) / 499.5))
            }
            Talk => talks().enumerate().try_fold(0, |bits, (i, name)| Some(bits | ((seen(&name)? == "1") as i32) << i)).map(Val::Int),
            GateMode if self.is(&format!("{desk}/mdl"), "DUCK") => Some(Val::Int(4)),
            GateMode if self.is(&format!("{desk}/mdl"), "GATE") => list(&GATES).val(&Said { text: seen("ratio")?.clone(), real: None }),
            // Its own name only counts while it doesn't show its source's.
            Shown(kind) => (addr == desk || self.is(&format!("{}/clink", desk.split("/$").next()?), "0")).then(|| kind.val(said))?,
            _ => kind.val(said),
        }
    }
    /// What an address of the desk means to the page.
    fn events(&self, addr: &str, said: &Said, dump: bool, out: &mut Vec<Event>) {
        for row in TABLE.desk.get(addr).into_iter().flatten().map(|i| &TABLE.rows[*i]) {
            // A dump rounds its numbers, so it only counts for what was asked that way.
            if self.fits(row.model.as_ref()) && (!dump || matches!(row.kind, Switch | Patch(..) | Delay(_) | Talk | GateMode)) {
                out.extend(self.val(addr, &row.desk, &row.kind, said).map(|v| Event::Value(row.page.clone(), v)));
            }
        }
        if let Some((node, name)) = addr.rsplit_once('/').filter(|_| !dump)
            && let Some(section) = TABLE.desk.get(&format!("{node}/mdl")).into_iter().flatten().find_map(|i| TABLE.rows[*i].page.strip_suffix("/model"))
            && let Some((i, (_, kind))) = self.plugin(node).and_then(|c| c.iter().enumerate().find(|(_, (n, _))| *n == name))
        {
            out.extend(kind.val(said).map(|v| Event::Value(format!("{section}/par/{:02}", i + 1), v)));
        }
        let mut path = addr.split('/').skip(1);
        if let (Some("fx"), Some(slot), Some(name), None, false) = (path.next(), path.next(), path.next(), path.next(), dump)
        {
            if name == MIX.0 {
                out.extend(MIX.1.val(said).map(|v| Event::Value(format!("/fx/{slot}/par/01"), v)));
            } else if let Some((i, (_, kind))) = self.controls(slot).and_then(|c| c.iter().enumerate().find(|(_, (n, _))| *n == name)) {
                out.extend(kind.val(said).map(|v| Event::Value(format!("/fx/{slot}/par/{:02}", i + 2), v)));
            }
        }
    }
    /// True if everything has to be read again: another scene, or another model, whose controls have the same names but mean something else.
    fn keep(&mut self, addr: &str, text: &str) -> bool {
        self.changing.get_mut().remove(addr);
        self.seen.insert(addr.into(), text.into()).is_some_and(|old| (addr.ends_with("/mdl") || addr == SCENE || addr == ACTIVE) && old != text)
    }
}
/// /fx/3/par/07 is rack 3, control 7. The count starts at 0.
fn control_at(page: &str) -> Option<(usize, usize)> {
    let (slot, i) = page.strip_prefix("/fx/")?.split_once("/par/")?;
    let n = slot.parse::<usize>().ok().filter(|n| (1..17).contains(n) && n.to_string() == slot)?;
    let i = i.parse::<usize>().ok().filter(|x| i.len() == 2 && (1..42).contains(x))?;
    Some((n, i - 1))
}

/// /ch/01/gate/par/03 is control 3 of the model in /ch/1/gate. The count starts at 0.
fn plugin_at(page: &str) -> Option<(&'static str, usize)> {
    let (section, i) = page.split_once("/par/")?;
    let row = &TABLE.rows[*TABLE.page.get(&format!("{section}/model"))?];
    let i = i.parse::<usize>().ok().filter(|x| i.len() == 2 && (1..21).contains(x))?;
    Some((row.desk.strip_suffix("/mdl")?, i - 1))
}

impl Desk for Wing {
    fn family(&self) -> &'static str {
        "wing"
    }
    fn port(&self) -> Port {
        Port::Udp(2223)
    }
    /// Once connected, this also reads a tenth of what must not be out of date for long, so all of it every 4 seconds:
    /// which preamp feeds each input, for its 48 V, and whose name it shows. Also the tags that were shown, or a change here would put old ones back,
    /// and at once those that were changed here, because what the desk said right after that didn't count.
    /// All at once would be too many messages.
    fn probe(&self) -> Vec<Vec<u8>> {
        let mut out = vec![osc::message("/?", vec![])];
        if !self.seen.is_empty() {
            out.extend((self.turn % 10..48 * 3).step_by(10).map(|i| {
                let input = if i / 3 < 40 { format!("/ch/{}", i / 3 + 1) } else { format!("/aux/{}", i / 3 - 39) };
                let (what, all) = [("in/conn", "*"), ("in/set", "*"), ("clink", "")][i % 3];
                osc::message(&format!("{input}/{what}"), if all.is_empty() { vec![] } else { vec![osc::text(all)] })
            }));
            let tags = METERED.iter().flat_map(|(_, n, name)| (1..=*n).map(move |i| format!("/{name}/{i}/tags")));
            out.extend(tags.skip(self.turn % 10).step_by(10).filter(|a| self.seen.contains_key(a)).map(|a| osc::message(&a, vec![])));
            out.extend(self.tags.borrow().iter().filter(|(_, (_, at))| at.elapsed() > TAGS_SETTLE).map(|(a, _)| osc::message(a, vec![])));
        }
        out
    }
    /// The subscription lasts 10 seconds. Another program may have taken it, so it is asked for more often than that needs.
    fn keep_alive(&self) -> Vec<Vec<u8>> {
        // What the recorders do is asked again, so that a lost message can't leave the page saying that it records. Nor is it known if the desk tells the time by itself.
        let shown = RECORDERS_SHOWN.iter().map(|(_, desk, _)| desk.to_string()).chain(["/rec/$actstate".into(), "/play/$actstate".into()]);
        let cards = (1..3).flat_map(|n| ["state", "etime", "sdstate", "sessions", "sessionpos", "sessionlen", "markers", "markerpos"].map(|k| format!("/cards/wlive/{n}/$stat/{k}")));
        let must = ["/*s", "/cfg/solo/mode", "/io/altsw", SCENE, ACTIVE, ANALYSER[0], ANALYSER[1]].map(String::from);
        must.into_iter().chain(shown).chain(cards).map(|a| osc::message(&a, vec![])).collect()
    }
    /// Only which models are loaded, because without that the rest of a section can't be read. Everything else is asked for when it is shown.
    fn read_all(&self) -> Vec<Vec<u8>> {
        TABLE.desk.keys().filter(|a| a.ends_with("/mdl")).map(|a| osc::message(a, vec![])).collect()
    }
    fn read(&self, addr: &str) -> Option<Vec<u8>> {
        if let Some((slot, _)) = control_at(addr) {
            return Some(osc::message(&self.find(addr).map_or(format!("/fx/{slot}/mdl"), |h| h.desk), vec![]));
        }
        if let Some((node, _)) = plugin_at(addr) {
            return Some(osc::message(&self.find(addr).map_or(format!("{node}/mdl"), |h| h.desk), vec![]));
        }
        let hit = self.find(addr)?;
        if let Some((model, _)) = hit.model.filter(|m| !self.fits(Some(m))) {
            return Some(osc::message(model, vec![])); // asked again soon, and by then the model is known
        }
        let whole = matches!(hit.kind, Patch(..) | Delay(_) | Talk | GateMode);
        Some(osc::message(&hit.desk, if whole { vec![osc::text("*")] } else { vec![] }))
    }
    /// Nothing, if it can't be done now. The value is read back either way, so then the control springs back.
    fn write(&self, addr: &str, v: &Val) -> Vec<Vec<u8>> {
        if addr == POINTED {
            // 0 isn't explained anywhere, so it is never sent. What the analyser then listens to is asked at once.
            let Val::Int(n @ 1..=76) = v else { return vec![] };
            return vec![osc::message(POINT, vec![OscType::Int(*n)]), osc::message(ANALYSER[0], vec![])];
        }
        let Some(Hit { desk, kind, .. }) = self.find(addr).filter(|h| self.fits(h.model)) else { return vec![] };
        let one = |a: &str, arg: OscType| {
            if a.ends_with("/mdl") {
                self.changing.borrow_mut().insert(a.into());
            }
            osc::message(a, vec![arg])
        };
        match (kind, v) {
            // Several settings in one message, so the desk never has half of it.
            (Patch(group, number, outputs), Val::Int(i)) => source_name(*i, *outputs).map(|(g, n)| one(&desk, osc::text(format!("{group}={g},{number}={n}")))).into_iter().collect(),
            (Delay(unit), Val::Float(f)) => vec![one(&desk, osc::text(format!("{unit}=MS,dly={:.1}", 0.5 + 499.5 * f)))],
            (Talk, Val::Int(bits)) => vec![one(&desk, osc::text(talks().enumerate().map(|(i, n)| format!("{n}={}", bits >> i & 1)).collect::<Vec<_>>().join(",")))],
            (Does(_, to, orders), Val::Int(i)) => {
                let order = usize::try_from(*i).ok().and_then(|i| orders.get(i)).filter(|o| !o.is_empty());
                order.map(|o| one(to, osc::text(*o))).into_iter().collect()
            }
            (GateMode, Val::Int(4)) if self.is(&format!("{desk}/mdl"), "GATE") => vec![one(&format!("{desk}/mdl"), osc::text("DUCK"))],
            (GateMode, Val::Int(_)) => {
                let Some(ratio) = list(&GATES).arg(v) else { return vec![] };
                let ducker = self.is(&format!("{desk}/mdl"), "DUCK").then(|| one(&format!("{desk}/mdl"), osc::text("GATE")));
                ducker.into_iter().chain([one(&format!("{desk}/ratio"), ratio)]).collect()
            }
            (Member(kind, n), Val::Int(bits)) if (0..1 << n).contains(bits) => {
                let mut sent = self.tags.borrow_mut();
                let Some(now) = sent.get(&desk).map(|(t, _)| t).or_else(|| self.seen.get(&desk)) else { return vec![] };
                let mut tags: Vec<String> = now.split(',').filter(|t| !now.is_empty() && group(t, *kind, *n).is_none_or(|i| bits >> i & 1 == 1)).map(String::from).collect();
                let new = (0..*n).filter(|i| bits >> i & 1 == 1 && !tags.iter().any(|t| group(t, *kind, *n) == Some(*i))).map(|i| format!("#{kind}{}", i + 1)).collect::<Vec<_>>();
                tags.extend(new);
                let tags = tags.join(",");
                if tags.len() > TAGS_LONGEST {
                    return vec![];
                }
                sent.insert(desk.clone(), (tags.clone(), Instant::now()));
                vec![one(&desk, osc::text(tags))]
            }
            // Solo in place mutes everything else for the audience.
            (Solo, Val::Int(1)) if !self.is("/cfg/solo/mode", "LIVE") && !self.is("/cfg/solo/mode", "STUDIO") => vec![],
            (Shown(kind), _) => {
                let (Some(arg), Some((base, name))) = (kind.arg(v), desk.split_once("/$")) else { return vec![] };
                let own = one(&format!("{base}/{name}"), arg);
                if self.is(&format!("{base}/clink"), "0") {
                    return vec![own];
                }
                // It shows its source's name and colour. Its own two are shown from now on, so the other one must stay what it was.
                let other = if name == "name" { "col" } else { "name" };
                let Some(kept) = self.seen.get(&format!("{base}/${other}")) else { return vec![] };
                vec![one(&format!("{base}/{other}"), osc::text(kept.clone())), own, one(&format!("{base}/clink"), OscType::Int(0)), osc::message(&format!("{base}/clink"), vec![])]
            }
            _ => kind.arg(v).map(|arg| one(&desk, arg)).into_iter().collect(),
        }
    }
    fn decode(&mut self, bytes: &[u8]) -> Option<Vec<Event>> {
        let msg = osc::parse(bytes)?;
        let said = Said::from(&msg)?;
        if msg.addr == "/?" || msg.addr == "/*" {
            // Firmware 3.1 introduces itself at the address of its error messages.
            let who = who(&said.text);
            self.turn += who.is_some() as usize;
            return Some(who.into_iter().collect());
        }
        if let Some((sent, at)) = self.tags.get_mut().get(&msg.addr) {
            if at.elapsed() > TAGS_SETTLE {
                self.tags.get_mut().remove(&msg.addr);
            } else if *sent != said.text {
                return Some(vec![]);
            }
        }
        let mut out = vec![];
        let mut other_model = false;
        if !TABLE.desk.contains_key(&msg.addr) && msg.addr != ACTIVE && said.real.is_none() && said.text.contains('=') {
            // All settings of a node as one text. They are remembered first, because some only make sense together.
            let parts: Vec<(String, &str)> = said.text.split(',').filter_map(|p| p.split_once('=')).filter(|(k, _)| *k != "tags").map(|(k, v)| (format!("{}/{k}", msg.addr), v.trim_matches(['\'', '"']))).collect();
            for (a, v) in &parts {
                other_model |= self.keep(a, v);
            }
            for (a, v) in &parts {
                self.events(a, &Said { text: v.to_string(), real: None }, true, &mut out);
            }
            out.dedup();
        } else {
            other_model = self.keep(&msg.addr, &said.text);
            self.events(&msg.addr, &said, false, &mut out);
        }
        if other_model {
            // After a scene, a move from an old value could open a closed fader. Another model only changes its own section.
            out.push(Event::Reload { hold: [SCENE, ACTIVE].contains(&msg.addr.as_str()) });
        }
        Some(out)
    }

    fn writable(&self, a: &str) -> bool {
        plain_address(a) && (control_at(a).is_some() || plugin_at(a).is_some() || TABLE.page.get(a).is_some_and(|i| !TABLE.rows[*i].fixed))
    }
    fn readable(&self, a: &str) -> bool {
        self.writable(a) || TABLE.page.contains_key(a)
    }
    fn unproven(&self, addr: &str) -> bool {
        addr == POINTED
    }
    fn longest_name(&self) -> usize {
        16
    }
    fn replaces(&self, changed: &str) -> Option<String> {
        let section = changed.strip_suffix("/type").filter(|a| a.starts_with("/fx/")).or_else(|| changed.strip_suffix("/model"))?;
        Some(format!("{section}/par/"))
    }
    /// {"snap": ["load", 5]}. The desk is first told the number and then to go, so a lost number would load another scene. That is why it must be read back.
    /// Also for the recorders: {"play": ["usb", "skip", 1]} or -1, {"play": ["card1", "session", 3]}, {"play": ["card2", "marker", 5]} and {"play": ["card1", "mark"]}, which sets a marker.
    fn order(&self, v: &Value) -> Option<Order> {
        if let Some(what) = v["play"][0].as_str() {
            let (op, n) = (v["play"][1].as_str()?, v["play"][2].as_i64());
            let (addr, arg, again) = if what == "usb" {
                let to = match (op, n) {
                    ("skip", Some(1)) => "NEXT",
                    ("skip", Some(-1)) => "PREV",
                    _ => return None,
                };
                ("/play/$action".to_string(), osc::text(to), vec!["/-stat/play/state".into(), "/-stat/play/song".into(), "/-stat/play/file".into(), "/-stat/play/length".into()])
            } else {
                let card = ["card1", "card2"].iter().position(|c| *c == what)? + 1;
                let numbered = n.filter(|n| (1..=100).contains(n)).map(|n| n as i32);
                let (name, arg) = match op {
                    "session" => ("opensession", numbered?),
                    "marker" => ("gotomarker", numbered?),
                    "mark" => ("setmarker", 1),
                    _ => return None,
                };
                (format!("/cards/wlive/{card}/$ctl/{name}"), OscType::Int(arg), ["session", "length", "markers", "marker", "time"].map(|k| format!("/-stat/card{card}/{k}")).to_vec())
            };
            return Some(Order { first: vec![], send: vec![osc::message(&addr, vec![arg])], only_if: vec![], then: Then::ReadAgain(again) });
        }
        let n = v["snap"][1].as_i64().filter(|n| v["snap"][0] == "load" && (1..1000).contains(n))?;
        Some(Order {
            first: vec![osc::message(NEXT_SCENE, vec![OscType::Int(n as i32)])],
            only_if: vec![(WANTED.into(), json!(n))],
            send: vec![osc::message("/$ctl/lib/$action", vec![osc::text("GO")])],
            then: Then::Reload { hold: true },
        })
    }

    fn meter_port(&self) -> Option<u16> {
        Some(2222)
    }
    /// All in one report: on firmware 3.1 a new request replaces the one before it, whatever its number. Asking only for the report's number again makes the desk go on.
    /// The effects come last, because nobody has checked their size on a desk, and a wrong one would shift what follows.
    fn ask_meters(&self, to: u16, first: bool) -> Vec<u8> {
        let mut data = vec![];
        if first {
            data.push(0xd3);
            data.extend(to.to_be_bytes());
        }
        data.extend([0xd4, 0, 0, 0, 1]);
        if first {
            data.push(0xdc);
            for (kind, n, _) in METERED.iter().chain(&[(0xaa, 0, "rta"), (0xa6, RACKS, "fx")]) {
                data.push(*kind);
                data.extend(0..*n as u8);
            }
            data.push(0xde);
        }
        on_meter_channel(&data)
    }
    /// Set 1: left and right of every strip, before the fader for inputs. Set 2: what the 40 gates take away, then every compressor. Set 3: in and out of the racks. Set 4: the spectrum.
    /// One packet has 1780 bytes, so it travels in two pieces, which the system puts together again. Losing one costs a picture of 50 ms.
    fn meters(&self, packet: &[u8]) -> Vec<Vec<u8>> {
        let Some((report, data)) = packet.split_first_chunk::<4>() else { return vec![] };
        let words: Vec<i16> = data.chunks_exact(2).map(|w| i16::from_be_bytes([w[0], w[1]])).collect();
        let set = |id: u8, list: &mut dyn Iterator<Item = i16>| [id, 1, 0, 0].into_iter().chain(list.flat_map(i16::to_le_bytes)).collect::<Vec<u8>>();
        let Some((strips, rest)) = words.split_at_checked(STRIPS * 8).filter(|_| u32::from_be_bytes(*report) == 1) else { return vec![] };
        let strips: Vec<(&[i16], &str, usize)> = strips.chunks(8).zip(METERED.iter().flat_map(|(_, n, name)| (1..=*n).map(move |i| (*name, i)))).map(|(w, (name, i))| (w, name, i)).collect();
        // 256 is the most that the loaded model takes away: 60 dB for the standard gate, 20 for most others. Seen on a desk: more is taken away as the number goes up. The sign doesn't matter here.
        let taken = |w: i16, full: i32| (-(w as i32).abs() * full).clamp(i16::MIN as i32, 0) as i16;
        let gate = |i: usize| if ["GATE", "DUCK"].iter().any(|m| self.is(&format!("/ch/{i}/gate/mdl"), m)) { 60 } else { 20 };
        let mut sets = vec![
            set(1, &mut strips.iter().flat_map(|(w, name, _)| if matches!(*name, "ch" | "aux") { [w[0], w[1]] } else { [w[2], w[3]] })),
            set(2, &mut strips.iter().take(40).map(|(w, _, i)| taken(w[5], gate(*i))).chain(strips.iter().map(|(w, ..)| taken(w[7], 20)))),
        ];
        let Some((bands, racks)) = rest.split_at_checked(BANDS) else { return sets };
        // The page wants 100 points from 20 Hz to 20 kHz. Each takes the highest of the bands nearest to it, so that no peak gets lost.
        let wide = 12.0 * 1000f32.log2() / 100.0;
        let nearest = |i: usize| ((i as f32 - 0.5) * wide).ceil().max(0.0) as usize..=if i == 99 { BANDS - 1 } else { ((i as f32 + 0.5) * wide) as usize };
        sets.push(set(4, &mut (0..100).filter_map(|i| bands.get(nearest(i))?.iter().max()).map(|w| w.saturating_mul(2))));
        if racks.len() == RACKS * 10 {
            sets.push(set(3, &mut racks.chunks(10).flat_map(|w| w[..4].iter().copied())));
        }
        sets
    }
    /// Another source brings another name and colour along, and a mute can silence more than its own strip.
    fn also_changes(&self, changed: &str, other: &str) -> bool {
        if let Some(strip) = other.strip_suffix("/mix/silent") {
            return changed.starts_with("/config/mute/") || changed.starts_with("/dca/") && changed.ends_with("/on") || ["/mix/on", "/grp/dca", "/grp/mute"].iter().any(|s| changed.strip_suffix(s) == Some(strip));
        }
        let base = |a: &str, names: [&str; 2]| names.iter().find_map(|n| a.strip_suffix(n).map(String::from));
        base(changed, ["/config/source", "/config/link"]).is_some_and(|b| base(other, ["/config/name", "/config/color"]) == Some(b))
    }
}

/// "WING,192.168.1.71,PGM,ngc-full,NO_SERIAL,1.07.2-…". The name may hold a comma, so the rest is counted from the end.
fn who(text: &str) -> Option<Event> {
    let p: Vec<&str> = text.strip_prefix("WING,")?.split(',').collect();
    let model = p.len().checked_sub(3).filter(|m| *m > 0)?;
    let shown = match p[model] {
        "ngc-full" | "wing" | "wing-fullsize" | "wing-bk" => "WING",
        "wing-compact" => "WING Compact",
        "wing-rack" => "WING Rack",
        other => other,
    };
    Some(Event::Who { name: p[1..model].join(","), model: shown.into() })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wing(known: &[(&str, &str)]) -> Wing {
        Wing { seen: known.iter().map(|(a, v)| (a.to_string(), v.to_string())).collect(), ..Wing::default() }
    }
    fn hear(w: &mut Wing, addr: &str, args: Vec<OscType>) -> Vec<Event> {
        w.decode(&osc::message(addr, args)).unwrap()
    }
    fn real(text: &str, x: f32) -> Vec<OscType> {
        vec![osc::text(text), OscType::Float(0.0), OscType::Float(x)]
    }
    fn value(a: &str, v: Val) -> Vec<Event> {
        vec![Event::Value(a.into(), v)]
    }
    fn sent(w: &Wing, a: &str, v: Val) -> Vec<(String, OscType)> {
        w.write(a, &v).iter().map(|b| osc::parse(b).unwrap()).filter(|m| !m.args.is_empty()).map(|m| (m.addr, m.args[0].clone())).collect()
    }
    fn msg(a: &str, v: OscType) -> (String, OscType) {
        (a.into(), v)
    }

    #[test]
    fn meters_are_asked_for_as_documented() {
        // The document's own examples, and its rule for data that looks like a change of channel.
        assert_eq!(on_meter_channel(&[0xd3, 0x37, 0x37]), [0xdf, 0xd3, 0xd3, 0x37, 0x37, 0xdf, 0xd1]);
        assert_eq!(on_meter_channel(&[0xd4, 0, 0, 0, 2, 0xdc, 0xa0, 1, 0xde]), [0xdf, 0xd3, 0xd4, 0, 0, 0, 2, 0xdc, 0xa0, 1, 0xde, 0xdf, 0xd1]);
        assert_eq!(on_meter_channel(&[0xd7, 2, 0xdf, 0xaf, 0x0e, 2])[2..8], [0xd7, 2, 0xdf, 0xaf, 0x0e, 2]);
        assert_eq!(on_meter_channel(&[0xd7, 2, 0xdf, 0xdf, 0x0e, 2])[2..8], [0xd7, 2, 0xdf, 0xdf, 0x0e, 2]);
        assert_eq!(on_meter_channel(&[0xd7, 2, 0xdf, 0xd1, 0x0e, 2])[2..9], [0xd7, 2, 0xdf, 0xde, 0xd1, 0x0e, 2]);
        assert_eq!(on_meter_channel(&[0xd3, 0x12, 0xdf]), [0xdf, 0xd3, 0xd3, 0x12, 0xdf, 0xde, 0xdf, 0xd1]);
        let w = Wing::default();
        assert_eq!(w.ask_meters(0, false), [0xdf, 0xd3, 0xd4, 0, 0, 0, 1, 0xdf, 0xd1]);
        let first = w.ask_meters(0x3737, true);
        assert_eq!((&first[..13], &first[first.len() - 4..]), (&[0xdf, 0xd3, 0xd3, 0x37, 0x37, 0xd4, 0, 0, 0, 1, 0xdc, 0xa0, 0][..], &[15, 0xde, 0xdf, 0xd1][..]));
        // Only one collection, because on a desk a second one replaces the first. The spectrum has no number behind it.
        assert_eq!(first.iter().filter(|b| **b == 0xdc).count(), 1);
        assert!(first.windows(4).any(|w| w == [7, 0xaa, 0xa6, 0]));
    }

    #[test]
    fn meters_are_read_and_rubbish_is_not() {
        let w = wing(&[("/ch/2/gate/mdl", "GATE"), ("/ch/3/gate/mdl", "E88")]);
        let packet = |report: u8, words: &[i16]| [0, 0, 0, report].into_iter().chain(words.iter().flat_map(|x| x.to_be_bytes())).collect::<Vec<u8>>();
        let at = |set: &[u8], i: usize| i16::from_le_bytes([set[4 + i * 2], set[5 + i * 2]]);
        let mut words = vec![0i16; STRIPS * 8];
        words[8..16].copy_from_slice(&[-2560, -5120, 1, 2, 3, 128, 4, -128]); // channel 2
        words[16 + 5] = 128; // the gate of channel 3
        words[48 * 8..48 * 8 + 4].copy_from_slice(&[1, 2, -256, -512]); // bus 1
        let sets = w.meters(&packet(1, &words));
        assert_eq!((sets.len(), &sets[0][..4], sets[0].len(), sets[1].len()), (2, &[1, 1, 0, 0][..], 4 + 76 * 4, 4 + (40 + 76) * 2));
        assert_eq!((at(&sets[0], 2), at(&sets[0], 3), at(&sets[0], 96), at(&sets[0], 97)), (-2560, -5120, -256, -512));
        assert_eq!((at(&sets[1], 1), at(&sets[1], 2), at(&sets[1], 41)), (-30 * 256, -10 * 256, -10 * 256));
        // The spectrum: 1/128 dB in, 1/256 dB out, and every band shows up near where it belongs.
        let whole = |bands: &[i16]| packet(1, &words.iter().copied().chain(bands.iter().copied()).chain(0..160).collect::<Vec<_>>());
        let sets = w.meters(&whole(&[-1280; BANDS]));
        assert_eq!((sets.len(), sets[2][0], sets[2].len(), at(&sets[2], 0), at(&sets[2], 99)), (4, 4, 4 + 200, -2560, -2560));
        assert_eq!((sets[3][0], at(&sets[3], 3), at(&sets[3], 4)), (3, 3, 10));
        for band in 0..BANDS {
            let mut bands = [i16::MIN; BANDS];
            bands[band] = -128;
            let sets = w.meters(&whole(&bands));
            let peak: Vec<usize> = (0..100).filter(|i| at(&sets[2], *i) == -256).collect();
            let hz = 20.0 * 2f32.powf(band as f32 / 12.0);
            assert!(peak.len() == 1 && (20.0 * 1000f32.powf(peak[0] as f32 / 100.0) / hz).log2().abs() < 0.06, "{band} {peak:?}");
        }
        // Effects of another size than documented don't cost the rest.
        assert_eq!(w.meters(&whole(&[0; BANDS])[..1800 - 100]).iter().map(|s| s[0]).collect::<Vec<_>>(), [1, 2, 4]);
        let racks: Vec<i16> = (0..160).collect();
        for bad in [vec![], vec![0, 0], packet(1, &racks), packet(2, &words), packet(1, &words)[..100].to_vec()] {
            assert!(w.meters(&bad).is_empty());
        }
    }

    #[test]
    fn a_scene_is_only_loaded_after_its_number_was_read_back() {
        let order = Wing::default().order(&json!({"snap": ["load", 12]})).unwrap();
        let said = |m: &[Vec<u8>]| m.iter().map(|b| osc::parse(b).unwrap()).map(|m| (m.addr, m.args[0].clone())).collect::<Vec<_>>();
        assert_eq!((said(&order.first), said(&order.send)), (vec![msg("/$ctl/lib/$actionidx", OscType::Int(12))], vec![msg("/$ctl/lib/$action", osc::text("GO"))]));
        assert_eq!((order.only_if, order.then), (vec![(WANTED.into(), json!(12))], Then::Reload { hold: true }));
        assert_eq!(hear(&mut Wing::default(), NEXT_SCENE, vec![osc::text("12"), OscType::Float(0.1), OscType::Int(12)]), value(WANTED, Val::Int(12)));
        assert!(!Wing::default().writable(WANTED));
        for bad in [json!({"snap": ["load", 0]}), json!({"snap": ["load", 1000]}), json!({"snap": ["save", 1]}), json!({"snap": ["load", 1.5]}), json!({})] {
            assert!(Wing::default().order(&bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn it_says_who_it_is() {
        let who = |name: &str, model: &str| vec![Event::Who { name: name.into(), model: model.into() }];
        let mut w = Wing::default();
        assert_eq!(hear(&mut w, "/?", vec![osc::text("WING,192.168.1.71,PGM,ngc-full,NO_SERIAL,1.07.2-40-g1b1b292b:develop")]), who("PGM", "WING"));
        assert_eq!(hear(&mut w, "/*", vec![osc::text("WING,10.0.0.1,Left, right,wing-rack,S1,3.1")]), who("Left, right", "WING Rack"));
        assert_eq!(hear(&mut w, "/*", vec![osc::text("WING,10.0.1.5,FOH,wing-fullsize,0000,3.1-0-g9f314617:release")]), who("FOH", "WING"));
        for no in ["OK", "NODE NOT FOUND", "WING,", "WING,1,2", ""] {
            assert_eq!(hear(&mut w, "/*", vec![osc::text(no)]), vec![], "{no}");
        }
    }

    #[test]
    fn real_values_become_the_pages_scale_and_back() {
        let mut w = Wing::default();
        assert_eq!(hear(&mut w, "/ch/1/fdr", real("-3.0", -3.0)), value("/ch/01/mix/fader", Val::Float(0.675)));
        assert_eq!(hear(&mut w, "/ch/1/fdr", real("-oo", -144.0)), value("/ch/01/mix/fader", Val::Float(0.0)));
        assert_eq!(hear(&mut w, "/bus/16/mute", vec![osc::text("1"), OscType::Float(1.0), OscType::Int(1)]), value("/bus/16/mix/on", Val::Int(0)));
        // The number of a whole one can count from its lowest value, so the text decides.
        assert_eq!(hear(&mut w, "/dca/2/col", vec![osc::text("9"), OscType::Float(0.0), OscType::Int(8)]), value("/dca/02/config/color", Val::Int(1)));
        assert_eq!(sent(&w, "/ch/40/mix/fader", Val::Float(0.75)), [msg("/ch/40/fdr", OscType::Float(0.0))]);
        assert_eq!(sent(&w, "/ch/40/mix/fader", Val::Float(0.0)), [msg("/ch/40/fdr", OscType::Float(-144.0))]);
        assert_eq!(sent(&w, "/main/01/mix/on", Val::Int(0)), [msg("/main/1/mute", OscType::Int(1))]);
        assert_eq!(sent(&w, "/auxin/08/mix/16/pan", Val::Float(0.5)), [msg("/aux/8/send/16/pan", OscType::Float(0.0))]);
        assert_eq!(sent(&w, "/config/mute/8", Val::Int(1)), [msg("/mgrp/8/mute", OscType::Int(1))]);
        // −1 would toggle on the desk.
        assert!(sent(&w, "/config/mute/8", Val::Int(-1)).is_empty() && sent(&w, "/ch/01/mix/on", Val::Int(2)).is_empty());
        assert_eq!(sent(&w, "/dca/01/config/name", Val::Text("Drums and bass".into())), [msg("/dca/1/name", osc::text("Drums an"))]);
        // Everything comes back as it was sent.
        for (i, row) in TABLE.rows.iter().enumerate() {
            for v in [Val::Float(0.0), Val::Float(0.4), Val::Float(1.0), Val::Int(0), Val::Int(1)] {
                if let Some(arg) = row.kind.arg(&v) {
                    let said = Said::from(&OscMessage { addr: String::new(), args: vec![arg] }).unwrap();
                    match (row.kind.val(&said), v, &row.kind) {
                        (Some(Val::Float(a)), Val::Float(b), Num { whole: false, min, max, from, to, .. }) if *min == from.min(*to) && *max == from.max(*to) => assert!((a - b).abs() < 1e-4, "{} {a} {b}", row.page),
                        (Some(a @ Val::Int(_)), b, _) => assert_eq!(a, b, "{}", row.page),
                        (None, ..) => panic!("{} can't read what it writes, row {i}", row.page),
                        _ => {}
                    }
                }
            }
        }
    }

    #[test]
    fn controls_only_count_for_the_model_they_belong_to() {
        let mut w = Wing::default();
        let thr = || real("-40.0", -40.0);
        assert_eq!(hear(&mut w, "/ch/3/gate/thr", thr()), vec![]);
        assert!(sent(&w, "/ch/03/gate/thr", Val::Float(0.1)).is_empty());
        assert_eq!(osc::parse(&w.read("/ch/03/gate/thr").unwrap()).unwrap().addr, "/ch/3/gate/mdl");
        assert_eq!(hear(&mut w, "/ch/3/gate/mdl", vec![osc::text("GATE")]), value("/ch/03/gate/model", Val::Int(0)));
        assert_eq!(hear(&mut w, "/ch/3/gate/thr", thr()), value("/ch/03/gate/thr", Val::Float(0.5)));
        assert_eq!(osc::parse(&w.read("/ch/03/gate/thr").unwrap()).unwrap().addr, "/ch/3/gate/thr");
        assert_eq!(sent(&w, "/ch/03/gate/thr", Val::Float(0.5)), [msg("/ch/3/gate/thr", OscType::Float(-40.0))]);
        // Another model: everything is read again, and the threshold is unknown.
        assert!(hear(&mut w, "/ch/3/gate/mdl", vec![osc::text("LA")]).contains(&Event::Reload { hold: false }));
        assert_eq!(hear(&mut w, "/ch/3/gate/thr", thr()), vec![]);
        // A value the document rules out is not shown.
        let mut w = wing(&[("/ch/1/dyn/mdl", "COMP")]);
        assert_eq!(hear(&mut w, "/ch/1/dyn/thr", real("5", 5.0)), vec![]);
        assert_eq!(hear(&mut w, "/ch/1/dyn/ratio", real("2.5", 2.5)), value("/ch/01/dyn/ratio", Val::Int(6)));
    }

    #[test]
    fn another_scene_means_reading_everything_again() {
        let mut w = Wing::default();
        let mut heard = |n: &str| hear(&mut w, SCENE, vec![osc::text(n), OscType::Float(0.0), OscType::Int(0)]);
        assert_eq!([heard("3"), heard("3"), heard("4")], [vec![], vec![], vec![Event::Reload { hold: true }]]);
        assert!(!w.writable(SCENE));
        // A snapshot that isn't in the show leaves that number alone.
        let mut heard = |file: &str| hear(&mut w, ACTIVE, vec![osc::text(file)]);
        assert_eq!([heard("I:/a.snap"), heard("I:/a.snap"), heard("I:/Band=2.snap")], [vec![], vec![], vec![Event::Reload { hold: true }]]);
        assert!(w.keep_alive().contains(&osc::message(ACTIVE, vec![])));
    }

    #[test]
    fn groups_are_tags_and_the_users_own_tags_stay() {
        let mut w = Wing::default();
        let tags = |t: &str| vec![osc::text(t)];
        let (dca, mute) = ("/ch/01/grp/dca", "/ch/01/grp/mute");
        let both = |d, m| vec![Event::Value(dca.into(), Val::Int(d)), Event::Value(mute.into(), Val::Int(m))];
        assert!(sent(&w, dca, Val::Int(1)).is_empty()); // not read yet
        // Tags that only look like groups are the user's own.
        assert_eq!(hear(&mut w, "/ch/1/tags", tags("Vox #D2,#D7,TALKA.ON,#M1,#D17,#M9,#D16")), both(1 << 6 | 1 << 15, 1));
        assert_eq!(sent(&w, dca, Val::Int(1 << 15 | 1)), [msg("/ch/1/tags", osc::text("Vox #D2,TALKA.ON,#M1,#D17,#M9,#D16,#D1"))]);
        // The next one builds on what was just sent, not on what was read.
        assert_eq!(sent(&w, mute, Val::Int(0b10)), [msg("/ch/1/tags", osc::text("Vox #D2,TALKA.ON,#D17,#M9,#D16,#D1,#M2"))]);
        // An answer from before that doesn't count, and one that knows of it does.
        assert_eq!(hear(&mut w, "/ch/1/tags", tags("Vox #D2,TALKA.ON,#M1,#D17,#M9,#D16,#D1")), vec![]);
        assert_eq!(hear(&mut w, "/ch/1/tags", tags("Vox #D2,TALKA.ON,#D17,#M9,#D16,#D1,#M2")), both(1 << 15 | 1, 2));
        assert_eq!(hear(&mut w, "/ch/1/tags", tags("")), vec![]);
        assert_eq!(sent(&w, mute, Val::Int(0)), [msg("/ch/1/tags", osc::text("Vox #D2,TALKA.ON,#D17,#M9,#D16,#D1"))]);
        // Later the desk is right again, whatever was sent. It is asked without waiting for its turn.
        let asked = |w: &Wing| w.probe().contains(&osc::message("/ch/1/tags", vec![]));
        w.turn = 1;
        assert!(!asked(&w));
        w.tags.get_mut().get_mut("/ch/1/tags").unwrap().1 -= TAGS_SETTLE * 2;
        assert!(asked(&w));
        assert_eq!(hear(&mut w, "/ch/1/tags", tags("")), both(0, 0));
        assert_eq!(sent(&w, dca, Val::Int(0b100)), [msg("/ch/1/tags", osc::text("#D3"))]);
        assert_eq!(sent(&w, dca, Val::Int(0)), [msg("/ch/1/tags", osc::text(""))]);
        for (a, bits) in [(dca, 1 << 16), (mute, 1 << 8), (dca, -1)] {
            assert!(sent(&w, a, Val::Int(bits)).is_empty(), "{a} {bits}");
        }
        // 80 bytes fit, one more doesn't, and an accent counts for two.
        for (own, fits) in [("x".repeat(76), true), ("x".repeat(77), false), ("é".repeat(38), true), ("é".repeat(39), false)] {
            let w = wing(&[("/mtx/8/tags", &own)]);
            let want = if fits { vec![msg("/mtx/8/tags", osc::text(format!("{own},#D1")))] } else { vec![] };
            assert_eq!(sent(&w, "/mtx/08/grp/dca", Val::Int(1)), want);
        }
        assert!(!w.readable("/dca/01/grp/mute") && w.also_changes(dca, "/ch/01/mix/silent") && !w.also_changes(dca, "/ch/02/mix/silent"));
        // Only tags that were shown are read again, but all of those.
        let mut w = wing(&[("/ch/1/tags", ""), ("/bus/16/tags", ""), ("/mtx/8/tags", "")]);
        let mut asked = HashSet::new();
        for _ in 0..10 {
            asked.extend(w.probe());
            hear(&mut w, "/?", vec![osc::text("WING,1.2.3.4,A,wing,B,C")]);
        }
        assert!(["/ch/1/tags", "/bus/16/tags", "/mtx/8/tags"].iter().all(|a| asked.contains(&osc::message(a, vec![]))));
        assert_eq!(asked.len(), 1 + 48 * 3 + 3);
    }

    #[test]
    fn the_analyser_is_looked_at_and_only_pointed_as_an_unproven_control() {
        let mut w = Wing::default();
        // A whole number comes with its lowest value taken off, so the text counts.
        assert_eq!(hear(&mut w, "/cfg/rta/$src", vec![osc::text("2"), OscType::Float(0.0133), OscType::Int(1)]), value("/-stat/rta/source", Val::Int(2)));
        assert_eq!(hear(&mut w, "/cfg/rta/$tap", vec![osc::text("POSTEQ")]), value("/-stat/rta/pos", Val::Int(4)));
        assert!(w.readable("/-stat/rta/pos") && !w.writable("/-stat/rta/pos") && !w.unproven("/-stat/rta/pos"));
        // The strip goes to another address than the one it is read at, and only with the unproven controls on.
        assert!(w.writable(POINTED) && w.unproven(POINTED) && !w.unproven("/ch/01/mix/fader"));
        assert_eq!(sent(&w, POINTED, Val::Int(49)), [msg("/cfg/rta/rtasrc", OscType::Int(49))]);
        assert_eq!(w.write(POINTED, &Val::Int(49)).len(), 2); // and asks what it listens to now
        for bad in [Val::Int(0), Val::Int(77), Val::Int(-1), Val::Float(0.5)] {
            assert!(w.write(POINTED, &bad).is_empty(), "{bad:?}");
        }
    }

    #[test]
    fn whether_a_dcas_mute_mutes_its_strips_is_one_switch_for_the_desk() {
        let mut w = Wing::default();
        assert_eq!(hear(&mut w, "/cfg/dcamgrp", vec![osc::text("1"), OscType::Float(1.0), OscType::Int(1)]), value("/config/dcamute", Val::Int(1)));
        assert_eq!(sent(&w, "/config/dcamute", Val::Int(0)), [msg("/cfg/dcamgrp", OscType::Int(0))]);
        assert!(w.writable("/config/dcamute") && !w.unproven("/config/dcamute"));
    }

    #[test]
    fn a_sends_pan_can_follow_the_strip() {
        let mut w = Wing::default();
        assert_eq!(hear(&mut w, "/ch/3/send/12/plink", vec![osc::text("1"), OscType::Float(1.0), OscType::Int(1)]), value("/ch/03/mix/12/panlink", Val::Int(1)));
        assert_eq!(sent(&w, "/ch/03/mix/12/panlink", Val::Int(0)), [msg("/ch/3/send/12/plink", OscType::Int(0))]);
        assert_eq!(sent(&w, "/auxin/08/mtx/02/panlink", Val::Int(1)), [msg("/aux/8/send/MX2/plink", OscType::Int(1))]);
        // Buses and mains have no pan on their sends.
        assert!(!w.readable("/bus/01/mix/02/panlink") && !w.readable("/main/1/mtx/01/panlink") && !w.unproven("/ch/03/mix/12/panlink"));
    }

    #[test]
    fn every_inputs_source_is_read_again_in_ten_turns() {
        assert_eq!(Wing::default().probe().len(), 1); // an address that may not be a WING is only asked who it is
        let mut w = wing(&[("/ch/1/clink", "1")]);
        assert_eq!(w.probe(), w.probe()); // the server asks for it far more often than it sends it
        let mut asked = std::collections::HashSet::new();
        for _ in 0..10 {
            asked.extend(w.probe());
            hear(&mut w, "/?", vec![osc::text("WING,1.2.3.4,A,wing,B,C")]);
        }
        assert_eq!(asked.len(), 1 + 48 * 3);
        assert!(asked.contains(&osc::message("/aux/8/in/conn", vec![osc::text("*")])));
    }

    #[test]
    fn eq_bands_are_the_pages_bands() {
        let mut w = wing(&[("/ch/1/eq/mdl", "STD"), ("/main/2/eq/mdl", "std")]);
        assert_eq!(hear(&mut w, "/ch/1/eq/1g", real("0.0", 0.0)), [Event::Value("/ch/01/eq/2/type".into(), Val::Int(0)), Event::Value("/ch/01/eq/2/g".into(), Val::Float(0.5))]);
        assert_eq!(hear(&mut w, "/ch/1/eq/heq", vec![osc::text("SHV")]), value("/ch/01/eq/6/type", Val::Int(2)));
        assert_eq!(sent(&w, "/main/02/eq/8/type", Val::Int(12)), [msg("/main/2/eq/heq", osc::text("LR24"))]);
        assert_eq!(sent(&w, "/ch/01/eq/1/f", Val::Float(1.0)), [msg("/ch/1/eq/lf", OscType::Float(2000.0))]);
        // No low cut on a channel's EQ, no high shelf on the lowest band, and a bell stays a bell.
        for (a, v) in [("/ch/01/eq/1/type", 3), ("/ch/01/eq/1/type", 2), ("/ch/01/eq/2/type", 1)] {
            assert!(sent(&w, a, Val::Int(v)).is_empty(), "{a} {v}");
        }
    }

    #[test]
    fn a_new_models_controls_wait_until_the_desk_says_which_one_it_has() {
        let asked = |w: &Wing, a: &str| osc::parse(&w.read(a).unwrap()).unwrap().addr;
        let index = |list: Vec<&'static str>, code: &str| Val::Int(list.iter().position(|c| *c == code).unwrap() as i32);
        let mut w = wing(&[("/fx/1/mdl", "HALL"), ("/ch/1/gate/mdl", "E88")]);
        assert_eq!((asked(&w, "/fx/1/par/05"), asked(&w, "/ch/01/gate/par/01")), ("/fx/1/mult".into(), "/ch/1/gate/thr".into()));
        assert_eq!((w.replaces("/fx/1/type"), w.replaces("/ch/01/gate/model"), w.replaces("/ch/01/eq/1/type")), (Some("/fx/1/par/".into()), Some("/ch/01/gate/par/".into()), None));
        assert_eq!(sent(&w, "/fx/1/type", index(models_for(1), "ROOM")), [msg("/fx/1/mdl", osc::text("ROOM"))]);
        assert_eq!(asked(&w, "/fx/1/par/05"), "/fx/1/mdl");
        assert!(sent(&w, "/fx/1/par/05", Val::Float(0.5)).is_empty());
        assert!(hear(&mut w, "/fx/1/damp", real("5000", 0.5)).is_empty());
        assert_eq!(hear(&mut w, "/fx/1/mdl", vec![osc::text("ROOM")]).last(), Some(&Event::Reload { hold: false }));
        assert_eq!(asked(&w, "/fx/1/par/05"), "/fx/1/mult");
        // Also if the change got lost: then the old controls count again.
        w.write("/ch/01/gate/model", &Val::Int(0));
        assert_eq!(asked(&w, "/ch/01/gate/par/01"), "/ch/1/gate/mdl");
        hear(&mut w, "/ch/1/gate/mdl", vec![osc::text("E88")]);
        assert_eq!(asked(&w, "/ch/01/gate/par/01"), "/ch/1/gate/thr");
    }

    #[test]
    fn the_gates_mode_is_two_settings_on_the_desk() {
        let mut w = Wing::default();
        let all = hear(&mut w, "/ch/1/gate", vec![osc::text("on=0,mdl=GATE,thr=-40.0,ratio='1:3',")]);
        assert_eq!(all, [Event::Value("/ch/01/gate/on".into(), Val::Int(0)), Event::Value("/ch/01/gate/mode".into(), Val::Int(1))]);
        assert_eq!(sent(&w, "/ch/01/gate/mode", Val::Int(3)), [msg("/ch/1/gate/ratio", osc::text("gate"))]);
        assert_eq!(sent(&w, "/ch/01/gate/mode", Val::Int(4)), [msg("/ch/1/gate/mdl", osc::text("DUCK"))]);
        assert_eq!(hear(&mut w, "/ch/1/gate/mdl", vec![osc::text("DUCK")])[1..], [Event::Value("/ch/01/gate/mode".into(), Val::Int(4)), Event::Reload { hold: false }]);
        assert_eq!(sent(&w, "/ch/01/gate/mode", Val::Int(0)), [msg("/ch/1/gate/mdl", osc::text("GATE")), msg("/ch/1/gate/ratio", osc::text("1:2"))]);
        assert!(sent(&wing(&[("/ch/1/gate/mdl", "LA")]), "/ch/01/gate/mode", Val::Int(4)).is_empty());
    }

    #[test]
    fn a_source_is_a_group_and_a_number_and_goes_out_in_one_message() {
        let mut w = Wing::default();
        let at = |i| value("/ch/01/config/source", Val::Int(i));
        assert_eq!(hear(&mut w, "/ch/1/in/conn", vec![osc::text("grp=A,in=5,altgrp=OFF,altin=1,")])[..1], at(24 + 8 + 5));
        assert_eq!(sent(&w, "/ch/01/config/source", Val::Int(37)), [msg("/ch/1/in/conn", osc::text("grp=A,in=5"))]);
        assert_eq!(hear(&mut w, "/ch/1/in/conn/grp", vec![osc::text("OFF")]), at(0));
        // Something we can't name must not leave the old one standing: its 48 V would be shown.
        assert_eq!(hear(&mut w, "/ch/1/in/conn/grp", vec![osc::text("NEW")]), at(505));
        assert!(sent(&w, "/ch/01/config/source", Val::Int(505)).is_empty() && sent(&w, "/ch/01/config/source", Val::Int(-1)).is_empty());
        for outputs in [false, true] {
            let last = source_number("?", "1", outputs);
            for i in 0..last {
                let (g, n) = source_name(i, outputs).unwrap();
                assert_eq!(source_number(g, &n.to_string(), outputs), i);
            }
            assert_eq!(source_name(last, outputs), None);
        }
        assert_eq!(hear(&mut w, "/io/out/LCL/2", vec![osc::text("grp=MON,in=4,")]), value("/outputs/LCL/02/src", Val::Int(540)));
        assert_eq!((TABLE.page["/headamp/167/phantom"], &TABLE.rows[TABLE.page["/headamp/024/gain"]].desk[..]), (TABLE.page["/headamp/167/phantom"], "/io/in/A/1/g"));
        assert_eq!(TABLE.rows[TABLE.page["/headamp/167/phantom"]].desk, "/io/in/C/48/vph");
    }

    #[test]
    fn a_borrowed_name_becomes_its_own_without_losing_the_colour() {
        let mut w = Wing::default();
        let name = || Val::Text("Vox".into());
        assert!(sent(&w, "/ch/01/config/name", name()).is_empty()); // the colour isn't known yet
        hear(&mut w, "/ch/1/$col", vec![osc::text("14")]);
        assert_eq!(sent(&w, "/ch/01/config/name", name()), [msg("/ch/1/col", osc::text("14")), msg("/ch/1/name", osc::text("Vox")), msg("/ch/1/clink", OscType::Int(0))]);
        assert_eq!(hear(&mut w, "/ch/1/name", vec![osc::text("Hidden")]), vec![]);
        hear(&mut w, "/ch/1/clink", vec![osc::text("0")]);
        assert_eq!(hear(&mut w, "/ch/1/name", vec![osc::text("Shown")]), value("/ch/01/config/name", Val::Text("Shown".into())));
        assert_eq!(sent(&w, "/ch/01/config/name", name()), [msg("/ch/1/name", osc::text("Vox"))]);
        assert!(w.readable("/ch/01/mix/silent") && !w.writable("/ch/01/mix/silent"));
        assert_eq!(hear(&mut w, "/ch/1/$mute", vec![osc::text("2"), OscType::Float(1.0), OscType::Int(2)]), value("/ch/01/mix/silent", Val::Int(1)));
        assert!(["/config/mute/1", "/dca/01/on", "/ch/01/mix/on"].iter().all(|a| w.also_changes(a, "/ch/01/mix/silent")));
        assert!(!w.also_changes("/ch/02/mix/on", "/ch/01/mix/silent") && !w.also_changes("/dca/01/fader", "/ch/01/mix/silent"));
        assert!(w.also_changes("/ch/01/config/link", "/ch/01/config/name") && !w.also_changes("/ch/01/config/link", "/ch/02/config/name") && !w.also_changes("/ch/01/mix/on", "/ch/01/mix/on"));
    }

    #[test]
    fn nothing_is_soloed_while_solo_would_mute_the_others() {
        for (mode, count) in [("SIP", 0), ("LIVE", 1), ("STUDIO", 1), ("NEW", 0)] {
            assert_eq!(sent(&wing(&[("/cfg/solo/mode", mode)]), "/-stat/solosw/41", Val::Int(1)).len(), count, "{mode}");
        }
        assert!(sent(&Wing::default(), "/-stat/solosw/01", Val::Int(1)).is_empty());
        assert_eq!(sent(&Wing::default(), "/-stat/solosw/92", Val::Int(0)), [msg("/dca/16/$solo", OscType::Int(0))]);
    }

    #[test]
    fn effects_follow_the_loaded_model() {
        assert_eq!((EFFECTS.len(), models_for(1).len(), models_for(9).len()), (64, 65, 39));
        assert!(EFFECTS.iter().all(|(_, c)| !c.is_empty() && c.len() < 41));
        // One that is skipped would shift all after it.
        let text = include_str!("../../ui/wing.js").split_once("const FX = `").unwrap().1.split('`').next().unwrap();
        assert_eq!(EFFECTS.iter().map(|(_, c)| c.len()).sum::<usize>(), text.matches(" | ").count());
        let mut w = wing(&[("/fx/1/mdl", "HALL")]);
        assert_eq!(hear(&mut w, "/fx/1/pdel", vec![osc::text("50"), OscType::Float(0.0), OscType::Int(50)]), value("/fx/1/par/02", Val::Float(0.25)));
        assert_eq!(sent(&w, "/fx/1/par/02", Val::Float(0.5)), [msg("/fx/1/pdel", osc::text("100"))]);
        // Its limits are from the maker's app, where the document has a mistake or a gap.
        assert_eq!(sent(&w, "/fx/1/par/05", Val::Float(1.0)), [msg("/fx/1/mult", OscType::Float(2.0))]);
        assert_eq!(sent(&w, "/fx/1/type", Val::Int(0)), [msg("/fx/1/mdl", osc::text("NONE"))]);
        assert!(sent(&w, "/fx/2/par/02", Val::Float(0.5)).is_empty());
        for a in ["/fx/1/par/2", "/fx/01/par/02", "/fx/17/par/02", "/fx/1/par/42", "/fx/1/par/00", "/fx/1/mdl", "/fx/+1/par/02"] {
            assert!(!w.readable(a), "{a}");
        }
    }

    #[test]
    fn gates_and_compressors_follow_the_loaded_model() {
        // In the desk's order, because the page numbers them that way, and none skipped.
        let codes: Vec<String> = MODELS[..2].iter().flat_map(|(part, codes)| codes[2..].iter().map(move |c| format!("{part}/{c}"))).collect();
        assert_eq!(PLUGINS.iter().map(|(c, _)| c.to_string()).collect::<Vec<_>>(), codes);
        let text = include_str!("../../ui/wing.js").split_once("const PLUGINS = `").unwrap().1.split('`').next().unwrap();
        assert_eq!(PLUGINS.iter().map(|(_, c)| c.len()).sum::<usize>(), text.matches(" | ").count());
        assert!(PLUGINS.iter().all(|(_, c)| (2..21).contains(&c.len())));
        let mut w = wing(&[("/ch/2/gate/mdl", "E88"), ("/bus/3/eq/mdl", "PIA"), ("/ch/4/dyn/mdl", "COMP")]);
        assert_eq!(hear(&mut w, "/ch/2/gate/hyst", vec![osc::text("5"), OscType::Float(0.2), OscType::Float(5.0)]), value("/ch/02/gate/par/02", Val::Float(0.2)));
        assert_eq!(sent(&w, "/ch/02/gate/par/05", Val::Int(1)), [msg("/ch/2/gate/fast", OscType::Int(1))]);
        assert_eq!(sent(&w, "/bus/03/eq/par/02", Val::Float(1.0)), [msg("/bus/3/eq/gain", OscType::Float(12.0))]);
        // The same name on another model means something else.
        assert!(sent(&w, "/ch/02/gate/thr", Val::Float(0.5)).is_empty() && sent(&w, "/ch/04/dyn/par/01", Val::Float(0.5)).is_empty() && sent(&w, "/ch/05/dyn/par/01", Val::Float(0.5)).is_empty());
        for a in ["/ch/02/gate/par/2", "/ch/2/gate/par/02", "/ch/02/gate/par/21", "/ch/02/gate/par/00", "/ch/02/par/01", "/dca/02/gate/par/01", "/auxin/01/dyn/par/01"] {
            assert!(!w.writable(a), "{a}");
        }
    }

    #[test]
    fn only_mix_settings_can_be_written() {
        let w = Wing::default();
        let recorder = |r: &Row| ["/rec/", "/play/", "/cards/wlive/"].iter().any(|p| r.desk.starts_with(p));
        for a in ["/$syscfg/tcplock", "/$ctl/OSC/ronly", "/ch/1/fdr", "/ch/41/mix/fader", "/config/alt", "/ch/01/config/autoalt", "/cfg/solo/mode", "/config/solo/mode", "/io/altsw", "/", "", "/dca/17/on"] {
            assert!(!w.writable(a), "{a}");
        }
        assert!(w.readable("/config/alt") && w.readable("/ch/01/config/autoalt") && !w.readable("/config/solo/mode"));
        assert!(TABLE.rows.iter().all(|r| plain_address(&r.page) && r.page.len() < 48));
        assert!(TABLE.rows.iter().all(|r| ["/ch/", "/aux/", "/bus/", "/main/", "/mtx/", "/dca/", "/mgrp/", "/fx/", "/io/", "/cfg/"].iter().any(|p| r.desk.starts_with(p)) || (r.fixed && r.desk == NEXT_SCENE) || recorder(r)));
        // Of the recorders only this can be set. Never a new file, deleting or formatting.
        let can: Vec<_> = TABLE.rows.iter().filter(|r| recorder(r) && !r.fixed).map(|r| r.page.as_str()).collect();
        let cards = (1..3).flat_map(|n| [format!("/-stat/card{n}/state"), format!("/config/card{n}/tracks"), format!("/config/card{n}/mode")]);
        let want: Vec<_> = ["/-stat/rec/state", "/config/rec/resolution", "/config/rec/channels", "/-stat/play/state", "/config/play/repeat"].map(String::from).into_iter().chain(cards).collect();
        assert_eq!(can, want);
        assert_eq!(sent(&w, "/-stat/rec/state", Val::Int(3)), [msg("/rec/$action", osc::text("REC"))]);
        assert_eq!(sent(&w, "/-stat/card2/state", Val::Int(1)), [msg("/cards/wlive/2/$ctl/control", osc::text("PPAUSE"))]);
        for (a, n) in [("/-stat/rec/state", 2), ("/-stat/rec/state", 4), ("/-stat/play/state", 3), ("/-stat/card1/state", 4), ("/-stat/card1/state", -1)] {
            assert!(sent(&w, a, Val::Int(n)).is_empty(), "{a} {n}");
        }
        for bad in [json!(["card1", "deletesession", 1]), json!(["card1", "formatsdcard", 1]), json!(["usb", "NEWFILE", 1]), json!(["card1", "session", 0]), json!(["card3", "session", 1])] {
            assert!(w.order(&json!({ "play": bad })).is_none(), "{bad}");
        }
    }

    #[test]
    fn delays_are_set_in_ms_and_talkback_in_one_go() {
        let mut w = Wing::default();
        assert_eq!(hear(&mut w, "/bus/1/dly", vec![osc::text("mode=MS,dly=500,")]), value("/bus/01/delay/time", Val::Float(1.0)));
        assert_eq!(sent(&w, "/ch/01/delay/time", Val::Float(0.0)), [msg("/ch/1/in/set", osc::text("dlymode=MS,dly=0.5"))]);
        let all = talks().map(|n| format!("{n}={}", (n == "B2" || n == "M4") as i32)).collect::<Vec<_>>().join(",");
        assert_eq!(hear(&mut w, "/cfg/talk/A", vec![osc::text(all.clone())])[0], Event::Value("/config/talk/A/destmap".into(), Val::Int(1 << 27 | 2)));
        assert_eq!(sent(&w, "/config/talk/A/destmap", Val::Int(1 << 27 | 2)), [msg("/cfg/talk/A", osc::text(all))]);
    }
}
