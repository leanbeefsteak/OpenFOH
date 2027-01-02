//! Allen & Heath Qu-16, Qu-24, Qu-32, Qu-Pac and Qu-SB with firmware 1.9 or later: MIDI messages over TCP. Not the Qu-5, 6 and 7.
//! Where each fact comes from, and what is still a guess, is in docs/desks/quold.md. The pretend mixer is test/fake-quold.mjs.
//! The desk can't be asked for one setting. It sends all of them when asked for its state, and every change after that.

use super::{Desk, Event, Order, Port, SidePlan, Then, Val, along, db_to_level, level_to_db, quoldside};
use serde_json::Value;
use std::{
    cell::{Cell, RefCell},
    collections::HashMap,
    sync::LazyLock,
    time::{Duration, Instant},
};

/// What every SysEx message starts with. The version (two bytes) and the MIDI channel follow.
const HEADER: [u8; 6] = [0xf0, 0x00, 0x00, 0x1a, 0x50, 0x11];
/// Instead of a MIDI channel: whichever the desk has.
const ANY: u8 = 0x7f;
const ACTIVE_SENSE: u8 = 0xfe;
/// The longest message, the meters, has about 1900 bytes.
const LONGEST_SYSEX: usize = 8192;
/// Until the desk has said who it is, its state is asked for at the start of every such stretch. The answer brings everything, so not each time.
const ASK_EVERY: Duration = Duration::from_secs(3);
/// A little longer than the time between two probes, so that one of them always falls into it.
const ASK_FOR: Duration = Duration::from_millis(450);

const USB: u8 = 0x12;
const RACK: u8 = 0x57;
const SOCKET: u8 = 0x5d;
const RACK_GAIN: u8 = 0x58;
const RACK_PAD: u8 = 0x59;
const RACK_PHANTOM: u8 = 0x5a;
const DCAS: u8 = 0x40;
const SOLO: u8 = 0x51;
const MUTE_GROUPS: u8 = 0x5c;
const LR_ASSIGN: u8 = 0x18;
const ASSIGN: u8 = 0x55;
/// The last byte of these says which send or band is meant. For the others it is always the same and tells nothing.
const INDEXED: [u8; 5] = [0x16, 0x20, 0x50, ASSIGN, 0x70];
/// The VX of the main mix, and of everything that has no index.
const LR: u8 = 0x07;

struct Model {
    name: &'static str,
    inputs: u8,
    /// Sockets on the desk itself that have a preamp.
    locals: u8,
    sends: u8,
    groups: u8,
    matrices: u8,
    /// Where the mixes start in the meter message.
    mixes_at: usize,
}
/// By the number the desk gives, from 1.
const MODELS: [Model; 5] = [
    Model { name: "Qu-16", inputs: 16, locals: 16, sends: 2, groups: 0, matrices: 0, mixes_at: 320 },
    Model { name: "Qu-24", inputs: 24, locals: 24, sends: 4, groups: 2, matrices: 2, mixes_at: 480 },
    Model { name: "Qu-32", inputs: 32, locals: 32, sends: 4, groups: 4, matrices: 2, mixes_at: 400 },
    Model { name: "Qu-Pac", inputs: 32, locals: 16, sends: 4, groups: 4, matrices: 2, mixes_at: 400 },
    Model { name: "Qu-SB", inputs: 32, locals: 16, sends: 4, groups: 4, matrices: 2, mixes_at: 400 },
];

/// The maker's table: dB and VA. Below −45 dB it only has "off", so the rows with a * are from their table for the SQ, which is the same elsewhere.
const LEVELS: &[(f32, u8)] = &[
    (-89., 0x01), (-80., 0x02), (-70., 0x04), (-60., 0x06), (-50., 0x08), // *
    (-45., 0x0c), (-40., 0x10), (-35., 0x17), (-30., 0x1f), (-25., 0x27), (-20., 0x2f), (-15., 0x36), (-10., 0x3f), (-5., 0x4f), (0., 0x62), (5., 0x72), (10., 0x7f),
];
const BANDS: &str = "31.5 40 50 63 80 100 125 160 200 250 315 400 500 630 800 1k 1k25 1k6 2k 2k5 3k15 4k 5k 6k3 8k 10k 12k5 16k";

#[derive(Clone, Copy, Debug, PartialEq)]
enum Kind {
    Level,
    /// From 0 to this number.
    Even(u8),
    /// 40 (hex) is the middle, which isn't quite half of 7F.
    Half,
    Switch,
    Choice(u8),
    /// 0 is a bell and this number a shelf. The page counts 0 and 1.
    Shelf(u8),
    /// One of 25 widths, spread evenly over 00 to 7F. The two outer bands start one step up (this is 1 for them), and below that is unknown.
    Width(u8),
    /// One of 17 ratios, spread evenly over 00 to 7F. The page has their number.
    Ratio,
    /// Not a setting but a note. On a strip the page counts it the other way round: 1 is heard. This is what muted is on the page.
    Mute(i32),
    /// The page has all four in one number, a bit each. The desk has one message for each.
    Groups,
}
#[derive(Clone, Copy)]
struct Setting {
    ch: u8,
    id: u8,
    vx: u8,
    kind: Kind,
}
struct Strip {
    base: String,
    ch: u8,
    /// Meters: where the left and right level and the gain reduction of gate and compressor are, or 0 for none.
    level: [usize; 2],
    gate: [usize; 2],
    comp: [usize; 2],
}
struct Tables {
    settings: HashMap<String, Setting>,
    addresses: HashMap<(u8, u8, u8), String>,
    names: HashMap<u8, String>,
    /// In the order of the page's solo switches and meters: ALL in ui/quold.js.
    strips: Vec<Strip>,
    meters: usize,
    /// Where the analyser's 31 bands for the left side start in the meters, counted from 1. The right side follows.
    spectrum: usize,
}

pub struct Quold {
    made: Instant,
    /// The first state was asked for by `probe`, so the first `read_all` has nothing left to do.
    has_read: Cell<bool>,
    channel: u8,
    model: Option<usize>,
    /// The desk has sent its whole state.
    synced: bool,
    /// Bytes as the desk sent them, by CH, ID and index, for what has to be put together from several messages: groups and preamps. Solos too, to know which ones it never mentioned.
    /// `write` changes it too, because the desk may not repeat our own changes.
    raw: RefCell<HashMap<(u8, u8, u8), u8>>,
    // Reading MIDI: the message type that later data belongs to, and the first of its two data bytes.
    status: u8,
    first: Option<u8>,
    sysex: Option<Vec<u8>>,
    // Reading a setting.
    ch: Option<u8>,
    id: Option<u8>,
    va: Option<u8>,
}
impl Default for Quold {
    fn default() -> Self {
        Quold { made: Instant::now(), has_read: Cell::new(false), channel: 0, model: None, synced: false, raw: RefCell::default(), status: 0, first: None, sysex: None, ch: None, id: None, va: None }
    }
}

