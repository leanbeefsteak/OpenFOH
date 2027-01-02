//! The second connection of an older Allen & Heath Qu, on TCP port 51326, the one that Qu-Pad uses. Only what MIDI can't do goes there: the links between inputs, the ducker of an input, and the preset and settings of an effect unit are read and set, scenes are listed, stored, named and cleared, and the USB recorder is followed, started and stopped. Nothing else is ever sent.
//! Allen & Heath publishes nothing about it. The facts were measured on a Qu-SB by frnno967/qu-sb-remote: see docs/desks/quold.md, "Qu-Pad's connection". The pretend desk is test/fake-quoldside.mjs.

use super::{
    SidePlan, Val,
    sqside::{Act, Edit, Said},
};
use std::time::{Duration, Instant};

/// The whole state (02) and the list of scenes (0F). It changes nothing.
const ASK: [u8; 12] = [0x7f, 4, 2, 0, 2, 0, 0x7f, 4, 2, 0, 0x0f, 0];
/// The second half of that: only the scenes.
const LIST: [u8; 6] = [0x7f, 4, 2, 0, 0x0f, 0];
const SCENE_NAME: usize = 14;
pub static PLAN: SidePlan = SidePlan {
    new: |port| Box::new(Side { port, ..Side::default() }),
    ask: &ASK,
    // As often as the program that this comes from. The answers are also how we notice that the desk is still there.
    look: Duration::from_millis(1500),
    // The desk takes several apps, so there is no place to leave free for long.
    again: Duration::from_secs(10),
    stated: |a| !a.starts_with("/-snap/"),
    scenes: &LIST,
    effect: |_, _, _, _| None,
    direct: Some(edit),
    named_first: true,
    full: SILENT,
    strange: "This desk keeps its settings in an order that OpenFOH doesn’t know, probably because of its model or firmware. So linked inputs, the ducker, the effects’ presets and settings, the names of scenes and storing them, and the USB recorder aren’t there. Everything else works.",
    silent: SILENT,
};
const SILENT: &str = "The desk’s second connection (port 51326) doesn’t answer, so linked inputs, the ducker, the effects’ presets and settings, the names of scenes and storing them, and the USB recorder aren’t there. Everything else works.";

/// The only size that was seen. With another one the places may be others too.
const STATE: usize = 25_888;
/// One record per input, after one that is something else. Its first byte says if the input is linked.
const RECORD: usize = 192;
const INPUTS: usize = 32;
const SCENES: usize = 100;
/// Its number from 0 (2 bytes), if it is stored, 5 unknown bytes, and the name.
const SCENE: usize = 40;

/// An effect unit: the name of its preset (20 bytes) is here, and the next unit's so much further.
const UNITS: usize = 4;
const UNIT_AT: usize = 11_574;
const UNIT: usize = 74;
/// The maker's presets in the desk's own order. The place in this list is what loads one.
const PRESETS: [&str; 83] = [
    "ADT 2Trk Vox", "ADT Choral Dly", "ADT Classic", "ADT EkoChorus", "Arena 1", "Arena 2", "Chamber Large", "Chamber Mid", "Chamber Small", "Chorus Bright", "Chorus Classic", "Chorus Deep", "Delay 2tap", "Delay Brass",
    "Delay Kraftwerk", "Delay Perc", "Delay Sax", "Delay Shimmer", "Delay Slap", "Delay Stereo", "Delay Vocal", "Delay Vocal 2", "EMT + Echo", "EMT 250", "EMT HF Vocal", "EMT Large", "EMT Live", "Empty Rack",
    "Flange Classic", "Flange Hard", "Flange Jangle", "Flange Space", "Hall 480", "Hall 481 Live", "Hall 482 Live", "Hall Barfoot", "Hall Brass", "Hall Bright", "Hall Choral HF", "Hall Drums", "Hall Echo", "Hall Large",
    "Hall Massive", "Hall Natural Small", "Hall Small Vocal", "Hall Small/Stage", "Hall Strings", "Hall Wide Large", "Hall Wide Small", "Overheads", "Plate Big Echo", "Plate Bright", "Plate Gold Dly'd", "Plate Gold US",
    "Plate Keys Barfoot", "Plate Perc", "Plate Small Space", "Plate Snare", "Plate Vocal", "Plate Vocal F", "Room KickBox", "Room Large", "Room Live Drums", "Room PianoBar", "Room Small", "Room Speech", "Slap Reverse",
    "Slap Verb", "SymphonicVox", "SymphonyStrngs", "Gate Echo", "Gate RevPan", "Gate Short", "Gated Big Pan", "Gated Drum Big", "Gated Drums Sml", "Gated Kick", "Gated Rev", "Gated Snare", "Gated Vocal", "Phaser Classic",
    "Phaser Manual", "Phaser Spatial",
];

