//! Allen & Heath dLive with firmware 2.0 or later: MIDI messages over TCP, to the MixRack. Every value is 7 bits, so faders move in steps of half a dB.
//! Where each fact comes from, and what is still a guess, is in docs/desks/dlive.md. The pretend mixer is test/fake-dlive.mjs.
//! The desk can't be asked for its MIDI channel or for the buses it is set up with. Both show in what it answers: see `probe`.

use super::{Desk, Event, Order, Port, Then, Val, db_to_level, level_to_db};
use serde_json::Value;
use std::{
    cell::{Cell, RefCell},
    collections::{BTreeSet, HashMap, HashSet},
    sync::LazyLock,
    time::{Duration, Instant},
};

/// How long after asking which buses exist a mute still counts as the desk's answer.
const KNOCK_ANSWERED: Duration = Duration::from_secs(3);

/// The strips we offer: our name, how many, their MIDI channel counted from the desk's own, and their first number there.
/// The desk's numbers go on after some of these (62 mono and 31 stereo of each kind). That many wouldn't fit on a page.
const KINDS: &[(&str, u16, u16, u16)] = &[
    ("ch", 128, 0, 0x00),
    ("grp", 12, 1, 0x00),
    ("sgrp", 12, 1, 0x40),
    ("bus", 16, 2, 0x00),
    ("sbus", 24, 2, 0x40),
    ("mtx", 12, 3, 0x00),
    ("smtx", 12, 3, 0x40),
    ("fxsend", 8, 4, 0x00),
    ("sfxsend", 16, 4, 0x10),
    ("fxrtn", 16, 4, 0x20),
    ("main", 6, 4, 0x30),
    ("dca", 24, 4, 0x36),
    ("mute", 8, 4, 0x4e),
    ("ufxsend", 8, 4, 0x56),
    ("ufxrtn", 8, 4, 0x5e),
    ("headamp", 128, SOCKETS, 0x00),
];
/// Preamps are numbered by socket and use the desk's own channel. Here they come after the five channels of the strips.
const SOCKETS: u16 = 5;
const INPUTS: u16 = 128;
/// Input 128. Nothing else has this number, on any of the five channels.
const LAST_INPUT: u8 = 0x7f;

// Parameters that are set with an NRPN. The EQ has four for each band from EQ on: type, frequency, width, gain.
const FADER: u8 = 0x17;
const TO_MAIN: u8 = 0x18;
const PREAMP: u8 = 0x19;
const EQ: u8 = 0x1a;
const HPF: u8 = 0x30;
const HPF_ON: u8 = 0x31;
/// Which DCAs and mute groups an input is in. One parameter for all of them: the value says which one, and whether it goes in or out.
const MEMBER: u8 = 0x40;
const DCAS: u8 = 24;
const GROUPS: u8 = 8;
/// The types of the first and the last band as the page counts them, by the desk's numbers. The two in the middle are always bells.
const LOW: [u8; 3] = [0, 1, 4];
const HIGH: [u8; 3] = [0, 2, 3];

const ON: u8 = 0x7f;
/// From here up a switch is on.
const HALF: u8 = 0x40;
/// 0 dB. The maker's table has 2 steps per dB, all the way from −45 to +10 dB.
const UNITY: f32 = 107.0;
/// So many strips are asked at once whether they exist. That is as many a second as normal reading.
const AT_ONCE: usize = 100;

#[derive(Clone, Copy, Debug, PartialEq)]
enum What {
    /// Of a strip or DCA. The page counts those the other way round: 1 is on.
    Mute,
    /// Here 1 is muting.
    MuteGroup,
    Nrpn(u8),
    SendLevel(u16),
    SendOn(u16),
    Name,
    Colour,
    Gain,
    Pad,
    Phantom,
    /// In a DCA (0 to 23) or a mute group (24 to 31). Can be set and not asked for.
    Member(u8),
    /// The key and scale that all UFX units share. Can be set and not asked for: 0 is "not shown" and sends nothing.
    UfxKey,
    UfxScale,
}
use What::*;

#[derive(Default)]
pub struct Dlive {
    // Reading MIDI: the message type that later data belongs to, and the data of a message that isn't complete.
    status: u8,
    data: Vec<u8>,
    /// Reading an NRPN: its MIDI channel, the strip and the parameter.
    chosen: (u8, Option<u8>, Option<u8>),
    /// The MIDI channels that know an input 128, from 0, and the one that is the desk's own.
    answered: BTreeSet<u8>,
    base: Option<u8>,
    /// How many times AT_ONCE strips have been asked whether they exist, and those that do.
    rounds: usize,
    there: HashSet<u16>,
    /// When we last asked which buses exist. Only then does a mute say that one does: a mute key of the desk's own MIDI strips sends the same bytes.
    knocked: Cell<Option<Instant>>,
    /// What we last sent. The desk only keeps the nearest step, and reading that back would move a fader that someone is holding.
    sent: RefCell<HashMap<String, f32>>,
    /// What can't be asked for has to be told to the page as "not known": all of it once everything was forgotten, and the UFX key and scale after one was sent.
    forgot: Cell<bool>,
    keyed: Cell<bool>,
}