impl Desk for Quold {
    fn family(&self) -> &'static str {
        "quold"
    }
    fn port(&self) -> Port {
        Port::Tcp(51325)
    }
    /// Active Sense changes nothing. It makes the desk close a dead connection after 12 seconds, which matters because it only allows one.
    /// Its own Active Sense, every 300 ms, is the answer. Asking for the state is the only way to learn who it is, and stops once that is known.
    fn probe(&self) -> Vec<Vec<u8>> {
        let mut out = vec![vec![ACTIVE_SENSE]];
        if self.model.is_none() && self.made.elapsed().as_millis() % ASK_EVERY.as_millis() < ASK_FOR.as_millis() {
            out.push(ask_for_state());
        }
        out
    }
    fn keep_alive(&self) -> Vec<Vec<u8>> {
        vec![sysex(self.channel, &[0x12, 1])] // meters on
    }
    fn read_all(&self) -> Vec<Vec<u8>> {
        if self.has_read.replace(true) { vec![ask_for_state()] } else { vec![] }
    }
    /// Only names. They aren't part of the state.
    fn read(&self, addr: &str) -> Option<Vec<u8>> {
        Some(sysex(self.channel, &[0x01, self.named(addr)?]))
    }
    fn write(&self, addr: &str, v: &Val) -> Vec<Vec<u8>> {
        if !self.writable(addr) {
            return vec![];
        }
        if self.on_side(addr) {
            return quoldside::write(addr, v);
        }
        if let (Some(ch), Val::Text(name)) = (self.named(addr), v) {
            return vec![sysex(self.channel, &[&[0x03, ch], name.as_bytes()].concat())];
        }
        if let Some((ch, id, socket)) = self.rack_preamp(addr) {
            let kind = if id == RACK_GAIN { Kind::Even(127) } else { Kind::Switch };
            return kind.out(v).map(|va| {
                self.raw.borrow_mut().insert((0, id, socket), va);
                self.message(ch, id, va, socket)
            }).into_iter().collect();
        }
        let Some(&Setting { ch, id, vx, kind }) = self.tables().and_then(|t| t.settings.get(addr)) else { return vec![] };
        match (kind, v) {
            (Kind::Mute(muted), Val::Int(on)) => vec![vec![0x90 | self.channel, ch, if i32::from(*on != 0) == muted { 0x7f } else { 0x3f }, 0x90 | self.channel, ch, 0]],
            (Kind::Groups, Val::Int(bits)) => (0..4).filter_map(|g| {
                let on = (bits >> g & 1) as u8;
                let before = self.raw.borrow_mut().insert((ch, id, g), on);
                (before != Some(on)).then(|| self.message(ch, id, g | on << 6, vx))
            }).collect(),
            _ => kind.out(v).map(|va| {
                if [USB, RACK, SOLO].contains(&id) {
                    self.raw.borrow_mut().insert((ch, id, 0), va); // for the first two: until everything is read again, no 48 V may reach the preamp it had
                }
                self.message(ch, id, va, vx)
            }).into_iter().collect(),
        }
    }
    /// MIDI as it can arrive: in any pieces, without repeating the message type, and with clock bytes anywhere.
    fn decode(&mut self, bytes: &[u8]) -> Option<Vec<Event>> {
        let mut events = vec![];
        for &b in bytes {
            match b {
                0xf8.. => {}
                0xf7 => {
                    if let Some(message) = self.sysex.take() {
                        self.system(&message, &mut events);
                    }
                }
                0x80.. => {
                    (self.status, self.first) = (b, None);
                    self.sysex = (b == 0xf0).then(|| vec![b]);
                }
                _ => {
                    if let Some(message) = &mut self.sysex {
                        message.push(b);
                        if message.len() > LONGEST_SYSEX {
                            self.sysex = None; // not this mixer's language
                        }
                        continue;
                    }
                    if self.status & 15 != self.channel || self.model.is_none() {
                        continue; // the MIDI fader strips use the next channel, and the same controllers
                    }
                    match (self.status & 0xf0, self.first.take()) {
                        // Someone loaded a scene. Whether the desk says what that changed isn't documented.
                        (0xc0, _) => events.push(Event::Reload { hold: true }),
                        (0x90 | 0xb0, None) => self.first = Some(b),
                        (0x90, Some(ch)) if b > 0 => {
                            if let Some(a) = self.address(ch, 0, 0)
                                && let Some(Kind::Mute(muted)) = self.tables().map(|t| t.settings[&a].kind)
                            {
                                events.push(Event::Value(a, Val::Int(i32::from((b >= 0x40) == (muted == 1)))));
                            }
                        }
                        (0xb0, Some(controller)) => self.control(controller, b, &mut events),
                        _ => {}
                    }
                }
            }
        }
        Some(events)
    }
    fn side(&self) -> Option<&'static SidePlan> {
        Some(&quoldside::PLAN)
    }
    fn on_side(&self, addr: &str) -> bool {
        quoldside::has(addr)
    }
    fn unproven_value(&self, addr: &str, _old: &Val, new: &Val) -> bool {
        quoldside::unproven_value(addr, new)
    }
    fn readable(&self, addr: &str) -> bool {
        self.on_side(addr) || self.named(addr).is_some() || self.tables().is_some_and(|t| t.settings.contains_key(addr)) || self.told_only(addr) || rack_socket(addr).is_some() || self.input(addr).is_some_and(|(ch, what)| ch < 0x40 && what == "preamp/pad")
    }
    /// A preamp can only be changed while an input plays it.
    fn writable(&self, addr: &str) -> bool {
        if self.on_side(addr) {
            return quoldside::writable(addr);
        }
        if self.told_only(addr) {
            return false;
        }
        if rack_socket(addr).is_some() || addr.ends_with("/preamp/pad") {
            return self.rack_preamp(addr).is_some();
        }
        self.named(addr).is_some() || self.tables().and_then(|t| t.settings.get(addr)).is_some_and(|s| !addr.starts_with("/headamp/") || self.amp(s.ch) == Some(i32::from(s.ch) - 0x1f))
    }
    /// {"snap": ["load", 12]}. The desk only listens while bank 1 is chosen, so that goes along.
    fn order(&self, v: &Value) -> Option<Order> {
        let a = v["snap"].as_array()?;
        self.model?;
        let n = a.get(1)?.as_u64().filter(|n| a[0] == "load" && (1..=100).contains(n))? as u8 - 1;
        let [control, program] = [0xb0 | self.channel, 0xc0 | self.channel];
        Some(Order { first: vec![], send: vec![vec![control, 0, 0, control, 0x20, 0, program, n]], only_if: vec![], then: Then::Reload { hold: true } })
    }
    /// Not links, but the same holds: another preamp, or levels that a group only has in mix mode. So everything is read again.
    fn is_link(&self, addr: &str) -> bool {
        ["/config/usb", "/config/rack", "/config/amp", "/config/mode"].iter().any(|end| addr.ends_with(end)) || addr.starts_with("/config/chlink/")
    }
    fn longest_name(&self) -> usize {
        8
    }
    /// Only names are asked for one by one.
    fn reads_per_tick(&self) -> usize {
        2
    }
}

