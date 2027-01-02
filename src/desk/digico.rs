//! DiGiCo SD and Quantum, as the desk talks to its own iPad app: OSC, with levels in dB. Not the S21 and S31.
//! Nobody has tried it on a real desk, and nothing comes from DiGiCo. Sources and guesses: docs/desks/digico.md. The other half is ui/digico.js.
//!
//! How many strips there are depends on the session, so that is asked first, and nothing else counts until it is known.
//! It isn't known whether the desk reports changes by itself, so whatever was read once is read again and again.
//! Preamp, trim, polarity, delay, filters, EQ, gate, compressor and loading a snapshot have one source only: they are unproven, see `unproven`.
//! The list of snapshots has that one source too, so it is only asked for once a page wants a snapshot's name.

use super::{Desk, Event, Order, Port, Then, Val, db_to_level, level_to_db, osc};
use rosc::OscType;
use serde_json::Value;
use std::{
    cell::{Cell, RefCell},
    collections::{BTreeMap, BTreeSet},
    ops::Bound::{Excluded, Unbounded},
    sync::atomic::{AtomicUsize, Ordering},
    time::{Duration, Instant},
};

/// A desk may not manage many questions at once. The next one waits for the last one's answer, but not longer than this.
const PATIENCE: Duration = Duration::from_millis(30);
/// Probes go out this often, all questions at once, or up to SPREAD later.
const EVERY: Duration = Duration::from_millis(400);
const SPREAD: Duration = Duration::from_millis(150);
/// How many settings are read again with every probe: faders and mutes, and all others that a page has used.
const AGAIN: [usize; 2] = [8, 3];
/// After this many answers a count that is still missing is taken as 0.
const ROUNDS: u8 = 4;
/// The bottom of the desk's faders.
const OFF: f32 = -150.0;