impl Desk for Dlive {
    fn family(&self) -> &'static str {
        "dlive"
    }
    fn port(&self) -> Port {
        Port::Tcp(51325)
    }
    /// First the name of input 128 on every MIDI channel, because only the desk's own has one. Then which buses exist: asking for one that doesn't
    /// again and again would hold up everything else. Then the colour of input 128, and that answer is what counts as being connected.
    fn probe(&self) -> Vec<Vec<u8>> {
        let Some(base) = self.base else { return (0..12).map(|c| sysex(c, &[0x01, LAST_INPUT])).collect() };
        let Some(some) = OPTIONAL.chunks(AT_ONCE).nth(self.rounds) else { return vec![sysex(base, &[0x04, LAST_INPUT])] };
        some.iter().map(|&id| knock(base, id)).chain([sysex(base, &[0x01, self.rounds as u8])]).collect()
    }
    /// Someone may have set up more buses since.
    fn read_all(&self) -> Vec<Vec<u8>> {
        let Some(base) = self.base else { return vec![] };
        self.knocked.set(Some(Instant::now()));
        self.forgot.set(true);
        OPTIONAL.iter().filter(|id| !self.there.contains(id)).map(|&id| knock(base, id)).collect()
    }
    fn read(&self, addr: &str) -> Option<Vec<u8>> {
        let (base, (id, what)) = (self.base?, setting(addr)?);
        let exists = |id| id < INPUTS || self.there.contains(&id);
        if !exists(id) || matches!(what, SendLevel(to) | SendOn(to) if !exists(to)) {
            return None;
        }
        Some(question(base, id, what)).filter(|q| !q.is_empty())
    }
    fn write(&self, addr: &str, v: &Val) -> Vec<Vec<u8>> {
        let (Some(base), Some((id, what))) = (self.base, setting(addr)) else { return vec![] };
        let (c, n) = place(base, id);
        if let (Name, Val::Text(name)) = (what, v) {
            // These are missing from the maker's list of characters.
            return vec![sysex(c, &[&[0x03, n][..], &name.bytes().filter(|b| (b' '..=b'~').contains(b) && !b"$:;^`|".contains(b)).collect::<Vec<_>>()].concat())];
        }
        let Some(b) = to_byte(what, v) else { return vec![] };
        if let Val::Float(f) = v {
            self.sent.borrow_mut().insert(addr.into(), *f);
        }
        vec![match what {
            Mute | MuteGroup => vec![0x90 | c, n, b, 0x90 | c, n, 0],
            Nrpn(p) => vec![0xb0 | c, 0x63, n, 0xb0 | c, 0x62, p, 0xb0 | c, 0x06, b],
            Member(_) => vec![0xb0 | c, 0x63, n, 0xb0 | c, 0x62, MEMBER, 0xb0 | c, 0x06, b],
            UfxKey | UfxScale => {
                self.keyed.set(true);
                vec![0xb0 | c, if what == UfxKey { 0x0c } else { 0x0d }, b]
            }
            SendLevel(to) => sysex(c, &[0x0d, n, place(base, to).0, place(base, to).1, b]),
            SendOn(to) => sysex(c, &[0x0e, n, place(base, to).0, place(base, to).1, b]),
            Colour => sysex(c, &[0x06, n, b]),
            Gain => vec![0xe0 | c, n, b],
            Pad => sysex(c, &[0x09, n, b]),
            Phantom => sysex(c, &[0x0c, n, b]),
            Name => return vec![],
        }]
    }
    /// MIDI as it can arrive: in any pieces, without repeating the message type, and with clock bytes anywhere.
    fn decode(&mut self, bytes: &[u8]) -> Option<Vec<Event>> {
        let mut events = vec![];
        for &b in bytes {
            match b {
                0xf8.. => {}
                0x80.. => {
                    let data = std::mem::take(&mut self.data);
                    if (self.status, b) == (0xf0, 0xf7) {
                        self.system(&data, &mut events);
                    }
                    self.status = b;
                }
                _ => {
                    self.data.push(b);
                    let whole = match self.status {
                        0xf0 => 100, // longer than any of the desk's own
                        0xc0..0xe0 => 1,
                        0x80..0xf0 => 2,
                        _ => 0, // the message type is missing
                    };
                    if self.data.len() >= whole {
                        let data = std::mem::take(&mut self.data);
                        if self.status < 0xf0 && whole > 0 {
                            self.short(&data, &mut events);
                        } else {
                            self.status = 0;
                        }
                    }
                }
            }
        }
        if self.base.is_some() && (self.forgot.get() || self.keyed.get()) {
            events.extend(blanks(self.forgot.replace(false)));
            self.keyed.set(false);
        }
        Some(events)
    }
    fn writable(&self, addr: &str) -> bool {
        setting(addr).is_some()
    }
    /// The maker's document has these messages. But the desk can't be asked what they are set to, so the page only shows what it sent itself.
    /// Putting an input in a DCA or mute group is the same, but the maker's own dLive Director 2.12 takes it and reports its own changes that way, so that is checked.
    fn unproven(&self, addr: &str) -> bool {
        matches!(setting(addr), Some((_, UfxKey | UfxScale)))
    }
    /// {"snap": ["load", 156]}: a bank change and then a program change.
    fn order(&self, v: &Value) -> Option<Order> {
        let (a, base) = (v["snap"].as_array()?, self.base?);
        let n = a.get(1)?.as_u64().filter(|n| a[0] == "load" && (1..=500).contains(n))? - 1;
        Some(Order { first: vec![], send: vec![vec![0xb0 | base, 0, (n >> 7) as u8, 0xc0 | base, (n & 127) as u8]], only_if: vec![], then: Then::Reload { hold: true } })
    }
    /// Whether the desk reports the strips that a mute group or DCA mutes isn't documented, so they are read again. So is a mute that changed at the desk,
    /// because the keys of its MIDI strips can send the same bytes as the mute of a group.
    fn also_changes(&self, changed: &str, other: &str) -> bool {
        let many = changed.starts_with("/config/mute/") || changed.starts_with("/dca/") && changed.ends_with("/on");
        many && other.ends_with("/mix/on") || changed == other && changed.ends_with("/mix/on")
    }
    fn longest_name(&self) -> usize {
        8
    }
    /// About 2500 bytes a second each way. How much the desk can take isn't documented.
    fn reads_per_tick(&self) -> usize {
        2
    }
}