impl Quold {
    fn tables(&self) -> Option<&'static Tables> {
        static ALL: LazyLock<Vec<Tables>> = LazyLock::new(|| MODELS.iter().map(tables).collect());
        self.model.map(|i| &ALL[i])
    }
    fn address(&self, ch: u8, id: u8, vx: u8) -> Option<String> {
        self.tables()?.addresses.get(&(ch, id, vx)).cloned()
    }
    /// Which strip this is the name of.
    fn named(&self, addr: &str) -> Option<u8> {
        let base = addr.strip_suffix("/config/name")?;
        self.tables()?.strips.iter().find(|s| s.base == base).map(|s| s.ch)
    }
    /// The desk says these but doesn't take them.
    fn told_only(&self, addr: &str) -> bool {
        self.input(addr).is_some_and(|(_, what)| what == "config/amp") || self.tables().is_some_and(|t| t.settings.contains_key(addr)) && addr.ends_with("/config/mode")
    }
    /// "/ch/03/preamp/pad" -> (its CH, "preamp/pad"). Only mono and stereo inputs.
    fn input<'a>(&self, addr: &'a str) -> Option<(u8, &'a str)> {
        let strip = self.tables()?.strips.iter().filter(|s| is_input(s.ch)).find(|s| addr.starts_with(&s.base))?;
        Some((strip.ch, addr[strip.base.len()..].strip_prefix('/')?))
    }
    fn message(&self, ch: u8, id: u8, va: u8, vx: u8) -> Vec<u8> {
        [(0x63, ch), (0x62, id), (0x06, va), (0x26, vx)].iter().flat_map(|&(controller, b)| [0xb0 | self.channel, controller, b & 0x7f]).collect()
    }

    /// The preamp that plays this input: 1 to 32 on the desk, 41 to 80 in the dSNAKE rack, −2 for USB, −3 for a stereo input's own line sockets, −1 for none.
    /// None while the desk hasn't said enough. 48 V depends on this, so anything unclear is no preamp.
    fn amp(&self, ch: u8) -> Option<i32> {
        if !self.synced {
            return None;
        }
        let (raw, model) = (self.raw.borrow(), &MODELS[self.model?]);
        let of = |id| raw.get(&(ch, id, 0)).copied();
        let stereo = ch >= 0x40;
        Some(match (of(USB), of(RACK), of(SOCKET)) {
            (Some(1), ..) => -2,
            (Some(0), Some(0), _) if stereo => -3,
            (Some(0), Some(0), _) if ch - 0x20 < model.locals => i32::from(ch) - 0x1f,
            (Some(0), Some(1), Some(socket)) if !stereo && socket < 40 => i32::from(socket) + 41,
            _ => -1,
        })
    }
    /// CH, ID and VX of a preamp in the rack, if an input plays it. The desk wants to know both the input and the socket.
    fn rack_preamp(&self, addr: &str) -> Option<(u8, u8, u8)> {
        if let Some((ch, "preamp/pad")) = self.input(addr) {
            return Some((ch, RACK_PAD, u8::try_from(self.amp(ch)? - 41).ok()?));
        }
        let (socket, id) = rack_socket(addr)?;
        let ch = (0x20..0x40).find(|ch| self.amp(*ch) == Some(i32::from(socket) + 41))?;
        Some((ch, id, socket))
    }

    fn system(&mut self, message: &[u8], events: &mut Vec<Event>) {
        let Some([_, _, channel, what, data @ ..]) = message.strip_prefix(&HEADER) else { return };
        match (what, data) {
            (0x11, [model, ..]) if *channel < 16 && (1..=MODELS.len()).contains(&usize::from(*model)) => {
                self.channel = *channel;
                self.model = Some(usize::from(*model) - 1);
                self.synced = false;
                self.raw.borrow_mut().clear();
                (self.ch, self.id, self.va) = (None, None, None);
                events.push(Event::Who { name: String::new(), model: MODELS[usize::from(*model) - 1].name.into() });
            }
            (0x14, _) => {
                self.synced = true;
                // The state only mentions the solos that are on, so the others are off.
                let silent: Vec<u8> = self.tables().map(|t| t.strips.iter().map(|s| s.ch).filter(|ch| !self.raw.borrow().contains_key(&(*ch, SOLO, 0))).collect()).unwrap_or_default();
                events.extend(silent.into_iter().filter_map(|ch| Some(Event::Value(self.address(ch, SOLO, 0)?, Val::Int(0)))));
                let inputs: Vec<u8> = self.tables().map(|t| t.strips.iter().map(|s| s.ch).filter(|ch| is_input(*ch)).collect()).unwrap_or_default();
                for ch in inputs {
                    self.tell_amp(ch, events);
                }
            }
            (0x02, [ch, name @ ..]) => {
                if let Some(base) = self.tables().and_then(|t| t.names.get(ch)) {
                    let name = name.iter().map(|b| char::from(*b)).filter(|c| (' '..='~').contains(c)).collect::<String>();
                    events.push(Event::Value(format!("{base}/config/name"), Val::Text(name.trim_end().into())));
                }
            }
            (0x13, data) => events.extend(self.tables().into_iter().flat_map(|t| meters(t, data))),
            _ => {}
        }
    }
    fn control(&mut self, controller: u8, b: u8, events: &mut Vec<Event>) {
        match controller {
            0x63 => (self.ch, self.id, self.va) = (Some(b), None, None),
            0x62 => (self.id, self.va) = (Some(b), None),
            0x06 => self.va = Some(b),
            0x26 => {
                if let (Some(ch), Some(id), Some(va)) = (self.ch, self.id, self.va.take()) {
                    self.value(ch, id, va, b, events);
                }
            }
            _ => {}
        }
    }
    fn value(&mut self, ch: u8, id: u8, va: u8, vx: u8, events: &mut Vec<Event>) {
        match id {
            DCAS | MUTE_GROUPS => {
                let Some(a) = self.address(ch, id, 0) else { return };
                self.raw.borrow_mut().insert((ch, id, va & 0x3f), va >> 6);
                let raw = self.raw.borrow();
                // Not before all four are known: the page would show the others as off.
                if let Some(bits) = (0..4).map(|g| raw.get(&(ch, id, g)).map(|on| i32::from(*on) << g)).sum::<Option<i32>>() {
                    events.push(Event::Value(a, Val::Int(bits)));
                }
                return;
            }
            // By socket, because several inputs can play the same one.
            RACK_GAIN | RACK_PAD | RACK_PHANTOM if vx < 40 => {
                self.raw.borrow_mut().insert((0, id, vx), va);
                match id {
                    RACK_GAIN => events.extend(Kind::Even(127).read(va).map(|v| Event::Value(format!("/headamp/{}/gain", vx + 41), v))),
                    RACK_PHANTOM => events.extend(Kind::Switch.read(va).map(|v| Event::Value(format!("/headamp/{}/phantom", vx + 41), v))),
                    _ => (0x20..0x40).filter(|ch| self.amp(*ch) == Some(i32::from(vx) + 41)).for_each(|ch| self.tell_pad(ch, events)),
                }
                return;
            }
            USB | RACK | SOCKET if is_input(ch) => {
                self.raw.borrow_mut().insert((ch, id, 0), va);
                if self.synced {
                    self.tell_amp(ch, events);
                }
            }
            SOLO => {
                self.raw.borrow_mut().insert((ch, id, 0), va);
            }
            _ => {}
        }
        let (id, vx) = match (id, vx) {
            (ASSIGN, LR) => (LR_ASSIGN, 0), // the document lists both
            _ if INDEXED.contains(&id) => (id, vx),
            _ => (id, 0),
        };
        let Some(t) = self.tables() else { return };
        if let Some(a) = t.addresses.get(&(ch, id, vx))
            && let Some(v) = t.settings[a].kind.read(va)
        {
            events.push(Event::Value(a.clone(), v));
        }
    }
    fn tell_amp(&self, ch: u8, events: &mut Vec<Event>) {
        if let (Some(amp), Some(base)) = (self.amp(ch), self.tables().and_then(|t| t.names.get(&ch))) {
            events.push(Event::Value(format!("{base}/config/amp"), Val::Int(amp)));
            self.tell_pad(ch, events);
        }
    }
    fn tell_pad(&self, ch: u8, events: &mut Vec<Event>) {
        let Some(socket) = self.amp(ch).and_then(|n| u8::try_from(n - 41).ok()) else { return };
        if let (Some(va), Some(base)) = (self.raw.borrow().get(&(0, RACK_PAD, socket)), self.tables().and_then(|t| t.names.get(&ch))) {
            events.extend(Kind::Switch.read(*va).map(|v| Event::Value(format!("{base}/preamp/pad"), v)));
        }
    }
}