/// One kind of strip: our name for it, the desk's, where its name is, and the most there can be.
struct Kind(&'static str, &'static str, &'static str, u16);
/// The order decides the solo numbers, as in ui/digico.js.
const KINDS: [Kind; 5] = [
    Kind("ch", "Input_Channels", "Channel_Input/name", 384),
    Kind("bus", "Aux_Outputs", "Buss_Trim/name", 192),
    Kind("grp", "Group_Outputs", "Buss_Trim/name", 192),
    Kind("mtx", "Matrix_Outputs", "Buss_Trim/name", 64),
    Kind("dca", "Control_Groups", "name", 36),
];
const INPUT: usize = 0;
const AUX: usize = 1;
const GROUP: usize = 2;
const MATRIX: usize = 3;
const CONTROL: usize = 4;
type Sizes = [u16; KINDS.len()];

const NAME: &str = "/Console/Name";
const SESSION: &str = "/Console/Session/Filename";
const SNAPSHOT: &str = "/Snapshots/Current_Snapshot";
/// One of these tells the counts. Which one isn't clear, so all are asked.
const ABOUT: [&str; 7] =
    [SESSION, "/Console/Channels", "/Console/Input_Channels", "/Console/Aux_Outputs", "/Console/Group_Outputs", "/Console/Matrix_Outputs", "/Console/Control_Groups"];

/// The list of snapshots: the first asks how many there are, the second makes the desk send one `LISTED` for each.
const LIST: [&str; 2] = ["/Snapshots/count", "/Snapshots/names"];
const LISTED: &str = "/Snapshots/name";
/// Once a page wants it, the list is asked for again after this many probes, so every 10 seconds: a lost answer is never repeated, and the desk may not say that the list changed.
const RELIST: u8 = 25;
/// So many snapshots the page has room for.
const SHOWN: u16 = 200;
/// Not a setting: what `unproven` is asked to learn whether a snapshot may be loaded.
const LOAD: &str = "/-snap/load";
/// Behind the name of the snapshot that `SNAPSHOT` points at. That it counts like the list does is a guess.
const LOADED: &str = " (loaded)";

/// How the page's value becomes the desk's number. The ranges are the desk's, so times are in seconds.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Scale {
    Switch,
    /// A switch that is on here when it is off there.
    Not,
    Lin(f32, f32),
    Log(f32, f32),
    /// The page has the place in this list. Another number from the desk isn't shown.
    Pick(&'static [f32]),
    /// The same, but the desk can have any number, and the page shows the nearest.
    Near(&'static [f32]),
}
impl Scale {
    fn to_desk(self, v: &Val) -> Option<f32> {
        Some(match (self, v) {
            (Scale::Switch, Val::Int(on)) => f32::from(u8::from(*on != 0)),
            (Scale::Not, Val::Int(on)) => f32::from(u8::from(*on == 0)),
            (Scale::Lin(a, b), Val::Float(f)) => a + (b - a) * *f,
            (Scale::Log(a, b), Val::Float(f)) => a * (b / a).powf(*f),
            (Scale::Pick(list) | Scale::Near(list), Val::Int(i)) => *list.get(usize::try_from(*i).ok()?)?,
            _ => return None,
        })
    }
    fn to_page(self, x: f32) -> Option<Val> {
        Some(match self {
            Scale::Switch => Val::Int(i32::from(x != 0.0)),
            Scale::Not => Val::Int(i32::from(x == 0.0)),
            Scale::Lin(a, b) => Val::Float(((x - a) / (b - a)).clamp(0.0, 1.0)),
            Scale::Log(a, b) => Val::Float(((x.max(a) / a).ln() / (b / a).ln()).clamp(0.0, 1.0)),
            Scale::Pick(list) => Val::Int(list.iter().position(|y| (x - y).abs() < 0.01)? as i32),
            Scale::Near(list) => Val::Int(list.iter().enumerate().min_by(|a, b| (a.1 - x).abs().total_cmp(&(b.1 - x).abs()))?.0 as i32),
        })
    }
}

const IN: u8 = 1 << INPUT;
const OUT: u8 = 1 << AUX | 1 << GROUP | 1 << MATRIX;
const ANY: u8 = IN | OUT;
/// The list has no working switch for a group's filters, so a group gets neither filter.
const FILTERED: u8 = ANY & !(1 << GROUP);
const HZ: Scale = Scale::Log(20.0, 20000.0);
const GAIN: Scale = Scale::Lin(-18.0, 18.0);
const Q: Scale = Scale::Log(0.1, 20.0);
const TRIM: Scale = Scale::Lin(-40.0, 60.0);
const THRESHOLD: Scale = Scale::Lin(-60.0, 0.0);
/// Bands 1 and 2 can be a bell (1) or a high shelf (4), bands 3 and 4 a bell or a low shelf (3). What 2 is isn't said.
const HIGH: Scale = Scale::Pick(&[1.0, 4.0]);
const LOW: Scale = Scale::Pick(&[1.0, 3.0]);
/// The desk takes any ratio from 1 to 50. The same list is in ui/digico.js.
const RATIOS: Scale = Scale::Near(&[1.0, 1.1, 1.2, 1.3, 1.5, 1.7, 2.0, 2.5, 3.0, 3.5, 4.0, 5.0, 6.0, 8.0, 10.0, 15.0, 20.0, 30.0, 50.0]);

/// The unproven settings of a strip: the page's name, the desk's, the scale, and which kinds of strip have it.
struct More(&'static str, &'static str, Scale, u8);
const MORE: &[More] = &[
    More("preamp/gain", "Channel_Input/analog_gain", Scale::Lin(-20.0, 60.0), IN),
    More("preamp/phantom", "Channel_Input/phantom", Scale::Switch, IN),
    More("preamp/trim", "Channel_Input/trim", TRIM, IN),
    More("preamp/invert", "Channel_Input/phase", Scale::Switch, IN),
    More("preamp/trim", "Buss_Trim/trim", TRIM, OUT),
    More("preamp/invert", "Buss_Trim/phase", Scale::Switch, OUT),
    More("delay/on", "Channel_Delay/delay_on", Scale::Switch, ANY),
    More("delay/time", "Channel_Delay/delay", Scale::Lin(0.0, 1.3), ANY),
    More("preamp/hpon", "Filters/hi_filter_in", Scale::Switch, FILTERED),
    More("preamp/hpf", "Filters/hi_filter_freq", HZ, FILTERED),
    More("preamp/lpon", "Filters/lo_filter_in", Scale::Switch, FILTERED),
    More("preamp/lpf", "Filters/lo_filter_freq", HZ, FILTERED),
    More("eq/on", "EQ/eq_in", Scale::Switch, ANY),
    More("eq/1/type", "EQ/eq_curve_1", HIGH, ANY),
    More("eq/1/f", "EQ/eq_freq_1", HZ, ANY),
    More("eq/1/g", "EQ/eq_gain_1", GAIN, ANY),
    More("eq/1/q", "EQ/eq_Q_1", Q, ANY),
    More("eq/1/bypass", "EQ/eq_on_1", Scale::Not, ANY),
    More("eq/2/type", "EQ/eq_curve_2", HIGH, ANY),
    More("eq/2/f", "EQ/eq_freq_2", HZ, ANY),
    More("eq/2/g", "EQ/eq_gain_2", GAIN, ANY),
    More("eq/2/q", "EQ/eq_Q_2", Q, ANY),
    More("eq/2/bypass", "EQ/eq_on_2", Scale::Not, ANY),
    More("eq/3/type", "EQ/eq_curve_3", LOW, ANY),
    More("eq/3/f", "EQ/eq_freq_3", HZ, ANY),
    More("eq/3/g", "EQ/eq_gain_3", GAIN, ANY),
    More("eq/3/q", "EQ/eq_Q_3", Q, ANY),
    More("eq/3/bypass", "EQ/eq_on_3", Scale::Not, ANY),
    More("eq/4/type", "EQ/eq_curve_4", LOW, ANY),
    More("eq/4/f", "EQ/eq_freq_4", HZ, ANY),
    More("eq/4/g", "EQ/eq_gain_4", GAIN, ANY),
    More("eq/4/q", "EQ/eq_Q_4", Q, ANY),
    More("eq/4/bypass", "EQ/eq_on_4", Scale::Not, ANY),
    More("gate/on", "Dynamics/gate_in", Scale::Switch, ANY),
    More("gate/thr", "Dynamics/gate_thresh", THRESHOLD, ANY),
    More("gate/range", "Dynamics/gate_range", Scale::Lin(0.0, 90.0), ANY),
    More("gate/attack", "Dynamics/gate_attack", Scale::Log(0.00005, 0.1), ANY),
    More("gate/hold", "Dynamics/gate_hold", Scale::Log(0.002, 2.0), ANY),
    More("gate/release", "Dynamics/gate_release", Scale::Log(0.005, 10.0), ANY),
    More("dyn/on", "Dynamics/comp_in", Scale::Switch, ANY),
    More("dyn/thr", "Dynamics/comp_all_thresh", THRESHOLD, ANY),
    More("dyn/mgain", "Dynamics/comp_all_gain", Scale::Lin(0.0, 40.0), ANY),
    // That band 1 is the one of a plain compressor is a guess: the list doesn't say.
    More("dyn/ratio", "Dynamics/comp_ratio_1", RATIOS, ANY),
    More("dyn/attack", "Dynamics/comp_attack_1", Scale::Log(0.00002, 0.1), ANY),
    More("dyn/release", "Dynamics/comp_release_1", Scale::Log(0.001, 10.0), ANY),
    More("dyn/knee", "Dynamics/comp_knee_1", Scale::Pick(&[0.0, 1.0, 2.0]), ANY),
    // A compressor, a multiband one or a de-esser. Only shown, see `fixed`. The list spells it differently for a matrix.
    More("dyn/kind", "Dynamics/comp-multiband-desser", Scale::Pick(&[0.0, 1.0, 2.0]), ANY & !(1 << MATRIX)),
    More("dyn/kind", "Dynamics/comp_multiband-desser", Scale::Pick(&[0.0, 1.0, 2.0]), 1 << MATRIX),
];

/// Counts the probes of every Digico, because until one is connected each probe comes from a new one.
static PROBES: AtomicUsize = AtomicUsize::new(0);

#[derive(Default)]
pub struct Digico {
    name: Option<String>,
    session: Option<String>,
    snapshot: Option<f32>,
    counts: [Option<u16>; KINDS.len()],
    /// How often the desk gave its name while counts were missing.
    rounds: u8,
    /// Once everything about the session is known.
    sizes: Option<Sizes>,
    /// It was connected before, with another session.
    reload: bool,
    /// The desk's addresses of what it has answered: faders and mutes, and the rest. And where we are in each.
    seen: [BTreeSet<String>; 2],
    turn: [RefCell<String>; 2],
    about: Cell<usize>,
    /// The desk said that these changed.
    stale: RefCell<BTreeSet<String>>,
    /// When the last probe went out.
    probed: Cell<Option<Instant>>,
    answered: Cell<bool>,
    asked: Cell<Option<Instant>>,
    /// The places in the desk's list of snapshots that it has told, counted as the desk counts them, each with its number and name.
    snapshots: BTreeMap<u16, String>,
    /// How many probes ago the list was asked for.
    listed: Cell<u8>,
    /// A page has asked for a snapshot's name. Before that the list isn't asked for.
    wanted: Cell<bool>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum What {
    Fader,
    Mute,
    Pan,
    Name,
    Solo,
    SendLevel(u16),
    SendOn(u16),
    SendPan(u16),
    /// A row of `MORE`.
    More(u8),
}
/// Which kind of strip, its number from 1, and what of it.
type Setting = (usize, u16, What);

impl Desk for Digico {
    fn family(&self) -> &'static str {
        "digico"
    }
    fn port(&self) -> Port {
        Port::Udp(7001)
    }
    fn any_source(&self) -> bool {
        true
    }

    fn probe(&self) -> Vec<Vec<u8>> {
        self.probed.set(Some(Instant::now()));
        self.compose().iter().map(|a| question(a)).collect()
    }
    fn read(&self, addr: &str) -> Option<Vec<u8>> {
        // A snapshot's name can't be asked for by itself: the whole list comes with the next probe.
        if addr.starts_with("/-snap/") && self.readable(addr) && !self.wanted.replace(true) {
            self.listed.set(0);
        }
        self.from_page(addr).map(|s| question(&to_desk(s)))
    }
    fn reads_per_tick(&self) -> usize {
        let now = Instant::now();
        // A question that goes out with a probe can be one too many, and its repeats would meet the next probes.
        if self.probed.get().is_some_and(|t| now - t < PATIENCE || (now - t > EVERY - PATIENCE && now - t < EVERY + SPREAD)) {
            return 0;
        }
        if !self.answered.replace(false) && self.asked.get().is_some_and(|t| now - t < PATIENCE) {
            return 0;
        }
        self.asked.set(Some(now));
        1
    }
    fn write(&self, addr: &str, v: &Val) -> Vec<Vec<u8>> {
        let Some(setting) = self.from_page(addr) else { return vec![] };
        let switch = |on: bool| OscType::Float(f32::from(u8::from(on)));
        let arg = match (setting.2, v) {
            (What::Fader | What::SendLevel(_), Val::Float(f)) => OscType::Float(level_to_db(*f).max(OFF)),
            (What::Pan | What::SendPan(_), Val::Float(f)) => OscType::Float(f * 2.0 - 1.0),
            (What::Mute, Val::Int(on)) => switch(*on == 0),
            (What::Solo | What::SendOn(_), Val::Int(on)) => switch(*on != 0),
            (What::Name, Val::Text(name)) => osc::text(name),
            (What::More(i), v) => match MORE[usize::from(i)].2.to_desk(v) {
                Some(x) if !fixed(setting) => OscType::Float(x),
                _ => return vec![],
            },
            _ => return vec![],
        };
        vec![osc::message(&to_desk(setting), vec![arg])]
    }
    fn decode(&mut self, bytes: &[u8]) -> Option<Vec<Event>> {
        // Some programs leave out the type list if there are no values.
        let msg = osc::parse(bytes).or_else(|| osc::parse(&[bytes, b",\0\0\0"].concat()))?;
        if let Some(base) = msg.addr.strip_suffix("/!") {
            if base == "/Snapshots" {
                return Some(self.relist());
            }
            self.is_stale(base);
            return Some(vec![]);
        }
        if msg.addr == LISTED {
            return Some(self.snapshot(&msg.args).into_iter().collect());
        }
        let (number, text) = match msg.args.into_iter().next() {
            Some(OscType::Float(f)) if f.is_finite() => (Some(f), None),
            Some(OscType::Int(i)) => (Some(i as f32), None),
            Some(OscType::Bool(b)) => (Some(f32::from(u8::from(b))), None),
            Some(OscType::String(s)) => (None, Some(s)),
            _ => (None, None),
        };
        if msg.addr.starts_with("/Console/") {
            return Some(self.introduced(&msg.addr, number, text));
        }
        if msg.addr == SNAPSHOT && self.sizes.is_some() && number.is_some() {
            let old = std::mem::replace(&mut self.snapshot, number);
            if old.is_none() {
                // The list came first: its line gets the mark now.
                return Some(self.snapshots.keys().copied().filter(|i| self.loaded(*i)).map(|i| Event::Value(snapshot_name(i), Val::Text(self.line(i)))).collect());
            }
            if old == number {
                return Some(vec![]);
            }
            self.forget();
            return Some(vec![Event::Reload { hold: true }]);
        }
        let Some(setting) = self.from_desk(&msg.addr) else { return Some(vec![]) };
        self.answered.set(true);
        let val = match (setting.2, number, text) {
            (What::Fader | What::SendLevel(_), Some(db), _) => Val::Float(db_to_level(db)),
            (What::Pan | What::SendPan(_), Some(x), _) => Val::Float(((x + 1.0) / 2.0).clamp(0.0, 1.0)),
            (What::Mute, Some(x), _) => Val::Int(i32::from(x == 0.0)),
            (What::Solo | What::SendOn(_), Some(x), _) => Val::Int(i32::from(x != 0.0)),
            (What::Name, _, Some(name)) => Val::Text(name),
            (What::More(i), Some(x), _) => match MORE[usize::from(i)].2.to_page(x) {
                Some(v) => v,
                None => return Some(vec![]),
            },
            _ => return Some(vec![]),
        };
        self.seen[usize::from(!matches!(setting.2, What::Fader | What::Mute))].insert(msg.addr);
        Some(vec![Event::Value(self.to_page(setting), val)])
    }

    fn writable(&self, addr: &str) -> bool {
        self.from_page(addr).is_some_and(|s| !fixed(s))
    }
    fn readable(&self, addr: &str) -> bool {
        self.from_page(addr).is_some() || addr.strip_prefix("/-snap/").and_then(|a| a.strip_suffix("/name")).and_then(|n| number(n, 2)).is_some_and(|n| n <= SHOWN)
    }
    /// Everything in `MORE` and loading a snapshot: one program's list says it, and nobody has seen it work.
    fn unproven(&self, addr: &str) -> bool {
        addr == LOAD || self.from_page(addr).is_some_and(|s| matches!(s.2, What::More(_)))
    }
    /// Loads a snapshot by its place in the desk's own list, and only one that the desk has listed: whether that list counts from 0 or 1 isn't known.
    fn order(&self, v: &Value) -> Option<Order> {
        let a = v["snap"].as_array()?;
        let place = a.get(1)?.as_u64().filter(|_| a[0] == "load" && a.len() == 2).and_then(|n| u16::try_from(n).ok())?;
        let index = place.checked_sub(1).filter(|i| self.snapshots.contains_key(i))?;
        self.listed.set(0); // the program forgets the names when it reads everything again
        Some(Order { first: vec![], send: vec![osc::message(&format!("/Snapshots/Recall_Snapshot/{index}"), vec![])], only_if: vec![], then: Then::Reload { hold: true } })
    }
    fn longest_name(&self) -> usize {
        16
    }
}

impl Digico {
    /// Something about the desk or its session.
    fn introduced(&mut self, addr: &str, number: Option<f32>, text: Option<String>) -> Vec<Event> {
        let kind = KINDS.iter().position(|k| addr.strip_prefix("/Console/") == Some(k.1));
        match (kind, number, text) {
            (Some(kind), Some(n), _) => {
                let n = n.clamp(0.0, f32::from(KINDS[kind].3)) as u16;
                if self.sizes.is_some_and(|s| s[kind] != n) {
                    self.start_over();
                }
                self.counts[kind] = Some(n);
            }
            (_, _, Some(file)) if addr == SESSION => {
                if self.sizes.is_some() && self.session.as_ref().is_some_and(|s| *s != file) {
                    self.start_over();
                }
                self.session = Some(file);
            }
            (_, _, Some(name)) if addr == NAME => {
                self.name = Some(name);
                self.rounds = self.rounds.saturating_add(1);
            }
            _ => return vec![],
        }
        let Some(name) = &self.name else { return vec![] };
        let new = self.sizes.is_none();
        if new {
            let all = self.session.is_some() && self.counts.iter().all(Option::is_some);
            if self.counts[INPUT].unwrap_or(0) == 0 || !(all || self.rounds >= ROUNDS) {
                return vec![];
            }
            self.sizes = Some(self.counts.map(|n| n.unwrap_or(0)));
        }
        let [inputs, auxes, groups, matrices, controls] = self.sizes.unwrap_or_default();
        let who = Event::Who {
            name: self.session.as_deref().and_then(|s| s.rsplit(['/', '\\']).next()).unwrap_or("").into(),
            model: format!("{} ({inputs} in, {auxes} aux, {groups} group, {matrices} matrix, {controls} CG)", name.trim()),
        };
        // The first time, connecting reads everything anyway.
        if new && self.reload { vec![who, Event::Reload { hold: true }] } else { vec![who] }
    }
    /// Another session: until its sizes are known no setting can be read or changed.
    fn start_over(&mut self) {
        self.forget();
        (self.session, self.snapshot, self.sizes) = (None, None, None);
        self.counts = Default::default();
        self.rounds = 0;
        self.reload = true;
    }
    fn forget(&mut self) {
        self.seen = Default::default();
        self.stale.get_mut().clear();
        self.snapshots.clear();
        self.listed.set(0);
    }
    /// One line of the list of snapshots: its place in the list, its number × 100, its group and its name. The page's scene is the place + 1.
    fn snapshot(&mut self, args: &[OscType]) -> Option<Event> {
        let whole = |a: &OscType| match a {
            OscType::Int(i) => Some(*i),
            OscType::Float(f) if f.fract() == 0.0 => Some(*f as i32),
            _ => None,
        };
        let [index, number, _, OscType::String(name)] = args else { return None };
        let index = u16::try_from(whole(index)?).ok().filter(|i| *i < SHOWN && self.sizes.is_some())?;
        let number = whole(number).filter(|n| *n >= 0)?;
        self.snapshots.insert(index, format!("{}.{:02} {name}", number / 100, number % 100));
        Some(Event::Value(snapshot_name(index), Val::Text(self.line(index))))
    }
    fn loaded(&self, index: u16) -> bool {
        self.snapshot == Some(f32::from(index))
    }
    /// What the page shows for a snapshot: its number and name, and a mark on the loaded one.
    fn line(&self, index: u16) -> String {
        let text = self.snapshots.get(&index).cloned().unwrap_or_default();
        if self.loaded(index) { text + LOADED } else { text }
    }
    /// The desk says that its list of snapshots changed: the old names go, and it is asked for again.
    fn relist(&mut self) -> Vec<Event> {
        self.listed.set(0);
        std::mem::take(&mut self.snapshots).into_keys().map(|i| Event::Value(snapshot_name(i), Val::Text(String::new()))).collect()
    }
    /// The desk says that something changed: one setting, or everything that starts like this.
    fn is_stale(&mut self, base: &str) {
        let stale = self.stale.get_mut(); // these go first
        if base.starts_with("/Console") {
            stale.extend(ABOUT.map(String::from));
        }
        stale.extend(self.seen.iter().flatten().filter(|a| a.strip_prefix(base).is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))).cloned());
    }
    fn compose(&self) -> Vec<String> {
        let mut list = vec![NAME.to_string()];
        if self.sizes.is_none() {
            // The shared code asks unknown addresses with a new Digico every time, so this can't be spread over several probes.
            list.extend(ABOUT.map(String::from));
        } else {
            list.extend([SNAPSHOT.into(), ABOUT[self.about.get()].into()]);
            self.about.set((self.about.get() + 1) % ABOUT.len());
            if self.wanted.get() {
                let n = self.listed.get();
                self.listed.set((n + 1) % RELIST);
                if let Some(a) = LIST.get(usize::from(n)) {
                    list.push((*a).into());
                }
            }
            let mut stale = self.stale.borrow_mut();
            if stale.is_empty() {
                list.extend((0..2).flat_map(|i| self.next(i)));
            }
            // Not kept until the answer: some never get one, and a lost one is read again in its turn.
            list.extend((0..AGAIN.iter().sum()).map_while(|_| stale.pop_first()));
        }
        // A desk that only manages the first few must not miss the same ones every time.
        let n = PROBES.fetch_add(1, Ordering::Relaxed);
        let first = (n + n / list.len()) % list.len();
        list.rotate_left(first);
        list
    }
    /// The next few to read again.
    fn next(&self, i: usize) -> Vec<String> {
        let (seen, mut turn) = (&self.seen[i], self.turn[i].borrow_mut());
        let mut step = || {
            let next = seen.range((Excluded(turn.clone()), Unbounded)).next().or(seen.first())?;
            turn.clone_from(next);
            Some(next.clone())
        };
        (0..AGAIN[i].min(seen.len())).filter_map(|_| step()).collect()
    }

    /// "/ch/03/mix/12/level" -> input 3, send to aux 12. None if this session doesn't have it.
    fn from_page(&self, addr: &str) -> Option<Setting> {
        let sizes = self.sizes?;
        if let Some(n) = addr.strip_prefix("/-stat/solosw/") {
            let mut n = number(n, 2)?;
            for (kind, size) in sizes.into_iter().enumerate() {
                if n <= size {
                    return Some((kind, n, What::Solo));
                }
                n -= size;
            }
            return None;
        }
        let (kind, n, part) = split(addr)?;
        let kind = KINDS.iter().position(|k| k.0 == kind)?;
        let n = number(n, 2).filter(|n| *n <= sizes[kind])?;
        if let Some(i) = MORE.iter().position(|m| m.0 == part && m.3 & (1 << kind) != 0) {
            return Some((kind, n, What::More(i as u8)));
        }
        let what = match (kind, part) {
            (CONTROL, "fader") => What::Fader,
            (CONTROL, "on") => What::Mute,
            (_, "config/name") => What::Name,
            (CONTROL, _) => return None,
            (_, "mix/fader") => What::Fader,
            (_, "mix/on") => What::Mute,
            (INPUT, "mix/pan") => What::Pan,
            (INPUT | GROUP, _) => {
                let (aux, what) = part.strip_prefix("mix/")?.split_once('/')?;
                let aux = number(aux, 2).filter(|n| *n <= sizes[AUX])?;
                match what {
                    "level" => What::SendLevel(aux),
                    "on" => What::SendOn(aux),
                    "pan" => What::SendPan(aux),
                    _ => return None,
                }
            }
            _ => return None,
        };
        Some((kind, n, what))
    }
    fn to_page(&self, (kind, n, what): Setting) -> String {
        let base = format!("/{}/{n:02}", KINDS[kind].0);
        let mix = if kind == CONTROL { base.clone() } else { format!("{base}/mix") };
        match what {
            What::Fader => format!("{mix}/fader"),
            What::Mute => format!("{mix}/on"),
            What::Pan => format!("{mix}/pan"),
            What::Name => format!("{base}/config/name"),
            What::Solo => format!("/-stat/solosw/{:02}", n + self.sizes.unwrap_or_default()[..kind].iter().sum::<u16>()),
            What::SendLevel(aux) => format!("{mix}/{aux:02}/level"),
            What::SendOn(aux) => format!("{mix}/{aux:02}/on"),
            What::SendPan(aux) => format!("{mix}/{aux:02}/pan"),
            What::More(i) => format!("{base}/{}", MORE[usize::from(i)].0),
        }
    }
    /// "/Input_Channels/3/Aux_Send/12/send_level" -> input 3, send to aux 12.
    fn from_desk(&self, addr: &str) -> Option<Setting> {
        let sizes = self.sizes?;
        let (kind, n, part) = split(addr)?;
        let kind = KINDS.iter().position(|k| k.1 == kind)?;
        let n = number(n, 1).filter(|n| *n <= sizes[kind])?;
        if let Some(i) = MORE.iter().position(|m| m.1 == part && m.3 & (1 << kind) != 0) {
            return Some((kind, n, What::More(i as u8)));
        }
        let what = match part {
            "fader" => What::Fader,
            "mute" => What::Mute,
            "solo" => What::Solo,
            _ if part == KINDS[kind].2 => What::Name,
            "Panner/pan" if kind == INPUT => What::Pan,
            _ if kind != INPUT && kind != GROUP => return None,
            _ => {
                let (aux, what) = part.strip_prefix("Aux_Send/")?.split_once('/')?;
                let aux = number(aux, 1).filter(|n| *n <= sizes[AUX])?;
                match what {
                    "send_level" => What::SendLevel(aux),
                    "send_on" => What::SendOn(aux),
                    "send_pan" => What::SendPan(aux),
                    _ => return None,
                }
            }
        };
        Some((kind, n, what))
    }
}

