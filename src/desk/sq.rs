//! Allen & Heath SQ-5, SQ-6 and SQ-7, the SQ+, and the Qu and CQ (their numbers are in qu.rs and cq.rs): MIDI messages over TCP. Every setting has a number (an NRPN) and a value from 0 to 16383.
//! Where each fact comes from, and what is still a guess, is in docs/desks/sq.md. The pretend mixer is test/fake-sq.mjs.
//! Two settings of the desk change what the bytes mean, and it can't be asked for either: the MIDI channel and the "NRPN Fader Law".
//! The channel is the one it answers on. The law shows in the levels themselves: see `level`.

use super::{Desk, Event, Order, Port, SidePlan, Then, Val, along, cq, cqside, db_to_level, level_to_db, qu, sqside};
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    sync::LazyLock,
};

// Numbers are MSB × 128 + LSB. A send's level, pan and assign are the same distance apart everywhere.
pub const LEVEL: u16 = 0x40 << 7;
pub const PAN: u16 = 0x50 << 7;
pub const ASSIGN: u16 = 0x60 << 7;
pub const DCA_MUTES: u16 = 0x02 << 7;
pub const MUTE_GROUPS: u16 = 0x04 << 7;
/// Within levels, pans and assigns: the mixes' own faders, and from there to the DCAs. The SQ+ has room for more matrix sends before them.
const fn outputs(plus: bool) -> u16 {
    (0x0f << 7) + if plus { 0x50 } else { 0 }
}
const fn dcas(plus: bool) -> u16 {
    outputs(plus) + if plus { 0x17 } else { 0x20 }
}

/// Firmware from before "get" existed could take it for "one step up". So the first question, asked before we know the desk, is about
/// something that does no harm if it moves: the balance of the last effect return.
const FIRST: u16 = PAN + 0x43;
/// The main level of an SQ+, which isn't in the SQ's tables. There the SQ's number for the main level is a matrix send.
const PLUS: u16 = LEVEL + outputs(true);
/// Asked together with PLUS and answered after it: the main mix's balance to matrix 1. Each effects unit of an SQ+ has a MIDI channel of its own
/// and answers FIRST and PLUS there, about itself. Only the desk answers this.
const DESK: u16 = PAN + (0x0e << 7) + 0x24;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
enum Model {
    #[default]
    Sq,
    Plus,
    Qu,
    Cq,
}
#[derive(Clone, Copy, Debug, PartialEq)]
enum Law {
    Linear,
    Audio,
}
/// The steps between two values in the audio law. In the linear law only one value in 64 is such a round number.
const STEP: u16 = 64;
/// These don't tell the laws apart: +3 dB is a round number in the linear law too, and the last one is the end of both scales.
const EITHER: [u16; 2] = [(0x79 << 7) + 0x40, 16383];
/// 0 dB in the audio law.
const UNITY: u16 = 0x62 << 7;
/// So many different levels in a row must be round numbers before it counts as the audio law.
const ENOUGH: usize = 3;
/// The maker's table for the audio law: dB, and the value's two bytes. The first row is ours: below −89 dB is off.
const AUDIO: &[(f32, u16)] = &[
    (-90., 0x0000), (-89., 0x0140), (-85., 0x0200), (-80., 0x0240), (-75., 0x0340), (-70., 0x0400), (-65., 0x0500), (-60., 0x0600), (-55., 0x0700), (-50., 0x0800),
    (-45., 0x0c00), (-40., 0x0f40), (-38., 0x1240), (-36., 0x1540), (-35., 0x1700), (-34., 0x1900), (-33., 0x1a40), (-32., 0x1c00), (-31., 0x1d40), (-30., 0x1f00),
    (-29., 0x2040), (-28., 0x2200), (-27., 0x2340), (-26., 0x2500), (-25., 0x2640), (-24., 0x2840), (-23., 0x2a00), (-22., 0x2b40), (-21., 0x2d00), (-20., 0x2e40),
    (-19., 0x3000), (-18., 0x3140), (-17., 0x3300), (-16., 0x3440), (-15., 0x3600), (-14., 0x3800), (-13., 0x3940), (-12., 0x3b00), (-11., 0x3c40), (-10., 0x3e00),
    (-9., 0x4140), (-8., 0x4440), (-7., 0x4800), (-6., 0x4b00), (-5., 0x4e40), (-4., 0x5240), (-3., 0x5640), (-2., 0x5a00), (-1., 0x5e00), (0., 0x6200),
    (1., 0x6540), (2., 0x6900), (3., 0x6c40), (4., 0x7000), (5., 0x7340), (6., 0x7540), (7., 0x7800), (8., 0x7a40), (9., 0x7d00), (10., 0x7f40),
];
/// The linear law, from the maker's table: 0 dB, and the values per dB.
const ZERO: f32 = 15196.0;
const PER_DB: f32 = 118.7;

#[derive(Default)]
pub struct Sq {
    // Reading MIDI: the message type that later data belongs to, and the first of its two data bytes.
    status: u8,
    first: Option<u8>,
    // Reading a setting: the channel, the number's two bytes and the value's first byte.
    from: u8,
    msb: Option<u8>,
    lsb: Option<u8>,
    coarse: Option<u8>,
    /// The MIDI channels that answered FIRST, from 0, and the one of them that is the desk.
    answered: BTreeSet<u8>,
    channel: Option<u8>,
    model: Model,
    law: Option<Law>,
    /// Values that were round numbers since the last one that wasn't. Faders that move together share one, so it counts once. Only 0 dB
    /// counts for every fader, by its number, because many normally sit there.
    round: BTreeSet<(u16, u16)>,
    /// Levels that aren't off. A few are read all the time, because someone can change the law at the desk.
    up: BTreeSet<u16>,
    /// Levels that arrived before the law was known.
    waiting: BTreeMap<u16, u16>,
}