fn is_input(ch: u8) -> bool {
    (0x20..=0x42).contains(&ch)
}
fn sysex(channel: u8, data: &[u8]) -> Vec<u8> {
    [&HEADER[..], &[1, 0, channel], data, &[0xf7]].concat()
}
/// The 0 says that we aren't a Qu-Pad. For one of those the desk has stricter rules.
fn ask_for_state() -> Vec<u8> {
    sysex(ANY, &[0x10, 0])
}
/// "/headamp/41/gain" -> (0, its ID)
fn rack_socket(addr: &str) -> Option<(u8, u8)> {
    let (n, what) = addr.strip_prefix("/headamp/")?.split_once('/')?;
    let socket = n.parse::<u8>().ok().filter(|i| n == i.to_string() && (41..=80).contains(i))? - 41;
    Some((socket, match what { "gain" => RACK_GAIN, "phantom" => RACK_PHANTOM, _ => return None }))
}

impl Kind {
    fn read(self, va: u8) -> Option<Val> {
        Some(match self {
            Kind::Level => Val::Float(level_in(va)),
            Kind::Even(max) => Val::Float((f32::from(va) / f32::from(max)).min(1.0)),
            Kind::Half if va <= 64 => Val::Float(f32::from(va) / 128.0),
            Kind::Half => Val::Float(0.5 + f32::from(va - 64) / 126.0),
            Kind::Switch if va <= 1 => Val::Int(va.into()),
            Kind::Choice(max) if va <= max => Val::Int(va.into()),
            Kind::Shelf(_) if [0, 6, 7].contains(&va) => Val::Int((va > 0).into()),
            // The nearest step, because the document's own 2.6:1 is one more than what the desk was seen to use.
            Kind::Width(first) => Val::Float(f32::from(step_in(va, 24 + first).saturating_sub(first)) / 24.0),
            Kind::Ratio => Val::Int(step_in(va, 16).into()),
            _ => return None,
        })
    }
    fn out(self, v: &Val) -> Option<u8> {
        Some(match (self, v) {
            (Kind::Level, Val::Float(f)) => level_out(*f),
            (Kind::Even(max), Val::Float(f)) => (f.clamp(0.0, 1.0) * f32::from(max)).round() as u8,
            (Kind::Half, Val::Float(f)) if *f <= 0.5 => (f.max(0.0) * 128.0).round() as u8,
            (Kind::Half, Val::Float(f)) => (64.0 + (f.min(1.0) - 0.5) * 126.0).round() as u8,
            (Kind::Switch, Val::Int(on)) => u8::from(*on != 0),
            (Kind::Choice(max), Val::Int(i)) => (*i).clamp(0, max.into()) as u8,
            (Kind::Shelf(shelf), Val::Int(on)) => if *on == 0 { 0 } else { shelf },
            (Kind::Width(first), Val::Float(f)) => step_out((f.clamp(0.0, 1.0) * 24.0).round() as u8 + first, 24 + first),
            (Kind::Ratio, Val::Int(i)) => step_out((*i).clamp(0, 16) as u8, 16),
            _ => return None,
        })
    }
}
/// Which of the steps from 0 to `last` this byte is, and the byte of a step.
fn step_in(va: u8, last: u8) -> u8 {
    (f32::from(va) * f32::from(last) / 127.0).round() as u8
}
fn step_out(step: u8, last: u8) -> u8 {
    (f32::from(step) * 127.0 / f32::from(last)).round() as u8
}
fn level_in(va: u8) -> f32 {
    if va == 0 { 0.0 } else { db_to_level(along(LEVELS.iter().map(|&(db, v)| (v.into(), db)), va.into())) }
}
fn level_out(level: f32) -> u8 {
    if level <= 0.0 { 0 } else { along(LEVELS.iter().map(|&(db, v)| (db, v.into())), level_to_db(level)).round() as u8 }
}

/// Two sets for the page, both in dB × 256: the levels, left and right of every strip, and the gain reduction, gate and compressor of every strip.
fn meters(t: &Tables, packed: &[u8]) -> Vec<Event> {
    // Seven bytes come as eight: the first one holds their top bits.
    let bytes: Vec<u8> = packed.chunks(8).flat_map(|c| c[1..].iter().enumerate().map(|(i, b)| b | (c[0] << (i + 1)) & 0x80)).collect();
    if bytes.len() != t.meters * 2 {
        return vec![]; // laid out in another way, so any level could be on the wrong strip
    }
    let at = |i: usize| if i == 0 { None } else { Some((u16::from_le_bytes([bytes[i * 2 - 2], bytes[i * 2 - 1]]) ^ 0x8000) as i16) };
    let most = |two: [usize; 2]| two.into_iter().filter_map(at).max_by_key(|v| v.unsigned_abs()).unwrap_or(0);
    let set = |n: u8, values: Vec<i16>| Event::Meters([n, 1, 0, 0].into_iter().chain(values.into_iter().flat_map(i16::to_le_bytes)).collect());
    // The analyser: a third of an octave to a band, from 20 Hz to 20 kHz, and the louder side of the two. The page wants 100 points along the same axis.
    let band = |j: usize| f32::from(at(t.spectrum + j.min(30)).max(at(t.spectrum + 31 + j.min(30))).unwrap_or(i16::MIN));
    let point = |i: usize| { let (j, part) = (i * 3 / 10, (i * 3 % 10) as f32 / 10.); (band(j) + (band(j + 1) - band(j)) * part) as i16 };
    vec![
        set(1, t.strips.iter().flat_map(|s| s.level.map(|i| at(i).unwrap_or(i16::MIN))).collect()),
        set(2, t.strips.iter().flat_map(|s| [most(s.gate), most(s.comp)]).collect()),
        set(4, (0..100).map(point).collect()),
    ]
}