/// One setting of an effect: its number in the message and in the unit's record, the lowest and highest value, and how many choices it has if it is a switch (16 apart).
type Control = (u8, u16, u16, u8);
/// By the kind of effect, which is the byte before the unit's name: 2 to 5 are the reverbs (classic, hall, EMT, room), then flanger, chorus, ADT, delay, symphonic chorus, gated reverb and phaser.
/// What each one is called and counts in is in ui/quold.js. Here a knob is only a place between its two ends.
const EFFECTS: [(u8, &[Control]); 11] = [
    (2, &[(2, 0x8000, 0x8AA0, 0), (3, 0x745E, 0xA2E9, 0), (4, 0xA162, 0xDD2E, 0), (5, 0x8010, 0x80A0, 0), (0, 0x29AA, 0x7797, 0), (1, 0xA162, 0xDD2E, 0), (6, 0x8000, 0x8140, 0), (7, 0x8010, 0x80A0, 0), (8, 0x8010, 0x8140, 0), (9, 0x8000, 0x8140, 0), (10, 0x8140, 0x8AA0, 0), (11, 0x5800, 0x8000, 0), (12, 0x8140, 0x8AA0, 0), (13, 0x5800, 0x8000, 0), (14, 0x8000, 0x8140, 0), (15, 0x8000, 0x8140, 0), (16, 0x8010, 0x8140, 0), (17, 0x8010, 0x8140, 0), (18, 0x7F60, 0x8050, 0), (19, 0x29CB, 0x8F63, 0), (20, 0x7F60, 0x8050, 0), (21, 0x7D62, 0xD5B5, 0), (22, 0x5800, 0x8000, 0), (23, 0x5800, 0x8000, 0)]),
    (3, &[(2, 0x8000, 0x8AA0, 0), (3, 0x745E, 0xA2E9, 0), (4, 0xA162, 0xDD2E, 0), (5, 0x8010, 0x80A0, 0), (0, 0x29AA, 0x7797, 0), (1, 0xA162, 0xDD2E, 0), (6, 0x8000, 0x8140, 0), (7, 0x8010, 0x80A0, 0), (9, 0x8000, 0x8140, 0), (10, 0x8140, 0x8AA0, 0), (11, 0x5800, 0x8000, 0), (12, 0x8140, 0x8AA0, 0), (13, 0x5800, 0x8000, 0), (14, 0x8000, 0x8140, 0), (15, 0x8000, 0x8140, 0), (16, 0x8010, 0x8140, 0), (17, 0x8010, 0x8140, 0), (18, 0x7F60, 0x8050, 0), (19, 0x29CB, 0x8F63, 0), (20, 0x7F60, 0x8050, 0), (21, 0x7D62, 0xD5B5, 0), (22, 0x5800, 0x8000, 0), (23, 0x5800, 0x8000, 0)]),
    (4, &[(2, 0x8000, 0x8AA0, 0), (3, 0x8260, 0x9AD6, 0), (4, 0xA162, 0xDD2E, 0), (5, 0x8010, 0x80A0, 0), (0, 0x29AA, 0x7797, 0), (1, 0xA162, 0xDD2E, 0), (8, 0x8000, 0x8280, 0), (10, 0x8140, 0x8AA0, 0), (11, 0x5800, 0x8000, 0), (12, 0x8140, 0x8AA0, 0), (13, 0x5800, 0x8000, 0), (14, 0x8000, 0x8140, 0), (15, 0x8000, 0x8140, 0), (16, 0x8010, 0x8140, 0), (17, 0x8010, 0x8140, 0), (18, 0x7F60, 0x8050, 0), (19, 0x29CB, 0x8F63, 0), (20, 0x7F60, 0x8050, 0), (21, 0x7D62, 0xD5B5, 0), (22, 0x5800, 0x8000, 0), (23, 0x5800, 0x8000, 0)]),
    (5, &[(2, 0x8000, 0x8AA0, 0), (3, 0x745E, 0xA2E9, 0), (4, 0xA162, 0xDD2E, 0), (5, 0x8010, 0x80A0, 0), (0, 0x29AA, 0x7797, 0), (1, 0xA162, 0xDD2E, 0), (6, 0x8000, 0x8140, 0), (7, 0x8010, 0x80A0, 0), (9, 0x8000, 0x8140, 0), (10, 0x8140, 0x8AA0, 0), (11, 0x5800, 0x8000, 0), (12, 0x8140, 0x8AA0, 0), (13, 0x5800, 0x8000, 0), (14, 0x8000, 0x8140, 0), (15, 0x8000, 0x8140, 0), (16, 0x8010, 0x8140, 0), (17, 0x8010, 0x8140, 0), (18, 0x7F60, 0x8050, 0), (19, 0x29CB, 0x8F63, 0), (20, 0x7F60, 0x8050, 0), (21, 0x7D62, 0xD5B5, 0), (22, 0x5800, 0x8000, 0), (23, 0x5800, 0x8000, 0)]),
    (7, &[(0, 0x8000, 0, 5), (1, 0x8000, 0, 2), (2, 0x8010, 0x8140, 0), (12, 0, 256, 0), (3, 0x8010, 0x8140, 0), (4, 0x8000, 0, 2), (5, 0x8010, 0x8140, 0), (11, 0x8010, 0, 3)]),
    (8, &[(0, 0x8000, 0, 2), (1, 0x8000, 0, 2), (2, 0x8010, 0x8140, 0), (3, 0x8010, 0x8140, 0), (4, 0x8000, 0, 2), (5, 0x8000, 0, 2), (8, 0x8010, 0x8140, 0), (9, 0x8000, 0x9400, 0)]),
    (9, &[(6, 0x8000, 0, 2), (5, 0x8010, 0x8140, 0), (3, 0x8010, 0x8140, 0), (4, 0x8000, 0, 2), (7, 0x8010, 0x8140, 0), (8, 0x8000, 0x9400, 0)]),
    (10, &[(5, 0x5616, 0x8EBF, 0), (7, 0x5616, 0x8EBF, 0), (6, 0x8000, 0, 2), (8, 0x8010, 0x8140, 0), (9, 0x8010, 0x8140, 0), (4, 0x8000, 0, 2), (0, 0x29CB, 0xC562, 0), (1, 0x7797, 0xDD2E, 0), (2, 0x8F63, 0xDD2E, 0), (3, 0x8010, 0x80A0, 0)]),
    (12, &[(2, 0x8010, 0x8140, 0), (3, 0x8010, 0x8140, 0)]),
    (14, &[(1, 0x8000, 0, 3), (5, 0x8000, 0, 3), (0, 0x8000, 0x8AA0, 0), (2, 0x8000, 0x9F40, 0), (3, 0x8000, 0x9F40, 0), (4, 0x8000, 0x9F40, 0), (6, 0x8000, 0x80A0, 0), (7, 0x29AA, 0xBDE9, 0), (8, 0x7797, 0xDD2E, 0)]),
    (16, &[(13, 0x8010, 0, 6), (12, 0x8010, 0, 6), (0, 0x8000, 0, 4), (1, 0x8000, 0, 2), (2, 0x8010, 0x8140, 0), (14, 0x8000, 0xA000, 0), (15, 0x8030, 0x9680, 0), (7, 0x8010, 0x8140, 0)]),
];
/// A knob or switch that the desk has outside its limits is shown at the nearest end, as the program this comes from does: a switch can hold more than its two places.
fn control_read((_, low, high, choices): Control, word: u16) -> Val {
    let over = f32::from(word) - f32::from(low);
    if choices > 0 { Val::Int((over / 16.).round().clamp(0., f32::from(choices - 1)) as i32) } else { Val::Float((over / f32::from(high - low)).clamp(0., 1.)) }
}
fn control_write((_, low, high, choices): Control, v: &Val) -> Option<u16> {
    match v {
        Val::Int(n) if (0..i32::from(choices)).contains(n) => Some(low + 16 * *n as u16),
        Val::Float(n) if choices == 0 && (0. ..=1.).contains(n) => Some(low + (n * f32::from(high - low)).round() as u16),
        _ => None,
    }
}
/// "/fx/3/par/10/05" gives unit 3 and setting 5 of a delay.
fn control(addr: &str) -> Option<(usize, u8, Control)> {
    let mut parts = addr.strip_prefix("/fx/")?.split('/');
    let (n, "par", kind, slot, None) = (parts.next()?, parts.next()?, parts.next()?, parts.next()?, parts.next()) else { return None };
    let (n, kind, slot) = (n.parse::<usize>().ok().filter(|i| (1..=UNITS).contains(i) && n.len() == 1)?, kind.parse::<u8>().ok().filter(|k| k.to_string() == kind)?, slot.parse::<u8>().ok().filter(|s| format!("{s:02}") == slot)?);
    Some((n, kind, *EFFECTS.iter().find(|(k, _)| *k == kind)?.1.iter().find(|c| c.0 == slot)?))
}

