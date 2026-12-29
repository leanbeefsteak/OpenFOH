//! Behringer WING, WING Compact and WING Rack: OSC on UDP 2223, with real values in dB, Hz and ms. Facts and sources: docs/desks/wing.md.

use super::{Desk, Event, Port, Val, db_to_level, level_to_db, osc, plain_address};
use rosc::{OscMessage, OscType};
use std::collections::HashMap;
use std::sync::LazyLock;

#[derive(Default)]
pub struct Wing {
    /// The last text the desk sent for each of its addresses. Some settings only mean something together with another one.
    seen: HashMap<String, String>,
    /// Whose turn it is to be read again. Goes on with each answer to a probe, so a lost one skips nobody.
    turn: usize,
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
    ("eq", &["STD", "SOUL", "E88", "E84", "F110", "PULSAR", "MACH4", "PIA"]),
    ("flt", &["TILT", "MAX", "AP1", "AP2"]),
];
const RATIOS: [&str; 17] =
    ["1.1", "1.2", "1.3", "1.5", "1.7", "2.0", "2.5", "3.0", "3.5", "4.0", "5.0", "6.0", "8.0", "10", "20", "50", "100"];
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
                }
            } else if theirs != "mtx" {
                for s in 1..=8 {
                    at(&format!("mtx/{s:02}/level"), &format!("send/MX{s}/lvl"), Level);
                    at(&format!("mtx/{s:02}/on"), &format!("send/MX{s}/on"), Switch);
                    at(&format!("mtx/{s:02}/pre"), &format!("send/MX{s}/pre"), Switch);
                }
            }
            if theirs == "ch" {
                at("insert/mode2", "postins/mode", list(&["FX", "AUTO_X", "AUTO_Y"]));
                at("preamp/hpon", "flt/lc", Switch);
                at("preamp/hpf", "flt/lcf", log(20.0, 2000.0));
                at("preamp/hpslope", "flt/lcs", list(&["6", "12", "18", "24"]));
                at("preamp/lpon", "flt/hc", Switch);
                at("preamp/lpf", "flt/hcf", log(50.0, 20000.0));
                at("preamp/lpslope", "flt/hcs", list(&["6", "12"]));
                at("preamp/toolon", "flt/tf", Switch);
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
                put(format!("{p}/{name}"), format!("{d}/{part}/mdl"), list(models), None, false);
                if *part != "flt" {
                    put(format!("{p}/{part}/on"), format!("{d}/{part}/on"), Switch, None, false);
                }
                let mut on = |models: &'static [&'static str], page: &str, desk: &str, kind: Kind| {
                    put(format!("{p}/{page}"), format!("{d}/{part}/{desk}"), kind, Some((format!("{d}/{part}/mdl"), models)), false);
                };
                match *part {
                    "flt" => on(&["TILT"], "preamp/tilt", "tilt", lin(-6.0, 6.0)),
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
                put(format!("{p}/gate/mode"), format!("{d}/gate"), GateMode, None, false);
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
    for n in 1..=8 {
        at(format!("/config/mute/{n}"), format!("/mgrp/{n}/mute"), Switch);
    }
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
    put("/config/alt".into(), "/io/altsw".into(), Switch, None, true);
    t
}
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
    let text = include_str!("../../ui/wing.js").split_once("const FX = `").and_then(|(_, rest)| rest.split_once('`')).map_or("", |(t, _)| t);
    text.lines().filter_map(effect).collect()
});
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
            Text(_) => Val::Text(said.text.clone()),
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
        let row = &TABLE.rows[*TABLE.page.get(page)?];
        Some(Hit { desk: row.desk.clone(), kind: &row.kind, model: row.model.as_ref() })
    }
    /// Of the effect that is loaded in a rack.
    fn controls(&self, rack: impl std::fmt::Display) -> Option<&'static [(&'static str, Kind)]> {
        let model = self.seen.get(&format!("/fx/{rack}/mdl"))?;
        EFFECTS.iter().find(|(code, _)| code.eq_ignore_ascii_case(model)).map(|(_, controls)| &controls[..])
    }
    fn fits(&self, model: Option<&(String, &'static [&'static str])>) -> bool {
        model.is_none_or(|(at, names)| self.seen.get(at).is_some_and(|m| names.iter().any(|n| n.eq_ignore_ascii_case(m))))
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
        self.seen.insert(addr.into(), text.into()).is_some_and(|old| (addr.ends_with("/mdl") || addr == SCENE) && old != text)
    }
}
/// /fx/3/par/07 is rack 3, control 7. The count starts at 0.
fn control_at(page: &str) -> Option<(usize, usize)> {
    let (slot, i) = page.strip_prefix("/fx/")?.split_once("/par/")?;
    let n = slot.parse::<usize>().ok().filter(|n| (1..17).contains(n) && n.to_string() == slot)?;
    let i = i.parse::<usize>().ok().filter(|x| i.len() == 2 && (1..42).contains(x))?;
    Some((n, i - 1))
}