/// Everything a model has. Sends are numbered as in ui/quold.js: 1 to 7 mixes, 8 to 11 groups, 12 to 15 effects, 16 and 17 matrices.
fn tables(m: &Model) -> Tables {
    let mut strips = vec![];
    // Positions in the meter message count from 1 here, so that 0 can mean none.
    let monitor = m.mixes_at + 40 + 20 * usize::from(4 + m.groups + m.matrices);
    let fx = |i: usize| monitor + 78 + 18 * i;
    let mut add = |name: &str, n: u8, ch: u8, places: &dyn Fn(usize) -> [[usize; 2]; 3]| {
        for i in 0..n {
            let [level, gate, comp] = places(i.into());
            strips.push(Strip { base: if name == "dca" { format!("/dca/{}", i + 1) } else { format!("/{name}/{:02}", i + 1) }, ch: ch + i, level, gate, comp });
        }
    };
    let none = [0, 0];
    let output = |at: usize| [[at + 6, at + 16], none, [at + 9, at + 19]]; // after the fader
    add("ch", m.inputs, 0x20, &|i| { let at = if i < 24 { i * 10 } else { 80 + i * 10 }; [[at + 1, 0], [at + 8, 0], [at + 9, 0]] });
    add("st", 3, 0x40, &|i| { let at = 240 + i * 20; [[at + 1, at + 11], [at + 8, at + 18], [at + 9, at + 19]] });
    add("fxrtn", 4, 0x08, &|i| [[fx(i) + 8, fx(i) + 9], none, none]);
    add("bus", 7, 0x60, &|i| if i < 4 { let at = m.mixes_at + i * 10; [[at + 6, 0], none, [at + 9, 0]] } else { output(m.mixes_at + 40 + (i - 4) * 20) });
    add("grp", m.groups, 0x68, &|i| output(m.mixes_at + 120 + i * 20));
    add("fxsend", m.sends, 0x00, &|i| [[fx(i) + 1, fx(i) + 2], none, none]);
    add("mtx", m.matrices, 0x6c, &|i| output(m.mixes_at + 120 + (usize::from(m.groups) + i) * 20));
    add("dca", 4, 0x10, &|_| [none; 3]);
    let [level, gate, comp] = output(m.mixes_at + 100);
    strips.push(Strip { base: "/main/st".into(), ch: 0x67, level, gate, comp });

    let mut all: Vec<(String, Setting)> = vec![];
    let mut put = |a: String, ch: u8, id: u8, vx: u8, kind: Kind| all.push((a, Setting { ch, id, vx, kind }));
    let even = Kind::Even(127);
    for (i, s) in strips.iter().enumerate() {
        let (b, ch) = (&s.base, s.ch);
        let sort = b.split('/').nth(1).unwrap_or_default();
        let (input, fxrtn, group) = (is_input(ch), sort == "fxrtn", sort == "grp");
        let output = ["bus", "grp", "mtx", "main"].contains(&sort);
        let mix = if sort == "dca" { b.clone() } else { format!("{b}/mix") };
        put(format!("{mix}/fader"), ch, 0x17, LR, Kind::Level);
        put(format!("{mix}/on"), ch, 0, 0, Kind::Mute(0));
        put(format!("/-stat/solosw/{:02}", i + 1), ch, SOLO, LR, Kind::Switch);
        if input || fxrtn || group {
            put(format!("{b}/mix/pan"), ch, 0x16, LR, Kind::Even(0x4a));
            put(format!("{b}/mix/st"), ch, LR_ASSIGN, LR, Kind::Switch);
        }
        if input || fxrtn || output && sort != "main" {
            put(format!("{b}/grp/mute"), ch, MUTE_GROUPS, LR, Kind::Groups);
            put(format!("{b}/grp/dca"), ch, DCAS, LR, Kind::Groups);
        }
        // (the page's number, VX, stereo)
        let mixes = (0..7).map(|t| (t + 1, t, t > 3)).chain((0..m.groups).map(|t| (t + 8, t + 8, true)));
        let targets: Vec<(u8, u8, bool)> = match sort {
            "ch" | "st" => mixes.chain((0..m.sends).map(|t| (t + 12, t + 0x10, false))).collect(),
            "fxrtn" => mixes.collect(),
            "bus" | "grp" | "main" => (0..m.matrices).map(|t| (t + 16, t + 0x0c, true)).collect(),
            _ => vec![],
        };
        for (n, vx, stereo) in targets {
            put(format!("{b}/mix/{n:02}/level"), ch, 0x20, vx, Kind::Level);
            put(format!("{b}/mix/{n:02}/on"), ch, ASSIGN, vx, Kind::Switch);
            put(format!("{b}/mix/{n:02}/pre"), ch, 0x50, vx, Kind::Switch);
            if stereo {
                put(format!("{b}/mix/{n:02}/pan"), ch, 0x16, vx, Kind::Even(0x4a));
            }
        }
        if input || fxrtn {
            put(format!("{b}/preamp/hpf"), ch, 0x13, LR, even);
            put(format!("{b}/preamp/hpon"), ch, 0x14, 0, Kind::Switch);
        }
        if input || fxrtn || output {
            put(format!("{b}/delay/time"), ch, 0x6c, LR, Kind::Even(if output { 127 } else { 0x40 }));
            put(format!("{b}/delay/on"), ch, 0x6d, 0, Kind::Switch);
        }
        if output && s.level[1] > 0 {
            put(format!("{b}/mix/bal"), ch, 0x56, 0, Kind::Even(0x4a));
        }
        if input {
            for (a, id, vx, kind) in [
                ("config/usb", USB, 0, Kind::Switch), ("config/rack", RACK, 0, Kind::Switch), ("preamp/usbtrim", 0x52, LR, Kind::Half), ("preamp/invert", 0x6a, LR, Kind::Switch),
                ("gate/attack", 0x41, LR, even), ("gate/release", 0x42, LR, even), ("gate/hold", 0x43, LR, even), ("gate/thr", 0x44, LR, even), ("gate/range", 0x45, LR, even), ("gate/on", 0x46, 0, Kind::Switch),
            ] {
                put(format!("{b}/{a}"), ch, id, vx, kind);
            }
            if sort == "st" {
                put(format!("{b}/preamp/trim"), ch, 0x54, LR, Kind::Half);
            } else if ch - 0x20 < m.locals {
                put(format!("/headamp/{:02}/gain", ch - 0x1f), ch, 0x19, LR, even);
                put(format!("/headamp/{:02}/phantom", ch - 0x1f), ch, 0x69, LR, Kind::Switch);
            }
        }
        if input || fxrtn || output {
            put(format!("{b}/eq/on"), ch, 0x11, 0, Kind::Switch);
            for (band, id) in [(1, 0x01), (2, 0x05), (3, 0x09), (4, 0x0d)] {
                put(format!("{b}/eq/{band}/g"), ch, id, LR, Kind::Half);
                put(format!("{b}/eq/{band}/f"), ch, id + 1, LR, even);
                put(format!("{b}/eq/{band}/q"), ch, id + 2, LR, Kind::Width(u8::from(band == 1 || band == 4)));
            }
            put(format!("{b}/eq/1/type"), ch, 0x04, LR, Kind::Shelf(6));
            put(format!("{b}/eq/4/type"), ch, 0x10, LR, Kind::Shelf(7));
        }
        if input || output {
            for (a, id, vx, kind) in [
                ("dyn/type", 0x61, LR, Kind::Choice(3)), ("dyn/attack", 0x62, LR, even), ("dyn/release", 0x63, LR, even), ("dyn/knee", 0x64, LR, Kind::Switch), ("dyn/ratio", 0x65, LR, Kind::Ratio), ("dyn/thr", 0x66, LR, even), ("dyn/mgain", 0x67, LR, even), ("dyn/on", 0x68, 0, Kind::Switch),
                ("insert/on", 0x6b, LR, Kind::Switch),
            ] {
                put(format!("{b}/{a}"), ch, id, vx, kind);
            }
        }
        if output {
            put(format!("{b}/geq/on"), ch, 0x71, 0, Kind::Switch);
            for (band, vx) in BANDS.split(' ').zip(0..) {
                put(format!("{b}/geq/{band}"), ch, 0x70, vx, Kind::Half);
            }
        }
        if group {
            put(format!("{b}/config/mode"), ch, 0x5e, 0, Kind::Switch);
        }
    }
    for i in 0..4 {
        put(format!("/config/mute/{}", i + 1), 0x50 + i, 0, 0, Kind::Mute(1));
    }
    Tables {
        addresses: all.iter().map(|(a, s)| ((s.ch, s.id, if INDEXED.contains(&s.id) { s.vx } else { 0 }), a.clone())).collect(),
        settings: all.into_iter().collect(),
        names: strips.iter().map(|s| (s.ch, s.base.clone())).collect(),
        strips,
        meters: fx(4),
        spectrum: monitor + 17, // the last 62 of the monitor's 78
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn hex(text: &str) -> Vec<u8> {
        text.split(' ').map(|b| u8::from_str_radix(b, 16).unwrap()).collect()
    }
    const END: &str = "F0 00 00 1A 50 11 01 00 02 14 F7";
    /// A desk of this kind that has answered on MIDI channel 3 and hasn't said anything else yet.
    fn answered(model: u8) -> Quold {
        let mut d = Quold::default();
        d.decode(&hex(&format!("F0 00 00 1A 50 11 01 00 02 11 {model:02X} 01 09 F7")));
        d
    }
    /// Input 1 plays its own socket, 2 the USB, 3 and 4 socket 6 of the rack, 5 a rack socket nobody named. ST1 plays the rack.
    fn synced(model: u8) -> Quold {
        let mut d = answered(model);
        for (ch, id, va) in [("20", "12", "00"), ("20", "57", "00"), ("20", "5D", "00"), ("21", "12", "01"), ("21", "57", "00"), ("22", "12", "00"), ("22", "57", "01"), ("22", "5D", "05"), ("23", "12", "00"), ("23", "57", "01"), ("23", "5D", "05"),
            ("24", "12", "00"), ("24", "57", "01"), ("40", "12", "00"), ("40", "57", "01"), ("40", "5D", "09"), ("41", "12", "00"), ("41", "57", "00")] {
            d.decode(&hex(&set(ch, id, va, "00")));
        }
        d.decode(&hex(END));
        d
    }
    fn set(ch: &str, id: &str, va: &str, vx: &str) -> String {
        format!("B2 63 {ch} B2 62 {id} B2 06 {va} B2 26 {vx}")
    }
    fn is(a: &str, v: Val) -> Event {
        Event::Value(a.into(), v)
    }

    #[test]
    fn settings_are_sent_as_the_document_says() {
        let d = synced(3);
        for (a, v, bytes) in [
            ("/ch/01/mix/fader", Val::Float(0.75), set("20", "17", "62", "07")), ("/main/st/mix/fader", Val::Float(0.0), set("67", "17", "00", "07")), ("/dca/4/fader", Val::Float(1.0), set("13", "17", "7F", "07")), ("/ch/01/mix/fader", Val::Float(0.0001), set("20", "17", "01", "07")),
            ("/ch/32/mix/pan", Val::Float(0.5), set("3F", "16", "25", "07")), ("/st/03/mix/pan", Val::Float(1.0), set("42", "16", "4A", "07")), ("/ch/01/mix/05/pan", Val::Float(0.0), set("20", "16", "00", "04")), ("/main/st/mix/17/pan", Val::Float(0.5), set("67", "16", "25", "0D")),
            ("/ch/01/mix/st", Val::Int(1), set("20", "18", "01", "07")), ("/ch/01/mix/07/on", Val::Int(0), set("20", "55", "00", "06")), ("/fxrtn/01/mix/11/pre", Val::Int(1), set("08", "50", "01", "0B")), ("/ch/01/mix/15/level", Val::Float(0.5), set("20", "20", "3F", "13")),
            ("/-stat/solosw/01", Val::Int(1), set("20", "51", "01", "07")), ("/ch/01/eq/1/g", Val::Float(0.5), set("20", "01", "40", "07")), ("/ch/01/eq/4/g", Val::Float(1.0), set("20", "0D", "7F", "07")), ("/bus/07/eq/1/type", Val::Int(1), set("66", "04", "06", "07")), ("/ch/01/eq/4/type", Val::Int(0), set("20", "10", "00", "07")),
            ("/ch/01/eq/on", Val::Int(1), set("20", "11", "01", "00")), ("/ch/01/preamp/hpon", Val::Int(1), set("20", "14", "01", "00")), ("/ch/01/gate/on", Val::Int(1), set("20", "46", "01", "00")), ("/mtx/02/dyn/on", Val::Int(1), set("6D", "68", "01", "00")), ("/ch/01/dyn/ratio", Val::Int(10), set("20", "65", "4F", "07")), ("/ch/01/dyn/ratio", Val::Int(16), set("20", "65", "7F", "07")),
            ("/ch/01/eq/4/type", Val::Int(1), set("20", "10", "07", "07")), ("/ch/01/eq/1/q", Val::Float(0.0), set("20", "03", "05", "07")), ("/ch/01/eq/2/q", Val::Float(0.0), set("20", "07", "00", "07")), ("/ch/01/eq/3/q", Val::Float(0.5), set("20", "0B", "40", "07")), ("/ch/01/eq/4/q", Val::Float(0.5), set("20", "0F", "42", "07")),
            ("/ch/01/delay/time", Val::Float(1.0), set("20", "6C", "40", "07")), ("/bus/01/delay/time", Val::Float(1.0), set("60", "6C", "7F", "07")), ("/grp/01/geq/31.5", Val::Float(0.5), set("68", "70", "40", "00")), ("/main/st/geq/16k", Val::Float(0.0), set("67", "70", "00", "1B")), ("/main/st/geq/on", Val::Int(1), set("67", "71", "01", "00")),
            ("/ch/01/mix/on", Val::Int(0), "92 20 7F 92 20 00".into()), ("/ch/01/mix/on", Val::Int(1), "92 20 3F 92 20 00".into()), ("/config/mute/4", Val::Int(1), "92 53 7F 92 53 00".into()), ("/config/mute/1", Val::Int(0), "92 50 3F 92 50 00".into()),
            ("/ch/01/config/name", Val::Text("Bass".into()), "F0 00 00 1A 50 11 01 00 02 03 20 42 61 73 73 F7".into()),
        ] {
            assert_eq!(d.write(a, &v).concat(), hex(&bytes), "{a}");
        }
        assert_eq!(d.read("/main/st/config/name"), Some(hex("F0 00 00 1A 50 11 01 00 02 01 67 F7")));
        assert_eq!(d.read("/ch/01/mix/fader"), None);
    }

    #[test]
    fn each_model_only_has_its_own_strips() {
        for (model, name, good, bad) in [
            (1, "Qu-16", ["/ch/16/mix/fader", "/fxsend/02/mix/on", "/fxrtn/04/eq/on"], ["/ch/17/mix/fader", "/grp/01/mix/fader", "/main/st/mix/16/level", "/ch/01/mix/08/on", "/ch/01/mix/14/level"]),
            (2, "Qu-24", ["/ch/24/mix/fader", "/grp/02/mix/fader", "/bus/07/mix/17/level"], ["/ch/25/mix/fader", "/grp/03/mix/fader", "/mtx/03/mix/on", "/ch/01/mix/10/on", "/st/04/mix/on"]),
            (5, "Qu-SB", ["/ch/32/mix/fader", "/grp/04/mix/fader", "/mtx/02/geq/1k25"], ["/ch/33/mix/fader", "/grp/05/mix/on", "/fxsend/05/mix/on", "/dca/5/on", "/config/mute/5"]),
        ] {
            let mut d = Quold::default();
            let who = d.decode(&hex(&format!("F0 00 00 1A 50 11 01 00 00 11 {model:02X} 01 09 F7")));
            assert_eq!(who, Some(vec![Event::Who { name: String::new(), model: name.into() }]));
            assert!(good.iter().all(|a| d.writable(a)), "{name}");
            for a in bad.iter().chain(&["/ch/1/mix/on", "/grp/01/config/mode", "/ch/01/config/amp", "/ch/01/mix", "/shutdown"]) {
                assert!(!d.writable(a), "{name} {a}");
            }
        }
        let mut other = Quold::default();
        assert_eq!(other.decode(&hex("F0 00 00 1A 50 11 01 00 00 11 06 01 09 F7")), Some(vec![])); // not one of these mixers
        assert!(!other.writable("/ch/01/mix/on") && other.write("/ch/01/mix/on", &Val::Int(1)).is_empty());
    }

    /// Whatever a browser sends: every byte stays a data byte, and never the one setting that switches the desk off.
    #[test]
    fn nothing_can_switch_the_desk_off() {
        for model in 1..=5 {
            let d = synced(model);
            let known: Vec<String> = d.tables().unwrap().settings.keys().cloned().chain((41..=80).flat_map(|n| [format!("/headamp/{n}/gain"), format!("/headamp/{n}/phantom")])).chain(["/ch/03/preamp/pad".into()]).collect();
            for a in &known {
                for v in [Val::Int(i32::MIN), Val::Int(-1), Val::Int(5000), Val::Int(i32::MAX), Val::Float(0.0), Val::Float(1.0), Val::Float(7.0), Val::Float(f32::NAN)] {
                    for m in d.write(a, &v) {
                        assert!(m.iter().enumerate().all(|(i, b)| (*b >= 0x80) == (i % 3 == 0)), "{a} {v:?} {m:x?}");
                        assert!(m[0] != 0xb2 || m.len() == 12 && m[5] != 0x5f, "{a}");
                    }
                }
            }
        }
    }

    #[test]
    fn every_setting_has_a_number_of_its_own() {
        for model in 1..=5 {
            let d = answered(model);
            let t = d.tables().unwrap();
            assert_eq!(t.settings.len(), t.addresses.len(), "{model}");
        }
    }

    #[test]
    fn values_come_back_as_they_were() {
        for kind in [Kind::Level, Kind::Even(127), Kind::Even(0x4a), Kind::Even(0x40), Kind::Half, Kind::Switch, Kind::Choice(3)] {
            for va in 0..=127u8 {
                let top = match kind { Kind::Even(max) | Kind::Choice(max) => max, Kind::Switch => 1, _ => 127 };
                match kind.read(va) {
                    Some(v) if va <= top => assert_eq!(kind.out(&v), Some(va), "{kind:?} {va}"),
                    v => assert!(va > top && matches!(v, None | Some(Val::Float(1.0))), "{kind:?} {va}"),
                }
            }
        }
        for (kind, steps, first) in [(Kind::Width(1), 25, 5), (Kind::Width(0), 25, 0), (Kind::Ratio, 17, 0)] {
            let mut sent: Vec<u8> = (0..=127).filter_map(|va| kind.out(&kind.read(va)?)).collect();
            sent.dedup();
            assert_eq!((sent.len(), sent[0], sent[steps - 1]), (steps, first, 127), "{kind:?}");
            assert!(sent.iter().all(|va| kind.out(&kind.read(*va).unwrap()) == Some(*va)), "{kind:?}");
        }
        assert_eq!([0x4f, 0x50].map(|va| Kind::Ratio.read(va)), [Some(Val::Int(10)), Some(Val::Int(10))]); // what the desk uses for 2.6:1, and what the document says
        assert_eq!([0, 6, 7, 5].map(|va| Kind::Shelf(7).read(va)), [Some(Val::Int(0)), Some(Val::Int(1)), Some(Val::Int(1)), None]);
        for (va, db) in [(0x62, 0.0), (0x3f, -10.0), (0x1f, -30.0), (0x0c, -45.0), (0x7f, 10.0)] {
            assert!((level_to_db(level_in(va)) - db).abs() < 0.01, "{db}");
        }
        assert_eq!((level_in(0), level_in(0x62)), (0.0, 0.75));
    }

    #[test]
    fn messages_can_arrive_in_any_pieces() {
        // Left out message types, Active Sense in the middle, the MIDI fader strips on the next channel, and names between the settings.
        let bytes = hex("FE B2 63 20 62 FE 17 06 62 26 07 B3 06 11 26 22 93 20 7F 92 21 7F 21 00 82 21 40 F0 00 00 1A 50 FE 11 01 00 02 02 20 4B 69 63 6B 20 F7 B2 63 67 62 17 06 3F 26 07");
        let want = vec![is("/ch/01/mix/fader", Val::Float(0.75)), is("/ch/02/mix/on", Val::Int(0)), is("/ch/01/config/name", Val::Text("Kick".into())), is("/main/st/mix/fader", Val::Float(0.5))];
        assert_eq!(answered(3).decode(&bytes), Some(want));
        let mut d = answered(3);
        assert_eq!(bytes.iter().flat_map(|b| d.decode(&[*b]).unwrap()).count(), 4);
        // Half a setting, a value a switch can't have, a strip this one doesn't have, someone else's SysEx, and mutes that mean nothing
        for bad in ["B2 26 07", "B2 63 20 B2 26 07", "B2 63 20 B2 62 17 B2 26 07", &set("20", "18", "02", "07"), &set("70", "17", "62", "07"), "F0 7F 7F 06 01 F7", "F0 00 00 1A 50 12 01 00 02 14 F7", "F0 F7", "92 20 00", "92 7F 7F", "82 20 7F"] {
            assert_eq!(answered(3).decode(&hex(bad)), Some(vec![]), "{bad}");
        }
        d.decode(&[&[0xf0][..], &[1; 20_000]].concat());
        assert_eq!(d.decode(&hex("92 20 3F")), Some(vec![is("/ch/01/mix/on", Val::Int(1))]));
        assert_eq!(answered(3).decode(&hex(&set("20", "55", "00", "07"))), Some(vec![is("/ch/01/mix/st", Val::Int(0))])); // the other number for LR
    }

    #[test]
    fn it_only_asks_for_everything_when_needed() {
        let mut d = Quold::default();
        assert_eq!(d.probe(), [hex("FE"), hex("F0 00 00 1A 50 11 01 00 7F 10 00 F7")]);
        d.made = Instant::now() - Duration::from_secs(1);
        assert_eq!(d.probe(), [hex("FE")]);
        d.made = Instant::now() - ASK_EVERY - Duration::from_millis(100);
        assert_eq!(d.probe().len(), 2); // no answer, so once more
        assert!(d.probe().len() == 2 && d.read("/ch/01/config/name").is_none() && d.order(&json!({"snap": ["load", 1]})).is_none());
        d.decode(&hex("F0 00 00 1A 50 11 01 00 0F 11 03 01 09 F7"));
        assert_eq!((d.probe(), d.keep_alive()), (vec![hex("FE")], vec![hex("F0 00 00 1A 50 11 01 00 0F 12 01 F7")]));
        assert_eq!((d.read_all().len(), d.read_all().len(), d.read_all().len()), (0, 1, 1));
    }

    #[test]
    fn a_solo_the_state_leaves_out_is_off() {
        let mut d = answered(3);
        assert_eq!(d.decode(&hex(&set("21", "51", "01", "07"))), Some(vec![is("/-stat/solosw/02", Val::Int(1))])); // and nothing about the others yet
        let told = |d: &mut Quold| -> Vec<String> {
            d.decode(&hex(END)).unwrap().into_iter().filter_map(|e| if let Event::Value(a, Val::Int(0)) = e { a.strip_prefix("/-stat/solosw/").map(String::from) } else { None }).collect()
        };
        let off = told(&mut d);
        assert!(off.len() == d.tables().unwrap().strips.len() - 1 && !off.contains(&"02".into()));
        d.write("/-stat/solosw/01", &Val::Int(1)); // the desk sends its state again by itself when inputs are linked
        assert!(!told(&mut d).contains(&"01".into()));
        d.decode(&hex("F0 00 00 1A 50 11 01 00 02 11 03 01 09 F7"));
        assert!(told(&mut d).contains(&"02".into())); // asked again, and now nothing is on
    }

    #[test]
    fn stereo_outputs_have_a_balance() {
        let mut d = synced(3);
        for (a, ch) in [("/bus/05", "64"), ("/main/st", "67"), ("/grp/01", "68"), ("/mtx/02", "6D")] {
            let a = format!("{a}/mix/bal");
            assert_eq!(d.write(&a, &Val::Float(0.5)).concat(), hex(&set(ch, "56", "25", "00")), "{a}");
            assert_eq!(d.decode(&hex(&set(ch, "56", "4A", "07"))), Some(vec![is(&a, Val::Float(1.0))])); // in the state it has the other index
        }
        assert!(!d.readable("/bus/04/mix/bal") && !d.readable("/ch/01/mix/bal") && !d.readable("/st/01/mix/bal"));
    }

    #[test]
    fn groups_are_put_together_from_four_messages() {
        let mut d = answered(3);
        let mut tell = |va: &str| d.decode(&hex(&set("20", "5C", va, "07"))).unwrap();
        assert!(tell("00").is_empty() && tell("41").is_empty() && tell("02").is_empty()); // the page would show the fourth as off
        assert_eq!(tell("43"), [is("/ch/01/grp/mute", Val::Int(0b1010))]);
        assert_eq!(d.write("/ch/01/grp/mute", &Val::Int(0b1011)), [hex(&set("20", "5C", "40", "07"))]); // only what changes
        assert_eq!(d.decode(&hex(&set("20", "5C", "42", "07"))), Some(vec![is("/ch/01/grp/mute", Val::Int(0b1111))])); // and our own change isn't forgotten
        assert_eq!(d.write("/ch/01/grp/mute", &Val::Int(0b1110)), [hex(&set("20", "5C", "00", "07"))]);
    }

    #[test]
    fn a_preamp_is_only_reached_by_the_input_that_plays_it() {
        let d = synced(3);
        assert_eq!([0x20, 0x21, 0x22, 0x24, 0x25, 0x40, 0x41].map(|ch| d.amp(ch)), [1, -2, 46, -1, -1, -1, -3].map(Some));
        let on = |a: &str| d.write(a, &Val::Int(1)).concat();
        assert_eq!(on("/headamp/01/phantom"), hex(&set("20", "69", "01", "07")));
        assert_eq!(on("/headamp/46/phantom"), hex(&set("22", "5A", "01", "05")));
        assert_eq!(on("/ch/04/preamp/pad"), hex(&set("23", "59", "01", "05")));
        assert_eq!(d.write("/headamp/46/gain", &Val::Float(1.0)).concat(), hex(&set("22", "58", "7F", "05")));
        for bad in ["/headamp/02/phantom", "/headamp/03/phantom", "/headamp/06/phantom", "/headamp/41/phantom", "/headamp/50/phantom", "/headamp/33/phantom", "/headamp/81/phantom", "/headamp/1/phantom", "/ch/01/preamp/pad", "/ch/05/preamp/pad", "/st/01/preamp/pad"] {
            assert!(!d.writable(bad) && on(bad).is_empty(), "{bad}");
        }
        on("/ch/01/config/usb"); // from the page. The desk may not repeat it
        assert!(!d.writable("/headamp/01/phantom"));
        assert!(synced(4).amp(0x30) == Some(-1) && synced(4).amp(0x20) == Some(1));
        // Nothing before the end of the state, because a source that comes later could change everything.
        let mut early = answered(3);
        for (id, va) in [("12", "00"), ("57", "00"), ("69", "00")] {
            early.decode(&hex(&set("20", id, va, "00")));
        }
        assert!(!early.writable("/headamp/01/phantom"));
        early.decode(&hex(END));
        assert!(early.writable("/headamp/01/phantom"));
    }

    #[test]
    fn the_pad_is_told_by_socket_and_shown_by_input() {
        let mut d = synced(3);
        assert_eq!(d.decode(&hex(&set("22", "59", "01", "05"))), Some(vec![is("/ch/03/preamp/pad", Val::Int(1)), is("/ch/04/preamp/pad", Val::Int(1))]));
        assert_eq!(d.decode(&hex(&set("22", "5D", "06", "00"))), Some(vec![is("/ch/03/config/amp", Val::Int(47))]));
        assert!(d.readable("/ch/03/preamp/pad") && !d.readable("/st/01/preamp/pad") && !d.readable("/ch/33/preamp/pad"));
        assert!(d.is_link("/ch/03/config/amp") && d.readable("/ch/03/config/amp") && !d.writable("/ch/03/config/amp"));
        assert!(d.is_link("/grp/01/config/mode") && !d.is_link("/ch/03/preamp/pad"));
    }

    #[test]
    fn scenes_are_loaded_by_number_and_read_everything_again() {
        let mut d = answered(3);
        let sent = |d: &Quold, v: Value| d.order(&json!({"snap": v})).map(|o| o.send.concat());
        assert_eq!(sent(&d, json!(["load", 1])), Some(hex("B2 00 00 B2 20 00 C2 00")));
        assert_eq!(sent(&d, json!(["load", 100])), Some(hex("B2 00 00 B2 20 00 C2 63")));
        for bad in [json!(["load", 0]), json!(["load", 101]), json!(["load", 257]), json!(["load", -1]), json!(["load", "5"]), json!(["save", 5]), json!(["load"])] {
            assert_eq!(sent(&d, bad.clone()), None, "{bad}");
        }
        assert_eq!(d.decode(&hex("B2 00 00 B2 20 00 C2 0A")), Some(vec![Event::Reload { hold: true }]));
        assert_eq!(d.decode(&hex("C3 0A")), Some(vec![]));
    }

    #[test]
    fn meters_are_unpacked_and_sorted_by_strip() {
        // −3.5 dB (7C80, low byte first) on input 1 after the preamp. Everything else is 0000, which is −128 dB.
        let mut data = hex("40 00 7C 00 00 00 00 00");
        data.resize((790 * 2usize).div_ceil(7) + 790 * 2, 0);
        data[656 * 2 / 7 * 8 + 1 + (656 * 2 + 1) % 7] = 0x7c; // −4 dB in the analyser's first band on the left: number 656 from 0, as measured on a Qu-SB
        let mut d = answered(3);
        let mut tell = |data: &[u8]| d.decode(&[&hex("F0 00 00 1A 50 11 01 00 02 13")[..], data, &[0xf7]].concat()).unwrap();
        let events = tell(&data);
        let [Event::Meters(levels), Event::Meters(reduction), Event::Meters(spectrum)] = &events[..] else { panic!("{events:?}") };
        // 100 points for 31 bands: the first is the band itself, the fourth is past the second band, where nothing is.
        let point = |i: usize| i16::from_le_bytes([spectrum[4 + 2 * i], spectrum[5 + 2 * i]]);
        assert_eq!((&spectrum[..4], spectrum.len(), point(0), point(4), point(99)), (&[4, 1, 0, 0][..], 204, -1024, i16::MIN, i16::MIN));
        assert!(point(1) < point(0) && point(1) > point(2) && point(2) > point(3));
        assert_eq!((&levels[..4], i16::from_le_bytes([levels[4], levels[5]])), (&[1, 1, 0, 0][..], -896));
        assert!(levels[6..].chunks(2).all(|c| c == [0, 0x80]));
        assert_eq!((reduction[0], levels.len(), reduction.len()), (2, 4 + 4 * 61, 4 + 4 * 61));
        assert!(tell(&data[8..]).is_empty()); // another length: nothing rather than the wrong strips
    }
}