impl Dlive {
    /// A strip's number from the MIDI channel it is on, if that is one of the desk's five.
    fn strip(&self, channel: u8, n: u8) -> Option<u16> {
        channel.checked_sub(self.base?).filter(|kind| *kind < 5).map(|kind| u16::from(kind) * 128 + u16::from(n))
    }
    fn short(&mut self, data: &[u8], events: &mut Vec<Event>) {
        let (kind, channel) = (self.status & 0xf0, self.status & 15);
        match (kind, data) {
            // Velocity 0 is the end of a note, and says nothing.
            (0x90, &[n, v]) if v > 0 => {
                for what in [Mute, MuteGroup] {
                    self.value(self.strip(channel, n), what, v, events); // a strip has only one of them
                }
            }
            (0xb0, &[controller, v]) => {
                // Whole NRPNs only: a MIDI strip of the desk can send any single one of these.
                let (at, n, p) = std::mem::take(&mut self.chosen);
                match (controller, n, p) {
                    (0x63, ..) => self.chosen = (channel, Some(v), None),
                    (0x62, Some(_), None) if at == channel => self.chosen = (at, n, Some(v)),
                    // 00 to 1F takes out and 40 to 5F puts in. The document doesn't say that the desk reports these.
                    (0x06, Some(n), Some(MEMBER)) if at == channel && v & 0x20 == 0 => self.value(self.strip(channel, n), Member(v & 0x1f), v, events),
                    (0x06, Some(n), Some(p)) if at == channel => self.value(self.strip(channel, n), Nrpn(p), v, events),
                    _ => {}
                }
            }
            // Someone loaded a scene. The desk doesn't say what that changed.
            (0xc0, _) if self.base == Some(channel) => events.push(Event::Reload { hold: true }),
            (0xe0, &[socket, v]) if self.base == Some(channel) => self.value(Some(SOCKETS * 128 + u16::from(socket)), Gain, v, events),
            _ => {}
        }
    }
    fn system(&mut self, data: &[u8], events: &mut Vec<Event>) {
        // The two bytes after the maker's are a version, and the next one is the MIDI channel.
        let [0x00, 0x00, 0x1a, 0x50, 0x10, _, _, channel, data @ ..] = data else { return };
        let channel = *channel;
        if self.base.is_none() {
            // The second answer comes after every channel has had the question. If more than one has an input 128, this isn't what we think it is.
            if matches!(data, [0x02, LAST_INPUT, ..]) && channel < 12 && !self.answered.insert(channel) && self.answered.len() == 1 {
                self.base = Some(channel);
            }
            return;
        }
        match *data {
            [0x02 | 0x03, n, ref name @ ..] => {
                if let Some(a) = self.strip(channel, n).and_then(|id| address(id, Name)) {
                    let name: String = name.iter().filter(|b| (b' '..=b'~').contains(b)).map(|&b| b as char).collect();
                    events.push(Event::Value(a, Val::Text(name.trim_end().into())));
                }
                if self.strip(channel, n) == Some(self.rounds as u16) {
                    self.rounds += 1;
                }
            }
            [0x05 | 0x06, n, v] => {
                if self.strip(channel, n) == Some(u16::from(LAST_INPUT)) && self.rounds * AT_ONCE >= OPTIONAL.len() {
                    events.push(Event::Who { name: String::new(), model: "dLive".into() });
                }
                self.value(self.strip(channel, n), Colour, v, events);
            }
            [id @ (0x08 | 0x09 | 0x0b | 0x0c), n, v] if self.base == Some(channel) => self.value(Some(SOCKETS * 128 + u16::from(n)), if id < 0x0a { Pad } else { Phantom }, v, events),
            [id @ (0x0d | 0x0e), n, to, m, v] => {
                if let Some(to) = self.strip(to, m) {
                    self.value(self.strip(channel, n), if id == 0x0d { SendLevel(to) } else { SendOn(to) }, v, events);
                }
            }
            _ => {}
        }
    }
    fn value(&mut self, id: Option<u16>, what: What, b: u8, events: &mut Vec<Event>) {
        let Some((id, a)) = id.and_then(|id| Some((id, address(id, what)?))) else { return };
        let Some(mut v) = from_byte(what, b) else { return };
        let connected = self.rounds * AT_ONCE >= OPTIONAL.len();
        if connected && id >= INPUTS && matches!(what, Mute | MuteGroup) && !self.there.contains(&id) && self.knocked.get().is_none_or(|t| t.elapsed() > KNOCK_ANSWERED) {
            return;
        }
        // Someone set up another bus while we were connected. The pages asked for the rest of it before it was known to exist.
        if self.there.insert(id) && id >= INPUTS && self.rounds * AT_ONCE >= OPTIONAL.len() {
            events.push(Event::Reload { hold: false });
        }
        // Kept when another step arrives: that can be the late echo of an earlier move.
        if let Some(f) = self.sent.get_mut().get(&a)
            && to_byte(what, &Val::Float(*f)) == Some(b)
        {
            v = Val::Float(*f);
        }
        events.push(Event::Value(a, v));
    }
}

fn sysex(channel: u8, rest: &[u8]) -> Vec<u8> {
    [&[0xf0, 0x00, 0x00, 0x1a, 0x50, 0x10, 0x01, 0x00, channel], rest, &[0xf7]].concat()
}
/// The MIDI channel and number of a strip or socket.
fn place(base: u8, id: u16) -> (u8, u8) {
    (base + (id / 128 % SOCKETS) as u8, (id % 128) as u8)
}
fn question(base: u8, id: u16, what: What) -> Vec<u8> {
    let (c, n) = place(base, id);
    let send = |kind, to| { let (to, m) = place(base, to); sysex(c, &[0x05, 0x0f, kind, n, to, m]) };
    match what {
        Mute | MuteGroup => sysex(c, &[0x05, 0x09, n]),
        Nrpn(p) => sysex(c, &[0x05, 0x0b, p, n]),
        SendLevel(to) => send(0x0d, to),
        SendOn(to) => send(0x0e, to),
        Name => sysex(c, &[0x01, n]),
        Colour => sysex(c, &[0x04, n]),
        Gain => sysex(c, &[0x05, 0x0b, PREAMP, n]),
        Pad => sysex(c, &[0x07, n]),
        Phantom => sysex(c, &[0x0a, n]),
        Member(_) | UfxKey | UfxScale => vec![], // the document has no question for these
    }
}
/// Every strip has a mute and every socket has 48 V, so an answer to that shows that it exists.
fn knock(base: u8, id: u16) -> Vec<u8> {
    question(base, id, if id >= SOCKETS * 128 { Phantom } else { Mute })
}