#[derive(Clone, Copy)]
enum Kind {
    Switch,
    /// What the ducker listens to: 0 to 84. Nobody has seen 75 to 82, so they are shown and never sent.
    Source,
    /// Two bytes, 8000 is 0 dB and 256 steps are 1 dB. The lowest and highest dB. The page has 0 to 1.
    Db(f32, f32),
    /// Two bytes: 17876.6 + 5957.07 × log10(ms). The shortest and longest ms.
    Time(f32, f32),
}
/// The ducker of an input: the setting, its place in the input's record, the two bytes that start its message, and what it is.
const DUCKER: [(&str, usize, [u8; 2], Kind); 9] = [
    ("slot", 38, [0x47, 0x06], Kind::Switch), // 0: the insert has the place, 1: the ducker
    ("on", 34, [0x44, 0x06], Kind::Switch),
    ("gang", 36, [0x44, 0x08], Kind::Switch),
    ("src", 35, [0x44, 0x0e], Kind::Source),
    ("thr", 30, [0x44, 0x09], Kind::Db(-72., 18.)),
    ("depth", 32, [0x44, 0x0a], Kind::Db(0., 60.)),
    ("attack", 24, [0x44, 0x0b], Kind::Time(20., 600.)),
    ("hold", 28, [0x44, 0x0c], Kind::Time(40., 10_000.)),
    ("release", 26, [0x44, 0x0d], Kind::Time(250., 5000.)),
];
impl Kind {
    /// None: the desk can't mean that, so this isn't the place we take it for.
    fn read(self, r: &[u8]) -> Option<Val> {
        let (byte, word) = (i32::from(r[0]), f32::from(u16::from_le_bytes([r[0], r[1]])));
        let part = |n: f32| (-0.005..=1.005).contains(&n).then(|| Val::Float(n.clamp(0., 1.)));
        match self {
            Kind::Switch => (byte <= 1).then_some(Val::Int(byte)),
            Kind::Source => (byte <= 84).then_some(Val::Int(byte)),
            Kind::Db(low, high) => part(((word - 32768.) / 256. - low) / (high - low)),
            Kind::Time(short, long) => part(((word - 17876.6) / 5957.07 - short.log10()) / (long / short).log10()),
        }
    }
    fn write(self, v: &Val) -> Option<u16> {
        let part = |n: &f32| (0. ..=1.).contains(n).then_some(*n);
        Some(match (self, v) {
            (Kind::Switch, Val::Int(on @ 0..=1)) => *on as u16,
            (Kind::Source, Val::Int(n @ (0..=74 | 83 | 84))) => *n as u16,
            (Kind::Db(low, high), Val::Float(n)) => (32768. + 256. * (low + part(n)? * (high - low))).round() as u16,
            (Kind::Time(short, long), Val::Float(n)) => (17876.6 + 5957.07 * (short.log10() + part(n)? * (long / short).log10())).round() as u16,
            _ => return None,
        })
    }
}

/// "/ch/07/duck/thr" gives input 7 and that setting.
fn ducker(addr: &str) -> Option<(usize, &'static (&'static str, usize, [u8; 2], Kind))> {
    let (n, name) = addr.strip_prefix("/ch/")?.split_once("/duck/")?;
    let i = n.parse::<usize>().ok().filter(|i| (1..=INPUTS).contains(i) && format!("{i:02}") == n)?;
    Some((i, DUCKER.iter().find(|d| d.0 == name)?))
}
// ---- The USB recorder, "Qu-Drive" ----

/// What `write` gives for the recorder starts with this and is never sent: `Side::out` makes the real message from it, or none.
const MARK: u8 = 0;
const DRIVE: &str = "/-stat/qudrive/";
/// The stereo and the multitrack recorder: their name here, their number in a message, and how long their counter may stand still while they record. A slow stick made them wait 1.3 and 5.8 seconds.
const RECORDERS: [(&str, u8, Duration); 2] = [("st", 0x1b, Duration::from_secs(3)), ("mt", 0x13, Duration::from_secs(9))];
const ARM: u8 = 4;
const START: u8 = 3;
const STOP: u8 = 2;
/// As the page has them.
const STOPPED: i32 = 0;
const PAUSED: i32 = 1;
const PLAYING: i32 = 2;
const RECORDING: i32 = 3;
const STARTING: i32 = 4;
const STOPPING: i32 = 5;
const NO_START: &str = "Recording didn’t start. Is a USB stick in the desk?";

/// The counters of one packet, in samples at 48 kHz. `rec` is per recorder.
#[derive(Clone, Copy, Default, PartialEq)]
struct Counters {
    rec: [u32; 2],
    multi_length: u32,
    multi_place: u32,
    multi_number: u16,
    stereo_place: u32,
    stereo_rate: u32,
}
enum Phase {
    /// Armed and waiting for the desk to be ready. For the multitrack that shows in a new track, `seen`.
    Arming { number: u16, seen: bool },
    Starting { count: u32, place: u32 },
    Stopping,
}
#[derive(Default)]
struct Drive {
    /// We said that we are a Qu-Pad. Only once: a desk with no room hangs up for it.
    asked: bool,
    seen: Option<Instant>,
    now: Counters,
    /// When each recorder's counter last went up.
    moved: [Option<Instant>; 2],
    doing: Option<(usize, Phase, Instant)>,
    /// When the multitrack's player last went forward, and when we last told it to play or pause, with what it did at that moment.
    played: Option<Instant>,
    toggled: Option<(Instant, bool)>,
    note: &'static str,
}
impl Drive {
    fn on(&self) -> bool {
        self.seen.is_some_and(|t| t.elapsed() < Duration::from_secs(3))
    }
    fn records(&self, k: usize) -> bool {
        self.moved[k].is_some_and(|t| t.elapsed() < RECORDERS[k].2)
    }
    /// The multitrack plays: its player moved in the last 4 seconds. Longer than `on`, so that counters that stop coming never make a playing one look paused.
    fn plays(&self) -> bool {
        self.played.is_some_and(|t| t.elapsed() < Duration::from_secs(4))
    }
    /// After Play or Pause: until the counters show that the player followed, or 7 seconds. A slow stick kept a counter still for 5.8.
    fn waits(&self) -> bool {
        self.toggled.is_some_and(|(t, played)| t.elapsed() < Duration::from_secs(7) && self.plays() == played)
    }
    fn command(k: usize, what: u8) -> Vec<u8> {
        vec![0xf7, 0x46, 0x46, RECORDERS[k].1, 0, what, 0, 0, 0]
    }
    /// 7F 27, a length, and the counters at their places.
    fn count(&mut self, packet: &[u8]) {
        let [0x7f, 0x27, _, _, p @ ..] = packet else { return };
        if p.len() < 65 {
            return;
        }
        let long = |at: usize| u32::from_le_bytes([p[at], p[at + 1], p[at + 2], p[at + 3]]);
        let now = Counters { rec: [long(57), long(20)], multi_length: long(0), multi_place: long(4), multi_number: u16::from_le_bytes([p[32], p[33]]), stereo_place: long(38), stereo_rate: long(61) };
        for k in 0..2 {
            if self.seen.is_some() && now.rec[k] > self.now.rec[k] {
                self.moved[k] = Some(Instant::now());
            }
        }
        if now.multi_place == 0 {
            self.played = None;
        } else if self.seen.is_some() && now.multi_place > self.now.multi_place {
            self.played = Some(Instant::now());
        }
        if self.seen.is_some() && now.multi_length != self.now.multi_length {
            self.moved[1] = None; // the recording is saved
        }
        (self.now, self.seen) = (now, Some(Instant::now()));
    }
    /// What the page asked for: 2 with 1 is "follow the recorder", 0 or 1 with a state is a recorder.
    fn order(&mut self, what: u8, to: u8) -> Option<Vec<u8>> {
        let k = usize::from(what);
        match (what, i32::from(to)) {
            (2, 1) if !self.asked => {
                self.asked = true;
                Some(vec![0x7f, 0x04, 2, 0, 0, 1])
            }
            // Never while something records or plays, or is paused: the place of a player only goes back to 0 when it is stopped.
            (0..=1, RECORDING) if self.on() && self.doing.is_none() && !self.records(0) && !self.records(1) && self.now.stereo_place == 0 && self.now.multi_place == 0 => {
                self.note = "";
                self.doing = Some((k, Phase::Arming { number: self.now.multi_number, seen: false }, Instant::now()));
                Some(Self::command(k, ARM))
            }
            // Unproven: playing the multitrack's open recording. One message both plays and pauses, so it only goes out when the counters say which of the two it will do,
            // and not again before they have followed. Never while something records or the stereo recorder is armed, and only with something to play.
            // A multitrack that someone else armed can't be told from one that isn't: there this message starts a recording.
            (1, PAUSED | PLAYING)
                if self.on() && self.doing.is_none() && !self.records(0) && !self.records(1) && self.now.stereo_place == 0 && self.now.stereo_rate == 0 && self.now.multi_length != 0
                    && self.plays() == (i32::from(to) == PAUSED) && !self.waits() =>
            {
                self.note = "";
                self.toggled = Some((Instant::now(), self.plays()));
                Some(Self::command(1, START))
            }
            // Also a multitrack that plays or is paused, whoever started it.
            (0..=1, STOPPED) if self.records(k) || (k == 1 && self.doing.is_none() && self.now.multi_place != 0) || matches!(self.doing, Some((doing, Phase::Arming { .. } | Phase::Starting { .. }, _)) if doing == k) => {
                self.note = "";
                self.doing = Some((k, Phase::Stopping, Instant::now()));
                Some(Self::command(k, STOP))
            }
            _ => None,
        }
    }
    /// Once a second: the next message of a start that is under way, if it is time for one. The desk doesn't say when it is armed, so the counters have to.
    fn step(&mut self) -> Vec<u8> {
        let Some(k) = self.doing.as_ref().map(|d| d.0) else { return vec![] };
        let (on, records) = (self.on(), self.records(k));
        let Some((_, phase, since)) = &mut self.doing else { return vec![] };
        let (waited, now) = (since.elapsed(), self.now);
        let secs = |s: f32| waited >= Duration::from_secs_f32(s);
        // Without counters nobody knows what the recorder does. Stopped is the safe end of a start.
        if !on {
            let stopping = matches!(phase, Phase::Stopping);
            self.doing = None;
            if stopping {
                return vec![];
            }
            self.note = NO_START;
            return Self::command(k, STOP);
        }
        let go = match phase {
            // A stick that was just put in took 2.1 seconds to get ready.
            Phase::Arming { .. } if k == 0 => (secs(2.2) && now.stereo_rate != 0).then_some(true).or(secs(8.2).then_some(false)),
            // The multitrack's start also means play, so it must be armed for sure: then there is one more track. Only the first on a stick shows nothing, and there nothing can play.
            Phase::Arming { seen: true, .. } => Some(true),
            Phase::Arming { number, seen } => {
                *seen = now.multi_number > *number;
                (!*seen && secs(8.)).then_some(now.multi_length == 0)
            }
            Phase::Starting { place, .. } if k == 1 && now.multi_place > *place => Some(false), // it plays
            Phase::Starting { count, .. } if now.rec[k] > *count => {
                self.doing = None;
                return vec![];
            }
            Phase::Starting { .. } => secs(8.).then_some(false),
            Phase::Stopping => {
                // Saving a long multitrack recording took 8 seconds.
                if secs(1.) && !records || secs(30.) {
                    self.note = if records { "The desk is still recording. Try Stop again." } else { "" };
                    self.doing = None;
                }
                return vec![];
            }
        };
        match go {
            Some(true) if matches!(phase, Phase::Arming { .. }) => {
                self.doing = Some((k, Phase::Starting { count: now.rec[k], place: now.multi_place }, Instant::now()));
                Self::command(k, START)
            }
            // Not left armed, playing or starting late.
            Some(_) => {
                (self.doing, self.note) = (None, NO_START);
                Self::command(k, STOP)
            }
            None => vec![],
        }
    }
    fn values(&self) -> Vec<(String, Val)> {
        let mut all = vec![(format!("{DRIVE}on"), Val::Int(self.on().into())), (format!("{DRIVE}note"), Val::Text(self.note.into()))];
        for (k, (name, ..)) in RECORDERS.iter().enumerate() {
            let state = match &self.doing {
                Some((doing, Phase::Stopping, _)) if *doing == k => STOPPING,
                Some((doing, ..)) if *doing == k => STARTING,
                _ if self.on() && self.records(k) => RECORDING,
                _ if k == 1 && self.on() && self.plays() => PLAYING,
                _ if k == 1 && self.on() && self.now.multi_place != 0 => PAUSED,
                _ => STOPPED,
            };
            all.extend([(format!("{DRIVE}{name}/state"), Val::Int(state)), (format!("{DRIVE}{name}/time"), Val::Int((self.now.rec[k] / 48_000) as i32))]);
        }
        all
    }
}
/// "/-stat/qudrive/on" gives 2, and a recorder's state its place in RECORDERS.
fn recorder(addr: &str) -> Option<u8> {
    let rest = addr.strip_prefix(DRIVE)?;
    if rest == "on" { Some(2) } else { RECORDERS.iter().position(|(name, ..)| rest.strip_suffix("/state") == Some(name)).map(|k| k as u8) }
}