fn to_desk((kind, n, what): Setting) -> String {
    let base = format!("/{}/{n}", KINDS[kind].1);
    match what {
        What::Fader => format!("{base}/fader"),
        What::Mute => format!("{base}/mute"),
        What::Solo => format!("{base}/solo"),
        What::Name => format!("{base}/{}", KINDS[kind].2),
        What::Pan => format!("{base}/Panner/pan"),
        What::SendLevel(aux) => format!("{base}/Aux_Send/{aux}/send_level"),
        What::SendOn(aux) => format!("{base}/Aux_Send/{aux}/send_on"),
        What::SendPan(aux) => format!("{base}/Aux_Send/{aux}/send_pan"),
        What::More(i) => format!("{base}/{}", MORE[usize::from(i)].1),
    }
}
/// The list doesn't mark the curves of an aux's bands 2 and 3 as something that can be set. They are only shown, and so is the kind of compressor.
fn fixed((kind, _, what): Setting) -> bool {
    matches!(what, What::More(i) if matches!((kind, MORE[usize::from(i)].0), (AUX, "eq/2/type" | "eq/3/type") | (_, "dyn/kind")))
}
fn snapshot_name(index: u16) -> String {
    format!("/-snap/{:02}/name", index + 1)
}
fn question(addr: &str) -> Vec<u8> {
    osc::message(&format!("{addr}/?"), vec![])
}
/// "/ch/03/mix/fader" -> ("ch", "03", "mix/fader")
fn split(addr: &str) -> Option<(&str, &str, &str)> {
    let (kind, rest) = addr.strip_prefix('/')?.split_once('/')?;
    let (n, part) = rest.split_once('/')?;
    Some((kind, n, part))
}
/// A number from 1, written in just one way.
fn number(s: &str, width: usize) -> Option<u16> {
    s.parse().ok().filter(|n| *n > 0 && s == format!("{n:0width$}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn msg(addr: &str, arg: impl Into<OscType>) -> Vec<u8> {
        osc::message(addr, vec![arg.into()])
    }
    fn hear(d: &mut Digico, addr: &str, arg: impl Into<OscType>) -> Vec<Event> {
        d.decode(&msg(addr, arg)).unwrap()
    }
    /// 10 inputs, 4 auxes, 3 groups, 2 matrices, 1 control group.
    fn desk() -> Digico {
        let mut d = Digico::default();
        for (kind, n) in KINDS.iter().zip([10, 4, 3, 2, 1]) {
            assert_eq!(hear(&mut d, &format!("/Console/{}", kind.1), n), vec![]);
        }
        assert_eq!(hear(&mut d, SESSION, "D:\\SD9\\Friday.ses"), vec![]);
        assert_eq!(hear(&mut d, NAME, "SD9"), vec![who("Friday.ses", "SD9 (10 in, 4 aux, 3 group, 2 matrix, 1 CG)")]);
        d
    }
    fn who(name: &str, model: &str) -> Event {
        Event::Who { name: name.into(), model: model.into() }
    }
    /// What the next probe asks, once it has been sent.
    fn asked(d: &mut Digico) -> Vec<String> {
        let list = d.probe();
        list.iter().map(|b| osc::parse(b).unwrap()).map(|m| (m.addr, m.args)).inspect(|(a, args)| assert!(a.ends_with("/?") && args.is_empty(), "{a}")).map(|(a, _)| a[..a.len() - 2].into()).collect::<BTreeSet<_>>().into_iter().collect()
    }

    #[test]
    fn questions_have_an_empty_type_list() {
        assert_eq!(question("/Console/Name"), b"/Console/Name/?\0,\0\0\0");
    }

    #[test]
    fn nothing_can_be_read_or_changed_before_the_session_is_known() {
        let mut d = Digico::default();
        assert_eq!(asked(&mut d).len(), 1 + ABOUT.len());
        assert!(!d.writable("/ch/01/mix/fader") && d.read("/ch/01/mix/fader").is_none() && d.write("/ch/01/mix/fader", &Val::Float(1.0)).is_empty());
        assert_eq!(hear(&mut d, "/Input_Channels/1/fader", 0.0_f32), vec![]);
    }

    #[test]
    fn a_count_that_never_comes_doesnt_keep_us_waiting() {
        let mut d = Digico::default();
        for _ in 0..9 {
            assert_eq!(hear(&mut d, NAME, "Q338"), vec![]); // without inputs there is nothing to show
        }
        d = Digico::default();
        hear(&mut d, "/Console/Input_Channels", 5);
        for _ in 1..ROUNDS {
            assert_eq!(hear(&mut d, NAME, "Q338"), vec![]);
        }
        assert_eq!(hear(&mut d, NAME, "Q338"), vec![who("", "Q338 (5 in, 0 aux, 0 group, 0 matrix, 0 CG)")]);
        // Zero after all, then a real one.
        assert_eq!(hear(&mut d, "/Console/Aux_Outputs", 0).len(), 1);
        assert_eq!((hear(&mut d, "/Console/Aux_Outputs", 9), d.sizes), (vec![], None));
    }

    #[test]
    fn every_setting_goes_there_and_back() {
        let mut d = desk();
        for (ours, theirs) in [
            ("/ch/10/mix/fader", "/Input_Channels/10/fader"),
            ("/ch/01/mix/pan", "/Input_Channels/1/Panner/pan"),
            ("/ch/02/config/name", "/Input_Channels/2/Channel_Input/name"),
            ("/ch/02/mix/04/level", "/Input_Channels/2/Aux_Send/4/send_level"),
            ("/ch/02/mix/03/on", "/Input_Channels/2/Aux_Send/3/send_on"),
            ("/ch/02/mix/01/pan", "/Input_Channels/2/Aux_Send/1/send_pan"),
            ("/grp/01/mix/02/level", "/Group_Outputs/1/Aux_Send/2/send_level"),
            ("/grp/03/mix/04/on", "/Group_Outputs/3/Aux_Send/4/send_on"),
            ("/grp/02/mix/01/pan", "/Group_Outputs/2/Aux_Send/1/send_pan"),
            ("/bus/04/mix/on", "/Aux_Outputs/4/mute"),
            ("/grp/03/config/name", "/Group_Outputs/3/Buss_Trim/name"),
            ("/mtx/02/mix/fader", "/Matrix_Outputs/2/fader"),
            ("/dca/01/fader", "/Control_Groups/1/fader"),
            ("/dca/01/on", "/Control_Groups/1/mute"),
            ("/dca/01/config/name", "/Control_Groups/1/name"),
            ("/-stat/solosw/10", "/Input_Channels/10/solo"),
            ("/-stat/solosw/11", "/Aux_Outputs/1/solo"),
            ("/-stat/solosw/17", "/Group_Outputs/3/solo"),
            ("/-stat/solosw/20", "/Control_Groups/1/solo"),
        ] {
            assert_eq!(d.read(ours), Some(question(theirs)), "{ours}");
            let [events, texts] = [hear(&mut d, theirs, 0.0_f32), hear(&mut d, theirs, "x")];
            assert!(matches!(&events.iter().chain(&texts).collect::<Vec<_>>()[..], [Event::Value(a, _)] if a == ours), "{theirs}");
        }
        for bad in ["/ch/11/mix/fader", "/ch/00/mix/on", "/ch/1/mix/on", "/ch/001/mix/on", "/ch/01/mix/05/level", "/ch/01/mix/00/level", "/bus/01/mix/pan", "/grp/01/mix/pan", "/grp/01/mix/05/level", "/mtx/01/mix/01/level", "/bus/01/mix/01/level", "/dca/01/mix/fader", "/ch/01/fader", "/ch/01", "/mtx/03/mix/on",
            "/-stat/solosw/21", "/-stat/solosw/00", "/Input_Channels/1/fader", "/ch/01/preamp/pad", "/Console/Name", "/main/st/mix/fader"] {
            assert!(!d.writable(bad) && d.write(bad, &Val::Float(1.0)).is_empty(), "{bad}");
        }
        for bad in ["/Input_Channels/11/fader", "/Input_Channels/01/fader", "/sd/Input_Channels/1/fader", "/Aux_Outputs/1/Panner/pan", "/Input_Channels/1/hard_mute", "/Input_Channels/1/Channel_Input/pad", "/Input_Channels/1/Aux_Send/5/send_on"] {
            assert_eq!(hear(&mut d, bad, 1.0_f32), vec![], "{bad}");
        }
    }

    #[test]
    fn values_are_written_the_way_the_desk_counts() {
        let mut d = desk();
        for (a, v, theirs, arg) in [
            ("/ch/03/mix/fader", Val::Float(0.75), "/Input_Channels/3/fader", 0.0_f32),
            ("/ch/03/mix/fader", Val::Float(0.0), "/Input_Channels/3/fader", -150.0),
            ("/ch/03/mix/fader", Val::Float(1.0), "/Input_Channels/3/fader", 10.0),
            ("/ch/03/mix/01/level", Val::Float(0.5), "/Input_Channels/3/Aux_Send/1/send_level", -10.0),
            ("/ch/03/mix/pan", Val::Float(0.25), "/Input_Channels/3/Panner/pan", -0.5),
            ("/ch/03/mix/on", Val::Int(0), "/Input_Channels/3/mute", 1.0),
            ("/dca/01/on", Val::Int(1), "/Control_Groups/1/mute", 0.0),
            ("/ch/03/mix/01/on", Val::Int(1), "/Input_Channels/3/Aux_Send/1/send_on", 1.0),
            ("/-stat/solosw/03", Val::Int(1), "/Input_Channels/3/solo", 1.0),
        ] {
            assert_eq!(d.write(a, &v), vec![msg(theirs, arg)], "{a}");
            assert_eq!(hear(&mut d, theirs, arg), vec![Event::Value(a.into(), v)], "{a}"); // and back
        }
        assert_eq!(d.write("/ch/03/config/name", &Val::Text("Kick".into())), vec![msg("/Input_Channels/3/Channel_Input/name", "Kick")]);
        assert!(d.write("/ch/03/config/name", &Val::Int(1)).is_empty() && d.write("/ch/03/mix/on", &Val::Float(1.0)).is_empty());
        // Whole numbers and true or false are understood too, and nonsense isn't.
        assert_eq!(hear(&mut d, "/Input_Channels/3/mute", 1), vec![Event::Value("/ch/03/mix/on".into(), Val::Int(0))]);
        assert_eq!(hear(&mut d, "/Input_Channels/3/solo", true), vec![Event::Value("/-stat/solosw/03".into(), Val::Int(1))]);
        assert_eq!(hear(&mut d, "/Input_Channels/3/fader", f32::NAN), vec![]);
    }

    #[test]
    fn the_unproven_settings_are_scaled_as_the_list_says() {
        let mut d = desk();
        for (a, v, theirs, arg) in [
            ("/ch/03/preamp/gain", Val::Float(0.25), "/Input_Channels/3/Channel_Input/analog_gain", 0.0_f32),
            ("/ch/03/preamp/phantom", Val::Int(1), "/Input_Channels/3/Channel_Input/phantom", 1.0),
            ("/ch/03/preamp/trim", Val::Float(0.5), "/Input_Channels/3/Channel_Input/trim", 10.0),
            ("/ch/03/preamp/invert", Val::Int(1), "/Input_Channels/3/Channel_Input/phase", 1.0),
            ("/bus/02/preamp/trim", Val::Float(0.5), "/Aux_Outputs/2/Buss_Trim/trim", 10.0),
            ("/bus/02/preamp/invert", Val::Int(1), "/Aux_Outputs/2/Buss_Trim/phase", 1.0),
            ("/mtx/01/delay/time", Val::Float(0.5), "/Matrix_Outputs/1/Channel_Delay/delay", 0.65), // 650 ms goes as seconds
            ("/grp/01/delay/on", Val::Int(1), "/Group_Outputs/1/Channel_Delay/delay_on", 1.0),
            ("/ch/03/preamp/hpon", Val::Int(1), "/Input_Channels/3/Filters/hi_filter_in", 1.0),
            ("/ch/03/preamp/hpf", Val::Float(0.0), "/Input_Channels/3/Filters/hi_filter_freq", 20.0),
            ("/bus/01/preamp/lpf", Val::Float(1.0), "/Aux_Outputs/1/Filters/lo_filter_freq", 20000.0),
            ("/ch/03/eq/on", Val::Int(0), "/Input_Channels/3/EQ/eq_in", 0.0),
            ("/ch/03/eq/2/g", Val::Float(0.75), "/Input_Channels/3/EQ/eq_gain_2", 9.0),
            ("/ch/03/eq/4/f", Val::Float(0.0), "/Input_Channels/3/EQ/eq_freq_4", 20.0),
            ("/ch/03/eq/1/q", Val::Float(0.0), "/Input_Channels/3/EQ/eq_Q_1", 0.1),
            ("/ch/03/eq/1/type", Val::Int(1), "/Input_Channels/3/EQ/eq_curve_1", 4.0),
            ("/grp/01/eq/4/type", Val::Int(1), "/Group_Outputs/1/EQ/eq_curve_4", 3.0),
            ("/mtx/02/eq/3/type", Val::Int(0), "/Matrix_Outputs/2/EQ/eq_curve_3", 1.0),
            ("/ch/03/eq/3/bypass", Val::Int(1), "/Input_Channels/3/EQ/eq_on_3", 0.0),
            ("/ch/03/gate/on", Val::Int(1), "/Input_Channels/3/Dynamics/gate_in", 1.0),
            ("/ch/03/gate/thr", Val::Float(0.5), "/Input_Channels/3/Dynamics/gate_thresh", -30.0),
            ("/ch/03/gate/range", Val::Float(0.5), "/Input_Channels/3/Dynamics/gate_range", 45.0),
            ("/ch/03/gate/attack", Val::Float(0.0), "/Input_Channels/3/Dynamics/gate_attack", 0.00005), // 0.05 ms
            ("/ch/03/gate/hold", Val::Float(0.0), "/Input_Channels/3/Dynamics/gate_hold", 0.002),
            ("/ch/03/gate/release", Val::Float(0.0), "/Input_Channels/3/Dynamics/gate_release", 0.005),
            ("/bus/01/dyn/on", Val::Int(1), "/Aux_Outputs/1/Dynamics/comp_in", 1.0),
            ("/ch/03/dyn/thr", Val::Float(0.5), "/Input_Channels/3/Dynamics/comp_all_thresh", -30.0),
            ("/ch/03/dyn/mgain", Val::Float(0.5), "/Input_Channels/3/Dynamics/comp_all_gain", 20.0),
            ("/ch/03/dyn/ratio", Val::Int(8), "/Input_Channels/3/Dynamics/comp_ratio_1", 3.0),
            ("/ch/03/dyn/attack", Val::Float(0.0), "/Input_Channels/3/Dynamics/comp_attack_1", 0.00002),
            ("/ch/03/dyn/release", Val::Float(0.0), "/Input_Channels/3/Dynamics/comp_release_1", 0.001),
            ("/ch/03/dyn/knee", Val::Int(2), "/Input_Channels/3/Dynamics/comp_knee_1", 2.0),
        ] {
            assert!(d.unproven(a) && d.writable(a), "{a}");
            assert_eq!(d.read(a), Some(question(theirs)), "{a}");
            assert_eq!(d.write(a, &v), vec![msg(theirs, arg)], "{a}");
            assert_eq!(hear(&mut d, theirs, arg), vec![Event::Value(a.into(), v)], "{a}"); // and back
        }
        // The kind of compressor is only read, and a matrix has its own spelling.
        for (a, theirs) in [("/ch/03/dyn/kind", "/Input_Channels/3/Dynamics/comp-multiband-desser"), ("/grp/01/dyn/kind", "/Group_Outputs/1/Dynamics/comp-multiband-desser"), ("/mtx/01/dyn/kind", "/Matrix_Outputs/1/Dynamics/comp_multiband-desser")] {
            assert!(d.unproven(a) && d.readable(a) && !d.writable(a) && d.write(a, &Val::Int(1)).is_empty(), "{a}");
            assert_eq!(d.read(a), Some(question(theirs)), "{a}");
            assert_eq!(hear(&mut d, theirs, 2.0_f32), vec![Event::Value(a.into(), Val::Int(2))], "{a}");
            assert_eq!(hear(&mut d, theirs, 3.0_f32), vec![], "{a}");
        }
        assert_eq!(hear(&mut d, "/Input_Channels/3/Dynamics/comp_multiband-desser", 1.0_f32), vec![]);
        assert!(!d.unproven("/ch/03/mix/fader") && !d.unproven("/ch/03/mix/01/on") && !d.unproven("/-stat/solosw/03") && !d.unproven("/ch/03/config/name"));
        // The desk can have any ratio, and the page shows the nearest. A curve without a name isn't shown.
        assert_eq!(hear(&mut d, "/Input_Channels/3/Dynamics/comp_ratio_1", 2.2_f32), vec![Event::Value("/ch/03/dyn/ratio".into(), Val::Int(6))]);
        assert_eq!(hear(&mut d, "/Input_Channels/3/EQ/eq_curve_1", 2.0_f32), vec![]);
        assert_eq!(hear(&mut d, "/Input_Channels/3/EQ/eq_curve_1", 3.0_f32), vec![]); // a low shelf is for bands 3 and 4
        assert_eq!(hear(&mut d, "/Input_Channels/3/Channel_Input/analog_gain", 99.0_f32), vec![Event::Value("/ch/03/preamp/gain".into(), Val::Float(1.0))]);
        // The curves of an aux's bands 2 and 3 are only shown.
        assert!(!d.writable("/bus/01/eq/2/type") && d.readable("/bus/01/eq/3/type") && d.write("/bus/01/eq/2/type", &Val::Int(1)).is_empty() && d.writable("/bus/01/eq/1/type") && d.writable("/grp/01/eq/2/type"));
        for bad in ["/grp/01/preamp/hpon", "/grp/01/preamp/lpf", "/bus/01/preamp/gain", "/mtx/01/preamp/phantom", "/dca/01/eq/on", "/dca/01/preamp/trim", "/ch/03/eq/5/f", "/ch/03/dyn/mode", "/ch/11/eq/on"] {
            assert!(!d.readable(bad) && !d.unproven(bad) && d.write(bad, &Val::Int(1)).is_empty(), "{bad}");
        }
        for (a, v) in [("/ch/03/dyn/ratio", Val::Int(19)), ("/ch/03/dyn/ratio", Val::Int(-1)), ("/ch/03/eq/1/type", Val::Int(2)), ("/ch/03/eq/on", Val::Float(1.0)), ("/ch/03/eq/1/g", Val::Int(1))] {
            assert!(d.write(a, &v).is_empty(), "{a} {v:?}");
        }
        for bad in ["/Group_Outputs/1/Filters/hi_filter_in", "/Aux_Outputs/1/Channel_Input/phantom", "/Control_Groups/1/EQ/eq_in", "/Input_Channels/3/Buss_Trim/trim", "/Input_Channels/3/Dynamics/comp_ratio_2"] {
            assert_eq!(hear(&mut d, bad, 1.0_f32), vec![], "{bad}");
        }
    }

    #[test]
    fn snapshots_are_listed_and_only_a_listed_one_is_loaded() {
        let mut d = desk();
        let list = |d: &mut Digico, index: i32, number: i32, name: &str| d.decode(&osc::message(LISTED, vec![OscType::Int(index), OscType::Int(number), OscType::Int(0), osc::text(name)])).unwrap();
        let load = |d: &Digico, n: i32| d.order(&json!({"snap": ["load", n]})).map(|o| (o.send, o.then));
        // The list has one source only, so it isn't asked for until a page wants a snapshot's name. Then at once.
        assert!((0..2 * RELIST).all(|_| !asked(&mut d).iter().any(|a| LIST.contains(&a.as_str()))));
        assert!(d.read("/-stat/solosw/01").is_some() && d.read("/-snap/201/name").is_none() && !asked(&mut d).iter().any(|a| LIST.contains(&a.as_str())));
        assert!(d.read("/-snap/03/name").is_none());
        assert!(asked(&mut d).contains(&LIST[0].to_string()) && asked(&mut d).contains(&LIST[1].to_string()) && !asked(&mut d).iter().any(|a| LIST.contains(&a.as_str())));
        // The loaded one is marked, whether the list or its number comes first.
        assert_eq!(list(&mut d, 0, 100, "Intro"), vec![Event::Value("/-snap/01/name".into(), Val::Text("1.00 Intro".into()))]);
        assert_eq!(hear(&mut d, SNAPSHOT, 4), vec![]);
        assert_eq!(list(&mut d, 4, 250, "Song 2"), vec![Event::Value("/-snap/05/name".into(), Val::Text("2.50 Song 2 (loaded)".into()))]);
        let mut late = desk();
        list(&mut late, 0, 100, "Intro");
        list(&mut late, 1, 200, "Song 1");
        assert_eq!(hear(&mut late, SNAPSHOT, 1), vec![Event::Value("/-snap/02/name".into(), Val::Text("2.00 Song 1 (loaded)".into()))]);
        assert_eq!(hear(&mut desk(), SNAPSHOT, -1), vec![]);
        assert_eq!((list(&mut d, 200, 100, "Too far"), list(&mut d, -1, 100, "x"), list(&mut d, 1, -5, "x")), (vec![], vec![], vec![]));
        assert_eq!(d.decode(&osc::message(LISTED, vec![OscType::Int(1), osc::text("short")])), Some(vec![]));
        // The desk gets the place in its own list back, and never a place it didn't list.
        assert_eq!(load(&d, 5), Some((vec![osc::message("/Snapshots/Recall_Snapshot/4", vec![])], Then::Reload { hold: true })));
        assert_eq!(load(&d, 1).map(|o| o.0), Some(vec![osc::message("/Snapshots/Recall_Snapshot/0", vec![])]));
        assert!(load(&d, 2).is_none() && load(&d, 0).is_none() && load(&d, -1).is_none() && load(&d, 70000).is_none());
        assert!(d.order(&json!({"snap": ["save", 5]})).is_none() && d.order(&json!({"snap": ["load"]})).is_none() && d.order(&json!({"snap": ["load", 5, "A"]})).is_none() && d.order(&json!({"scene": ["load", 5]})).is_none());
        assert!(d.unproven(LOAD) && d.readable("/-snap/05/name") && d.readable("/-snap/200/name") && !d.readable("/-snap/201/name") && !d.readable("/-snap/5/name") && !d.writable("/-snap/05/name") && !d.writable(LOAD));
        // The desk says that the list changed: the old names go, nothing can be loaded, and the list is asked for again.
        assert_eq!(d.decode(b"/Snapshots/!\0\0\0\0"), Some(vec![Event::Value("/-snap/01/name".into(), Val::Text(String::new())), Event::Value("/-snap/05/name".into(), Val::Text(String::new()))]));
        assert!(load(&d, 5).is_none() && asked(&mut d).contains(&LIST[0].to_string()) && asked(&mut d).contains(&LIST[1].to_string()));
        // Another snapshot is loaded: everything is read again, the list too.
        list(&mut d, 4, 250, "Song 2");
        hear(&mut d, SNAPSHOT, 3);
        assert_eq!(hear(&mut d, SNAPSHOT, 4), vec![Event::Reload { hold: true }]);
        assert!(load(&d, 5).is_none() && asked(&mut d).contains(&LIST[0].to_string()));
    }

    #[test]
    fn another_session_is_read_from_the_start() {
        let mut d = desk();
        assert_eq!(hear(&mut d, NAME, "SD9").len(), 1); // still there, and nothing changed
        hear(&mut d, "/Input_Channels/1/fader", 0.0_f32);
        assert_eq!(hear(&mut d, "/Console/Input_Channels", 12), vec![]);
        assert!(!d.writable("/ch/01/mix/fader") && d.seen[0].is_empty());
        for (kind, n) in KINDS.iter().zip([12, 4, 3, 2, 1]) {
            hear(&mut d, &format!("/Console/{}", kind.1), n);
        }
        assert_eq!(hear(&mut d, SESSION, "New.ses"), vec![who("New.ses", "SD9 (12 in, 4 aux, 3 group, 2 matrix, 1 CG)"), Event::Reload { hold: true }]);
        assert!(d.writable("/ch/12/mix/fader"));
        assert_eq!((hear(&mut d, SESSION, "Other.ses"), d.sizes), (vec![], None)); // the same size, but another session
    }

    #[test]
    fn a_count_has_a_limit() {
        let mut d = Digico::default();
        for kind in &KINDS {
            hear(&mut d, &format!("/Console/{}", kind.1), i32::MAX);
        }
        hear(&mut d, SESSION, "");
        assert_eq!(hear(&mut d, NAME, "x"), vec![who("", "x (384 in, 192 aux, 192 group, 64 matrix, 36 CG)")]);
        assert_eq!(d.read("/-stat/solosw/868"), Some(question("/Control_Groups/36/solo")));
    }

    #[test]
    fn another_snapshot_means_that_everything_changed() {
        let mut d = desk();
        assert_eq!(hear(&mut d, SNAPSHOT, 3), vec![]);
        assert_eq!(hear(&mut d, SNAPSHOT, 3), vec![]);
        assert_eq!(hear(&mut d, SNAPSHOT, 4), vec![Event::Reload { hold: true }]);
    }

    #[test]
    fn everything_seen_is_read_again_in_turn() {
        let mut d = desk();
        for n in 1..=10 {
            hear(&mut d, &format!("/Input_Channels/{n}/fader"), 0.0_f32);
            hear(&mut d, &format!("/Input_Channels/{n}/solo"), 0.0_f32);
        }
        let all: Vec<_> = (0..4).flat_map(|_| asked(&mut d)).collect();
        for n in 1..=10 {
            assert!(all.contains(&format!("/Input_Channels/{n}/fader")) && all.contains(&format!("/Input_Channels/{n}/solo")), "{n}");
        }
        assert!((0..9).all(|_| asked(&mut d).len() == 3 + AGAIN[0] + AGAIN[1]));
    }

    #[test]
    fn a_notice_is_asked_about_first() {
        let mut d = desk();
        for n in 1..=10 {
            hear(&mut d, &format!("/Input_Channels/{n}/fader"), 0.0_f32);
            hear(&mut d, &format!("/Input_Channels/{n}/Panner/pan"), 0.0_f32);
        }
        assert_eq!(d.decode(b"/Input_Channels/1/!\0"), Some(vec![])); // no type list, and not channel 10
        assert_eq!(asked(&mut d).iter().filter(|a| a.starts_with("/Input_Channels/")).collect::<Vec<_>>(), ["/Input_Channels/1/Panner/pan", "/Input_Channels/1/fader"]);
        d.decode(&osc::message("/Input_Channels/!", vec![]));
        assert_eq!((asked(&mut d).len(), asked(&mut d).len()), (14, 3 + 9));
        d.decode(&osc::message("/Console/Session/!", vec![]));
        let next = asked(&mut d);
        assert!(ABOUT.iter().all(|a| next.iter().any(|n| n == a)));
    }

    #[test]
    fn a_desk_that_answers_only_the_first_few_still_gets_every_question() {
        let mut d = desk();
        for n in 1..=8 {
            hear(&mut d, &format!("/Input_Channels/{}/fader", n), 0.0_f32);
            hear(&mut d, &format!("/Input_Channels/{}/solo", n), 0.0_f32);
        }
        for (d, all) in [(Digico::default(), 8), (d, 1 + 1 + 7 + 16)] {
            // The list of snapshots is only asked for now and then, so it can take long to come first.
            let first: BTreeSet<_> = (0..400).flat_map(|_| d.probe().into_iter().take(3)).filter(|b| !b.starts_with(b"/Snapshots/count") && !b.starts_with(b"/Snapshots/names")).collect();
            assert_eq!(first.len(), all);
        }
    }

    #[test]
    fn nothing_else_is_asked_right_after_a_probe() {
        let d = desk();
        d.probe();
        assert_eq!(d.reads_per_tick(), 0); // the desk is busy with it
    }

    #[test]
    fn one_question_at_a_time_but_never_stuck() {
        let mut d = desk();
        assert_eq!((d.reads_per_tick(), d.reads_per_tick()), (1, 0));
        hear(&mut d, "/Input_Channels/1/fader", 0.0_f32);
        assert_eq!((d.reads_per_tick(), d.reads_per_tick()), (1, 0));
        std::thread::sleep(PATIENCE);
        assert_eq!(d.reads_per_tick(), 1);
    }
}