impl Desk for Sq {
    fn family(&self) -> &'static str {
        match self.model {
            Model::Sq | Model::Plus => "sq",
            Model::Qu => "qu",
            Model::Cq => "cq",
        }
    }
    fn port(&self) -> Port {
        Port::Tcp(51325)
    }
    fn probe(&self) -> Vec<Vec<u8>> {
        let Some(channel) = self.channel else {
            if self.model == Model::Qu {
                return (0..16).flat_map(|c| [get(c, PLUS), get(c, qu::FIRST)]).collect();
            }
            return (0..16).flat_map(|c| if self.answered.contains(&c) { vec![get(c, PLUS), get(c, DESK)] } else { vec![get(c, FIRST)] }).collect();
        };
        let levels: Vec<u16> = match self.law {
            None => (0..20).map(|i| outputs(self.model == Model::Plus) + i).chain((0..8).map(|i| dcas(self.model == Model::Plus) + i)).map(|n| LEVEL + n).collect(), // the likeliest to be up
            Some(_) => self.up.iter().copied().take(ENOUGH + 2).collect(),
        };
        let wrong = (self.model == Model::Cq).then_some(PLUS);
        wrong.into_iter().chain(self.desk().iter().copied()).chain(levels).map(|n| get(channel, n)).collect()
    }
    fn read(&self, addr: &str) -> Option<Vec<u8>> {
        Some(get(self.channel?, self.number(addr)?))
    }
    fn write(&self, addr: &str, v: &Val) -> Vec<Vec<u8>> {
        if self.on_side(addr) {
            return if self.model == Model::Cq { cqside::write(addr, v, v) } else { sqside::write(addr, v) };
        }
        let (Some(channel), Some(n)) = (self.channel, self.number(addr)) else { return vec![] };
        let value = match v {
            Val::Float(f) if is_level(n) => {
                let Some(law) = self.law else { return vec![] };
                level_out(law, *f)
            }
            Val::Float(f) if self.model == Model::Cq && *f == 0.5 => cq::CENTRE,
            Val::Float(f) => (f64::from(*f) * 16383.0 + 0.01) as u16, // rounded down: the document's centre is 8191
            Val::Int(on) => u16::from((*on != 0) != is_mute(n)),
            Val::Text(_) => return vec![],
        };
        let [msb, lsb] = [value >> 7, value & 127].map(|b| b as u8);
        vec![message(channel, n, &[(0x06, msb), (0x26, lsb)])]
    }
    /// MIDI as it can arrive: in any pieces, without repeating the message type, and with clock bytes anywhere.
    fn decode(&mut self, bytes: &[u8]) -> Option<Vec<Event>> {
        let mut events = vec![];
        for &b in bytes {
            match b {
                0xf8.. => {}
                0x80.. => (self.status, self.first) = (b, None),
                _ => match (self.status & 0xf0, self.first) {
                    (0xc0, _) => {
                        // Someone loaded a scene. The desk doesn't say what that changed.
                        if self.channel == Some(self.status & 15) {
                            events.push(Event::Reload { hold: true });
                        }
                    }
                    (0xb0, Some(controller)) => {
                        self.first = None;
                        self.control(self.status & 15, controller, b, &mut events);
                    }
                    (0xb0, None) => self.first = Some(b),
                    _ => {} // notes and the like: not about the mix
                },
            }
        }
        Some(events)
    }
    fn writable(&self, addr: &str) -> bool {
        self.number(addr).is_some() || self.on_side(addr) && !(if self.model == Model::Cq { cqside::fixed } else { sqside::fixed })(addr)
    }
    fn readable(&self, addr: &str) -> bool {
        self.number(addr).is_some() || self.on_side(addr)
    }
    /// Only seen on an SQ-5. An SQ+ has a newer program, and nobody has looked at it.
    fn side(&self) -> Option<&'static SidePlan> {
        match self.model {
            Model::Sq => Some(&sqside::PLAN),
            Model::Cq => Some(&cqside::PLAN),
            _ => None,
        }
    }
    fn unproven(&self, addr: &str) -> bool {
        match self.model {
            Model::Sq => sqside::unproven(addr),
            Model::Cq => cqside::unproven(addr),
            Model::Qu => qu::unproven(addr),
            _ => false,
        }
    }
    fn on_side(&self, addr: &str) -> bool {
        match self.model {
            Model::Sq => sqside::has(addr),
            Model::Cq => cqside::has(addr),
            _ => false,
        }
    }
    fn told_by(&self, addr: &str) -> Option<String> {
        if self.model == Model::Cq { cqside::told_by(addr) } else { None }
    }
    fn unproven_value(&self, addr: &str, old: &Val, _new: &Val) -> bool {
        self.model == Model::Sq && sqside::unproven_value(addr, old)
    }
    /// The Qu's question for an input's groups differs from "one step up" in its last byte only, and its numbers are a guess.
    fn unproven_read(&self, addr: &str) -> bool {
        self.model == Model::Qu && qu::unproven(addr)
    }
    fn change(&self, addr: &str, old: &Val, new: &Val, look: &dyn Fn(&str) -> Option<Val>) -> Vec<Vec<u8>> {
        match self.model {
            Model::Cq if self.on_side(addr) => cqside::write(addr, old, new),
            Model::Sq if self.on_side(addr) => sqside::change(addr, old, new, look),
            _ => self.write(addr, new),
        }
    }
    /// {"snap": ["load", 156]}: a bank change and then a program change. An empty scene does nothing.
    fn order(&self, v: &Value) -> Option<Order> {
        let (a, channel) = (v["snap"].as_array()?, self.channel?);
        let scenes = if self.model == Model::Cq { cq::SCENES } else { 300 };
        let n = a.get(1)?.as_u64().filter(|n| a[0] == "load" && (1..=scenes).contains(n))? - 1;
        let send = vec![vec![0xb0 | channel, 0, (n >> 7) as u8, 0xc0 | channel, (n & 127) as u8]];
        Some(Order { first: vec![], send, only_if: vec![], then: Then::Reload { hold: true } })
    }
    /// A CQ's output keeps its graphic EQ where it had the feedback assistant's filters, so after that change everything is read again, as after a link.
    fn is_link(&self, addr: &str) -> bool {
        addr.ends_with("/eq/mode") || addr.strip_prefix("/config/").and_then(|r| r.split('/').next()).is_some_and(|k| k.ends_with("link"))
    }
    /// Whether the desk reports the strips that a mute group or DCA mutes isn't documented, so they are read again.
    fn also_changes(&self, changed: &str, other: &str) -> bool {
        (changed.starts_with("/config/mute/") || changed.starts_with("/dca/") && changed.ends_with("/on")) && other.ends_with("/mix/on")
    }
    fn longest_name(&self) -> usize {
        sqside::NAME // for the SQ and CQ: the others don't tell or take names
    }
    /// About 1700 bytes a second each way. How much the desk can take isn't documented.
    fn reads_per_tick(&self) -> usize {
        2
    }
}