/// "/config/chlink/3-4" gives 2, the first of the two inputs counted from 0. Only an odd input and the next one can be a pair.
fn pair(addr: &str) -> Option<u8> {
    let (a, b) = addr.strip_prefix("/config/chlink/")?.split_once('-')?;
    let n = a.parse::<usize>().ok().filter(|n| n % 2 == 1 && *n < INPUTS && format!("{n}-{}", n + 1) == format!("{a}-{b}"))?;
    Some(n as u8 - 1)
}
/// "/fx/3/type" gives unit 3.
fn unit(addr: &str) -> Option<usize> {
    let n = addr.strip_prefix("/fx/")?.strip_suffix("/type")?;
    n.parse().ok().filter(|i| (1..=UNITS).contains(i) && n.len() == 1)
}
pub fn has(addr: &str) -> bool {
    let number = |start, end| addr.strip_prefix(start).and_then(|a| a.strip_suffix(end)).and_then(|n| n.parse::<usize>().ok().filter(|i| format!("{i:02}") == n)).unwrap_or(0);
    (1..=INPUTS).contains(&number("/ch/", "/config/linked")) || (1..=SCENES).contains(&number("/-snap/", "/name")) || writable(addr) || addr.strip_prefix(DRIVE).is_some_and(|rest| ["note", "st/time", "mt/time"].contains(&rest))
}
pub fn writable(addr: &str) -> bool {
    ducker(addr).is_some() || unit(addr).is_some() || control(addr).is_some() || pair(addr).is_some() || recorder(addr).is_some()
}
/// Playing and pausing the multitrack: the message was measured on one desk, but one message does both, and nobody has seen OpenFOH tell the two apart on a real one.
pub fn unproven_value(addr: &str, new: &Val) -> bool {
    recorder(addr) == Some(1) && matches!(new, Val::Int(PAUSED | PLAYING))
}
/// Stores the mix in a scene, clears a scene or names one. The desk answers none of them, so the list is read to see how it went.
/// Next to the numbers for storing and clearing is one that sets the whole mix back, so no other number may ever be sent here.
fn edit(e: &Edit) -> Option<Vec<u8>> {
    let n = u16::try_from(e.scene.checked_sub(1)?).ok().filter(|n| usize::from(*n) < SCENES)?.to_le_bytes();
    let command = |what| vec![0xf7, 0x0f, 0x0f, what, 0, 0, 0, n[0], n[1]];
    Some(match &e.act {
        Act::Save(_) => command(0x06),
        Act::Delete => command(0x08),
        // The record: its number, six bytes that `Side::out` fills in, and the name.
        Act::Rename(name) if name.len() <= SCENE_NAME => {
            let mut m = [&[0x7f, 0x17, SCENE as u8, 0, n[0], n[1], 0, 0, 0, 0, 0, 0][..], name.as_bytes()].concat();
            m.resize(4 + SCENE, 0);
            m
        }
        Act::Rename(_) => return None,
    })
}
/// Every message is F7 and 8 bytes, and gets no answer: the state tells how it went.
pub fn write(addr: &str, v: &Val) -> Vec<Vec<u8>> {
    if let (Some(n), Val::Int(preset @ 0..=82)) = (unit(addr), v) {
        return vec![vec![0xf7, 0x11, 0x11, 0x09, 0, n as u8 - 1, 0, *preset as u8, 0]];
    }
    if let Some(what) = recorder(addr) {
        // Following can't be switched off again, and a recorder is only told to record or to stop. The multitrack can also play and pause, which is unproven.
        let fits = |n: &i32| if what == 2 { *n == 1 } else { [STOPPED, RECORDING].contains(n) || (what == 1 && [PAUSED, PLAYING].contains(n)) };
        return match v {
            Val::Int(n) if fits(n) => vec![vec![MARK, what, *n as u8]],
            _ => vec![],
        };
    }
    if let Some(first) = pair(addr) {
        // Not an F7 message like the rest: one with a length, as the desk's own are.
        let Val::Int(on @ 0..=1) = v else { return vec![] };
        return vec![vec![0x7f, 0x09, 10, 0, first, first + 1, *on as u8, 0, 0, 0, 0xff, 0xff, 0xff, 0xff]];
    }
    if let Some((n, _, c)) = control(addr) {
        // Only what the state last said is there can be set, so this is the kind of effect that the unit had a moment ago.
        return control_write(c, v).map(|word| vec![0xf7, 0x1a, 0x1a, 0x06, 0, n as u8 - 1, c.0, word as u8, (word >> 8) as u8]).into_iter().collect();
    }
    let Some((value, (i, (_, _, start, _)))) = ducker(addr).and_then(|d| Some((d.1.3.write(v)?, d))) else { return vec![] };
    let [low, high] = value.to_le_bytes();
    vec![vec![0xf7, start[0], start[0], start[1], 0, i as u8 - 1, 0, low, high]]
}