impl Desk for Wing {
    fn family(&self) -> &'static str {
        "wing"
    }
    fn port(&self) -> Port {
        Port::Udp(2223)
    }
    /// Once connected, this also reads a tenth of what must not be out of date for long, so all of it every 4 seconds:
    /// which preamp feeds each input, for its 48 V, and whose name it shows. All at once would be too many messages.
    fn probe(&self) -> Vec<Vec<u8>> {
        let mut out = vec![osc::message("/?", vec![])];
        if !self.seen.is_empty() {
            out.extend((self.turn % 10..48 * 3).step_by(10).map(|i| {
                let input = if i / 3 < 40 { format!("/ch/{}", i / 3 + 1) } else { format!("/aux/{}", i / 3 - 39) };
                let (what, all) = [("in/conn", "*"), ("in/set", "*"), ("clink", "")][i % 3];
                osc::message(&format!("{input}/{what}"), if all.is_empty() { vec![] } else { vec![osc::text(all)] })
            }));
        }
        out
    }
    /// The subscription lasts 10 seconds. Another program may have taken it, so it is asked for more often than that needs.
    fn keep_alive(&self) -> Vec<Vec<u8>> {
        ["/*s", "/cfg/solo/mode", "/io/altsw", SCENE].map(|a| osc::message(a, vec![])).to_vec()
    }
    /// Only which models are loaded, because without that the rest of a section can't be read. Everything else is asked for when it is shown.
    fn read_all(&self) -> Vec<Vec<u8>> {
        TABLE.desk.keys().filter(|a| a.ends_with("/mdl")).map(|a| osc::message(a, vec![])).collect()
    }
    fn read(&self, addr: &str) -> Option<Vec<u8>> {
        if let Some((slot, _)) = control_at(addr) {
            return Some(osc::message(&self.find(addr).map_or(format!("/fx/{slot}/mdl"), |h| h.desk), vec![]));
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
        let Some(Hit { desk, kind, .. }) = self.find(addr).filter(|h| self.fits(h.model)) else { return vec![] };
        let one = |a: &str, arg: OscType| osc::message(a, vec![arg]);
        match (kind, v) {
            // Several settings in one message, so the desk never has half of it.
            (Patch(group, number, outputs), Val::Int(i)) => source_name(*i, *outputs).map(|(g, n)| one(&desk, osc::text(format!("{group}={g},{number}={n}")))).into_iter().collect(),
            (Delay(unit), Val::Float(f)) => vec![one(&desk, osc::text(format!("{unit}=MS,dly={:.1}", 0.5 + 499.5 * f)))],
            (Talk, Val::Int(bits)) => vec![one(&desk, osc::text(talks().enumerate().map(|(i, n)| format!("{n}={}", bits >> i & 1)).collect::<Vec<_>>().join(",")))],
            (GateMode, Val::Int(4)) if self.is(&format!("{desk}/mdl"), "GATE") => vec![one(&format!("{desk}/mdl"), osc::text("DUCK"))],
            (GateMode, Val::Int(_)) => {
                let Some(ratio) = list(&GATES).arg(v) else { return vec![] };
                let ducker = self.is(&format!("{desk}/mdl"), "DUCK").then(|| one(&format!("{desk}/mdl"), osc::text("GATE")));
                ducker.into_iter().chain([one(&format!("{desk}/ratio"), ratio)]).collect()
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
        let mut out = vec![];
        let mut other_model = false;
        if !TABLE.desk.contains_key(&msg.addr) && said.real.is_none() && said.text.contains('=') {
            // All settings of a node as one text. They are remembered first, because some only make sense together.
            let parts: Vec<(String, &str)> = said.text.split(',').filter_map(|p| p.split_once('=')).map(|(k, v)| (format!("{}/{k}", msg.addr), v.trim_matches(['\'', '"']))).collect();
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
            out.push(Event::Reload { hold: false });
        }
        Some(out)
    }

    fn writable(&self, a: &str) -> bool {
        plain_address(a) && (control_at(a).is_some() || TABLE.page.get(a).is_some_and(|i| !TABLE.rows[*i].fixed))
    }
    fn readable(&self, a: &str) -> bool {
        self.writable(a) || TABLE.page.contains_key(a)
    }
    fn longest_name(&self) -> usize {
        16
    }
    /// Another source brings another name and colour along, and a mute can silence more than its own strip.
    fn also_changes(&self, changed: &str, other: &str) -> bool {
        if let Some(strip) = other.strip_suffix("/mix/silent") {
            return changed.starts_with("/config/mute/") || changed.starts_with("/dca/") && changed.ends_with("/on") || changed.strip_suffix("/mix/on") == Some(strip);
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
        "ngc-full" | "wing" | "wing-bk" => "WING",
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
    fn it_says_who_it_is() {
        let who = |name: &str, model: &str| vec![Event::Who { name: name.into(), model: model.into() }];
        let mut w = Wing::default();
        assert_eq!(hear(&mut w, "/?", vec![osc::text("WING,192.168.1.71,PGM,ngc-full,NO_SERIAL,1.07.2-40-g1b1b292b:develop")]), who("PGM", "WING"));
        assert_eq!(hear(&mut w, "/*", vec![osc::text("WING,10.0.0.1,Left, right,wing-rack,S1,3.1")]), who("Left, right", "WING Rack"));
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
        assert_eq!([heard("3"), heard("3"), heard("4")], [vec![], vec![], vec![Event::Reload { hold: false }]]);
        assert!(!w.writable(SCENE));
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
        let text = include_str!("../../ui/wing.js").split('`').nth(1).unwrap();
        assert_eq!(EFFECTS.iter().map(|(_, c)| c.len()).sum::<usize>(), text.matches(" | ").count());
        let mut w = wing(&[("/fx/1/mdl", "HALL")]);
        assert_eq!(hear(&mut w, "/fx/1/pdel", vec![osc::text("50"), OscType::Float(0.0), OscType::Int(50)]), value("/fx/1/par/02", Val::Float(0.25)));
        assert_eq!(sent(&w, "/fx/1/par/02", Val::Float(0.5)), [msg("/fx/1/pdel", osc::text("100"))]);
        assert_eq!(sent(&w, "/fx/1/type", Val::Int(0)), [msg("/fx/1/mdl", osc::text("NONE"))]);
        assert!(sent(&w, "/fx/2/par/02", Val::Float(0.5)).is_empty());
        for a in ["/fx/1/par/2", "/fx/01/par/02", "/fx/17/par/02", "/fx/1/par/42", "/fx/1/par/00", "/fx/1/mdl", "/fx/+1/par/02"] {
            assert!(!w.readable(a), "{a}");
        }
    }

    #[test]
    fn only_mix_settings_can_be_written() {
        let w = Wing::default();
        for a in ["/$syscfg/tcplock", "/$ctl/OSC/ronly", "/ch/1/fdr", "/ch/41/mix/fader", "/config/alt", "/ch/01/config/autoalt", "/cfg/solo/mode", "/config/solo/mode", "/io/altsw", "/", "", "/dca/17/on"] {
            assert!(!w.writable(a), "{a}");
        }
        assert!(w.readable("/config/alt") && w.readable("/ch/01/config/autoalt") && !w.readable("/config/solo/mode"));
        assert!(TABLE.rows.iter().all(|r| plain_address(&r.page) && r.page.len() < 48));
        assert!(TABLE.rows.iter().all(|r| ["/ch/", "/aux/", "/bus/", "/main/", "/mtx/", "/dca/", "/mgrp/", "/fx/", "/io/", "/cfg/"].iter().any(|p| r.desk.starts_with(p))));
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