impl Sq {
    pub fn qu() -> Sq {
        Sq { model: Model::Qu, ..Sq::default() }
    }
    pub fn cq() -> Sq {
        Sq { model: Model::Cq, channel: Some(0), law: Some(Law::Audio), ..Sq::default() }
    }
    /// The numbers that only the desk answers. Asked all the time.
    fn desk(&self) -> &'static [u16] {
        match self.model {
            Model::Sq | Model::Plus => &[DESK],
            Model::Qu => &[qu::FIRST],
            Model::Cq => &cq::FIRST,
        }
    }
    fn number(&self, addr: &str) -> Option<u16> {
        numbers(self.model).0.get(addr).copied()
    }
    fn control(&mut self, from: u8, controller: u8, b: u8, events: &mut Vec<Event>) {
        if self.channel.is_some_and(|c| c != from) {
            return; // the MIDI fader strips use the next channel, and the same controllers
        }
        if self.from != from {
            (self.from, self.msb, self.lsb, self.coarse) = (from, None, None, None);
        }
        match controller {
            0x63 => (self.msb, self.lsb, self.coarse) = (Some(b), None, None),
            0x62 => (self.lsb, self.coarse) = (Some(b), None),
            0x06 => self.coarse = Some(b),
            0x26 => {
                if let (Some(msb), Some(lsb), Some(coarse)) = (self.msb, self.lsb, self.coarse.take()) {
                    self.value(pair(msb, lsb), pair(coarse, b), events);
                }
            }
            _ => {}
        }
    }
    fn value(&mut self, n: u16, v: u16, events: &mut Vec<Event>) {
        if n == PLUS && matches!(self.model, Model::Qu | Model::Cq) {
            // An SQ+, picked as the wrong desk: its matrix sends have the numbers of our faders. Go on as an SQ+, and find its channel first.
            (self.model, self.channel, self.law) = (Model::Plus, None, None);
            return;
        }
        if self.channel.is_none() {
            match n {
                qu::FIRST if self.model == Model::Qu => self.channel = Some(self.from), // it has no effects units that could answer too
                _ if self.model == Model::Qu => {}
                FIRST => _ = self.answered.insert(self.from),
                PLUS => self.model = Model::Plus,
                DESK if self.answered.contains(&self.from) => self.channel = Some(self.from),
                _ => {}
            }
        }
        if self.channel.is_none() {
            return;
        }
        if self.desk().contains(&n) {
            let model = match self.model {
                Model::Sq => "SQ",
                Model::Plus => "SQ+",
                Model::Qu => "Qu",
                Model::Cq => "CQ",
            };
            events.push(Event::Who { name: String::new(), model: model.into() });
        }
        let Some(addr) = numbers(self.model).1.get(&n) else { return };
        if is_level(n) && self.model == Model::Cq {
            events.push(Event::Value(addr.clone(), Val::Float(level_in(Law::Audio, v)))); // its document has no other law
        } else if is_level(n) {
            self.level(n, v, events);
        } else if n >= PAN && n < ASSIGN {
            events.push(Event::Value(addr.clone(), Val::Float(f32::from(v) / 16383.0)));
        } else if v <= 1 {
            events.push(Event::Value(addr.clone(), Val::Int(i32::from((v == 1) != is_mute(n)))));
        }
    }
    /// A level means nothing until the law is known: −10 dB in one is +3 dB in the other.
    fn level(&mut self, n: u16, v: u16, events: &mut Vec<Event>) {
        let before = self.law;
        if v == 0 {
            self.up.remove(&n);
        } else {
            self.up.insert(n);
            if v % STEP != 0 && !EITHER.contains(&v) {
                self.round.clear();
                self.law = Some(Law::Linear);
            } else if !EITHER.contains(&v) {
                self.round.insert((v, if v == UNITY { n } else { 0 }));
                if self.round.len() >= ENOUGH {
                    self.law = Some(Law::Audio);
                }
            }
        }
        self.waiting.insert(n, v);
        let Some(law) = self.law else { return };
        if before.is_some_and(|b| b != law) {
            events.push(Event::Reload { hold: true }); // every level we showed was read the wrong way
        }
        for (n, v) in std::mem::take(&mut self.waiting) {
            if let Some(addr) = numbers(self.model).1.get(&n) {
                events.push(Event::Value(addr.clone(), Val::Float(level_in(law, v))));
            }
        }
    }
}

fn pair(high: u8, low: u8) -> u16 {
    u16::from(high) * 128 + u16::from(low)
}
fn is_level(n: u16) -> bool {
    (LEVEL..PAN).contains(&n)
}
/// Is this a mute of a strip? The page counts those the other way round: 1 is on.
fn is_mute(n: u16) -> bool {
    n < MUTE_GROUPS
}

/// Always whole, with its own number: two messages that mix would change the wrong setting.
fn message(channel: u8, n: u16, rest: &[(u8, u8)]) -> Vec<u8> {
    [(0x63, (n >> 7) as u8), (0x62, (n & 127) as u8)].iter().chain(rest).flat_map(|&(controller, b)| [0xb0 | channel, controller, b]).collect()
}
fn get(channel: u8, n: u16) -> Vec<u8> {
    message(channel, n, &[(0x60, 0x7f)])
}

fn audio() -> impl Iterator<Item = (f32, f32)> {
    AUDIO.iter().map(|&(db, v)| (db, f32::from(pair((v >> 8) as u8, (v & 127) as u8))))
}
fn level_out(law: Law, level: f32) -> u16 {
    if level <= 0.0 {
        return 0;
    }
    let db = level_to_db(level);
    match law {
        Law::Linear => {
            let v = (ZERO + PER_DB * db).round().clamp(1.0, 16383.0) as u16;
            if v % STEP == 0 { v + 1 } else { v } // so that our own moves never look like the audio law
        }
        Law::Audio => (along(audio(), db) / f32::from(STEP)).round() as u16 * STEP,
    }
}
fn level_in(law: Law, v: u16) -> f32 {
    match law {
        _ if v == 0 => 0.0,
        Law::Linear => db_to_level((f32::from(v) - ZERO) / PER_DB),
        Law::Audio => db_to_level(along(audio().map(|(db, v)| (v, db)), f32::from(v))),
    }
}