#[derive(Default)]
struct Side {
    /// Where we listen, and where the desk does for our sign of life.
    port: u16,
    theirs: u16,
    rest: Vec<u8>,
    /// The scenes as the desk last listed them.
    list: Vec<u8>,
    drive: Drive,
}
impl super::Side for Side {
    fn open(&self) -> Vec<u8> {
        [&[0x7f, 0, 2, 0][..], &self.port.to_le_bytes()].concat()
    }
    fn alive(&mut self) -> (Vec<u8>, Option<(u16, Vec<u8>)>) {
        (self.drive.step(), Some((self.theirs, vec![0x7f, 0x25, 0, 0])))
    }
    /// A scene is named with its whole record, and that starts with bytes that nobody knows. So they go back as the desk last told them.
    fn out(&mut self, mut bytes: Vec<u8>) -> Option<Vec<u8>> {
        if let [MARK, what, to] = bytes[..] {
            return self.drive.order(what, to);
        }
        if bytes.starts_with(&[0x7f, 0x17]) {
            let n = usize::from(u16::from_le_bytes([*bytes.get(4)?, *bytes.get(5)?]));
            bytes.get_mut(4..12)?.copy_from_slice(self.list.chunks(SCENE).nth(n)?.get(..8)?);
        }
        Some(bytes)
    }
    /// MIDI has the levels too. Here only the recorder's counters are read, which come the same way once the desk takes us for a Qu-Pad.
    fn meters(&mut self, packet: &[u8], _on: &dyn Fn(&str) -> bool) -> Vec<Said> {
        let before = self.drive.values();
        self.drive.count(packet);
        Some(self.drive.values()).filter(|now| *now != before).map(Said::Values).into_iter().collect()
    }
    /// 7F, a type, the length in two bytes and the content. Or F7 and 8 bytes.
    fn decode(&mut self, bytes: &[u8]) -> Option<Vec<Said>> {
        self.rest.extend(bytes);
        let rest = std::mem::take(&mut self.rest);
        let (mut said, mut b) = (vec![], &rest[..]);
        loop {
            let (kind, head, len) = match b {
                [0xf7, ..] => (0xf7, 1, 8),
                [0x7f, kind, low, high, ..] => (*kind, 4, usize::from(u16::from_le_bytes([*low, *high]))),
                [] | [0x7f, ..] => break,
                // A stray byte between messages, as the SQ has them.
                [_, more @ ..] => {
                    b = more;
                    continue;
                }
            };
            let Some(p) = b.get(head..head + len) else { break };
            match (kind, p) {
                (0x00, [low, high]) if self.theirs == 0 => {
                    self.theirs = u16::from_le_bytes([*low, *high]);
                    said.push(Said::Reply(ASK.to_vec()));
                }
                (0x06, _) => said.push(Said::State(state(p).map(|all| [all, self.drive.values()].concat()))),
                (0x16, [1, 0, list @ ..]) => {
                    let names = names(list);
                    self.list = if names.is_some() { list.to_vec() } else { vec![] };
                    said.extend(names);
                }
                _ => {}
            }
            b = &b[head + len..];
        }
        self.rest = b.to_vec();
        Some(said)
    }
}
fn state(p: &[u8]) -> Option<Vec<(String, Val)>> {
    let mut all = links(p)?;
    let switches: Vec<_> = all.chunks(2).enumerate().map(|(i, two)| (format!("/config/chlink/{}-{}", 2 * i + 1, 2 * i + 2), Val::Int(i32::from(two[0].1 != Val::Int(0))))).collect();
    all.extend(switches);
    for (i, r) in p.chunks(RECORD).skip(1).take(INPUTS).enumerate() {
        // All of an input's ducker or nothing: one impossible value means that the others can't be trusted either.
        let own: Option<Vec<_>> = DUCKER.iter().map(|(name, at, _, kind)| Some((format!("/ch/{:02}/duck/{name}", i + 1), kind.read(&r[*at..])?))).collect();
        all.extend(own.unwrap_or_default());
    }
    for n in 0..UNITS {
        let name = &p[UNIT_AT + UNIT * n..][..20];
        let name = &name[..name.iter().position(|c| *c == 0).unwrap_or(20)];
        let kind = EFFECTS.iter().position(|(k, _)| *k == p[UNIT_AT + UNIT * n - 1]);
        // After the list: something that isn't one of the maker's, like a preset of the user's. First one for each kind of effect, then one for a kind we don't know.
        let preset = PRESETS.iter().position(|p| p.as_bytes() == name).unwrap_or(PRESETS.len() + kind.unwrap_or(EFFECTS.len()));
        all.push((format!("/fx/{}/type", n + 1), Val::Int(preset as i32)));
        for c in kind.map_or(&[][..], |k| EFFECTS[k].1) {
            let at = UNIT_AT + UNIT * n + 20 + 2 * usize::from(c.0);
            all.push((format!("/fx/{}/par/{}/{:02}", n + 1, EFFECTS[kind.unwrap()].0, c.0), control_read(*c, u16::from_le_bytes([p[at], p[at + 1]]))));
        }
    }
    Some(all)
}
/// Both of a pair have the pair's number, from 1. 0 is not linked.
fn links(p: &[u8]) -> Option<Vec<(String, Val)>> {
    let marks: Vec<u8> = p.chunks(RECORD).skip(1).take(INPUTS).map(|r| r[0]).collect();
    // If this isn't the place, it soon shows: then there is something else than 0 and 1, or a pair that doesn't agree.
    if p.len() != STATE || marks.chunks(2).any(|pair| pair[0] > 1 || pair[0] != pair[1]) {
        return None;
    }
    Some(marks.iter().enumerate().map(|(i, on)| (format!("/ch/{:02}/config/linked", i + 1), Val::Int(i32::from(*on) * (i as i32 / 2 + 1)))).collect())
}
fn names(list: &[u8]) -> Option<Said> {
    if list.len() != SCENES * SCENE || list.chunks(SCENE).zip(0u16..).any(|(r, i)| r[..2] != i.to_le_bytes()) {
        return None;
    }
    // One without a name still has to show.
    let name = |r: &[u8]| match &r[8..].iter().take_while(|c| **c != 0).filter(|c| (b' '..=b'~').contains(c)).map(|c| char::from(*c)).collect::<String>() {
        _ if r[2] == 0 => String::new(),
        name if name.trim().is_empty() => "No name".into(),
        name => name.clone(),
    };
    Some(Said::Values(list.chunks(SCENE).zip(1..).map(|(r, i)| (format!("/-snap/{i:02}/name"), Val::Text(name(r)))).collect()))
}