/// The highest value of a setting that isn't a switch or a level.
fn top(what: What) -> Option<f32> {
    match what {
        Gain | Nrpn(HPF) => Some(127.0),
        Nrpn(p @ EQ..HPF) => [None, Some(127.0), Some(24.0), Some(126.0)][usize::from((p - EQ) % 4)],
        _ => None,
    }
}
fn types(what: What) -> Option<[u8; 3]> {
    match what {
        Nrpn(EQ) => Some(LOW),
        Nrpn(p) if p == EQ + 12 => Some(HIGH),
        _ => None,
    }
}
fn to_byte(what: What, v: &Val) -> Option<u8> {
    match (what, v) {
        (Mute, Val::Int(on)) => Some(if *on != 0 { HALF - 1 } else { ON }),
        (MuteGroup, Val::Int(on)) => Some(if *on != 0 { ON } else { HALF - 1 }),
        (Colour, Val::Int(c)) => Some((c & 7) as u8), // the page has eight more, and the desk doesn't
        (Nrpn(TO_MAIN | HPF_ON) | SendOn(_) | Pad | Phantom, Val::Int(on)) => Some(if *on != 0 { ON } else { 0 }),
        (Member(k), Val::Int(on)) => Some(if *on != 0 { HALF + k } else { k }),
        (UfxKey, Val::Int(i @ 1..=12)) | (UfxScale, Val::Int(i @ 1..=2)) => Some((*i - 1) as u8),
        (_, Val::Int(i)) => types(what)?.get(usize::try_from(*i).ok()?).copied(),
        (Nrpn(FADER) | SendLevel(_), Val::Float(f)) => Some((UNITY + 2.0 * level_to_db(*f)).round().clamp(0.0, 127.0) as u8),
        (_, Val::Float(f)) => top(what).map(|top| (f.clamp(0.0, 1.0) * top).round() as u8),
        _ => None,
    }
}
fn from_byte(what: What, b: u8) -> Option<Val> {
    Some(match what {
        Mute => Val::Int(i32::from(b < HALF)),
        Colour => Val::Int(Some(i32::from(b)).filter(|c| *c < 8)?),
        MuteGroup | Nrpn(TO_MAIN | HPF_ON) | SendOn(_) | Pad | Phantom | Member(_) => Val::Int(i32::from(b >= HALF)),
        UfxKey | UfxScale => return None,
        Nrpn(FADER) | SendLevel(_) => Val::Float(if b == 0 { 0.0 } else { db_to_level((f32::from(b) - UNITY) / 2.0) }),
        _ => match types(what) {
            Some(types) => Val::Int(types.iter().position(|t| *t == b)? as i32),
            None => Val::Float((f32::from(b) / top(what)?).min(1.0)),
        },
    })
}

/// The start of each strip's addresses, with its number and kind.
static STRIPS: LazyLock<HashMap<String, (u16, &str)>> = LazyLock::new(|| {
    let name = |kind: &str, i| match kind {
        "mute" => format!("/config/mute/{}", i + 1),
        "headamp" => format!("/headamp/{i:03}"),
        _ => format!("/{kind}/{:02}", i + 1),
    };
    KINDS.iter().flat_map(|&(kind, many, channel, first)| (0..many).map(move |i| (name(kind, i), (channel * 128 + first + i, kind)))).collect()
});
static NAMES: LazyLock<HashMap<u16, &str>> = LazyLock::new(|| STRIPS.iter().map(|(name, (id, _))| (*id, name.as_str())).collect());
/// Everything that may not exist on this desk. The inputs always do.
static OPTIONAL: LazyLock<Vec<u16>> = LazyLock::new(|| {
    let mut all: Vec<u16> = NAMES.keys().copied().filter(|id| *id >= INPUTS).collect();
    all.sort();
    all
});