type Numbers = (HashMap<String, u16>, HashMap<u16, String>);
fn numbers(model: Model) -> &'static Numbers {
    static SQ: LazyLock<Numbers> = LazyLock::new(|| both_ways(settings(false)));
    static SQ_PLUS: LazyLock<Numbers> = LazyLock::new(|| both_ways(settings(true)));
    static QU: LazyLock<Numbers> = LazyLock::new(|| both_ways(qu::settings()));
    static CQ: LazyLock<Numbers> = LazyLock::new(|| both_ways(cq::settings()));
    match model {
        Model::Sq => &SQ,
        Model::Plus => &SQ_PLUS,
        Model::Qu => &QU,
        Model::Cq => &CQ,
    }
}
fn both_ways(all: Vec<(String, u16)>) -> Numbers {
    (all.iter().cloned().collect(), all.into_iter().map(|(a, n)| (n, a)).collect())
}
/// Every setting in the maker's tables, by address and by number. Sends are numbered as in ui/sq.js: 1 to 12 auxes, 13 to 16 effects, 17 and up matrices.
fn settings(plus: bool) -> Vec<(String, u16)> {
    let mut all: Vec<(String, u16)> = vec![];
    let strips = |name: &str, n: u16| (1..=n).map(|i| format!("/{name}/{i:02}")).collect::<Vec<_>>();
    let (aux, groups) = (strips("bus", 12), strips("grp", 12));
    let sources = [strips("ch", 48), groups.clone(), strips("fxrtn", 8)].concat();
    for (s, i) in sources.iter().zip(0..) {
        all.extend([(format!("{s}/mix/on"), i), (format!("{s}/mix/fader"), LEVEL + i), (format!("{s}/mix/pan"), PAN + i), (format!("{s}/mix/st"), ASSIGN + i)]);
        // The desk has 12 mixes, each an aux or a group, so group 3 never goes to aux 10 and up.
        let auxes = if (48..60).contains(&i) { 59 - i } else { 12 };
        for t in 0..auxes {
            let n = 0x44 + i * 12 + t;
            all.extend([("level", LEVEL), ("pan", PAN), ("on", ASSIGN)].map(|(what, kind)| (format!("{s}/mix/{:02}/{what}", t + 1), kind + n)));
        }
        for t in 0..4 {
            let n = (0x0c << 7) + 0x14 + i * 4 + t;
            all.extend([("level", LEVEL), ("on", ASSIGN)].map(|(what, kind)| (format!("{s}/mix/{:02}/{what}", t + 13), kind + n)));
        }
        if auxes == 12 {
            let row = if i < 48 { i } else { i - 12 }; // groups don't go to groups
            all.extend((0..12).map(|t| (format!("{s}/to/{:02}", t + 1), ASSIGN + (0x06 << 7) + 0x74 + row * 12 + t)));
        }
    }
    let main = vec!["/main/st".to_string()];
    let feeds = if plus { 6 } else { 3 }; // the SQ has six matrices too, but its tables only have sends to the first three
    for (s, i) in [main.clone(), aux.clone(), groups].concat().iter().zip(0..) {
        for t in 0..feeds {
            let n = (0x0e << 7) + 0x24 + i * feeds + t;
            all.extend([("level", LEVEL), ("pan", PAN), ("on", ASSIGN)].map(|(what, kind)| (format!("{s}/mix/{:02}/{what}", t + 17), kind + n)));
        }
    }
    for (s, i) in [main, aux, strips("fxsend", 4), strips("mtx", 6)].concat().iter().zip(0..) {
        all.extend([(format!("{s}/mix/on"), 0x44 + i), (format!("{s}/mix/fader"), LEVEL + outputs(plus) + i)]);
        if i <= 12 || (17..20).contains(&i) { // not the effect sends, and no table has a balance for matrix 4 to 6
            all.push((format!("{s}/mix/pan"), PAN + outputs(plus) + i));
        }
    }
    for i in 0..8 {
        all.extend([(format!("/dca/{}/on", i + 1), DCA_MUTES + i), (format!("/dca/{}/fader", i + 1), LEVEL + dcas(plus) + i), (format!("/config/mute/{}", i + 1), MUTE_GROUPS + i)]);
    }
    all
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(text: &str) -> Vec<u8> {
        text.split(' ').map(|b| u8::from_str_radix(b, 16).unwrap()).collect()
    }
    /// A desk that has answered on MIDI channel 1 and told a level in the linear law.
    fn linear() -> Sq {
        let mut d = Sq::default();
        d.decode(&hex("B0 63 50 B0 62 43 B0 06 3F B0 26 7F"));
        d.decode(&hex("B0 63 5E B0 62 24 B0 06 3F B0 26 7F B0 63 40 B0 62 00 B0 06 6D B0 26 39"));
        d
    }
    fn audio_law() -> Sq {
        Sq { channel: Some(0), law: Some(Law::Audio), ..Sq::default() }
    }
    fn on(channel: u8) -> Sq {
        Sq { channel: Some(channel - 1), law: Some(Law::Linear), ..Sq::default() }
    }
    fn at(a: &str, v: f32) -> Event {
        Event::Value(a.into(), Val::Float(v))
    }

    #[test]
    fn messages_are_the_examples_in_the_makers_document() {
        let sent = |d: &Sq, a: &str, v| d.write(a, &v).concat();
        for (channel, a, v, bytes) in [
            (1, "/ch/01/mix/on", Val::Int(0), "B0 63 00 B0 62 00 B0 06 00 B0 26 01"),
            (1, "/main/st/mix/on", Val::Int(1), "B0 63 00 B0 62 44 B0 06 00 B0 26 00"),
            (7, "/config/mute/4", Val::Int(1), "B6 63 04 B6 62 03 B6 06 00 B6 26 01"),
            (1, "/ch/01/mix/fader", Val::Float(0.75), "B0 63 40 B0 62 00 B0 06 76 B0 26 5C"),
            (1, "/ch/01/mix/pan", Val::Float(0.0), "B0 63 50 B0 62 00 B0 06 00 B0 26 00"),
            (1, "/ch/01/mix/pan", Val::Float(0.5), "B0 63 50 B0 62 00 B0 06 3F B0 26 7F"),
            (1, "/ch/24/mix/05/pan", Val::Float(0.6), "B0 63 52 B0 62 5C B0 06 4C B0 26 65"),
            (4, "/grp/03/mix/02/pan", Val::Float(0.25), "B3 63 55 B3 62 1D B3 06 1F B3 26 7F"),
            (11, "/main/st/mix/19/pan", Val::Float(1.0), "BA 63 5E BA 62 26 BA 06 7F BA 26 7F"),
            (1, "/ch/01/mix/st", Val::Int(1), "B0 63 60 B0 62 00 B0 06 00 B0 26 01"),
            (1, "/fxrtn/01/mix/07/on", Val::Int(1), "B0 63 66 B0 62 1A B0 06 00 B0 26 01"),
            (2, "/grp/01/mix/03/on", Val::Int(0), "B1 63 65 B1 62 06 B1 06 00 B1 26 00"),
        ] {
            assert_eq!(sent(&on(channel), a, v), hex(bytes), "{a}");
        }
        // The level examples in the linear law are off by half a dB from the document's own table, so only their numbers are compared.
        for (channel, a, bytes) in [(1, "/ch/40/mix/05/level", "B0 63 44 B0 62 1C"), (4, "/grp/04/mix/08/level", "B3 63 45 B3 62 2F"), (14, "/ch/36/mix/15/level", "BD 63 4D BD 62 22")] {
            assert_eq!(sent(&on(channel), a, Val::Float(0.5))[..6], hex(bytes), "{a}");
        }
        for (a, db, bytes) in [("/ch/01/mix/fader", 0., "B0 63 40 B0 62 00 B0 06 62 B0 26 00"), ("/ch/40/mix/05/level", -20., "B0 63 44 B0 62 1C B0 06 2E B0 26 40"), ("/ch/36/mix/15/level", -12., "B0 63 4D B0 62 22 B0 06 3B B0 26 00")] {
            assert_eq!(sent(&audio_law(), a, Val::Float(db_to_level(db))), hex(bytes), "{a}");
        }
        for (channel, a, bytes) in [(1, "/main/st/mix/on", "B0 63 00 B0 62 44 B0 60 7F"), (1, "/ch/30/mix/05/pan", "B0 63 53 B0 62 24 B0 60 7F"), (5, "/bus/07/mix/17/pan", "B4 63 5E B4 62 39 B4 60 7F"), (12, "/fxrtn/02/mix/15/on", "BB 63 6E BB 62 0A BB 60 7F")] {
            assert_eq!(on(channel).read(a), Some(hex(bytes)), "{a}");
        }
    }

    #[test]
    fn every_setting_has_a_number_of_its_own() {
        for (model, many) in [(Model::Sq, 4013), (Model::Plus, 4238), (Model::Qu, 3000), (Model::Cq, 410)] {
            assert_eq!((numbers(model).0.len(), numbers(model).1.len()), (many, many)); // as many as in the document's tables
        }
        let d = Sq::default();
        for good in ["/grp/01/mix/11/level", "/grp/12/mix/19/on", "/fxrtn/08/to/12", "/bus/12/mix/pan", "/fxsend/04/mix/fader", "/mtx/03/mix/on", "/dca/8/fader", "/config/mute/8"] {
            assert!(d.writable(good), "{good}");
        }
        for bad in ["/ch/49/mix/on", "/ch/1/mix/on", "/grp/01/mix/12/level", "/grp/12/mix/01/level", "/grp/01/to/02", "/fxsend/01/mix/pan", "/ch/01/mix/13/pan", "/ch/01/mix/17/level", "/dca/9/on", "/config/mute/9", "/mtx/07/mix/fader", "/mtx/04/mix/pan", "/bus/01/mix/20/level", "/mtx/07/config/name", "/grp/01/preamp/trim", "/dca/1/config/name", "/fx/1/type", "/-snap/01/name", "/headamp/000/gain", "/headamp/033/phantom"] {
            assert!(!d.writable(bad), "{bad}");
        }
        // The second connection's messages must never go out on this one, so nothing is on both.
        assert!(d.on_side("/ch/01/eq/on") && d.read("/ch/01/eq/on").is_none() && !numbers(Model::Sq).0.keys().any(|a| d.on_side(a)));
        assert!(d.readable("/dca/1/config/name") && d.readable("/-snap/01/name") && d.on_side("/fx/1/type")); // to look at only
        for other in [Sq { model: Model::Plus, ..Sq::default() }, Sq::qu()] {
            assert!(other.side().is_none() && !other.writable("/ch/01/eq/on") && other.write("/ch/01/eq/on", &Val::Int(1)).is_empty());
        }
        let cq = Sq::cq();
        assert!(cq.on_side("/ch/16/eq/on") && cq.writable("/ch/16/eq/on") && cq.writable("/bus/01/eq/on") && cq.readable("/ch/01/config/linked") && !cq.writable("/ch/01/config/linked") && !cq.on_side("/ch/17/eq/on") && !numbers(Model::Cq).0.keys().any(|a| cq.on_side(a)));
    }

    #[test]
    fn messages_can_arrive_in_any_pieces() {
        // No repeated message types, a clock byte in the middle, a note, a SysEx message and another channel in between.
        let bytes = hex("B0 63 40 62 FE 02 06 76 90 30 7F F0 7F 7F 06 01 F7 B1 63 00 06 11 26 22 B0 26 5C 63 00 62 44 06 00 26 01");
        let want = vec![at("/ch/03/mix/fader", 0.75), Event::Value("/main/st/mix/on".into(), Val::Int(0))];
        assert_eq!(linear().decode(&bytes), Some(want));
        let mut d = linear();
        let found: Vec<Event> = bytes.iter().flat_map(|b| d.decode(&[*b]).unwrap()).collect();
        assert_eq!(found.len(), 2);
        // Half a setting, a value that a switch can't have, and a number that isn't in the tables
        for bad in ["B0 26 01", "B0 63 00 B0 26 01", "B0 63 00 B0 62 00 B0 26 01", "B0 63 00 B0 62 00 B0 06 01 B0 26 01", "B0 63 00 B0 62 00 B0 06 00 B0 26 02", "B0 63 7F B0 62 7F B0 06 00 B0 26 01"] {
            assert_eq!(linear().decode(&hex(bad)), Some(vec![]), "{bad}");
        }
    }

    #[test]
    fn connecting_finds_the_channel_and_only_asks() {
        let mut d = Sq::default();
        assert_eq!(d.probe().len(), 16);
        assert_eq!(d.probe()[6], hex("B6 63 50 B6 62 43 B6 60 7F"));
        assert!(d.read("/ch/01/mix/on").is_none() && d.write("/ch/01/mix/on", &Val::Int(1)).is_empty());
        assert_eq!(d.decode(&hex("B6 63 00 B6 62 44 B6 06 00 B6 26 01")), Some(vec![])); // not an answer
        assert_eq!(d.decode(&hex("B6 63 5E B6 62 24 B6 06 3F B6 26 7F")), Some(vec![])); // someone turned it, before the desk answered
        assert_eq!(d.decode(&hex("B6 63 50 B6 62 43 B6 06 3F B6 26 7F")), Some(vec![]));
        assert_eq!((d.channel, d.probe().len()), (None, 17));
        assert_eq!(d.probe()[6..8].concat(), hex("B6 63 4F B6 62 50 B6 60 7F B6 63 5E B6 62 24 B6 60 7F"));
        let events = d.decode(&hex("B6 63 5E B6 62 24 B6 06 3F B6 26 7F")).unwrap();
        assert!(matches!(&events[..], [Event::Who { model, .. }, Event::Value(..)] if model == "SQ"));
        assert_eq!(d.channel, Some(6));
        assert_eq!(d.probe().len(), 1 + 28); // looks for the law
        assert!(d.probe().iter().all(|m| m[7..] == [0x60, 0x7f]));
    }

    #[test]
    fn an_sq_plus_isnt_mistaken_for_one_of_its_effects_units() {
        let mut d = Sq::default();
        // Unit 1 on channel 3 answers first, and also has something at the number of the main level. The desk is on channel 5.
        d.decode(&hex("B2 63 50 B2 62 43 B2 06 3F B2 26 7F B4 63 50 B4 62 43 B4 06 3F B4 26 7F"));
        assert_eq!(d.decode(&hex("B2 63 4F B2 62 50 B2 06 76 B2 26 5C")), Some(vec![]));
        assert!(d.channel.is_none() && d.write("/ch/01/mix/on", &Val::Int(1)).is_empty());
        let events = d.decode(&hex("B4 63 4F B4 62 50 B4 06 76 B4 26 5C B4 63 5E B4 62 24 B4 06 3F B4 26 7F")).unwrap();
        assert!(matches!(&events[..], [Event::Who { model, .. }, ..] if model == "SQ+"));
        d.law = Some(Law::Linear);
        for (a, bytes) in [("/main/st/mix/fader", "B4 63 4F B4 62 50"), ("/mtx/06/mix/fader", "B4 63 4F B4 62 66"), ("/dca/8/fader", "B4 63 4F B4 62 6E"), ("/grp/12/mix/22/level", "B4 63 4F B4 62 39"), ("/bus/01/mix/17/pan", "B4 63 5E B4 62 2A"), ("/mtx/03/mix/pan", "B4 63 5F B4 62 63")] {
            assert_eq!(d.write(a, &Val::Float(0.5)).concat()[..6], hex(bytes), "{a}");
        }
        assert_eq!(d.decode(&hex("B2 63 40 B2 62 00 B2 06 6D B2 26 39")), Some(vec![])); // a send to unit 1, not channel 1's fader
    }

    #[test]
    fn the_law_shows_in_the_levels() {
        // Off, and values that both laws have, say nothing. Until it is known no level is told or changed.
        let mut d = Sq { law: None, ..on(1) };
        assert_eq!(d.decode(&hex("B0 63 40 B0 62 00 B0 06 00 B0 26 00 B0 62 01 B0 06 79 B0 26 40 B0 62 02 B0 06 7F B0 26 7F B0 62 03 B0 06 62 B0 26 00")), Some(vec![]));
        assert!(d.write("/ch/01/mix/fader", &Val::Float(0.5)).is_empty());
        assert_eq!(d.decode(&hex("B0 62 03 B0 06 62 B0 26 00 B0 62 04 B0 06 3E B0 26 00")), Some(vec![])); // the same one twice counts once
        assert_eq!(d.decode(&hex("B0 62 06 B0 06 3E B0 26 00")), Some(vec![])); // nor do two at the same level
        let all = d.decode(&hex("B0 62 05 B0 06 4B B0 26 00")).unwrap();
        assert_eq!((d.law, all.len()), (Some(Law::Audio), 7));
        assert!(all.contains(&at("/ch/01/mix/fader", 0.0)) && all.contains(&at("/ch/04/mix/fader", 0.75)) && all.contains(&at("/ch/05/mix/fader", 0.5)));
        // Someone changes the law at the desk, and back.
        assert_eq!(d.decode(&hex("B0 62 05 B0 06 76 B0 26 5C")), Some(vec![Event::Reload { hold: true }, at("/ch/06/mix/fader", 0.75)]));
        assert_eq!(d.probe().len(), 1 + 5);
        d.decode(&hex("B0 62 03 B0 06 62 B0 26 00 B0 62 04 B0 06 4B B0 26 00"));
        assert_eq!(d.law, Some(Law::Linear));
        assert_eq!(d.decode(&hex("B0 62 05 B0 06 3E B0 26 00")), Some(vec![Event::Reload { hold: true }, at("/ch/06/mix/fader", 0.5)]));
    }

    /// Points from the table in a CQ's own firmware, which counts in steps of 64 (docs/desks/cq.md).
    #[test]
    fn the_audio_law_is_the_cqs_own_too() {
        for (step, db) in [(16, -50.0), (196, 0.0), (224, 4.0), (255, 10.0)] {
            assert_eq!(level_out(Law::Audio, db_to_level(db)), step * 64, "{db} dB");
            assert!((level_to_db(level_in(Law::Audio, step * 64)) - db).abs() < 0.01, "{db} dB");
        }
    }

    #[test]
    fn faders_that_move_together_are_not_the_audio_law() {
        let mut d = linear();
        let gang: Vec<Event> = (0..6).flat_map(|n| d.decode(&message(0, LEVEL + n, &[(0x06, 0x60), (0x26, 0x40)])).unwrap()).collect();
        assert_eq!((d.law, gang.len()), (Some(Law::Linear), 6));
        assert!(gang.iter().all(|e| matches!(e, Event::Value(..))));
    }

    #[test]
    fn mute_groups_and_dcas_read_the_mutes_again() {
        let d = Sq::default();
        assert!(d.also_changes("/config/mute/2", "/ch/01/mix/on") && d.also_changes("/dca/3/on", "/ch/01/mix/on"));
        assert!(!d.also_changes("/dca/3/fader", "/ch/01/mix/on") && !d.also_changes("/config/mute/2", "/ch/01/mix/01/on") && !d.also_changes("/ch/01/mix/on", "/ch/02/mix/on"));
    }

    #[test]
    fn levels_survive_the_way_there_and_back() {
        for law in [Law::Linear, Law::Audio] {
            let mut last = 0;
            for i in 0..=1000 {
                let (level, v) = (i as f32 / 1000.0, level_out(law, i as f32 / 1000.0));
                assert!(v >= last && v < 16384, "{law:?} {level}");
                assert!(i == 0 || (v % STEP == 0) == (law == Law::Audio), "{law:?} {level} looks like the other law");
                assert!((level_in(law, v) - level).abs() < if law == Law::Audio { 0.008 } else { 0.0005 }, "{law:?} {level} {}", level_in(law, v));
                assert_eq!(level_out(law, level_in(law, v)), v, "{law:?} {level}");
                last = v;
            }
        }
    }

    #[test]
    fn scenes_are_loaded_by_number() {
        let sent = |v: Value| linear().order(&serde_json::json!({"snap": v})).map(|o| o.send.concat());
        let channel = linear().channel.unwrap();
        for (n, bank, program) in [(1, 0, 0), (120, 0, 0x77), (156, 1, 0x1b), (264, 2, 7), (300, 2, 0x2b)] { // the middle ones are the document's own examples
            assert_eq!(sent(serde_json::json!(["load", n])), Some(vec![0xb0 | channel, 0, bank, 0xc0 | channel, program]), "{n}");
        }
        for bad in [serde_json::json!(["load", 0]), serde_json::json!(["load", 301]), serde_json::json!(["load", -1]), serde_json::json!(["load", "5"]), serde_json::json!(["save", 5]), serde_json::json!(["load"])] {
            assert_eq!(sent(bad.clone()), None, "{bad}");
        }
        assert!(Sq::default().order(&serde_json::json!({"snap": ["load", 5]})).is_none()); // not connected yet
    }

    #[test]
    fn a_scene_reads_everything_again() {
        for bytes in ["B0 00 01 C0 1B", "B0 00 01 C0 1B 00"] { // firmware 1.5 is said to send a byte too many
            let events = linear().decode(&hex(bytes)).unwrap();
            assert!(!events.is_empty() && events.iter().all(|e| *e == Event::Reload { hold: true }));
        }
        assert_eq!(linear().decode(&hex("C1 1B")), Some(vec![])); // another channel: a soft key, not a scene
    }
    /// A Qu that has answered on MIDI channel 1.
    fn a_qu(law: Option<Law>) -> Sq {
        let mut d = Sq { law, ..Sq::qu() };
        let events = d.decode(&hex("B0 63 50 B0 62 41 B0 06 3F B0 26 7F")).unwrap();
        assert!(matches!(&events[..], [Event::Who { model, .. }, Event::Value(..)] if model == "Qu"));
        d
    }

    #[test]
    fn qu_messages_are_the_examples_in_the_makers_document() {
        let on = |channel: u8, law| Sq { channel: Some(channel - 1), ..a_qu(Some(law)) };
        let (linear, audio) = (Law::Linear, Law::Audio);
        for (channel, law, a, v, bytes) in [
            (1, linear, "/ch/01/mix/on", Val::Int(0), "B0 63 00 B0 62 00 B0 06 00 B0 26 01"),
            (1, linear, "/main/st/mix/on", Val::Int(1), "B0 63 00 B0 62 44 B0 06 00 B0 26 00"),
            (7, linear, "/config/mute/4", Val::Int(1), "B6 63 04 B6 62 03 B6 06 00 B6 26 01"),
            (1, linear, "/ch/01/mix/fader", Val::Float(0.75), "B0 63 40 B0 62 00 B0 06 76 B0 26 5C"),
            (1, audio, "/ch/01/mix/fader", Val::Float(0.75), "B0 63 40 B0 62 00 B0 06 62 B0 26 00"),
            (1, audio, "/ch/01/mix/fader", Val::Float(db_to_level(-20.)), "B0 63 40 B0 62 00 B0 06 2E B0 26 40"),
            (1, audio, "/auxin/03/mix/05/level", Val::Float(db_to_level(-20.)), "B0 63 43 B0 62 78 B0 06 2E B0 26 40"),
            (4, audio, "/auxin/03/mix/05/level", Val::Float(db_to_level(-12.)), "B3 63 43 B3 62 78 B3 06 3B B3 26 00"),
            (4, audio, "/grp/04/mix/08/level", Val::Float(db_to_level(-24.)), "B3 63 45 B3 62 2F B3 06 28 B3 26 40"),
            (14, audio, "/ch/30/mix/15/level", Val::Float(db_to_level(-12.)), "BD 63 4D BD 62 0A BD 06 3B BD 26 00"),
            (1, linear, "/ch/01/mix/pan", Val::Float(0.0), "B0 63 50 B0 62 00 B0 06 00 B0 26 00"),
            (1, linear, "/ch/01/mix/pan", Val::Float(0.5), "B0 63 50 B0 62 00 B0 06 3F B0 26 7F"),
            (1, linear, "/ch/24/mix/pan", Val::Float(0.6), "B0 63 50 B0 62 17 B0 06 4C B0 26 65"),
            (1, linear, "/ch/24/mix/05/pan", Val::Float(0.6), "B0 63 52 B0 62 5C B0 06 4C B0 26 65"),
            (4, linear, "/grp/03/mix/07/pan", Val::Float(0.25), "B3 63 55 B3 62 22 B3 06 1F B3 26 7F"),
            (11, linear, "/main/st/mix/19/pan", Val::Float(1.0), "BA 63 5E BA 62 26 BA 06 7F BA 26 7F"),
            (1, linear, "/ch/01/mix/st", Val::Int(1), "B0 63 60 B0 62 00 B0 06 00 B0 26 01"),
            (1, linear, "/fxrtn/01/mix/07/on", Val::Int(1), "B0 63 66 B0 62 1A B0 06 00 B0 26 01"),
        ] {
            assert_eq!(on(channel, law).write(a, &v).concat(), hex(bytes), "{a}");
        }
        for (channel, a, bytes) in [(1, "/ch/30/mix/05/pan", "B0 63 53 B0 62 24 B0 60 7F"), (5, "/bus/07/mix/17/pan", "B4 63 5E B4 62 39 B4 60 7F"), (12, "/fxrtn/02/mix/15/on", "BB 63 6E BB 62 0A BB 60 7F")] {
            assert_eq!(on(channel, linear).read(a), Some(hex(bytes)), "{a}");
        }
        // Only the numbers of these: the examples are one step up or down. The last two are the USB input's in the tables, where one example has another.
        for (a, msb, lsb) in [("/grp/05/mix/fader", 0x40, 0x34), ("/fxrtn/02/mix/03/level", 0x46, 0x22), ("/auxin/02/mix/08/pan", 0x53, 0x63), ("/bus/05/mix/17/pan", 0x5e, 0x33), ("/bus/02/mix/17/on", 0x6e, 0x2a), ("/auxin/03/mix/fader", 0x40, 0x24), ("/auxin/03/mix/on", 0, 0x24),
            // Not in the Qu's document: inputs to groups, at the SQ's numbers. The last one is the document's own first effect return.
            ("/ch/01/to/01", 0x66, 0x74), ("/ch/32/to/12", 0x69, 0x73), ("/auxin/03/to/12", 0x6a, 0x2f), ("/fxrtn/01/to/01", 0x6b, 0x34)] {
            assert_eq!(numbers(Model::Qu).0[a], pair(msb, lsb), "{a}");
        }
    }

    #[test]
    fn a_qu_has_only_what_its_own_tables_have() {
        let d = Sq::qu();
        for good in ["/ch/32/mix/12/pan", "/auxin/03/mix/16/on", "/grp/01/mix/02/level", "/grp/12/mix/11/pan", "/fxrtn/06/to/12", "/bus/12/mix/19/pan", "/mtx/03/mix/on", "/dca/8/fader", "/config/mute/8", "/ch/01/to/01", "/auxin/03/to/12"] {
            assert!(d.writable(good), "{good}");
        }
        // Inputs to groups aren't in the Qu's document, so they are only sent once the user asked for unproven controls.
        assert!(d.unproven("/ch/01/to/01") && d.unproven("/auxin/03/to/12") && !d.unproven("/fxrtn/06/to/12") && !d.unproven("/ch/01/mix/st") && !Sq::default().unproven("/ch/01/to/01"));
        // The rest are an SQ's: more inputs, returns and matrices, mutes of groups, and the balance of outputs and of every single aux.
        for bad in ["/ch/33/mix/on", "/auxin/04/mix/on", "/fxrtn/07/mix/on", "/mtx/04/mix/on", "/mtx/04/mix/fader", "/bus/01/mix/20/level", "/ch/33/to/01", "/grp/01/to/02", "/grp/01/mix/on", "/grp/05/mix/05/level", "/main/st/mix/pan", "/bus/01/mix/pan", "/ch/01/mix/02/pan", "/main/st/mix/18/pan"] {
            assert!(!d.writable(bad), "{bad}");
        }
    }

    #[test]
    fn a_qu_is_found_by_one_question_about_its_own_last_return() {
        let mut d = Sq::qu();
        assert_eq!((d.family(), d.probe().len()), ("qu", 32));
        assert_eq!(d.probe()[13], hex("B6 63 50 B6 62 41 B6 60 7F"));
        assert!(d.write("/ch/01/mix/on", &Val::Int(1)).is_empty());
        assert_eq!(d.decode(&hex("B6 63 5E B6 62 24 B6 06 3F B6 26 7F B7 63 50 B7 62 43 B7 06 3F B7 26 7F")), Some(vec![])); // an SQ's answers
        assert!(d.channel.is_none() && d.model == Model::Qu);
        d.decode(&hex("B6 63 50 B6 62 41 B6 06 3F B6 26 7F"));
        assert_eq!((d.channel, d.probe().len()), (Some(6), 1 + 28)); // looks for the fader law
        assert!(d.probe().iter().all(|m| m[0] == 0xb6 && m[7..] == [0x60, 0x7f]));
        // The law is found and used as on an SQ.
        let mut d = a_qu(None);
        d.decode(&hex("B0 63 4F B0 62 00 B0 06 62 B0 26 00 B0 62 01 B0 06 62 B0 26 00"));
        assert_eq!((d.law, d.decode(&hex("B0 63 40 B0 62 22 B0 06 3E B0 26 00")).unwrap().contains(&at("/auxin/02/mix/fader", 0.5))), (None, true));
    }

    #[test]
    fn cq_messages_are_the_examples_in_the_makers_document() {
        let d = Sq::cq();
        let level = |db| Val::Float(db_to_level(db));
        for (a, v, bytes) in [
            ("/ch/01/mix/on", Val::Int(0), "B0 63 00 B0 62 00 B0 06 00 B0 26 01"),
            ("/main/st/mix/on", Val::Int(1), "B0 63 00 B0 62 44 B0 06 00 B0 26 00"),
            ("/ch/01/mix/fader", level(0.), "B0 63 40 B0 62 00 B0 06 62 B0 26 00"),
            ("/ch/01/mix/fader", level(-20.), "B0 63 40 B0 62 00 B0 06 2E B0 26 40"),
            ("/ch/12/mix/02/level", level(-5.), "B0 63 41 B0 62 49 B0 06 4E B0 26 40"),
            ("/bus/05/mix/fader", level(5.), "B0 63 4F B0 62 05 B0 06 73 B0 26 40"),
            ("/fxrtn/02/mix/01/level", level(-10.), "B0 63 46 B0 62 20 B0 06 3E B0 26 00"),
            ("/fxrtn/01/mix/14/level", level(-15.), "B0 63 4E B0 62 05 B0 06 36 B0 26 00"),
            ("/dca/1/fader", level(-40.), "B0 63 4F B0 62 20 B0 06 0F B0 26 40"),
            ("/ch/01/mix/pan", Val::Float(0.0), "B0 63 50 B0 62 00 B0 06 00 B0 26 00"),
            ("/ch/01/mix/pan", Val::Float(0.5), "B0 63 50 B0 62 00 B0 06 40 B0 26 00"), // not the SQ's centre
            ("/ch/01/mix/pan", Val::Float(1.0), "B0 63 50 B0 62 00 B0 06 7F B0 26 7F"),
            ("/fxrtn/01/mix/01/pan", Val::Float(0.55), "B0 63 56 B0 62 14 B0 06 46 B0 26 32"),
        ] {
            assert_eq!(d.write(a, &v).concat(), hex(bytes), "{a}");
        }
        for (a, bytes) in [("/ch/01/mix/on", "B0 63 00 B0 62 00 B0 60 7F"), ("/ch/01/mix/fader", "B0 63 40 B0 62 00 B0 60 7F"), ("/auxin/01/mix/01/pan", "B0 63 52 B0 62 64 B0 60 7F"), ("/fxsend/02/mix/fader", "B0 63 4F B0 62 0E B0 60 7F")] {
            assert_eq!(d.read(a), Some(hex(bytes)), "{a}");
        }
        // Only the numbers of these: the examples are one step up or down.
        for (a, msb, lsb) in [("/fxrtn/03/mix/03/level", 0x46, 0x2e), ("/ch/03/mix/05/pan", 0x50, 0x60), ("/ch/10/mix/01/pan", 0x51, 0x30), ("/auxin/04/mix/05/pan", 0x53, 0x30)] {
            assert_eq!(numbers(Model::Cq).0[a], pair(msb, lsb), "{a}");
        }
        let sent = |n: u64| d.order(&serde_json::json!({"snap": ["load", n]})).map(|o| o.send.concat());
        assert_eq!([7, 64, 128].map(sent), [Some(hex("B0 00 00 C0 06")), Some(hex("B0 00 00 C0 3F")), Some(hex("B0 00 00 C0 7F"))]);
        assert_eq!([0, 129].map(sent), [None, None]);
    }

    #[test]
    fn a_cq_has_only_what_its_own_tables_have() {
        let d = Sq::cq();
        for good in ["/ch/16/mix/06/level", "/auxin/04/mix/16/level", "/fxrtn/04/mix/on", "/fxrtn/04/mix/15/level", "/bus/06/mix/on", "/dca/4/on", "/config/mute/4"] {
            assert!(d.writable(good), "{good}");
        }
        for bad in ["/ch/17/mix/on", "/auxin/05/mix/on", "/fxrtn/05/mix/on", "/bus/07/mix/fader", "/ch/01/mix/07/level", "/ch/01/mix/02/pan", "/ch/01/mix/01/on", "/ch/01/mix/st", "/fxsend/01/mix/on", "/fxrtn/02/mix/14/level", "/main/st/mix/pan", "/bus/01/mix/17/level", "/mtx/01/mix/on", "/grp/01/mix/fader", "/dca/5/on", "/config/mute/5"] {
            assert!(!d.writable(bad), "{bad}");
        }
    }

    #[test]
    fn a_cq_is_asked_two_harmless_things_on_channel_1_and_either_answer_will_do() {
        let ask = [hex("B0 63 4F B0 62 50 B0 60 7F"), hex("B0 63 50 B0 62 3F B0 60 7F"), hex("B0 63 50 B0 62 1E B0 60 7F")];
        for answer in ["B0 63 50 B0 62 3F B0 06 40 B0 26 00", "B0 63 50 B0 62 1E B0 06 40 B0 26 00"] {
            let mut d = Sq::cq();
            assert_eq!((d.family(), d.probe()), ("cq", ask.to_vec()));
            let who = |events: Vec<Event>| events.into_iter().any(|e| matches!(e, Event::Who { model, .. } if model == "CQ"));
            assert!(!who(d.decode(&hex("B0 63 40 B0 62 00 B0 06 62 B0 26 00")).unwrap())); // someone moved a fader
            assert!(!who(d.decode(&hex(answer).iter().map(|b| if *b == 0xb0 { 0xb4 } else { *b }).collect::<Vec<_>>()).unwrap())); // another desk on channel 5
            assert!(who(d.decode(&hex(answer)).unwrap()));
        }
    }

    #[test]
    fn a_cqs_levels_mean_the_same_from_the_first_one_on() {
        let mut d = Sq::cq();
        assert_eq!(d.decode(&hex("B0 63 40 B0 62 18 B0 06 62 B0 26 00")), Some(vec![at("/auxin/01/mix/fader", 0.75)]));
        // What would mean the linear law on an SQ is only a value between two rows of the table here.
        assert_eq!(d.decode(&hex("B0 63 40 B0 62 18 B0 06 62 B0 26 01")).unwrap().len(), 1);
        assert_eq!(d.decode(&hex("B0 63 40 B0 62 18 B0 06 62 B0 26 00")), Some(vec![at("/auxin/01/mix/fader", 0.75)]));
        assert_eq!(d.probe().len(), 3);
    }

    /// Their faders are an SQ+'s matrix sends, so it must not go on as what was picked.
    #[test]
    fn an_sq_plus_picked_as_a_qu_or_cq_goes_on_as_an_sq_plus() {
        for mut d in [Sq::qu(), Sq::cq()] {
            d.decode(&hex("B0 63 4F B0 62 50 B0 06 62 B0 26 00 B0 63 50 B0 62 41 B0 06 3F B0 26 7F B0 63 50 B0 62 3F B0 06 3F B0 26 7F"));
            assert_eq!((d.family(), d.channel, d.law), ("sq", None, None));
            assert!(d.write("/main/st/mix/fader", &Val::Float(0.75)).is_empty());
            let events = d.decode(&hex("B0 63 50 B0 62 43 B0 06 3F B0 26 7F B0 63 4F B0 62 50 B0 06 62 B0 26 00 B0 63 5E B0 62 24 B0 06 3F B0 26 7F")).unwrap();
            assert!(matches!(&events[..], [Event::Who { model, .. }, ..] if model == "SQ+"));
        }
    }
}