#[cfg(test)]
mod tests {
    use super::{super::Side as _, *};

    fn long(kind: u8, p: &[u8]) -> Vec<u8> {
        [&[0x7f, kind][..], &(p.len() as u16).to_le_bytes(), p].concat()
    }
    fn state(linked: &[usize]) -> Vec<u8> {
        let mut p = vec![0; STATE];
        linked.iter().for_each(|i| p[RECORD * i] = 1);
        p
    }
    fn scenes(stored: &[(usize, &str)]) -> Vec<u8> {
        let mut p = vec![1, 0];
        for i in 0..SCENES {
            let (at, name) = (p.len(), stored.iter().find(|(n, _)| *n == i + 1).map(|(_, name)| name));
            p.resize(at + SCENE, 0);
            (p[at], p[at + 2]) = (i as u8, name.is_some().into());
            p[at + 8..][..name.map_or(0, |n| n.len())].copy_from_slice(name.unwrap_or(&"").as_bytes());
        }
        p
    }

    #[test]
    fn the_recorder_is_only_touched_when_it_is_safe() {
        let packet = |c: Counters| {
            let mut p = vec![0x7f, 0x27, 65, 0];
            p.resize(69, 0);
            for (at, v) in [(0, c.multi_length), (4, c.multi_place), (20, c.rec[1]), (32, u32::from(c.multi_number)), (38, c.stereo_place), (57, c.rec[0]), (61, c.stereo_rate)] {
                p[4 + at..][..if at == 32 { 2 } else { 4 }].copy_from_slice(&v.to_le_bytes()[..if at == 32 { 2 } else { 4 }]);
            }
            p
        };
        let of = |d: &Drive, a: &str| d.values().into_iter().find(|(x, _)| x == a).map(|(_, v)| v);
        let (st, mt) = ("/-stat/qudrive/st/state", "/-stat/qudrive/mt/state");
        assert_eq!([write("/-stat/qudrive/on", &Val::Int(1)), write(st, &Val::Int(3)), write(mt, &Val::Int(0))], [[[MARK, 2, 1]], [[MARK, 0, 3]], [[MARK, 1, 0]]]);
        for (a, v) in [("/-stat/qudrive/on", Val::Int(0)), (st, Val::Int(4)), (st, Val::Int(1)), (st, Val::Float(1.)), ("/-stat/qudrive/st/time", Val::Int(3)), ("/-stat/qudrive/note", Val::Int(3)), ("/-stat/qudrive/xx/state", Val::Int(3))] {
            assert!(write(a, &v).is_empty(), "{a}");
        }
        let mut d = Drive::default();
        assert!(d.values().iter().all(|(a, _)| has(a)) && d.values().len() == 6);
        // Nothing is known of the recorder yet, so nothing starts. Saying who we are goes out once.
        assert_eq!([d.order(0, 3), d.order(2, 1), d.order(2, 1)], [None, Some(vec![0x7f, 4, 2, 0, 0, 1]), None]);
        d.count(&packet(Counters { stereo_place: 5, ..Counters::default() }));
        assert_eq!((of(&d, "/-stat/qudrive/on"), d.order(0, 3), d.order(1, 3)), (Some(Val::Int(1)), None, None)); // the player is somewhere in a file
        d.count(&[&[0x7f, 0x26][..], &packet(Counters::default())[2..]].concat());
        d.count(&packet(Counters::default())[..68]);
        assert_eq!(d.order(0, 0), None); // nothing to stop
        d.count(&packet(Counters::default()));
        assert_eq!((d.order(0, 3), of(&d, st), d.order(1, 3), d.step()), (Some(vec![0xf7, 0x46, 0x46, 0x1b, 0, 4, 0, 0, 0]), Some(Val::Int(4)), None, vec![])); // armed, and not long enough ago to start
        // Given up before it started: stopped, so that it isn't left armed.
        assert_eq!((d.order(0, 0), of(&d, st)), (Some(vec![0xf7, 0x46, 0x46, 0x1b, 0, 2, 0, 0, 0]), Some(Val::Int(5))));
        // The multitrack: armed, then a new track shows, and one step later it starts.
        d.doing = None;
        assert_eq!(d.order(1, 3), Some(vec![0xf7, 0x46, 0x46, 0x13, 0, 4, 0, 0, 0]));
        assert!(d.step().is_empty());
        d.count(&packet(Counters { multi_number: 1, ..Counters::default() }));
        assert_eq!([d.step(), d.step()], [vec![], vec![0xf7, 0x46, 0x46, 0x13, 0, 3, 0, 0, 0]]);
        // If it plays instead, it is stopped at once.
        d.count(&packet(Counters { multi_number: 1, multi_place: 9600, ..Counters::default() }));
        // The page shows that it plays until the counters say that it stopped.
        assert_eq!((d.step(), of(&d, mt), of(&d, "/-stat/qudrive/note")), (vec![0xf7, 0x46, 0x46, 0x13, 0, 2, 0, 0, 0], Some(Val::Int(2)), Some(Val::Text(NO_START.into()))));
        // A counter that goes up is a recording, whoever started it, and can be stopped.
        d.count(&packet(Counters { rec: [0, 96_000], ..Counters::default() }));
        assert_eq!((of(&d, mt), of(&d, "/-stat/qudrive/mt/time"), of(&d, st), d.order(0, 3)), (Some(Val::Int(3)), Some(Val::Int(2)), Some(Val::Int(0)), None));
        assert_eq!(d.order(1, 0), Some(vec![0xf7, 0x46, 0x46, 0x13, 0, 2, 0, 0, 0]));
    }
    #[test]
    fn the_multitrack_plays_and_pauses_only_when_the_counters_say_which() {
        let packet = |length: u32, place: u32, rec: u32| {
            let mut p = vec![0x7f, 0x27, 65, 0];
            p.resize(69, 0);
            for (at, v) in [(0, length), (4, place), (20, rec)] {
                p[4 + at..][..4].copy_from_slice(&v.to_le_bytes());
            }
            p
        };
        let of = |d: &Drive| d.values().into_iter().find(|(x, _)| x == "/-stat/qudrive/mt/state").map(|(_, v)| v);
        let (st, mt, play) = ("/-stat/qudrive/st/state", "/-stat/qudrive/mt/state", vec![0xf7, 0x46, 0x46, 0x13, 0, 3, 0, 0, 0]);
        assert_eq!([write(mt, &Val::Int(2)), write(mt, &Val::Int(1))], [[[MARK, 1, 2]], [[MARK, 1, 1]]]);
        assert!(write(st, &Val::Int(2)).is_empty() && write(mt, &Val::Int(4)).is_empty());
        assert!(unproven_value(mt, &Val::Int(2)) && unproven_value(mt, &Val::Int(1)) && !unproven_value(mt, &Val::Int(3)) && !unproven_value(mt, &Val::Int(0)) && !unproven_value(st, &Val::Int(2)) && !unproven_value("/-stat/qudrive/on", &Val::Int(1)));
        let mut d = Drive::default();
        // Nothing known, or nothing on the stick: nothing is sent. Pause is not sent to a player that stands still.
        assert_eq!(d.order(1, 2), None);
        d.count(&packet(0, 0, 0));
        assert_eq!(d.order(1, 2), None);
        // Not while the stereo recorder is armed: its sample rate shows.
        let mut armed = packet(96_000, 0, 0);
        armed[4 + 61] = 1;
        d.count(&armed);
        assert_eq!(d.order(1, 2), None);
        d.count(&packet(96_000, 0, 0));
        assert_eq!([d.order(1, 1), d.order(0, 2), d.order(1, 0)], [None, None, None]);
        assert_eq!((d.order(1, 2), of(&d)), (Some(play.clone()), Some(Val::Int(0))));
        // Not a second time at once: that would pause it.
        assert_eq!(d.order(1, 2), None);
        d.count(&packet(96_000, 9600, 0));
        assert_eq!((of(&d), d.order(1, 2), d.order(1, 3)), (Some(Val::Int(2)), None, None));
        // Once the counters show that it plays it can be paused, with the same message. Not twice: it still counts as playing, and the second one would play on.
        assert_eq!([d.order(1, 1), d.order(1, 1), d.order(1, 2)], [Some(play.clone()), None, None]);
        // A player that stands somewhere is paused, and can play on or be stopped.
        (d.toggled, d.played) = (None, None);
        assert_eq!((of(&d), d.order(1, 1), d.order(1, 3), d.order(1, 2)), (Some(Val::Int(1)), None, None, Some(play)));
        assert_eq!((d.order(1, 0), of(&d)), (Some(vec![0xf7, 0x46, 0x46, 0x13, 0, 2, 0, 0, 0]), Some(Val::Int(5))));
        // Back at the start it is stopped, and while a recording runs nothing plays.
        d.doing = None;
        d.count(&packet(96_000, 0, 0));
        assert_eq!((of(&d), d.order(1, 0)), (Some(Val::Int(0)), None));
        d.count(&packet(96_000, 0, 4800));
        d.toggled = None;
        assert_eq!((of(&d), d.order(1, 2)), (Some(Val::Int(3)), None));
    }
    #[test]
    fn a_scene_is_stored_cleared_and_named() {
        let of = |scene, act| edit(&Edit { scene, old: String::new(), act });
        assert_eq!(of(1, Act::Save("x".into())), Some(vec![0xf7, 0x0f, 0x0f, 0x06, 0, 0, 0, 0, 0]));
        assert_eq!(of(100, Act::Delete), Some(vec![0xf7, 0x0f, 0x0f, 0x08, 0, 0, 0, 99, 0]));
        assert_eq!([of(0, Act::Delete), of(101, Act::Delete), of(3, Act::Rename("Fifteen letters".into()))], [None, None, None]);
        let name = of(3, Act::Rename("Fourteen chars".into())).unwrap();
        assert_eq!((name.len(), &name[..12], &name[12..26], &name[26..]), (44, &[0x7f, 0x17, 40, 0, 2, 0, 0, 0, 0, 0, 0, 0][..], &b"Fourteen chars"[..], &[0u8; 18][..]));
        // The bytes that nobody knows come from the list, and without a list the name isn't sent. Everything else goes out as it is.
        let mut s = Side::default();
        assert_eq!((s.out(name.clone()), s.out(vec![0xf7, 1, 2])), (None, Some(vec![0xf7, 1, 2])));
        let mut list = scenes(&[(3, "Old")]);
        list[2 + 2 * SCENE + 3..][..5].copy_from_slice(&[9, 8, 7, 6, 5]);
        s.decode(&long(0x16, &list)).unwrap();
        assert_eq!(s.out(name).unwrap()[4..12], [2, 0, 1, 9, 8, 7, 6, 5]);
        // A list that isn't one is forgotten, not kept from before.
        s.decode(&long(0x16, &[1, 0, 1])).unwrap();
        assert_eq!(s.out(of(3, Act::Rename("x".into())).unwrap()), None);
    }
    #[test]
    fn opens_and_reads_in_any_pieces() {
        let side = || Side { port: 0x1234, ..Side::default() };
        assert_eq!(side().open(), [0x7f, 0, 2, 0, 0x34, 0x12]);
        let bytes = [long(0, &[0x7c, 0xc8]), vec![0xf7, 1, 2, 3, 4, 5, 6, 0x7f, 0xf7], long(6, &state(&[3, 4])), long(0x16, &scenes(&[(2, "Encore"), (100, "")]))].concat();
        for cut in [0, 1, 3, 5, 6, 7, 14, 15, 17, 18, 1000, bytes.len() - 1] {
            let mut s = side();
            let said: Vec<_> = [s.decode(&bytes[..cut]).unwrap(), s.decode(&bytes[cut..]).unwrap()].into_iter().flatten().collect();
            let [Said::Reply(ask), Said::State(Some(links)), Said::Values(names)] = &said[..] else { panic!("{cut}: {}", said.len()) };
            assert_eq!((&ask[..], s.alive()), (&ASK[..], (vec![], Some((0xc87c, vec![0x7f, 0x25, 0, 0])))));
            assert_eq!(links.iter().filter(|(a, v)| a.ends_with("/linked") && *v != Val::Int(0)).cloned().collect::<Vec<_>>(), [("/ch/03/config/linked".into(), Val::Int(2)), ("/ch/04/config/linked".into(), Val::Int(2))]);
            assert_eq!(names.iter().filter(|(_, v)| *v != Val::Text(String::new())).cloned().collect::<Vec<_>>(), [("/-snap/02/name".into(), Val::Text("Encore".into())), ("/-snap/100/name".into(), Val::Text("No name".into()))]);
            assert!(links.iter().filter(|(a, _)| a.ends_with("/linked")).count() == 32 && names.len() == 100 && links.iter().chain(names).all(|(a, _)| has(a)));
        }
    }
    #[test]
    fn the_ducker_and_the_effect_presets() {
        let mut p = state(&[]);
        // Input 3 as the desk starts it: 275 ms, 800 ms, 200 ms, −36 dB, 20 dB, in, listening to Mix 1, its place taken from the insert.
        p[RECORD * 3 + 24..][..15].copy_from_slice(&[0x98, 0x7e, 0x63, 0x89, 0x60, 0x7b, 0x00, 0x5c, 0x00, 0x94, 1, 47, 0, 0, 1]);
        p[UNIT_AT + UNIT * 3..][..12].copy_from_slice(b"Delay Vocal\0");
        p[UNIT_AT + UNIT * 3 - 1] = 10;
        // A left time, link on, a feedback of 20, and a scatter that the desk has at 3 where we know 0 and 1.
        for (slot, word) in [(5, 0x8499u16), (6, 0x8010), (8, 0x8140), (4, 0x8030)] {
            p[UNIT_AT + UNIT * 3 + 20 + 2 * slot..][..2].copy_from_slice(&word.to_le_bytes());
        }
        p[UNIT_AT + UNIT..][..4].copy_from_slice(b"Mine");
        let said = Side::default().decode(&long(6, &p)).unwrap();
        let [Said::State(Some(all))] = &said[..] else { panic!() };
        let of = |a: &str| all.iter().find(|(x, _)| x == a).map(|(_, v)| v.clone());
        let near = |a: &str, want: f32| matches!(of(a), Some(Val::Float(n)) if (n - want).abs() < 0.001);
        assert_eq!([of("/ch/03/duck/on"), of("/ch/03/duck/slot"), of("/ch/03/duck/gang"), of("/ch/03/duck/src")], [1, 1, 0, 47].map(|n| Some(Val::Int(n))));
        assert!(near("/ch/03/duck/thr", 0.4) && near("/ch/03/duck/depth", 1. / 3.) && near("/ch/03/duck/attack", (275f32 / 20.).ln() / 30f32.ln()) && near("/ch/03/duck/hold", (200f32 / 40.).ln() / 250f32.ln()) && near("/ch/03/duck/release", (800f32 / 250.).ln() / 20f32.ln()));
        // An input whose numbers the desk can't mean has no ducker here, and a preset that isn't the maker's is the one after the last.
        assert_eq!([of("/ch/04/duck/on"), of("/fx/4/type"), of("/fx/2/type"), of("/fx/1/type"), of("/fx/5/type")], [None, Some(Val::Int(20)), Some(Val::Int(94)), Some(Val::Int(94)), None]);
        assert_eq!([of("/fx/4/par/10/06"), of("/fx/4/par/10/04"), of("/fx/4/par/10/08"), of("/fx/4/par/9/06"), of("/fx/1/par/10/06")], [Some(Val::Int(1)), Some(Val::Int(1)), Some(Val::Float(1.)), None, None]);
        assert!(near("/fx/4/par/10/05", (0x8499 - 0x5616) as f32 / (0x8EBF - 0x5616) as f32) && all.iter().all(|(a, _)| has(a)));
        // A switch for each pair, next to the pair's number on each input. The state above links nothing.
        assert_eq!([of("/config/chlink/1-2"), of("/config/chlink/31-32"), of("/config/chlink/33-34")], [Some(Val::Int(0)), Some(Val::Int(0)), None]);
        assert_eq!(write("/config/chlink/3-4", &Val::Int(1)), [[0x7f, 0x09, 10, 0, 2, 3, 1, 0, 0, 0, 0xff, 0xff, 0xff, 0xff]]);
        assert_eq!(write("/config/chlink/31-32", &Val::Int(0)), [[0x7f, 0x09, 10, 0, 30, 31, 0, 0, 0, 0, 0xff, 0xff, 0xff, 0xff]]);
        for a in ["/config/chlink/2-3", "/config/chlink/3-5", "/config/chlink/03-04", "/config/chlink/33-34", "/config/chlink/3-4/x", "/config/chlink/3", "/config/buslink/1-2"] {
            assert!(!has(a) && write(a, &Val::Int(1)).is_empty(), "{a}");
        }
        assert!(write("/config/chlink/3-4", &Val::Int(2)).is_empty() && write("/config/chlink/3-4", &Val::Float(1.)).is_empty());

        // What is sent gives the same bytes back.
        for (a, v, bytes) in [("/ch/03/duck/thr", Val::Float(0.4), [0x44, 0x44, 0x09, 0, 2, 0, 0x00, 0x5c]), ("/ch/03/duck/attack", Val::Float((275f32 / 20.).ln() / 30f32.ln()), [0x44, 0x44, 0x0b, 0, 2, 0, 0x98, 0x7e]),
            ("/ch/32/duck/src", Val::Int(84), [0x44, 0x44, 0x0e, 0, 31, 0, 84, 0]), ("/ch/01/duck/slot", Val::Int(1), [0x47, 0x47, 0x06, 0, 0, 0, 1, 0]), ("/ch/01/duck/gang", Val::Int(1), [0x44, 0x44, 0x08, 0, 0, 0, 1, 0]),
            ("/ch/01/duck/depth", Val::Float(1.), [0x44, 0x44, 0x0a, 0, 0, 0, 0x00, 0xbc]), ("/fx/4/type", Val::Int(20), [0x11, 0x11, 0x09, 0, 3, 0, 20, 0]), ("/fx/1/type", Val::Int(82), [0x11, 0x11, 0x09, 0, 0, 0, 82, 0]),
            ("/fx/4/par/10/05", Val::Float(1.), [0x1a, 0x1a, 0x06, 0, 3, 5, 0xbf, 0x8e]), ("/fx/1/par/10/06", Val::Int(1), [0x1a, 0x1a, 0x06, 0, 0, 6, 0x10, 0x80]),
            ("/fx/2/par/16/13", Val::Int(5), [0x1a, 0x1a, 0x06, 0, 1, 13, 0x60, 0x80]), ("/fx/2/par/7/12", Val::Float(0.5), [0x1a, 0x1a, 0x06, 0, 1, 12, 0x80, 0x00])] {
            assert_eq!(write(a, &v), [[&[0xf7][..], &bytes].concat()], "{a}");
        }
        for (a, v) in [("/fx/1/type", Val::Int(83)), ("/fx/1/type", Val::Int(-1)), ("/fx/5/type", Val::Int(1)), ("/fx/01/type", Val::Int(1)), ("/fx/1/type", Val::Float(0.5)), ("/ch/01/duck/src", Val::Int(75)), ("/ch/01/duck/src", Val::Int(85)),
            ("/ch/01/duck/on", Val::Int(2)), ("/ch/01/duck/thr", Val::Float(1.01)), ("/ch/01/duck/thr", Val::Float(f32::NAN)), ("/ch/01/duck/thr", Val::Int(1)), ("/ch/33/duck/on", Val::Int(1)), ("/st/01/duck/on", Val::Int(1)),
            ("/ch/01/duck/other", Val::Int(1)), ("/fx/1/par/10/06", Val::Int(2)), ("/fx/1/par/10/06", Val::Float(0.5)), ("/fx/1/par/10/05", Val::Int(1)), ("/fx/1/par/10/05", Val::Float(1.5)), ("/fx/1/par/10/10", Val::Int(0)),
            ("/fx/1/par/6/00", Val::Int(0)), ("/fx/1/par/010/05", Val::Float(0.5)), ("/fx/1/par/10/5", Val::Float(0.5)), ("/fx/5/par/10/05", Val::Float(0.5)), ("/fx/1/par/10/05/x", Val::Float(0.5)), ("/ch/01/config/linked", Val::Int(1)), ("/-snap/01/name", Val::Text("x".into()))] {
            assert!(write(a, &v).is_empty(), "{a} {v:?}");
        }
    }
    #[test]
    fn another_layout_is_not_believed() {
        let mut odd = state(&[]);
        odd[RECORD] = 7;
        for p in [state(&[3]), odd, vec![0; STATE - 1], vec![0; STATE + 1], vec![]] {
            assert_eq!(Side::default().decode(&long(6, &p)), Some(vec![Said::State(None)]));
        }
        let mut list = scenes(&[]);
        list[2 + SCENE] = 9;
        for p in [list, scenes(&[])[1..].to_vec(), vec![1, 0], vec![]] {
            assert_eq!(Side::default().decode(&long(0x16, &p)), Some(vec![]));
        }
        // A stray byte is skipped, and what came before and after it counts.
        assert_eq!(Side::default().decode(&[&[5][..], &long(6, &state(&[])), &[0], &long(6, &[])].concat()).map(|s| s.len()), Some(2));
        for a in ["/ch/00/config/linked", "/ch/33/config/linked", "/ch/1/config/linked", "/ch/001/config/linked", "/-snap/0005/name", "/-snap/101/name", "/-snap/+1/name", "/bus/01/config/linked"] {
            assert!(!has(a), "{a}");
        }
    }
}