/// What can be sent where. The document only has a switch for inputs to groups and auxes, and doesn't say which levels exist: these are the usual ones.
fn goes(from: &str, to: &str, switch: bool) -> bool {
    match (from, to) {
        ("ch", "bus" | "sbus") => true,
        ("ch", "grp" | "sgrp") => switch,
        ("ch" | "fxrtn" | "grp" | "sgrp", "bus" | "sbus" | "fxsend" | "sfxsend") => !switch,
        ("grp" | "sgrp" | "bus" | "sbus" | "main", "mtx" | "smtx") => !switch,
        _ => false,
    }
}
/// What can be set and not asked for, as the page has to show it before anything was sent: off, or "not shown".
fn blanks(all: bool) -> Vec<Event> {
    let members = (0..INPUTS).flat_map(|id| (0..DCAS + GROUPS).filter_map(move |k| address(id, Member(k))));
    UFX.iter().map(|a| a.to_string()).chain(members.take(if all { usize::MAX } else { 0 })).map(|a| Event::Value(a, Val::Int(0))).collect()
}
/// The key and the scale. They are sent on the desk's own MIDI channel.
const UFX: [&str; 2] = ["/config/ufx/key", "/config/ufx/scale"];
fn setting(addr: &str) -> Option<(u16, What)> {
    if let Some(i) = UFX.iter().position(|a| *a == addr) {
        return Some((0, [UfxKey, UfxScale][i]));
    }
    let cut = if STRIPS.contains_key(addr) { addr.len() } else { addr.match_indices('/').nth(2)?.0 };
    let (strip, rest) = addr.split_at(cut);
    let &(id, kind) = STRIPS.get(strip)?;
    let what = match (kind, rest) {
        ("mute", "") => MuteGroup,
        ("dca", "/on") => Mute,
        ("headamp", "/gain") => Gain,
        ("headamp", "/pad") => Pad,
        ("headamp", "/phantom") => Phantom,
        ("mute" | "headamp", _) => return None,
        (_, "/config/name") => Name,
        (_, "/config/color") => Colour,
        ("dca", "/fader") => Nrpn(FADER),
        ("dca", _) => return None,
        (_, "/mix/on") => Mute,
        (_, "/mix/fader") => Nrpn(FADER),
        ("ch", "/mix/st") => Nrpn(TO_MAIN),
        ("ch", "/preamp/hpon") => Nrpn(HPF_ON),
        ("ch", "/preamp/hpf") => Nrpn(HPF),
        ("ch", _) if rest.starts_with("/grp/") => match rest["/grp/".len()..].split_once('/')? {
            ("dca", n) => Member((1..=DCAS).find(|k| format!("{k:02}") == n)? - 1),
            ("mute", n) => Member(DCAS + (1..=GROUPS).find(|k| k.to_string() == n)? - 1),
            _ => return None,
        },
        _ => {
            if let Some((to, what)) = rest.strip_prefix("/to").and_then(|r| r.rsplit_once('/')) {
                let &(to, other) = STRIPS.get(to)?;
                match what {
                    "level" if goes(kind, other, false) => SendLevel(to),
                    "on" if goes(kind, other, true) => SendOn(to),
                    _ => return None,
                }
            } else {
                let (band, what) = rest.strip_prefix("/eq/").filter(|_| matches!(kind, "ch" | "grp" | "sgrp" | "bus" | "sbus" | "mtx" | "smtx" | "main"))?.split_once('/')?;
                let band = ["1", "2", "3", "4"].iter().position(|b| *b == band)?;
                let what = ["type", "f", "q", "g"].iter().position(|w| *w == what).filter(|w| *w > 0 || band % 3 == 0)?;
                Nrpn(EQ + (band * 4 + what) as u8)
            }
        }
    };
    Some((id, what))
}
/// The other way round, and nothing for what we don't offer.
fn address(id: u16, what: What) -> Option<String> {
    let strip = *NAMES.get(&id)?;
    let mix = if strip.starts_with("/dca/") { "" } else { "/mix" };
    let rest = match what {
        MuteGroup => String::new(),
        Mute => format!("{mix}/on"),
        Nrpn(FADER) => format!("{mix}/fader"),
        Nrpn(TO_MAIN) => "/mix/st".into(),
        Nrpn(HPF) => "/preamp/hpf".into(),
        Nrpn(HPF_ON) => "/preamp/hpon".into(),
        Nrpn(p) => format!("/eq/{}/{}", p.checked_sub(EQ)? / 4 + 1, ["type", "f", "q", "g"][usize::from(p - EQ) % 4]),
        SendLevel(to) => format!("/to{}/level", NAMES.get(&to)?),
        SendOn(to) => format!("/to{}/on", NAMES.get(&to)?),
        Name => "/config/name".into(),
        Colour => "/config/color".into(),
        Gain => "/gain".into(),
        Pad => "/pad".into(),
        Phantom => "/phantom".into(),
        Member(k) if k < DCAS => format!("/grp/dca/{:02}", k + 1),
        Member(k) => format!("/grp/mute/{}", k - DCAS + 1),
        UfxKey | UfxScale => return None,
    };
    Some(format!("{strip}{rest}")).filter(|a| setting(a) == Some((id, what)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn hex(text: &str) -> Vec<u8> {
        text.split(' ').map(|b| u8::from_str_radix(b, 16).unwrap()).collect()
    }
    /// The document's "SysEx Header", and what follows it.
    fn sys(rest: &str) -> Vec<u8> {
        hex(&format!("F0 00 00 1A 50 10 01 00 {rest} F7"))
    }
    /// A desk on this MIDI channel that has every strip we know.
    fn on(channel: u8) -> Dlive {
        Dlive { base: Some(channel - 1), rounds: 9, there: OPTIONAL.iter().copied().collect(), ..Dlive::default() }
    }
    fn float(a: &str, v: f32) -> Event {
        Event::Value(a.into(), Val::Float(v))
    }
    fn int(a: &str, v: i32) -> Event {
        Event::Value(a.into(), Val::Int(v))
    }

    #[test]
    fn messages_are_as_in_the_makers_document() {
        let level = |db| Val::Float(db_to_level(db));
        for (channel, a, v, bytes) in [
            (12, "/ch/01/mix/on", Val::Int(0), hex("9B 00 7F 9B 00 00")),
            (1, "/ch/128/mix/on", Val::Int(1), hex("90 7F 3F 90 7F 00")),
            (1, "/grp/12/mix/on", Val::Int(0), hex("91 0B 7F 91 0B 00")),
            (1, "/sbus/24/mix/on", Val::Int(0), hex("92 57 7F 92 57 00")),
            (1, "/dca/24/on", Val::Int(0), hex("94 4D 7F 94 4D 00")),
            (1, "/config/mute/8", Val::Int(1), hex("94 55 7F 94 55 00")),
            (1, "/ufxsend/01/mix/on", Val::Int(0), hex("94 56 7F 94 56 00")),
            (1, "/ufxsend/08/mix/fader", level(0.0), hex("B4 63 5D B4 62 17 B4 06 6B")),
            (12, "/ufxrtn/08/mix/fader", level(-10.0), hex("BF 63 65 BF 62 17 BF 06 57")),
            (1, "/config/mute/1", Val::Int(0), hex("94 4E 3F 94 4E 00")),
            (2, "/ch/03/mix/fader", level(0.0), hex("B1 63 02 B1 62 17 B1 06 6B")),
            (1, "/smtx/12/mix/fader", level(10.0), hex("B3 63 4B B3 62 17 B3 06 7F")),
            (1, "/dca/01/fader", level(-45.0), hex("B4 63 36 B4 62 17 B4 06 11")),
            (1, "/main/06/mix/fader", Val::Float(0.0), hex("B4 63 35 B4 62 17 B4 06 00")),
            (1, "/ch/01/mix/st", Val::Int(1), hex("B0 63 00 B0 62 18 B0 06 7F")),
            (1, "/fxrtn/16/to/sfxsend/16/level", level(-10.0), sys("04 0D 2F 04 1F 57")),
            (3, "/ch/02/to/sbus/01/level", level(5.0), sys("02 0D 01 04 40 75")),
            (1, "/ch/02/to/sgrp/01/on", Val::Int(1), sys("00 0E 01 01 40 7F")),
            (1, "/main/01/to/mtx/02/level", level(-5.0), sys("04 0D 30 03 01 61")),
            (1, "/headamp/064/gain", Val::Float(1.0), hex("E0 40 7F")),
            (1, "/headamp/127/pad", Val::Int(1), sys("00 09 7F 7F")),
            (5, "/headamp/000/phantom", Val::Int(0), sys("04 0C 00 00")),
            (1, "/ch/01/config/name", Val::Text("Kick: 1".into()), sys("00 03 00 4B 69 63 6B 20 31")),
            (1, "/dca/01/config/color", Val::Int(9), sys("04 06 36 01")),
            (1, "/ch/01/eq/1/type", Val::Int(2), hex("B0 63 00 B0 62 1A B0 06 04")),
            (1, "/ch/01/eq/4/type", Val::Int(1), hex("B0 63 00 B0 62 26 B0 06 02")),
            (1, "/bus/01/eq/2/f", Val::Float(1.0), hex("B2 63 00 B2 62 1F B2 06 7F")),
            (1, "/ch/01/eq/3/q", Val::Float(1.0), hex("B0 63 00 B0 62 24 B0 06 18")),
            (1, "/ch/01/eq/4/g", Val::Float(0.5), hex("B0 63 00 B0 62 29 B0 06 3F")),
            (1, "/ch/01/preamp/hpf", Val::Float(0.0), hex("B0 63 00 B0 62 30 B0 06 00")),
            (1, "/ch/01/preamp/hpon", Val::Int(1), hex("B0 63 00 B0 62 31 B0 06 7F")),
            (1, "/ch/01/grp/dca/01", Val::Int(1), hex("B0 63 00 B0 62 40 B0 06 40")),
            (12, "/ch/128/grp/dca/24", Val::Int(1), hex("BB 63 7F BB 62 40 BB 06 57")),
            (1, "/ch/02/grp/dca/24", Val::Int(0), hex("B0 63 01 B0 62 40 B0 06 17")),
            (1, "/ch/01/grp/mute/1", Val::Int(1), hex("B0 63 00 B0 62 40 B0 06 58")),
            (1, "/ch/01/grp/mute/8", Val::Int(1), hex("B0 63 00 B0 62 40 B0 06 5F")),
            (1, "/ch/01/grp/mute/1", Val::Int(0), hex("B0 63 00 B0 62 40 B0 06 18")),
            (1, "/ch/01/grp/mute/8", Val::Int(0), hex("B0 63 00 B0 62 40 B0 06 1F")),
        ] {
            let sent = on(channel).write(a, &v).concat();
            assert_eq!(sent, bytes, "{a}");
            // And what the desk would say after that is what we sent, except for a name and a colour it can't have.
            let events = on(channel).decode(&sent).unwrap();
            if !a.contains("config/n") && !a.contains("color") {
                assert_eq!(events, [Event::Value(a.into(), v)], "{a}");
            }
        }
        for (channel, a, rest) in [
            (1, "/ch/01/mix/on", "00 05 09 00"),
            (1, "/bus/16/mix/fader", "02 05 0B 17 0F"),
            (1, "/ch/01/mix/st", "00 05 0B 18 00"),
            (12, "/ch/01/to/bus/02/level", "0B 05 0F 0D 00 0D 01"),
            (1, "/ch/01/to/grp/02/on", "00 05 0F 0E 00 01 01"),
            (1, "/headamp/065/gain", "00 05 0B 19 41"),
            (1, "/headamp/065/pad", "00 07 41"),
            (1, "/headamp/065/phantom", "00 0A 41"),
            (1, "/fxsend/08/config/name", "04 01 07"),
            (1, "/ufxrtn/01/config/name", "04 01 5E"),
            (1, "/grp/01/config/color", "01 04 00"),
            (1, "/ch/01/eq/2/q", "00 05 0B 20 00"),
            (1, "/ch/01/preamp/hpf", "00 05 0B 30 00"),
        ] {
            assert_eq!(on(channel).read(a), Some(sys(rest)), "{a}");
        }
    }

    #[test]
    fn only_settings_of_the_document_can_be_written() {
        let d = Dlive::default();
        for good in ["/ch/128/to/sfxsend/16/level", "/sgrp/12/to/smtx/12/level", "/main/06/eq/4/type", "/mtx/12/eq/2/f", "/dca/24/config/name", "/headamp/000/gain"] {
            assert!(d.writable(good), "{good}");
        }
        for bad in ["/ch/129/mix/on", "/ch/1/mix/on", "/ch/01", "/ch/01/", "/ch/01/eq/on", "/ch/01/eq/2/type", "/ch/01/eq/5/f", "/ch/01/mix/pan", "/ch/01/to/fxsend/01/on", "/ch/01/to/mtx/01/level", "/ch/01/to/ch/02/level", "/ch/01/to/bus/01", "/ch/01/tobus/01/on",
            "/grp/01/mix/st", "/grp/01/to/bus/01/on", "/bus/01/to/bus/02/level", "/mtx/01/to/mtx/02/level", "/fxrtn/01/eq/1/f", "/ufxrtn/01/eq/1/f", "/ufxrtn/01/to/bus/01/level", "/ch/01/to/ufxsend/01/level", "/ufxsend/09/mix/on", "/dca/01/mix/on", "/dca/25/on", "/config/mute/9", "/config/mute/1/config/name", "/headamp/128/gain", "/headamp/000/config/name",
            "/ch/01/grp/dca", "/ch/01/grp/mute", "/ch/01/grp/dca/1", "/ch/01/grp/dca/00", "/ch/01/grp/dca/25", "/ch/01/grp/mute/01", "/ch/01/grp/mute/9", "/ch/01/grp/mute/+1", "/ch/01/grp/dca/01/x", "/fxrtn/01/grp/dca/01", "/dca/01/grp/dca/02",
            "/config/ufx", "/config/ufx/key/1", "/config/ufx/type", "", "/", "//", "///"] {
            assert!(!d.writable(bad), "{bad}");
        }
    }

    #[test]
    fn no_value_makes_a_byte_that_midi_doesnt_have() {
        let d = on(12);
        let ends = ["config/name", "config/color", "mix/on", "mix/fader", "mix/st", "preamp/hpf", "eq/1/type", "eq/1/q", "eq/4/g", "to/sbus/24/level", "to/sbus/24/on", "grp/dca/24", "grp/mute/8"].map(|a| format!("/ch/128/{a}"));
        for a in ends.iter().map(String::as_str).chain(["/headamp/127/gain", "/headamp/127/pad", "/config/ufx/key", "/config/ufx/scale"]) {
            for v in [Val::Int(i32::MIN), Val::Int(-1), Val::Int(i32::MAX), Val::Float(-1.0), Val::Float(9.0), Val::Float(f32::NAN), Val::Text("ü\u{7f}\n~".into())] {
                for m in d.write(a, &v) {
                    let count = m.iter().filter(|b| **b >= 0x80).count();
                    assert!(m[0] >= 0x80 && count == if m[0] == 0xf0 { 2 } else { m.len() / 3 }, "{a} {v:?} {m:02X?}");
                }
            }
        }
    }

    #[test]
    fn levels_are_the_makers_table_both_ways() {
        for (db, b) in [(10., 127), (5., 117), (0., 107), (-5., 97), (-10., 87), (-15., 77), (-20., 67), (-25., 57), (-30., 47), (-35., 37), (-40., 27), (-45., 17), (f32::NEG_INFINITY, 0)] {
            let level = Val::Float(db_to_level(db));
            assert_eq!((to_byte(Nrpn(FADER), &level), from_byte(Nrpn(FADER), b)), (Some(b), Some(level)), "{db} dB");
        }
    }

    #[test]
    fn every_value_survives_the_way_there_and_back() {
        for (what, last) in [(Nrpn(FADER), 127), (SendLevel(0), 127), (Gain, 127), (Nrpn(HPF), 127), (Nrpn(EQ + 1), 127), (Nrpn(EQ + 6), 24), (Nrpn(EQ + 15), 126), (Colour, 7)] {
            for b in 0..=last {
                assert_eq!(to_byte(what, &from_byte(what, b).unwrap()), Some(b), "{what:?}");
            }
        }
        assert_eq!(from_byte(Nrpn(EQ + 3), 127), Some(Val::Float(1.0))); // the document writes +15 dB as 126 and as 7F
        assert_eq!((from_byte(Nrpn(EQ), 2), from_byte(Nrpn(EQ + 12), 4), from_byte(Colour, 8)), (None, None, None)); // a type that band can't have
    }

    #[test]
    fn reading_back_a_step_doesnt_move_a_held_fader() {
        let mut d = on(1);
        let a = "/ch/01/mix/fader";
        for (held, step) in [(0.7512, "6B"), (0.02, "00")] {
            d.write(a, &Val::Float(held));
            assert_eq!(d.decode(&hex(&format!("B0 63 00 62 17 06 {step}"))), Some(vec![float(a, held)]));
        }
        assert_eq!(d.decode(&hex("B0 63 00 62 17 06 57")), Some(vec![float(a, 0.5)])); // someone else moved it
        assert_eq!(d.decode(&hex("B0 63 00 62 17 06 00")), Some(vec![float(a, 0.02)])); // a late echo in between doesn't make it forget
        assert_eq!(on(1).decode(&hex("B0 63 00 62 17 06 00")), Some(vec![float(a, 0.0)]));
    }

    #[test]
    fn messages_can_arrive_in_any_pieces() {
        // Three mutes without repeating the type, a clock byte in the middle, ends of notes, an NRPN, a name and a send, another maker's SysEx.
        let bytes = [hex("90 00 7F 01 FE 01 02 40 02 00 80 03 7F B4 63 36 62 17 F8 06 6B F0 7F 7F 06 01 F7"), sys("00 02 00 4B 69 F8 63 6B 20 00"), sys("00 02 01"), sys("00 0D 00 02 40 57"), hex("E0 00 7F")].concat();
        let want = vec![int("/ch/01/mix/on", 0), int("/ch/02/mix/on", 1), int("/ch/03/mix/on", 0), float("/dca/01/fader", 0.75), Event::Value("/ch/01/config/name".into(), Val::Text("Kick".into())),
            Event::Value("/ch/02/config/name".into(), Val::Text(String::new())), float("/ch/01/to/sbus/01/level", 0.5), float("/headamp/000/gain", 1.0)];
        assert_eq!(on(1).decode(&bytes).unwrap(), want);
        let mut d = on(1);
        assert_eq!(bytes.iter().flat_map(|b| d.decode(&[*b]).unwrap()).collect::<Vec<_>>(), want);
    }

    #[test]
    fn half_messages_and_the_desks_midi_strips_say_nothing() {
        for bad in ["B0 06 6B", "B0 63 00 06 6B", "B0 62 17 06 6B", "B0 63 00 62 17 63 01 06 6B", "B0 63 00 B1 62 17 B0 06 6B", "B0 63 00 62 17 07 01 06 6B", "00 7F", "95 00 7F", "B0 63 00 62 16 06 01", "B0 63 00 62 40 06 21", "B0 63 00 62 40 06 7F", "B4 63 00 62 40 06 41", "F0 00 00 1A 50 10 01 00 00 05 00 90", "B0 0C 01 0D 01", "E1 00 7F"] {
            assert_eq!(on(1).decode(&hex(bad)), Some(vec![]), "{bad}");
        }
        // The fader of the desk's MIDI strip 7, after a real change on the same channel
        assert_eq!(on(1).decode(&hex("B1 63 00 62 17 06 6B 06 11")), Some(vec![float("/grp/01/mix/fader", 0.75)]));
        for bad in ["00 05 00 08", "00 05 00", "00 0D 00 02 40", "00 0D 00 09 40 10", "09 05 00 01", "00 05 0B 17 00"] {
            assert_eq!(on(1).decode(&sys(bad)), Some(vec![]), "{bad}");
        }
        let mut d = on(1);
        d.decode(&[&[0xf0][..], &[1; 5000]].concat());
        assert!(d.data.len() < 100);
        assert_eq!(d.decode(&hex("90 00 7F")), Some(vec![int("/ch/01/mix/on", 0)]));
    }

    #[test]
    fn connecting_finds_the_midi_channel_and_the_buses_and_only_asks() {
        let mut d = Dlive::default();
        assert_eq!((d.probe().len(), &d.probe()[11]), (12, &sys("0B 01 7F")));
        assert!(d.read("/ch/01/mix/on").is_none() && d.write("/ch/01/mix/on", &Val::Int(1)).is_empty());
        for _ in 0..2 {
            assert_eq!((d.base, d.decode(&sys("06 02 7F 41"))), (None, Some(vec![])));
        }
        assert_eq!(d.base, Some(6));
        let mut asked = 0;
        for round in 0..OPTIONAL.len().div_ceil(AT_ONCE) {
            asked += d.probe().len() - 1;
            assert_eq!(d.probe(), d.probe()); // the server makes far more of these than it sends
            assert_eq!(d.decode(&sys("06 05 7F 01")), Some(vec![int("/ch/128/config/color", 1)])); // someone chose a colour: not yet an answer
            d.decode(&hex("98 40 3F")); // stereo aux 1 exists
            d.decode(&sys(&format!("06 02 {round:02X} 41")));
        }
        assert_eq!((asked, d.probe()), (OPTIONAL.len(), vec![sys("06 04 7F")]));
        assert_eq!(d.decode(&sys("06 05 7F 01")).unwrap()[0], Event::Who { name: String::new(), model: "dLive".into() });
        for (a, there) in [("/sbus/01/mix/fader", true), ("/sbus/02/mix/fader", false), ("/ch/01/to/sbus/01/on", true), ("/ch/01/to/sbus/02/on", false), ("/ch/128/mix/fader", true), ("/headamp/000/gain", false)] {
            assert_eq!(d.read(a).is_some(), there, "{a}");
        }
        assert_eq!(d.read_all().len(), OPTIONAL.len() - 1); // in case someone has set up more
        let reloads = |d: &mut Dlive| d.decode(&hex("98 41 3F")).unwrap().iter().filter(|e| matches!(e, Event::Reload { .. })).count();
        assert_eq!((reloads(&mut d), reloads(&mut d)), (1, 0)); // stereo aux 2 is new, and only once
        // Unasked, a mute proves nothing: a mute key of the desk's own MIDI strips sends the same bytes.
        d.knocked.set(None);
        assert_eq!((d.decode(&hex("98 42 3F")), d.read("/sbus/03/mix/fader")), (Some(vec![]), None));
    }

    #[test]
    fn a_desk_that_knows_input_128_on_two_channels_is_never_connected_to() {
        let mut d = Dlive::default();
        for _ in 0..3 {
            d.decode(&[sys("00 02 7F 41"), sys("01 02 7F 41")].concat());
        }
        assert_eq!((d.base, d.probe().len()), (None, 12));
    }

    #[test]
    fn what_cant_be_asked_for_starts_as_not_known_and_only_the_ufx_key_and_scale_are_unproven() {
        let mut d = on(3);
        for a in ["/ch/01/grp/dca/01", "/ch/128/grp/mute/8", "/config/ufx/key", "/config/ufx/scale"] {
            assert!(d.writable(a) && d.unproven(a) == a.starts_with("/config/") && d.read(a).is_none(), "{a}");
        }
        assert!(!d.unproven("/ch/01/mix/fader") && !d.unproven("/ch/01/to/grp/01/on") && !d.unproven("/ch/01/grp/dca"));
        // The document's key and scale: C to B is 00 to 0B, major and minor are 00 and 01. Our first entry is "not shown", and sends nothing.
        for (a, v, bytes) in [("/config/ufx/key", 1, "B2 0C 00"), ("/config/ufx/key", 12, "B2 0C 0B"), ("/config/ufx/scale", 1, "B2 0D 00"), ("/config/ufx/scale", 2, "B2 0D 01")] {
            assert_eq!(d.write(a, &Val::Int(v)).concat(), hex(bytes), "{a} {v}");
        }
        for (a, v) in [("/config/ufx/key", 0), ("/config/ufx/key", 13), ("/config/ufx/key", -1), ("/config/ufx/scale", 0), ("/config/ufx/scale", 3)] {
            assert!(d.write(a, &Val::Int(v)).is_empty(), "{a} {v}");
        }
        assert!(d.write("/config/ufx/key", &Val::Float(0.5)).is_empty() && d.write("/ch/01/grp/dca/01", &Val::Float(0.5)).is_empty());
        // Once one was sent, both go back to "not shown" with whatever the desk says next.
        assert_eq!(d.decode(&hex("FE")), Some(vec![int("/config/ufx/key", 0), int("/config/ufx/scale", 0)]));
        assert_eq!(d.decode(&hex("FE")), Some(vec![]));
        // After everything was forgotten, every switch is told as off once: 128 inputs in 24 DCAs and 8 mute groups, and the two of the UFX.
        let _ = d.read_all();
        let told = d.decode(&hex("FE")).unwrap();
        assert_eq!(told.len(), 2 + 128 * 32);
        assert!(told.contains(&int("/ch/01/grp/dca/01", 0)) && told.contains(&int("/ch/128/grp/dca/24", 0)) && told.contains(&int("/ch/128/grp/mute/8", 0)) && told.iter().all(|e| matches!(e, Event::Value(a, Val::Int(0)) if d.read(a).is_none())));
        assert_eq!(d.decode(&hex("FE")), Some(vec![]));
        // If the desk does report one, it shows. The other four MIDI channels have no inputs.
        assert_eq!(d.decode(&hex("B2 63 01 62 40 06 41 63 01 62 40 06 1F")), Some(vec![int("/ch/02/grp/dca/02", 1), int("/ch/02/grp/mute/8", 0)]));
    }

    #[test]
    fn scenes() {
        let sent = |v: Value| on(3).order(&json!({"snap": v})).map(|o| o.send.concat());
        for (n, bytes) in [(1, "B2 00 00 C2 00"), (128, "B2 00 00 C2 7F"), (129, "B2 00 01 C2 00"), (500, "B2 00 03 C2 73")] {
            assert_eq!(sent(json!(["load", n])), Some(hex(bytes)), "{n}");
        }
        for bad in [json!(["load", 0]), json!(["load", 501]), json!(["load", -1]), json!(["load", "5"]), json!(["save", 5]), json!(["load"]), json!([])] {
            assert_eq!(sent(bad.clone()), None, "{bad}");
        }
        assert!(Dlive::default().order(&json!({"snap": ["load", 5]})).is_none()); // not connected yet
        assert_eq!(on(3).decode(&hex("B2 00 01 C2 1B")), Some(vec![Event::Reload { hold: true }]));
        assert_eq!(on(3).decode(&hex("C1 1B C3 1B")), Some(vec![]));
    }

    #[test]
    fn mute_groups_and_dcas_read_the_mutes_again() {
        let d = Dlive::default();
        assert!(d.also_changes("/config/mute/2", "/ch/01/mix/on") && d.also_changes("/dca/03/on", "/ch/01/mix/on") && d.also_changes("/grp/01/mix/on", "/grp/01/mix/on"));
        assert!(!d.also_changes("/dca/03/fader", "/ch/01/mix/on") && !d.also_changes("/config/mute/2", "/ch/01/to/bus/01/on") && !d.also_changes("/ch/01/mix/on", "/ch/02/mix/on"));
    }
}
