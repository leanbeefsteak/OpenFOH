//! The second connection of an Allen & Heath SQ, on TCP port 51326: names, sources, preamps, both EQs, gate, compressor, low cut, delay, inserts, groups, solo, whether a send is before the fader, colours, effects, scene names and the desk's audio setup. The mix itself goes over MIDI, in sq.rs.
//! Allen & Heath publishes nothing about it. The facts come from two projects that measured real SQ-5 desks (both MIT): JosuaDoering/remora and
//! hrueger/allen-heath-sq-tools, and from watching what another remote app sends to a pretend desk, and from the notes of yurividal/Allen-Heath-SQ5-Controls, who recorded a real SQ-5 (GPL, so only facts). What is certain, what is a guess and what is left out is in docs/desks/sq.md. The pretend desk is test/fake-sqside.mjs.

use super::{SidePlan, Val, db_to_level, level_to_db};
use serde_json::Value;
use std::{collections::HashMap, sync::LazyLock, time::Duration};

pub const PORT: u16 = 51326;
/// Sent every second. The desk hangs up after about 6 seconds of silence.
const ALIVE: [u8; 6] = [0x7f, 0x05, 0, 0, 0, 0];
/// Asks for the whole state, about 97 kB. It changes nothing.
pub const ASK: [u8; 6] = [0x7f, 0x03, 0, 0, 0, 0];
/// Asks for the list of scenes.
pub const SCENES: [u8; 8] = [0xf7, 2, 2, 0x20, 0xff, 0xff, 0xff, 0xff];
/// The names it takes: hrueger found no more than 6 characters.
pub const NAME: usize = 6;

pub static PLAN: SidePlan = SidePlan {
    new: |port| Box::new(Side { port, ..Side::default() }),
    ask: &ASK,
    look: Duration::from_secs(5),
    again: Duration::from_secs(10),
    stated: |a| !matches!(ALL.get(a), Some(What::Solo(_) | What::Scene | What::Library)),
    scenes: &SCENES,
    effect,
    direct: None,
    named_first: false,
    full: "The desk already has as many MixPad connections as it takes, so names, preamps, EQ, dynamics and everything else but the mix stay empty here. Close a MixPad, and they appear by themselves. The mix works.",
    strange: "This desk keeps its settings in an order that OpenFOH doesn’t know, probably because of its firmware. Names, preamps, EQ, dynamics and everything else but the mix stay empty. The mix works.",
    silent: "The desk’s second connection (port 51326) doesn’t answer, so names, preamps, EQ, dynamics and everything else but the mix stay empty. OpenFOH keeps trying. The mix works.",
};

/// In the state: a mark at the start of the part with one record per strip, and one right after it. If they aren't there, it is another layout.
const MARKS: [(usize, [u8; 4]); 2] = [(880, [2, 0xa5, 0xa5, 0xa5]), (41_876, [3, 0xa5, 0xa5, 0xa5])];
const RECORDS: usize = 884;
const RECORD: usize = 336;
/// Longer than anything it sends. Such a length means that we lost our place.
const TOO_LONG: usize = 1 << 20;

/// What the desk said.
#[derive(Debug, PartialEq)]
pub enum Said {
    /// It goes on with the opening, so this is to be sent back.
    Reply(Vec<u8>),
    /// It doesn't take another connection.
    Full,
    /// The whole state, or None if it is laid out in a way we don't know.
    State(Option<Vec<(String, Val)>>),
    Value(String, Val),
    /// It changed to something that we can't read.
    Odd(String),
    /// A strip joined or left one of 8 groups: this bit of the setting is now on or off.
    Bit(String, u8, bool),
    /// Several settings at once.
    Values(Vec<(String, Val)>),
    /// A control of an effect moved: the slot, the control's number and its value. What that is depends on the effect: see `effect`.
    Effect(u8, u8, u16),
    /// Levels, as Event::Meters has them.
    Meters(Vec<u8>),
    /// The desk's own scene list now stands on this one, counted from 1.
    Cursor(usize),
}

/// A change to one stored scene: its number from 1, and the name that the user saw there. Empty: there was none.
#[derive(Clone, Debug, PartialEq)]
pub struct Edit {
    pub scene: usize,
    pub old: String,
    pub act: Act,
}
#[derive(Clone, Debug, PartialEq)]
pub enum Act {
    Save(String),
    Rename(String),
    Delete,
}
/// The desk has 300. Above `SEEN` a change is a guess, see `Edit::unproven`.
const EDITABLE: u64 = 300;
const SEEN: usize = 256;
/// What the page is told when it asks for such a change without the switch.
pub const SCENE_UNPROVEN: &str = "Changing scenes 257 to 300 is unproven, so nothing was done. Turn on “Show unproven controls” on the Connect page first.";
const SCENE_NAME: usize = 16;
impl Edit {
    /// {"scene": ["save", 5, "old name", "new name"]}, the same with "rename", or ["delete", 5, "old name"].
    pub fn from(v: &Value) -> Option<Edit> {
        let a = v["scene"].as_array()?;
        let scene = a.get(1)?.as_u64().filter(|n| (1..=EDITABLE).contains(n))? as usize;
        let old = a.get(2)?.as_str()?.trim().to_string();
        let name = || a.get(3)?.as_str().map(str::trim).filter(|s| (1..=SCENE_NAME).contains(&s.len()) && s.bytes().all(|c| (b' '..=b'~').contains(&c))).map(String::from);
        let act = match a[0].as_str()? {
            "save" => Act::Save(name()?),
            "rename" if !old.is_empty() => Act::Rename(name()?),
            "delete" if !old.is_empty() => Act::Delete,
            _ => return None,
        };
        Some(Edit { scene, old, act })
    }
    /// Scenes 257 to 300: SQ MixPad 1.6.1 moved the list to scene 273 with `10 01` and stored it with `10 21`, so the rest of the number is added to the byte with 20.
    /// That naming has it in the byte with 40 and deleting in the one with 20 is only in the notes about a real SQ-5's own messages, and a save here also names the scene. So all of it is a guess.
    pub fn unproven(&self) -> bool {
        self.scene > SEEN
    }
    /// Moves the cursor of the desk's scene list, and loads nothing. The desk answers with `Said::Cursor`.
    pub fn select(&self) -> Vec<u8> {
        let [low, high] = self.id();
        vec![0xf7, 0, 2, 0x1b, low, high, 0xff, 0xff]
    }
    /// Only once the cursor is there: the desk may go by that and not by the number in here.
    pub fn message(&self) -> Vec<u8> {
        let [low, high] = self.id();
        match &self.act {
            Act::Save(_) => vec![0xf7, 0, 2, 0x0c, low, 0x20 | high, 0, 0],
            Act::Delete => vec![0xf7, 0, 2, 0x17, low, 0x20 | high, 0, 0],
            Act::Rename(name) => {
                let mut p = [&[0, 2, 0x18, low, 0x40 | high, 0, 0][..], name.as_bytes()].concat();
                p.resize(7 + SCENE_NAME + 1, 0);
                frame(8, &p)
            }
        }
    }
    /// The scene from 0, low byte first. EDITABLE keeps the high one to 0 or 1.
    fn id(&self) -> [u8; 2] {
        ((self.scene - 1) as u16).to_le_bytes()
    }
}

#[derive(Clone, Copy, Debug)]
enum Kind {
    /// One byte or number: 0 or 1.
    Switch,
    /// A switch that the desk counts the other way round: 1 is off.
    Not,
    /// A switch that is one bit of its byte in the state.
    Bit(u8),
    /// One byte or number: 0 is peak and 1 is RMS. 2 to 9 are the compressor's other types, which can only be looked at, and anything else comes out as 10.
    Detector,
    /// One byte or number: the place in this list.
    Code(&'static [u16]),
    /// 0x8000 is 0 dB, 256 steps per dB.
    Db(f32, f32),
    /// 15308 steps per tenfold, 20 Hz is 10710.
    Hz(f32, f32),
    /// A fader: 0 is off, 0x8000 is 0 dB and 10 dB more is the most.
    Fader,
    /// Evenly from one number to another. What they mean is up to the page.
    Raw(u16, u16),
    /// A list, or a switch with 2: 0x8000 is the first and then every 16. A desk can also hold one in between.
    Steps(u16),
    /// The talkback's own switch: the message has 0x100 for on and the state has 1.
    High,
    /// 0 is off and 0x8000 is 0 dB, the most. We go down to -60 dB, 256 steps per dB.
    Blend,
    /// 2587 steps per e-fold, 1 ms is 17876. It fits five times read off a screen, and gives a real SQ-5's usual values as 0.15, 150 and 200 ms.
    Ms(f32, f32),
    /// In samples: 96 per ms.
    Delay(f32),
    /// One byte or number, from 0 to 25: 26 values of Q.
    Width,
    /// One byte or number, from 0 to 100.
    Percent,
}

/// Address, the sender that MixPad gives itself for this setting (0xff: what another remote app uses for all of them), the part of the desk, the setting's number there, and where it is in a strip's record.
type Setting = (&'static str, u8, u8, u8, usize, Kind);
const INSERT: &[Setting] = &[("insert/on", 0x38, 0x10, 0x0c, 49, Kind::Not)];
const INPUT: &[Setting] = &[
    ("preamp/trim", 0x38, 0x0c, 0x0f, 324, Kind::Db(-24., 24.)),
    ("preamp/invert", 0x38, 0x0c, 0x10, 332, Kind::Bit(0)),
    // Unproven to change, as the settings for all direct outs.
    ("dirout/level", 0x38, 0x07, 0x19, 326, Kind::Fader),
    // The tube stage. Unproven: the messages are what another remote app sends, and the places where it showed a real SQ-5's state. Its fine dial is left out.
    ("preamp/tube/on", 0xff, 0x0d, 0x0c, 81, Kind::Switch),
    ("preamp/tube/level", 0xff, 0x0d, 0x14, 60, Kind::Db(-24., 12.)),
    ("preamp/tube/mode", 0xff, 0x0d, 0x15, 67, Kind::Code(&[0, 1, 2, 3, 4, 5])),
    ("preamp/hpon", 0x08, 0x0e, 0x0c, 87, Kind::Switch),
    ("preamp/hpf", 0x08, 0x0e, 0x0d, 84, Kind::Hz(20., 2000.)),
    ("preamp/hpslope", 0x38, 0x0e, 0x0e, 86, Kind::Code(&[1, 2, 3])),
    ("gate/on", 0x08, 0x0f, 0x0c, 121, Kind::Switch),
    ("gate/thr", 0x08, 0x0f, 0x0e, 98, Kind::Db(-72., 18.)),
    ("gate/range", 0x38, 0x0f, 0x0f, 100, Kind::Db(0., 60.)),
    ("gate/attack", 0x38, 0x0f, 0x10, 92, Kind::Ms(0.05, 300.)),
    ("gate/release", 0x38, 0x0f, 0x11, 94, Kind::Ms(10., 1000.)),
    ("gate/hold", 0x38, 0x0f, 0x12, 96, Kind::Ms(10., 5000.)),
    ("gate/filter/f", 0xff, 0x0f, 0x14, 116, FREQ),
    ("gate/filter/on", 0xff, 0x0f, 0x16, 119, Kind::Switch),
];
const DELAY: &[Setting] = &[
    ("delay/on", 0x38, 0x14, 0x0c, 306, Kind::Switch),
    ("delay/time", 0x38, 0x14, 0x0d, 304, Kind::Delay(341.)),
];
const COMP: &[Setting] = &[
    ("dyn/on", 0x08, 0x13, 0x0c, 302, Kind::Switch),
    ("dyn/det", 0x38, 0x13, 0x0d, 301, Kind::Detector),
    ("dyn/thr", 0x38, 0x13, 0x0e, 248, Kind::Db(-46., 18.)),
    ("dyn/ratio", 0x38, 0x13, 0x0f, 267, Kind::Code(&RATIOS)),
    ("dyn/mgain", 0x38, 0x13, 0x10, 250, Kind::Db(0., 18.)),
    ("dyn/attack", 0xff, 0x13, 0x11, 244, Kind::Ms(0.03, 300.)),
    ("dyn/release", 0xff, 0x13, 0x12, 246, Kind::Ms(50., 2000.)),
    ("dyn/knee", 0xff, 0x13, 0x13, 272, Kind::Switch),
    ("dyn/filter/f", 0xff, 0x13, 0x2b, 292, FREQ),
    ("dyn/filter/type", 0x38, 0x13, 0x2c, 294, Kind::Code(&[11, 8, 10])),
    ("dyn/filter/on", 0xff, 0x13, 0x2d, 295, Kind::Switch),
    ("dyn/parallel", 0xff, 0x13, 0x2e, 300, Kind::Switch),
    ("dyn/dry", 0xff, 0x13, 0x2f, 298, Kind::Blend),
    ("dyn/wet", 0xff, 0x13, 0x30, 296, Kind::Blend),
    // The dials of the compressor's other types, as SQ MixPad 1.6.1 sent them for an input. Unproven: where the state has them is how another remote app shows a real SQ-5's state,
    // and MixPad drew that threshold, attack and release for a ducker as we read them. The peak limiter and OptTronik are left out: nobody knows what their numbers mean.
    ("dyn/out", 0xff, 0x13, 0x23, 250, Kind::Db(-18., 18.)),
    ("dyn/opto/attack", 0xff, 0x13, 0x14, 268, Kind::Code(&[0, 1, 2])),
    ("dyn/opto/recovery", 0xff, 0x13, 0x15, 269, Kind::Code(&[0, 1, 2])), // this one MixPad wasn't seen sending
    ("dyn/opto/burn", 0xff, 0x13, 0x16, 271, Kind::Switch),
    ("dyn/opto/transient", 0xff, 0x13, 0x17, 270, Kind::Switch),
    ("dyn/duck/thr", 0xff, 0x13, 0x1a, 248, Kind::Db(-46., 18.)),
    ("dyn/duck/depth", 0xff, 0x13, 0x1b, 256, Kind::Blend),
    ("dyn/duck/attack", 0xff, 0x13, 0x18, 244, Kind::Ms(0.03, 300.)),
    ("dyn/duck/release", 0xff, 0x13, 0x19, 246, Kind::Ms(20., 2000.)),
    ("dyn/duck/hold", 0xff, 0x13, 0x1c, 258, Kind::Ms(10., 5000.)),
    ("dyn/mighty/thr", 0xff, 0x13, 0x25, 248, Kind::Db(-36., 18.)),
    ("dyn/mighty/detector", 0xff, 0x13, 0x24, 266, Kind::Switch),
    // The peak limiter's input and output: SQ MixPad 1.6.1 draws 0 dB at the dial's 24, and 12 dB less at its 36. Its attack goes from the dial's 1 to its 7, and those two ends are only close.
    ("dyn/limiter/input", 0xff, 0x13, 0x21, 252, Kind::Db(-24., 24.)),
    ("dyn/limiter/output", 0xff, 0x13, 0x22, 254, Kind::Db(-24., 24.)),
    ("dyn/limiter/attack", 0xff, 0x13, 0x1e, 262, Kind::Raw(43_497, 50_066)),
    ("dyn/limiter/ratio", 0xff, 0x13, 0x1d, 260, Kind::Code(&[0, 1, 2, 3, 4])),
    // OptTronik's two dials are the numbers on them, kept in one byte each. The gain has the make-up gain's message, so what the desk says about it is taken as that.
    ("dyn/tronik/gain", 0xff, 0x13, 0x10, 244, Kind::Percent),
    ("dyn/tronik/reduction", 0xff, 0x13, 0x29, 246, Kind::Percent),
];
/// The factory library's entry for each type of compressor, in the order of `Kind::Detector`. SQ MixPad 1.6.1 was seen loading every one of them for the main mix. Once it was thought that the others are where its list has them.
const TYPES: [u8; 10] = [0x20, 0x21, 0x23, 0x24, 0x25, 0x22, 0x26, 0x27, 0x28, 0x29];
/// The automixers: a bit for each of 48 places, 24 for each automixer, and further on the input in that place. SQ MixPad 1.6.1 drew a real desk's state with two of them filled in just so.
const AUTOMIX: (usize, usize, [u8; 4]) = (89_904, 90_020, [0x0e, 0xa5, 0xa5, 0xa5]);
/// The desk's numbers for the ratios: 0 is 1:1 and 40 is no more than the threshold.
const RATIOS: [u16; 41] = {
    let (mut all, mut i) = ([0; 41], 0);
    while i < all.len() {
        all[i] = i as u16;
        i += 1;
    }
    all
};
const GAIN: Kind = Kind::Db(-15., 15.);
const FREQ: Kind = Kind::Hz(20., 20000.);
const EQ: &[Setting] = &[
    ("eq/on", 0x38, 0x11, 0x1a, 173, Kind::Switch),
    ("eq/1/g", 0x38, 0x11, 0x0c, 124, GAIN),
    ("eq/1/f", 0x38, 0x11, 0x0d, 126, FREQ),
    ("eq/1/q", 0x38, 0x11, 0x0e, 128, Kind::Width),
    ("eq/1/type", 0x38, 0x11, 0x0f, 129, Kind::Code(&[0, 6, 11])),
    ("eq/2/g", 0x38, 0x11, 0x10, 130, GAIN),
    ("eq/2/f", 0x38, 0x11, 0x11, 132, FREQ),
    ("eq/2/q", 0x38, 0x11, 0x12, 134, Kind::Width),
    ("eq/3/g", 0x38, 0x11, 0x13, 136, GAIN),
    ("eq/3/f", 0x38, 0x11, 0x14, 138, FREQ),
    ("eq/3/q", 0x38, 0x11, 0x15, 140, Kind::Width),
    ("eq/4/g", 0x38, 0x11, 0x16, 142, GAIN),
    ("eq/4/f", 0x38, 0x11, 0x17, 144, FREQ),
    ("eq/4/q", 0x38, 0x11, 0x18, 146, Kind::Width),
    ("eq/4/type", 0xff, 0x11, 0x19, 147, Kind::Code(&[0, 7, 10])),
];
const OUTPUT: &[&[Setting]] = &[EQ, COMP, DELAY, INSERT, FEEDS, &[("geq/on", 0x38, 0x12, 0x0c, 241, Kind::Switch)]];
/// An aux also has where it takes its sound from: after the preamp (0), the EQ (2), the compressor (4) or the delay (3), as SQ MixPad 1.6.1 sends them and shows a real desk's state. The same numbers as where solo listens.
const AUX: &[&[Setting]] = &[EQ, COMP, DELAY, INSERT, FEEDS, &[("geq/on", 0x38, 0x12, 0x0c, 241, Kind::Switch), ("config/tap", 0xff, 0x07, 0x12, 328, Kind::Code(&[0, 2, 4, 3]))]];
/// Do the talkback and the signal generator go there?
const FEEDS: &[Setting] = &[("talk", 0x43, 0x0b, 0x0f, 331, Kind::High), ("siggen", 0x44, 0x0b, 0x0e, 330, Kind::Switch)];
/// Scenes leave this strip alone.
const SAFE: &[Setting] = &[("safe", 0x65, 0x03, 0x0c, 332, Kind::Bit(2))];
/// What feeds an aux from outside.
const EXTERNAL: &[Setting] = &[("preamp/trim", 0x38, 0x0c, 0x0f, 324, Kind::Db(-24., 24.)), ("preamp/invert", 0x38, 0x0c, 0x10, 332, Kind::Bit(0))];
/// The bands of the graphic EQ, by the names that the page gives them.
const BANDS: [&str; 28] =
    ["31.5", "40", "50", "63", "80", "100", "125", "160", "200", "250", "315", "400", "500", "630", "800", "1k", "1k25", "1k6", "2k", "2k5", "3k15", "4k", "5k", "6k3", "8k", "10k", "12k5", "16k"];
/// A preamp belongs to a socket, not to an input: 4 bytes each in the state. Their messages have the socket where the others have the strip, and then its kind.
const PREAMP: &[Setting] = &[("gain", 0x08, 0x0c, 0x0c, 0, Kind::Db(0., 60.)), ("phantom", 0x38, 0x0c, 0x0d, 2, Kind::Switch), ("pad", 0x38, 0x0c, 0x0e, 3, Kind::Switch)];
const PREAMPS: usize = 80_028;
/// Right after them. If it isn't there, nothing from the sends on is where we think, and then no input has a gain or 48 V.
const PREAMPS_END: (usize, [u8; 4]) = (81_288, [7, 0xa5, 0xa5, 0xa5]);
/// The sends of each strip: 6 bytes each, the first 12 to the auxes, and to the FX sends from 114. The lowest bit of the fifth byte is on for before the fader.
const SENDS: (usize, usize) = (43_520, 300);
/// More marks in the state: what is at or after the first number and before the second is only where we think if the mark is there.
const PARTS: [(usize, usize, usize, [u8; 4]); 3] = [(SENDS.0, PREAMPS_END.0, PREAMPS_END.0, PREAMPS_END.1), (PREAMPS_END.0, 83_096, 83_096, [0x0a, 0xa5, 0xa5, 0xa5]), (83_096, usize::MAX, 87_400, [0x0d, 0xa5, 0xa5, 0xa5])];

/// Settings of the whole desk: like the others, but with their place in the state, and most have the value where the others have the strip.
const DESK: &[Setting] = &[
    // Both automixers share these. SQ MixPad 1.6.1 shows a real desk's state as on, 250 Hz and 5 kHz from these places.
    ("/config/automix/follow", 0xff, 0x16, 0x14, 90_071, Kind::Switch),
    ("/config/automix/hpf", 0xff, 0x16, 0x12, 90_016, FREQ),
    ("/config/automix/lpf", 0xff, 0x16, 0x13, 90_018, FREQ),
    ("/config/pafl/level", 0x42, 0x15, 0x18, 83_080, Kind::Fader),
    ("/config/pafl/trim", 0x42, 0x15, 0x19, 83_082, Kind::Db(-24., 0.)),
    ("/config/pafl/delay", 0x42, 0x14, 0x0e, 83_086, Kind::Delay(682.)),
    ("/config/pafl/additive", 0x42, 0x15, 0x0e, 83_088, Kind::Bit(1)),
    ("/config/pafl/select", 0x42, 0x15, 0x0f, 83_088, Kind::Bit(2)),
    ("/config/pafl/main", 0x42, 0x15, 0x10, 83_088, Kind::Bit(3)),
    ("/config/pafl/mix", 0x42, 0x15, 0x11, 83_088, Kind::Bit(6)),
    ("/config/pafl/outafl", 0x42, 0x15, 0x12, 83_088, Kind::Bit(5)),
    ("/config/pafl/inafl", 0x42, 0x15, 0x13, 83_088, Kind::Bit(4)),
    ("/config/pafl/override", 0x42, 0x15, 0x14, 83_088, Kind::Bit(7)),
    // For all direct outs. Unproven to change: the messages are as SQ MixPad 1.6.1 sent them. The places are from a real SQ-5's state, as another remote app showed it.
    ("/config/dirout/source", 0x3a, 0x07, 0x13, 83_064, Kind::Code(&[0, 1, 2, 3, 4, 5, 6])),
    ("/config/dirout/fader", 0x3a, 0x07, 0x15, 83_065, Kind::Bit(0)),
    ("/config/dirout/mute", 0x3a, 0x07, 0x14, 83_065, Kind::Bit(1)),
    ("/config/dirout/dcafader", 0x3a, 0x07, 0x17, 83_065, Kind::Bit(2)),
    ("/config/dirout/dcamute", 0x3a, 0x07, 0x16, 83_065, Kind::Bit(3)),
    ("/config/dirout/mutegroup", 0x3a, 0x07, 0x18, 83_065, Kind::Bit(4)),
    ("/config/talk/trim", 0x43, 0x15, 0x21, 83_072, Kind::Db(-24., 24.)),
    ("/config/talk/hpf", 0x43, 0x15, 0x20, 83_074, Kind::Hz(20., 2000.)),
    ("/config/talk/hpon", 0x43, 0x15, 0x1f, 83_076, Kind::Switch),
    ("/config/talk/latch", 0x43, 0x0b, 0x11, 83_077, Kind::Bit(0)),
    ("/fx/tempo", 0x40, 0x15, 0x22, 89_868, Kind::Raw(50, 2000)),
];
/// These have it where the strips have it too: the strip, the kind of socket, and the setting.
const ODD: &[(u8, u8, Setting)] = &[
    (0x6a, 0, ("/config/pafl/source", 0x42, 0x07, 0x12, RECORDS + 0x6a * RECORD + 328, Kind::Code(&[0, 2, 4, 3]))),
    // The talkback's own socket. Its 48 V is left out: nobody has seen that message.
    (58, 1, ("/config/talk/gain", 0x43, 0x0c, 0x0c, PREAMPS + 58 * 4, Kind::Db(0., 60.))),
    (58, 1, ("/config/talk/pad", 0x43, 0x0c, 0x0e, PREAMPS + 58 * 4 + 3, Kind::Switch)),
    // The two automixers. The desk counts the other way round: 1 is off. SQ MixPad 1.6.1 sends the same, and shows both on for a real desk's state with 0.
    (0, 0, ("/config/automix/1/on", 0xff, 0x16, 0x0c, 90_069, Kind::Not)),
    (1, 0, ("/config/automix/2/on", 0xff, 0x16, 0x0c, 90_070, Kind::Not)),
    (0, 0, ("/config/siggen/type", 0x44, 0x15, 0x1b, 83_071, Kind::Code(&[0, 1, 2, 3]))),
    (0, 0, ("/config/siggen/f", 0x44, 0x15, 0x1c, 83_066, FREQ)),
    (0, 0, ("/config/siggen/level", 0x44, 0x15, 0x1d, 83_068, Kind::Db(-72., 18.))),
    (0, 0, ("/config/siggen/mute", 0x44, 0x15, 0x1e, 83_070, Kind::Switch)),
];

/// 8 effects: their kind at 1, a name at 2, and from 22 on 2 bytes for each control.
const EFFECTS: (usize, usize) = (87_404, 154);
/// The kinds we know. SMR, TAPD and ADT were seen on a desk, the numbers of the others only in its firmware. First the desk's number, our code, and its controls. The page counts the kinds like this: 0 is an empty slot, then these, then all others.
const KINDS: [(u8, &str, &[(u8, Kind)]); 18] = [
    (0x02, "SMR", &[
        (0, Kind::Raw(0x29aa, 0x7797)), (1, Kind::Raw(0xa162, 0xdd2e)), (2, Kind::Raw(0x8000, 0x8aa0)), (3, Kind::Raw(0x745e, 0xa2e9)), (4, Kind::Raw(0xa162, 0xdd2e)), (5, Kind::Raw(0x8010, 0x80a0)),
        (6, DIAL), (7, Kind::Raw(0x8010, 0x80a0)), (8, Kind::Raw(0x8010, 0x8140)), (9, DIAL), (10, Kind::Raw(0x8140, 0x8aa0)), (11, PART), (12, Kind::Raw(0x8140, 0x8aa0)), (13, PART),
        (14, DIAL), (15, DIAL), (16, Kind::Raw(0x8010, 0x8140)), (17, Kind::Raw(0x8010, 0x8140)), (18, Kind::Raw(0x7f60, 0x8050)), (19, Kind::Raw(0x29cb, 0x8f63)), (20, Kind::Raw(0x7f60, 0x8050)),
        (21, Kind::Raw(0x7d62, 0xd5b5)), (22, PART), (23, PART),
    ]),
    (0x23, "TAPD", &[
        (0, Kind::Raw(5, 2700)), (1, Kind::Raw(5, 2700)), (9, Kind::Steps(2)), (10, Kind::Steps(2)), (11, Kind::Steps(15)), (12, Kind::Steps(15)), (3, Kind::Raw(0x8010, 0x8140)), (4, Kind::Raw(0x8010, 0x8140)),
        (2, Kind::Steps(2)), (5, Kind::Raw(0x29cb, 0xc562)), (6, Kind::Raw(0x7797, 0xdd2e)), (7, Kind::Raw(0x8f63, 0xdd2e)), (8, Kind::Raw(0x8010, 0x80a0)),
    ]),
    (0x09, "ADT", &[(6, Kind::Steps(2)), (5, Kind::Raw(0x8010, 0x8140)), (3, Kind::Raw(0x8010, 0x8140)), (4, Kind::Steps(2)), (7, Kind::Raw(0x8010, 0x8140)), (8, Kind::Raw(0x8000, 0x9400))]),
    (0x03, "SMRH", &[
        (0, Kind::Raw(0x29aa, 0x7797)), (1, Kind::Raw(0xa162, 0xdd2e)), (2, Kind::Raw(0x8000, 0x8aa0)), (3, Kind::Raw(0x745e, 0xa2e9)), (4, Kind::Raw(0xa162, 0xdd2e)), (5, Kind::Raw(0x8010, 0x80a0)),
        (6, DIAL), (7, Kind::Raw(0x8010, 0x80a0)), (9, DIAL), (10, Kind::Raw(0x8140, 0x8aa0)), (11, PART), (12, Kind::Raw(0x8140, 0x8aa0)),
        (13, PART), (14, DIAL), (15, DIAL), (16, Kind::Raw(0x8010, 0x8140)), (17, Kind::Raw(0x8010, 0x8140)), (18, Kind::Raw(0x7f60, 0x8050)),
        (19, Kind::Raw(0x29cb, 0x8f63)), (20, Kind::Raw(0x7f60, 0x8050)), (21, Kind::Raw(0x7d62, 0xd5b5)), (22, PART), (23, PART),
    ]),
    (0x04, "SMRE", &[
        (0, Kind::Raw(0x29aa, 0x7797)), (1, Kind::Raw(0xa162, 0xdd2e)), (2, Kind::Raw(0x8000, 0x8aa0)), (3, Kind::Raw(0x8260, 0x9ad6)), (4, Kind::Raw(0xa162, 0xdd2e)), (5, Kind::Raw(0x8010, 0x80a0)),
        (8, Kind::Raw(0x8000, 0x8280)), (10, Kind::Raw(0x8140, 0x8aa0)), (11, PART), (12, Kind::Raw(0x8140, 0x8aa0)), (13, PART), (14, DIAL),
        (15, DIAL), (16, Kind::Raw(0x8010, 0x8140)), (17, Kind::Raw(0x8010, 0x8140)), (18, Kind::Raw(0x7f60, 0x8050)), (19, Kind::Raw(0x29cb, 0x8f63)), (20, Kind::Raw(0x7f60, 0x8050)),
        (21, Kind::Raw(0x7d62, 0xd5b5)), (22, PART), (23, PART),
    ]),
    (0x05, "SMRR", &[
        (0, Kind::Raw(0x29aa, 0x7797)), (1, Kind::Raw(0xa162, 0xdd2e)), (2, Kind::Raw(0x8000, 0x8aa0)), (3, Kind::Raw(0x745e, 0xa2e9)), (4, Kind::Raw(0xa162, 0xdd2e)), (5, Kind::Raw(0x8010, 0x80a0)),
        (6, DIAL), (7, Kind::Raw(0x8010, 0x80a0)), (9, DIAL), (10, Kind::Raw(0x8140, 0x8aa0)), (11, PART), (12, Kind::Raw(0x8140, 0x8aa0)),
        (13, PART), (14, DIAL), (15, DIAL), (16, Kind::Raw(0x8010, 0x8140)), (17, Kind::Raw(0x8010, 0x8140)), (18, Kind::Raw(0x7f60, 0x8050)),
        (19, Kind::Raw(0x29cb, 0x8f63)), (20, Kind::Raw(0x7f60, 0x8050)), (21, Kind::Raw(0x7d62, 0xd5b5)), (22, PART), (23, PART),
    ]),
    (0x07, "FLGR", &[
        (0, Kind::Steps(5)), (1, Kind::Steps(2)), (2, Kind::Raw(0x8010, 0x8140)), (3, Kind::Raw(0x8010, 0x8140)), (4, Kind::Steps(2)), (5, Kind::Raw(0x8010, 0x8140)),
        (8, Kind::Raw(0x8010, 0x8140)), (9, Kind::Raw(0x8000, 0x9400)), (11, Kind::Raw(0x8010, 0x8140)), (12, Kind::Raw(0x0000, 0x0100)),
    ]),
    (0x08, "CHOR", &[
        (0, Kind::Steps(5)), (1, Kind::Steps(2)), (2, Kind::Raw(0x8010, 0x8140)), (3, Kind::Raw(0x8010, 0x8140)), (4, Kind::Steps(2)), (5, Kind::Steps(2)),
        (8, Kind::Raw(0x8010, 0x8140)), (9, Kind::Raw(0x8000, 0x9400)), (11, Kind::Raw(0x8010, 0x8140)),
    ]),
    (0x0c, "SYMP", &[
        (0, Kind::Steps(5)), (1, Kind::Steps(2)), (2, Kind::Raw(0x8010, 0x8140)), (3, Kind::Raw(0x8010, 0x8140)), (4, Kind::Steps(2)), (5, Kind::Steps(2)),
        (8, Kind::Raw(0x8010, 0x8140)), (9, Kind::Raw(0x8000, 0x9400)), (11, Kind::Raw(0x8010, 0x8140)),
    ]),
    (0x0d, "SUBH", &[
        (0, Kind::Raw(0x7fa0, 0x80c0)), (1, Kind::Raw(0x8010, 0x8140)), (2, Kind::Raw(0x8010, 0x8140)), (3, Kind::Raw(0x4797, 0x61db)), (4, Kind::Steps(2)),
    ]),
    (0x0e, "GVRB", &[
        (0, Kind::Raw(0x8000, 0x8aa0)), (1, Kind::Steps(3)), (2, Kind::Raw(0x8000, 0x9f40)), (3, Kind::Raw(0x8000, 0x9f40)), (4, Kind::Raw(0x8000, 0x9f40)), (5, Kind::Steps(3)),
        (6, Kind::Raw(0x8000, 0x80a0)), (7, Kind::Raw(0x29aa, 0xbde9)), (8, Kind::Raw(0x7797, 0xdd2e)),
    ]),
    (0x10, "PHSR", &[
        (0, Kind::Steps(4)), (1, Kind::Steps(2)), (2, Kind::Raw(0x8010, 0x8140)), (7, Kind::Raw(0x8010, 0x8140)), (8, Kind::Raw(0x8010, 0x8140)), (9, Kind::Raw(0x8000, 0x9400)),
        (12, Kind::Raw(0x8010, 0x8060)), (13, Kind::Raw(0x8010, 0x8060)), (14, Kind::Raw(0x8000, 0xa000)), (15, Kind::Raw(0x8030, 0x9680)),
    ]),
    (0x15, "DSSR", &[
        (0, Kind::Raw(0x8000, 0x8280)), (1, Kind::Raw(0xabea, 0xc562)), (2, Kind::Raw(0x8010, 0x8140)), (3, Kind::Raw(0x8000, 0x8280)), (4, Kind::Raw(0xabea, 0xc562)), (5, Kind::Raw(0x8010, 0x8140)),
        (6, Kind::Steps(2)),
    ]),
    (0x1c, "DYEQ", &[
        (0, Kind::Raw(0x8000, 0x8200)), (1, Kind::Raw(0x8000, 0x8200)), (2, Kind::Raw(0x8000, 0x8200)), (3, Kind::Raw(0x8000, 0x8200)), (4, Kind::Raw(0x3bcb, 0xda71)), (5, Kind::Raw(0x3bcb, 0xda71)),
        (6, Kind::Raw(0x3bcb, 0xda71)), (7, Kind::Raw(0x3bcb, 0xda71)), (8, Kind::Raw(0x8000, 0x8300)), (9, Kind::Raw(0x8000, 0x8300)), (10, Kind::Raw(0x8000, 0x8300)), (11, Kind::Raw(0x8000, 0x8300)),
        (12, Kind::Raw(0x7ce0, 0x8120)), (13, Kind::Raw(0x7ce0, 0x8120)), (14, Kind::Raw(0x7ce0, 0x8120)), (15, Kind::Raw(0x7ce0, 0x8120)), (16, Kind::Steps(2)), (17, Kind::Steps(2)),
        (18, Kind::Steps(2)), (19, Kind::Steps(2)), (20, Kind::Steps(2)), (21, Kind::Steps(2)), (22, Kind::Steps(2)), (23, Kind::Steps(2)),
        (24, Kind::Steps(2)), (25, Kind::Steps(2)), (26, Kind::Steps(2)), (27, Kind::Steps(2)), (32, Kind::Steps(2)), (33, Kind::Raw(0x7e80, 0x8180)),
    ]),
    (0x1d, "MBC4", &[
        (0, Kind::Raw(0x7d20, 0x8120)), (1, Kind::Raw(0x7d20, 0x8120)), (2, Kind::Raw(0x7d20, 0x8120)), (3, Kind::Raw(0x7d20, 0x8120)), (4, Kind::Steps(2)), (5, Kind::Steps(2)),
        (6, Kind::Steps(2)), (7, Kind::Steps(2)), (8, Kind::Raw(0x7f40, 0x8240)), (9, Kind::Raw(0x7f40, 0x8240)), (10, Kind::Raw(0x7f40, 0x8240)), (11, Kind::Raw(0x7f40, 0x8240)),
        (12, Kind::Raw(0x8000, 0x8340)), (13, Kind::Raw(0x8000, 0x8340)), (14, Kind::Raw(0x8000, 0x8340)), (15, Kind::Raw(0x8000, 0x8340)), (20, Kind::Raw(0x29cb, 0xda71)), (21, Kind::Raw(0x29cb, 0xda71)),
        (22, Kind::Raw(0x29cb, 0xda71)), (23, Kind::Steps(3)), (24, Kind::Raw(0x7e80, 0x8180)), (25, Kind::Steps(6)), (26, Kind::Steps(2)), (27, Kind::Steps(2)),
        (28, Kind::Raw(0x39a7, 0x7f79)), (29, Kind::Raw(0x39a7, 0x7f79)), (30, Kind::Raw(0x39a7, 0x7f79)), (31, Kind::Raw(0x39a7, 0x7f79)), (32, Kind::Raw(0x6d5c, 0x92a5)), (33, Kind::Raw(0x6d5c, 0x92a5)),
        (34, Kind::Raw(0x6d5c, 0x92a5)), (35, Kind::Raw(0x6d5c, 0x92a5)),
    ]),
    (0x1e, "MBC3", &[
        (0, Kind::Raw(0x7d20, 0x8120)), (1, Kind::Raw(0x7d20, 0x8120)), (2, Kind::Raw(0x7d20, 0x8120)), (4, Kind::Steps(2)), (5, Kind::Steps(2)), (6, Kind::Steps(2)),
        (8, Kind::Raw(0x7f40, 0x8240)), (9, Kind::Raw(0x7f40, 0x8240)), (10, Kind::Raw(0x7f40, 0x8240)), (12, Kind::Raw(0x8000, 0x8340)), (13, Kind::Raw(0x8000, 0x8340)), (14, Kind::Raw(0x8000, 0x8340)),
        (20, Kind::Raw(0x29cb, 0xda71)), (21, Kind::Raw(0x29cb, 0xda71)), (23, Kind::Steps(3)), (24, Kind::Raw(0x7e80, 0x8180)), (25, Kind::Steps(6)), (26, Kind::Steps(2)),
        (27, Kind::Steps(2)), (28, Kind::Raw(0x39a7, 0x7f79)), (29, Kind::Raw(0x39a7, 0x7f79)), (30, Kind::Raw(0x39a7, 0x7f79)), (32, Kind::Raw(0x6d5c, 0x92a5)), (33, Kind::Raw(0x6d5c, 0x92a5)),
        (34, Kind::Raw(0x6d5c, 0x92a5)),
    ]),
    (0x22, "BBDL", &[
        (0, Kind::Raw(0x0005, 0x0a8c)), (1, Kind::Raw(0x0005, 0x0a8c)), (2, Kind::Raw(0x8010, 0x81b0)), (3, Kind::Raw(0x8010, 0x8140)), (4, Kind::Steps(2)), (5, Kind::Raw(0x29cb, 0xc562)),
        (6, Kind::Raw(0x7797, 0xdd2e)), (7, Kind::Raw(0x8f63, 0xdd2e)), (8, Kind::Raw(0x29cb, 0xc562)), (10, Kind::Steps(2)), (11, Kind::Steps(3)), (12, Kind::Steps(3)),
        (13, Kind::Steps(2)), (14, Kind::Steps(15)), (15, Kind::Steps(15)), (16, Kind::Steps(2)), (17, Kind::Steps(2)),
    ]),
    (0x24, "SQEC", &[
        (0, Kind::Raw(0x7f10, 0x80f0)), (1, Kind::Raw(0x8000, 0x8640)), (2, Kind::Raw(0x8010, 0x8070)), (3, Kind::Raw(0x8010, 0x8200)), (4, Kind::Raw(0x8000, 0x80a0)), (5, Kind::Raw(0x8000, 0x80a0)),
        (6, Kind::Raw(0x7f10, 0x80f0)), (7, Kind::Steps(2)),
    ]),
];
const DIAL: Kind = Kind::Raw(0x8000, 0x8140);
/// -40 dB, which is off, to 0 dB.
const PART: Kind = Kind::Raw(0x5800, 0x8000);
fn kind_of(byte: u8) -> usize {
    if byte == 0 { 0 } else { KINDS.iter().take_while(|k| k.0 != byte).count() + 1 }
}
/// What a moved control is, now that the kind of the effect in that slot is known.
pub fn effect(slot: u8, kind: &Val, control: u8, n: u16) -> Option<(String, Val)> {
    let Val::Int(kind) = kind else { return None };
    let (_, code, controls) = KINDS.get(usize::try_from(kind.checked_sub(1)?).ok()?)?;
    let i = controls.iter().position(|c| c.0 == control)?;
    Some((format!("/fx/{}/par/{code}/{:02}", slot + 1, i + 1), controls[i].1.read(n)?))
}

/// The DCAs' part of the state: 24 bytes each, first the colour as in a strip's record, and the name at 11.
const DCAS: (usize, usize, usize) = (41_880, 24, 11);
/// Off, and our seven colours. The desk takes any colour. Which ones it offers itself isn't known.
const COLOURS: [[u8; 3]; 8] = [[0; 3], [255, 0, 0], [0, 255, 0], [255, 255, 0], [0, 0, 255], [255, 0, 255], [0, 255, 255], [255; 3]];
/// The nearest of them, at any brightness.
fn colour(rgb: &[u8], on: u8) -> Val {
    let most = i32::from(rgb.iter().copied().max().unwrap_or(0));
    if on == 0 || most == 0 {
        return Val::Int(0);
    }
    let far = |c: &[u8; 3]| c.iter().zip(rgb).map(|(a, b)| (i32::from(*a) - i32::from(*b) * 255 / most).pow(2)).sum::<i32>();
    Val::Int((1..8).min_by_key(|i| far(&COLOURS[*i as usize])).unwrap_or(0))
}
const SCENE_COUNT: usize = 300;
/// The list of scenes: 18 bytes each, first if there is one, then its name. None: not that list.
fn scenes(p: &[u8]) -> Option<Vec<(String, Val)>> {
    let list = p.get(7..).filter(|l| l.len() == SCENE_COUNT * 18)?;
    // One without a name still has to show.
    let name = |r: &[u8]| if r[0] == 0 { String::new() } else { Some(text(&r[1..17])).filter(|n| !n.trim().is_empty()).unwrap_or("No name".into()) };
    Some(list.chunks(18).zip(1..).map(|(r, i)| (scene(i), Val::Text(name(r)))).collect())
}
pub fn scene(i: usize) -> String {
    format!("/-snap/{i:02}/name")
}

/// The place of a socket in that list. Only the mic sockets of the desk and what is on SLink: ST1 to ST3 (local 48 and up) are for line, and 58 is the talkback.
fn preamp(socket: u8, kind: u8) -> Option<usize> {
    match kind {
        1 if socket < 32 => Some(socket.into()),
        2 => Some(59 + usize::from(socket)),
        _ => None,
    }
}
/// Our name, how many, the desk's number of the first one, and what we know they have.
const STRIPS: [(&str, u8, u8, &[&[Setting]]); 7] =
    [("ch", 48, 0, &[INPUT, EQ, COMP, DELAY, INSERT, SAFE]), ("fxrtn", 8, 64, &[EQ, SAFE]), ("grp", 12, 72, OUTPUT), ("bus", 12, 88, AUX), ("main", 1, 104, OUTPUT), ("fxsend", 4, 107, &[]), ("mtx", 6, 115, OUTPUT)];

/// What can feed an input: the desk's number for the kind of socket, the first one, and how many the page offers. Our value 0 is none, and then they follow in
/// this order. The second row is ST1 to ST3, left and right: that is how a real SQ-5 had its inputs of those names.
const SOURCES: [(u8, u8, u8); 6] = [(1, 0, 32), (1, 48, 6), (2, 0, 128), (3, 0, 32), (4, 0, 64), (0x13, 0, 1)];
/// Its message has the socket where the others have the strip, then the kind, the input and always 0x20. In the record the socket is at 24 and the kind at 26.
const PATCH: (u8, u8, usize) = (0x0b, 0x0d, 24);
/// The inputs and the auxes have a source.
fn fed(strip: u8) -> Option<String> {
    match strip {
        0..48 => Some(format!("/ch/{:02}/config/source", strip + 1)),
        88..100 => Some(format!("/bus/{:02}/config/source", strip - 87)),
        _ => None,
    }
}
fn sources() -> impl Iterator<Item = [u8; 2]> {
    SOURCES.into_iter().flat_map(|(kind, first, many)| (first..first + many).map(move |socket| [socket, kind]))
}
/// A socket that isn't in the list is the number after the last one. It must not be left out: the page would go on showing the 48 V of the socket before it.
fn source_read(socket: u8, kind: u8) -> Val {
    if kind == 0 {
        return Val::Int(0);
    }
    Val::Int(sources().take_while(|s| *s != [socket, kind]).count() as i32 + 1)
}
/// None for one that isn't in the list, and for no source, which has a message of its own.
fn source_out(v: &Val) -> Option<[u8; 2]> {
    let Val::Int(v) = v else { return None };
    sources().nth(usize::try_from(v.checked_sub(1)?).ok()?)
}

/// The desk's own outputs are the first ones in its list, 4 bytes each, with the strip, 0, and the kind. An SQ-7 has the most.
const OUTPUTS_AT: usize = PREAMPS_END.0 + 4;
const LOCAL_OUTPUTS: u16 = 20;
/// The other kinds of outputs after those: the address's word, how many, where the table has the first, its number in a message, and the byte that says the kind.
/// The numbers and kinds are as SQ MixPad 1.6.1 sent them to a pretend desk, and the places are where another remote app showed a real SQ-5's state.
/// For the personal mixers that app sends 25 where MixPad sends 1B: this is MixPad's.
const SIDES: [(&str, u16, u16, u8, u8); 4] = [("slink", 128, 108, 0, 0x1c), ("me", 40, 64, 0x14, 0x1b), ("usb", 32, 236, 0, 0x1d), ("io", 128, 284, 0, 0x1e)];
const ALL_OUTPUTS: u16 = LOCAL_OUTPUTS + 128 + 40 + 32 + 128;
/// Where the table has a row, its number in a message and the byte for its kind. The first rows are the desk's own: 16 XLR outputs, then the jacks A and B and AES left and right.
fn spot(row: u16) -> (u16, u8, u8) {
    if row < LOCAL_OUTPUTS {
        let at = [0x20, 0x21, 0x28, 0x29].get(usize::from(row).wrapping_sub(16)).copied().unwrap_or(row);
        return (at, at as u8, TO_LOCAL);
    }
    let mut n = row - LOCAL_OUTPUTS;
    for (_, many, at, first, side) in SIDES {
        if n < many {
            return (at + n, first + n as u8, side);
        }
        n -= many;
    }
    (0, 0, 0) // no such row
}
/// The row for a number and kind in a message, if this desk has it: `xlrs` is how many XLR outputs it has.
fn row(number: u8, side: u8, xlrs: u8) -> Option<u16> {
    (0..ALL_OUTPUTS).find(|r| spot(*r).1 == number && spot(*r).2 == side && (*r < xlrs.into() || *r >= 16))
}
/// How many XLR outputs this desk has, by the first byte of its version.
fn outputs_of(model: Option<&u8>) -> u8 {
    match model {
        Some(2) => 14,
        Some(3) => 16,
        _ => 12,
    }
}
/// In the message it says that the number before it is one of those outputs.
const TO_LOCAL: u8 = 0x1a;
/// What can feed an output, in the page's order: the first strip, how many, and the kinds. Left and right are kinds of their own, and a mono mix is a left.
/// The main mix, auxes, groups, matrices, FX returns, inputs, and then solo left and right, listen left, right and mono, and talkback.
const CAN_FEED: [(u8, u8, &[u8]); 7] = [(104, 1, &[0x0f, 0x10]), (88, 12, &[0x0f, 0x10]), (72, 12, &[0x0f, 0x10]), (115, 6, &[0x0f, 0x10]), (0, 8, &[0x16, 0x17]), (0, 48, &[0x0f]), (0, 6, &[0x11])];
fn feeds() -> impl Iterator<Item = [u8; 2]> {
    CAN_FEED.into_iter().flat_map(|(first, many, kinds)| (first..first + many).flat_map(move |strip| kinds.iter().map(move |kind| [strip, *kind])))
}
/// As with the sources, what isn't in the list is the number after the last one.
fn feed_read(strip: u8, kind: u8) -> Val {
    // The right one of two linked inputs has the number of the left one.
    let (strip, kind) = if strip < 48 && kind == 0x10 { (strip + 1, 0x0f) } else { (strip, kind) };
    Val::Int(if kind == 0 { 0 } else { feeds().take_while(|s| *s != [strip, kind]).count() as i32 + 1 })
}
/// None for nothing too: that is another message, see `change`.
fn feed_out(v: &Val) -> Option<[u8; 2]> {
    let Val::Int(v) = v else { return None };
    feeds().nth(usize::try_from(v.checked_sub(1)?).ok()?)
}
fn output(row: u16) -> String {
    let mut n = row;
    let mut word = ("local", LOCAL_OUTPUTS);
    for (name, many, ..) in SIDES {
        if n >= word.1 {
            n -= word.1;
            word = (name, many);
        }
    }
    if word.1 > 99 { format!("/outputs/{}/{:03}/src", word.0, n + 1) } else { format!("/outputs/{}/{:02}/src", word.0, n + 1) }
}

/// One number or switch: what the message says, and where the state has it. `sub` is the message's fifth byte: a band of the graphic EQ, or the kind of socket.
#[derive(Clone, Copy)]
struct Place {
    from: u8,
    part: u8,
    number: u8,
    strip: u8,
    sub: u8,
    at: usize,
    kind: Kind,
}
enum What {
    Name(u8),
    Source(u8),
    /// What feeds an output of the desk.
    Output(u16),
    Set(Place),
    /// Which of 8 mute groups or DCAs a strip is in: the strip, the setting, and where the 8 bits are. The desk has a message per group.
    Groups(u8, u8, usize),
    /// The state doesn't have it: it comes with the meters.
    Solo(u8),
    /// Which gang of linked inputs an input is in, counted from 1, or 0 for none. Changing it sends the whole gang, so it needs the other inputs' values.
    Linked(u8),
    /// If a gang shares this: the gang from 0, and the bit in its 4 bytes.
    Shares(u8, u8),
    /// If two inputs are a stereo pair: the pair from 0. The desk is told all 24 at once.
    Pair(u8),
    /// If a group or an aux is stereo, or two matrices are a pair: the byte of the state and the bit in it. The desk is told all of them at once.
    Wide(usize, u8),
    /// What the spectrum analyser listens to. Only there so the page can say it is the desk's choice: what the number means isn't known.
    Listens,
    /// What the compressor of an input listens to: 0 is itself, then the inputs, then anything else.
    Key(u8),
    /// The strip and where it is. A DCA has no strip: it can only be looked at.
    Colour(Option<u8>, usize),
    DcaName(usize),
    /// A setting of the whole desk, with its value where the others have the strip.
    Desk(Place),
    /// What is in a slot, and what the desk calls it. Both can only be looked at.
    EffectKind(usize),
    EffectName(usize),
    /// A control of the effect in a slot, if that is this one of KINDS.
    Effect(usize, Place),
    /// The input in a place of an automixer, counted from 1, or 0 for none. Nobody has seen how an app takes one out.
    Member(u8),
    /// Loads an entry of the factory library into a slot: 0 is nothing, 1 the first entry. Unproven, and the desk never says which one is loaded.
    Load(u8),
    /// The desk's own list of effects, one name a line, an empty line for a place that isn't used: the factory's, then the user's own. Only there once it was asked for.
    /// And how many of them are the factory's, so that `change` knows which library an entry is in.
    Library,
    /// Asks the desk for that list. Unproven: the question is only read in SQ+ MixPad 2.0.3.
    Ask,
    /// Loads the Tube Stage model onto an input: 1 sends it. Unproven: SQ MixPad 1.6.1 was seen sending it, and nothing in the state is known to say that an input has the model, so this reads 0.
    Model(u8),
    /// Talk: 1 switches it on and 2 off. The desk never says whether it is on, so this reads 0 and is unproven.
    Talk,
    /// Where an insert goes: 1 is nowhere, and from 2 on it sends to each of the first 12 outputs, with each of the first 16 sockets to return from. 0: something this list doesn't have.
    /// In the record the return is at 28 and the send at 40, each as socket, 0, kind (1 is local, 0 nothing): SQ MixPad 1.6.1 drew a changed state that way.
    Patch(u8),
    /// Can only be looked at, and has its own list.
    Scene,
}
static ALL: LazyLock<HashMap<String, What>> = LazyLock::new(|| {
    let (mut all, mut solo) = (HashMap::new(), 0);
    for (name, many, first, has) in STRIPS {
        for i in 0..many {
            let (base, strip) = (if name == "main" { "/main/st".to_string() } else { format!("/{name}/{:02}", i + 1) }, first + i);
            let record = RECORDS + usize::from(strip) * RECORD;
            let set = |&(_, from, part, number, at, kind): &Setting, sub| What::Set(Place { from, part, number, strip, sub, at: record + at, kind });
            all.insert(format!("{base}/config/name"), What::Name(strip));
            all.insert(format!("{base}/config/color"), What::Colour(Some(strip), record + 16));
            solo += 1;
            all.insert(format!("/-stat/solosw/{solo:02}"), What::Solo(strip));
            if ["ch", "fxrtn"].contains(&name) {
                for to in 0..16u8 {
                    let (sub, at) = if to < 12 { (0x10 + to, usize::from(to) * 6) } else { (0x23 + to - 12, 114 + usize::from(to - 12) * 6) };
                    let at = SENDS.0 + usize::from(strip) * SENDS.1 + at + 4;
                    all.insert(format!("{base}/mix/{:02}/pre", to + 1), What::Set(Place { from: 0x3a, part: 0x07, number: 0x0f, strip, sub, at, kind: Kind::Bit(0) }));
                }
            }
            if name == "ch" {
                all.insert(format!("{base}/dyn/keysrc"), What::Key(strip));
                all.insert(format!("{base}/config/linked"), What::Linked(strip));
                all.insert(format!("{base}/preamp/tube/load"), What::Model(strip));
            }
            if ["ch", "bus", "grp", "main", "mtx"].contains(&name) {
                all.insert(format!("{base}/insert/patch"), What::Patch(strip));
            }
            // Stereo mixes, as SQ MixPad 1.6.1 draws a changed state: a bit for each group from byte 88, for each aux from byte 90, and bits 3 to 5 of byte 93 for matrices 1 and 4, 2 and 5, 3 and 6.
            match name {
                "grp" => drop(all.insert(format!("{base}/config/stereo"), What::Wide(88 + usize::from(i / 8), i % 8))),
                "bus" => drop(all.insert(format!("{base}/config/stereo"), What::Wide(90 + usize::from(i / 8), i % 8))),
                "mtx" if i < 3 => drop(all.insert(format!("{base}/config/stereo"), What::Wide(93, 3 + i))),
                _ => {}
            }
            if name == "bus" {
                all.extend(EXTERNAL.iter().map(|s| (format!("{base}/{}", s.0), set(s, 0))));
            }
            if ["ch", "bus"].contains(&name) {
                all.insert(format!("{base}/config/source"), What::Source(strip));
            }
            if ["ch", "fxrtn", "grp", "bus"].contains(&name) {
                all.insert(format!("{base}/grp/dca"), What::Groups(strip, 0x1d, record + 316));
                all.insert(format!("{base}/grp/mute"), What::Groups(strip, 0x1b, record + 320));
            }
            if ["grp", "bus", "main", "mtx"].contains(&name) {
                all.extend(BANDS.iter().zip(0u8..).map(|(hz, n)| (format!("{base}/geq/{hz}"), set(&("", 0x38, 0x12, 0x0e, 176 + 2 * usize::from(n), Kind::Db(-12., 12.)), n))));
            }
            all.extend(has.iter().copied().flatten().map(|s| (format!("{base}/{}", s.0), set(s, 0))));
        }
    }
    for i in 0..8usize {
        let dca = DCAS.0 + i * DCAS.1;
        all.insert(format!("/dca/{}/config/name", i + 1), What::DcaName(dca + DCAS.2));
        all.insert(format!("/dca/{}/config/color", i + 1), What::Colour(None, dca));
        // A mute group's name is kept the same way, 24 bytes for each group. Where: as the tube stage.
        all.insert(format!("/config/mutename/{}", i + 1), What::DcaName(42_661 + 24 * i));
        // The 48 places of the automixers, 6 on each turn of these 8.
        for place in (6 * i as u8)..(6 * i as u8 + 6) {
            all.insert(format!("/config/automix/place/{:02}", place + 1), What::Member(place));
            // Each place's own switch and level, as SQ MixPad 1.6.1 sent them and drew them from a changed state: a bit, and a word of dB.
            let set = |number, at, kind| What::Set(Place { from: 0xff, part: 0x16, number, strip: place, sub: 0, at, kind });
            all.insert(format!("/config/automix/place/{:02}/on", place + 1), set(0x10, AUTOMIX.0 + 8 + usize::from(place / 8), Kind::Bit(place % 8)));
            all.insert(format!("/config/automix/place/{:02}/level", place + 1), set(0x11, AUTOMIX.0 + 16 + 2 * usize::from(place), Kind::Db(-15., 15.)));
        }
        all.extend(SHARED.iter().map(|(name, bit)| (format!("/config/gang/{}/{name}", i + 1), What::Shares(i as u8, *bit))));
        let slot = EFFECTS.0 + i * EFFECTS.1;
        all.insert(format!("/fx/{}/type", i + 1), What::EffectKind(slot + 1));
        all.insert(format!("/fx/{}/name", i + 1), What::EffectName(slot + 2));
        all.insert(format!("/fx/{}/load", i + 1), What::Load(i as u8));
        all.insert(LIBRARY_AT.into(), What::Library);
        all.insert(FACTORY_AT.into(), What::Library);
        all.insert(format!("{LIBRARY_AT}/ask"), What::Ask);
        for (k, (_, code, controls)) in KINDS.iter().enumerate() {
            for (c, (number, kind)) in controls.iter().enumerate() {
                let place = Place { from: 0x40, part: 0x17, number: 0x0c, strip: i as u8, sub: *number, at: slot + 22 + 2 * usize::from(*number), kind: *kind };
                all.insert(format!("/fx/{}/par/{code}/{:02}", i + 1, c + 1), What::Effect(k + 1, place));
            }
        }
    }
    let desk = |&(name, from, part, number, at, kind): &Setting, strip, sub| (name.to_string(), Place { from, part, number, strip, sub, at, kind });
    all.extend(DESK.iter().map(|s| desk(s, 0, 0)).map(|(a, p)| (a, What::Desk(p))));
    all.extend(ODD.iter().map(|(strip, sub, s)| desk(s, *strip, *sub)).map(|(a, p)| (a, What::Set(p))));
    all.extend((0..ALL_OUTPUTS).map(|i| (output(i), What::Output(i))));
    all.extend((1..=SCENE_COUNT).map(|i| (scene(i), What::Scene)));
    all.extend((0..24u8).map(|i| (pair(i), What::Pair(i))));
    all.insert("/-stat/rta/source".into(), What::Listens);
    all.insert("/config/talk/on".into(), What::Talk);
    // Numbered like the sources, so what feeds an input is also the number of its preamp.
    for (i, [socket, kind]) in sources().enumerate() {
        let Some(entry) = preamp(socket, kind) else { continue };
        let set = |&(name, from, part, number, at, k): &Setting| (format!("/headamp/{:03}/{name}", i + 1), What::Set(Place { from, part, number, strip: socket, sub: kind, at: PREAMPS + entry * 4 + at, kind: k }));
        all.extend(PREAMP.iter().map(set));
    }
    all
});
/// The other way round: part of the desk, number there, strip and fifth byte.
static BY_NUMBER: LazyLock<HashMap<[u8; 4], (&'static str, Kind)>> =
    LazyLock::new(|| ALL.iter().filter_map(|(a, what)| if let What::Set(p) = what { Some(([p.part, p.number, p.strip, p.sub], (a.as_str(), p.kind))) } else { None }).filter(|(_, (a, _))| !a.ends_with("/dyn/tronik/gain")).collect());
static DESKWIDE: LazyLock<HashMap<[u8; 2], (&'static str, Kind)>> =
    LazyLock::new(|| ALL.iter().filter_map(|(a, what)| if let What::Desk(p) = what { Some(([p.part, p.number], (a.as_str(), p.kind))) } else { None }).collect());
static NAMES: LazyLock<HashMap<u8, &'static str>> = LazyLock::new(|| ALL.iter().filter_map(|(a, what)| if let What::Name(strip) = what { Some((*strip, a.as_str())) } else { None }).collect());
static SOLOS: LazyLock<Vec<(u8, &'static str)>> = LazyLock::new(|| ALL.iter().filter_map(|(a, what)| if let What::Solo(strip) = what { Some((*strip, a.as_str())) } else { None }).collect());
static GROUPS: LazyLock<HashMap<[u8; 2], &'static str>> = LazyLock::new(|| ALL.iter().filter_map(|(a, what)| if let What::Groups(strip, number, _) = what { Some(([*number, *strip], a.as_str())) } else { None }).collect());

pub fn has(addr: &str) -> bool {
    ALL.contains_key(addr)
}

/// Can only be changed at the desk.
pub fn fixed(addr: &str) -> bool {
    matches!(ALL.get(addr), Some(What::Colour(None, _) | What::Listens | What::DcaName(_) | What::EffectKind(_) | What::EffectName(_) | What::Scene | What::Library))
}

/// A guess: never seen at work, and it has one source only or the page can't show what the desk has.
/// Not here, so sent without the switch: what SQ MixPad 1.6.1 was seen sending and a state has where we read it. The direct outs, the jacks A and B (rows 16 and 17), outputs 13 to 16 and AES, setting an output to nothing, the outputs on SLink, USB, the I/O Port and for personal mixers, where an insert goes, the automixers' switches and where an aux takes its sound.
pub fn unproven(addr: &str) -> bool {
    matches!(ALL.get(addr), Some(What::Load(_) | What::Ask | What::Talk)) || addr.contains("/preamp/tube/") || addr.ends_with("/dyn/opto/recovery")
}
/// Taking an input out of a gang, or moving it to another: SQ MixPad 1.6.1 was only seen adding inputs, so the shorter list is a guess.
pub fn unproven_value(addr: &str, old: &Val) -> bool {
    matches!(ALL.get(addr), Some(What::Linked(_))) && !matches!(old, Val::Int(0))
}
/// What a gang can share, with the bit of each in the gang's 4 bytes. Nobody knows what bit 4 is: it is kept as the desk has it.
const SHARED: [(&str, u8); 12] = [("trim", 0), ("hpf", 1), ("gate", 2), ("eq", 3), ("other", 4), ("dyn", 5), ("delay", 6), ("fader", 7), ("mute", 8), ("pan", 9), ("routing", 10), ("dirout", 11)];
/// Where the state has that for the 8 gangs, and the 24 bits of the inputs' stereo pairs. SQ MixPad 1.6.1 drew a real desk's state that way.
const GANGS: usize = 90_084;
const STEREO: usize = 72;
fn pair(i: u8) -> String {
    format!("/config/stereo/in/{:02}", i + 1)
}
/// As `write`, for what can only be said with the old value: taking away what feeds an output names it, as SQ MixPad 1.6.1 does.
/// `look` gives the other settings as they are now, this one already changed: a gang and the stereo pairs are told whole.
pub fn change(addr: &str, old: &Val, v: &Val, look: &dyn Fn(&str) -> Option<Val>) -> Vec<Vec<u8>> {
    let is = |a: String, n: i32| look(&a) == Some(Val::Int(n));
    // A gang as SQ MixPad 1.6.1 sends it on Apply: the gang, what it shares, how many inputs and which. A stereo pair is its left input only.
    // shortcut: more than 12 inputs in a gang sends nothing, the message has room for 12.
    let gang = |g: u8| {
        let members: Vec<u8> = (0..48u8).filter(|ch| is(format!("/ch/{:02}/config/linked", ch + 1), i32::from(g) + 1) && !(ch % 2 == 1 && is(pair(ch / 2), 1))).collect();
        let shared = SHARED.iter().filter(|(name, _)| is(format!("/config/gang/{}/{name}", g + 1), 1)).fold(0u32, |all, (_, bit)| all | 1 << bit);
        let mut p = [&[0x2f, 0x2f, 0x0c, g, 0, 0, 0][..], &shared.to_le_bytes(), &[members.len() as u8], &members].concat();
        p.resize(27, 0);
        Some(frame(8, &p)).filter(|_| members.len() <= 12)
    };
    match (ALL.get(addr), v) {
        (Some(What::Linked(_)), Val::Int(new @ 0..=8)) => {
            let left = if let Val::Int(o @ 1..=8) = old { Some(*o).filter(|o| o != new) } else { None };
            [left, Some(*new).filter(|n| *n > 0)].into_iter().flatten().map(|g| gang(g as u8 - 1)).collect::<Option<Vec<_>>>().unwrap_or_default()
        }
        (Some(What::Shares(g, _)), Val::Int(0 | 1)) => gang(*g).into_iter().collect(),
        // All mixes in one message, as SQ MixPad 1.6.1 sent them: the groups the desk has, then its auxes, 12 together, and the three pairs of matrices from bit 12.
        // Those it doesn't have aren't known here. Nothing unless exactly 12 are.
        (Some(What::Wide(..)), Val::Int(0 | 1)) => {
            let on = |kind: &str, n: u8| match look(&format!("/{kind}/{n:02}/config/stereo")) { Some(Val::Int(on @ (0 | 1))) => Some(on as u16), _ => None };
            let mixes: Vec<u16> = (1..=12).filter_map(|n| on("grp", n)).chain((1..=12).filter_map(|n| on("bus", n))).collect();
            let pairs: Option<Vec<u16>> = (1..=3).map(|n| on("mtx", n)).collect();
            pairs.filter(|_| mixes.len() == 12).map_or(vec![], |pairs| {
                let [a, b] = mixes.iter().chain(&pairs).zip(0..).fold(0u16, |map, (on, bit)| map | on << bit).to_le_bytes();
                vec![vec![0xf7, 0x01, 0x01, 0x0e, a, b, 0, 0]]
            })
        }
        // All 24 pairs in one message, as SQ MixPad 1.6.1 sent them. Nothing while any of them isn't known.
        (Some(What::Pair(_)), Val::Int(0 | 1)) => (0..24u8).map(|i| match look(&pair(i)) { Some(Val::Int(on @ (0 | 1))) => Some((on as u32) << i), _ => None }).sum::<Option<u32>>().map_or(vec![], |map| {
            let [a, b, c, _] = map.to_le_bytes();
            vec![vec![0xf7, 0x01, 0x01, 0x0d, a, b, c, 0]]
        }),
        (Some(What::Output(i)), Val::Int(0)) => feed_out(old).map_or(vec![], |[strip, _]| vec![vec![0xf7, 0x0b, PATCH.0, 0x0c, strip, 0, spot(*i).1, spot(*i).2]]),
        // To or from another type of compressor: the library's entry is loaded, as SQ MixPad 1.6.1 does for an input and for the main mix. Between peak and RMS it stays the old message.
        (Some(What::Set(p)), Val::Int(new @ 0..=9)) if matches!(p.kind, Kind::Detector) && (*new >= 2 || matches!(old, Val::Int(2..))) => {
            vec![vec![0xf7, 0xff, 0x04, 0x0c, p.strip, 1, TYPES[*new as usize], 0]]
        }
        // The desk sent its lists: only an entry that it named is loaded. One after the factory's is one of the user's own: SQ MixPad recalls those with the next op, counted from the user's first. Read from that app only, like the rest of loading.
        // Without a factory list every entry is the factory's, from our own table: an empty list must never make a user's place of it.
        (Some(What::Load(slot)), Val::Int(i)) => match (look(FACTORY_AT), look(LIBRARY_AT)) {
            (Some(Val::Int(factory @ 1..)), Some(Val::Text(names))) => match i.checked_sub(1).and_then(|n| usize::try_from(n).ok()).and_then(|n| names.split('\n').nth(n)) {
                Some(name) if !name.is_empty() && *i > factory => {
                    let [low, high] = ((*i - factory - 1) as u16).to_le_bytes();
                    vec![vec![0xf7, 0x00, 0x04, 0x10, *slot, 0x01, low, high]]
                }
                Some(name) if !name.is_empty() => write(addr, v),
                _ => vec![],
            },
            _ => write(addr, v),
        },
        // A stereo group or aux sends its right side to the next output, as the main mix does.
        (Some(What::Patch(strip)), Val::Int(v @ 1..=193)) => {
            let wide = *strip == 104 || (addr.starts_with("/grp/") || addr.starts_with("/bus/")) && look(&addr.replace("/insert/patch", "/config/stereo")) == Some(Val::Int(1));
            patch(*strip, *v as u8, wide)
        }
        _ => write(addr, v),
    }
}

/// The most entries a library can have: the user's own has 512 places.
const LIBRARY: i32 = 512;
const LIBRARY_AT: &str = "/fx/library";
const FACTORY_AT: &str = "/fx/library/factory";
/// The two questions for the desk's lists of effects: the factory's, and the user's own library.
/// SQ+ MixPad 2.0.3 asks for the user's first and waits for each answer. OpenFOH sends both at once, the factory's first.
const LISTS: [u8; 16] = [0xf7, 0x04, 0x04, 0x29, 0, 0, 0, 0, 0xf7, 0x04, 0x04, 0x25, 0, 0, 0, 0];
/// Where an insert goes. One message has both ends, as SQ MixPad 1.6.1 sent it for an input: the output and 1A, and the socket and 01. Or a 1 for nowhere.
/// `wide`: a stereo mix, whose right side goes to the next output. MixPad was seen doing that for the main mix only.
fn patch(strip: u8, v: u8, wide: bool) -> Vec<Vec<u8>> {
    let mut p = [0u8; 23];
    p[..4].copy_from_slice(&[0x10, 0x10, 0x0d, strip]);
    if v == 1 {
        p[20] = 1;
    } else {
        (p[7], p[9], p[15], p[17]) = ((v - 2) / 16, TO_LOCAL, (v - 2) % 16, 1);
        if wide && p[7] < 11 {
            (p[11], p[13]) = (p[7] + 1, TO_LOCAL);
        }
    }
    vec![frame(8, &p)]
}
/// A list of effects: 35 bytes each, first if the place is used, then the kind of library (8 is effects) and a byte we don't need, then 18 of name.
/// The user's own list also has channel settings in it: those are left empty, so the effects keep their places.
fn library(p: &[u8], own: bool) -> Vec<String> {
    p.get(7..).unwrap_or(&[]).chunks_exact(35).take(LIBRARY as usize).map(|r| if r[0] == 0 || own && r[1] != 8 { String::new() } else { text(&r[3..21]) }).collect()
}

pub fn write(addr: &str, v: &Val) -> Vec<Vec<u8>> {
    match (ALL.get(addr), v) {
        // The sender (00) and that 0F is the factory library are guesses, and so is that the desk counts the entries as MixPad's table does.
        (Some(What::Load(slot)), Val::Int(i @ 1..=LIBRARY)) => {
            let [low, high] = ((*i - 1) as u16).to_le_bytes();
            vec![vec![0xf7, 0x00, 0x04, 0x0f, *slot, 0x01, low, high]]
        }
        (Some(What::Ask), Val::Int(1)) => LISTS.chunks(8).map(<[u8]>::to_vec).collect(),
        // The Tube Stage model, as SQ MixPad 1.6.1 loads it from the library: entry 1. Taking it off again was never seen.
        (Some(What::Model(strip)), Val::Int(1)) => vec![vec![0xf7, 0xff, 0x04, 0x0c, *strip, 1, 1, 0]],
        // As a project that uses a real SQ-6 sends it. Nobody else has, and the desk doesn't say if talk is on.
        (Some(What::Talk), Val::Int(v @ 1..=2)) => vec![vec![0xf7, 0x08, 0x0b, 0x10, 0, 0, (*v == 1).into(), 0]],
        // The main mix is always stereo. Whether a group or an aux is, only `change` can look up.
        (Some(What::Patch(strip)), Val::Int(v @ 1..=193)) => patch(*strip, *v as u8, *strip == 104),
        (Some(What::Name(strip)), Val::Text(name)) => {
            // MixPad sends a name twice, as two different settings.
            let message = |number| {
                let mut p = vec![0x18, 0x18, number, 0, *strip, 0, 0];
                p.extend(name.bytes().take(NAME));
                p.resize(14, 0);
                frame(8, &p)
            };
            vec![message(0x0c), message(0x07)]
        }
        (Some(What::Colour(Some(strip), _)), Val::Int(i)) => usize::try_from(*i).ok().and_then(|i| COLOURS.get(i)).map_or(vec![], |[r, g, b]| vec![frame(8, &[0x18, 0x18, 0x0d, 0, *strip, 0, 0, *r, *g, *b, 0, (*i != 0).into(), 0, 0, 0])]),
        (Some(What::Key(strip)), Val::Int(i @ 0..=48)) => vec![vec![0xf7, 0x38, 0x13, 0x2a, *strip, 0, if *i == 0 { *strip } else { *i as u8 - 1 }, 0]],
        (Some(What::Source(strip)), Val::Int(0)) => vec![vec![0xf7, 0x38, 0x0b, 0x0c, 0, 0, *strip, 0x20]],
        (Some(What::Source(strip)), v) => source_out(v).map_or(vec![], |[socket, kind]| vec![vec![0xf7, 0xff, PATCH.0, PATCH.1, socket, kind, *strip, 0x20]]),
        (Some(What::Output(i)), v) => feed_out(v).map_or(vec![], |[strip, kind]| vec![vec![0xf7, 0x0b, PATCH.0, PATCH.1, strip, kind, spot(*i).1, spot(*i).2]]),
        // All 8 every time, because only the page knows which one was pressed. The others are told what they are already.
        (Some(What::Groups(strip, number, _)), Val::Int(bits)) => (0..8).map(|i| vec![0xf7, 0x3a, 0x07, *number, *strip, i, (bits >> i & 1) as u8, 0]).collect(),
        (Some(What::Solo(strip)), Val::Int(on)) => vec![vec![0xf7, 0x08, 0x15, 0x0c, *strip, 0, (*on != 0).into(), 0]],
        // Taking an input out, as SQ MixPad 1.6.1 does for each place when an automixer is cleared.
        (Some(What::Member(place)), Val::Int(0)) => vec![vec![0xf7, 0xff, 0x16, 0x0e, *place, 0, 0, 0]],
        (Some(What::Member(place)), Val::Int(input @ 1..=48)) => vec![vec![0xf7, 0xff, 0x16, 0x0d, *place, 0, *input as u8 - 1, 0]],
        (Some(What::Desk(p)), v) => p.kind.out(v).map_or(vec![], |n| {
            let [low, high] = n.to_le_bytes();
            vec![vec![0xf7, p.from, p.part, p.number, low, high, 0, 0]]
        }),
        (Some(What::Set(p) | What::Effect(_, p)), v) => p.kind.out(v).map_or(vec![], |n| {
            let [low, high] = n.to_le_bytes();
            vec![vec![0xf7, p.from, p.part, p.number, p.strip, p.sub, low, high]]
        }),
        _ => vec![],
    }
}

/// A new connection needs a new one.
#[derive(Default)]
struct Side {
    port: u16,
    rest: Vec<u8>,
    /// The first byte of the desk's version, once it is known.
    model: Option<u8>,
    /// How many of the 12 mixes are groups, from the state: in the meters the groups come first. And if the meters of the mixes also had the effects.
    groups: u8,
    fx_in_mixes: bool,
    /// The desk's lists of effects, once it sent them: the factory's, and the user's own.
    factory: Option<Vec<String>>,
    own: Vec<String>,
}
impl super::Side for Side {
    fn open(&self) -> Vec<u8> {
        frame(0, &self.port.to_le_bytes())
    }
    fn alive(&mut self) -> (Vec<u8>, Option<(u16, Vec<u8>)>) {
        (ALIVE.to_vec(), None)
    }
    fn meters(&mut self, packet: &[u8], on: &dyn Fn(&str) -> bool) -> Vec<Said> {
        meters(packet, on, self.groups.into(), &mut self.fx_in_mixes)
    }
    fn decode(&mut self, bytes: &[u8]) -> Option<Vec<Said>> {
        self.rest.extend(bytes);
        let (mut said, mut at) = (vec![], 0);
        while let Some(b) = self.rest.get(at..).filter(|b| !b.is_empty()) {
            // Short messages are type 8 with 7 bytes. MixPad was seen to put a stray zero between messages, so anything else is skipped.
            let (kind, head, len) = match b[0] {
                0xf7 => (8, 1, 7),
                0x7f if b.len() < 6 => break,
                0x7f => (b[1], 6, u32::from_le_bytes([b[2], b[3], b[4], b[5]]) as usize),
                _ => {
                    at += 1;
                    continue;
                }
            };
            if len > TOO_LONG {
                return None;
            }
            let Some(p) = b.get(head..head + len) else { break };
            if kind == 2 {
                self.model = p.first().copied();
            }
            if kind == 4 && p.len() > MIXES.1 {
                self.groups = p[MIXES.0].min(12);
            }
            // The two lists of effects are one for the page: the factory's, then the user's own without the empty places at its end.
            if let (8, [_, 4, list @ (0x26 | 0x2a), ..]) = (kind, p) {
                if *list == 0x2a { self.factory = Some(library(p, false)) } else { self.own = library(p, true) }
                if let Some(factory) = &self.factory {
                    // Without the factory's the user's own aren't shown: the page then has our own table, where every entry is the factory's.
                    let last = if factory.is_empty() { 0 } else { self.own.iter().rposition(|name| !name.is_empty()).map_or(0, |i| i + 1) };
                    let names = [&factory[..], &self.own[..last]].concat().join("\n");
                    said.push(Said::Values(vec![(LIBRARY_AT.into(), Val::Text(names)), (FACTORY_AT.into(), Val::Int(factory.len() as i32))]));
                }
            } else if let (8, [_, 4, 0x1e | 0x1f, ..]) = (kind, p) {
                // An entry of a library was deleted, stored or changed at the desk (read in SQ+ MixPad 2.0.3, which takes these from the desk). Only if the lists were asked for before, which needs the unproven controls.
                if self.factory.is_some() {
                    said.push(Said::Reply(LISTS.to_vec()));
                }
            } else {
                said.extend(message(kind, p, outputs_of(self.model.as_ref())));
            }
            at += head + len;
        }
        self.rest.drain(..at);
        Some(said)
    }
}

pub fn frame(kind: u8, p: &[u8]) -> Vec<u8> {
    [&[0x7f, kind][..], &(p.len() as u32).to_le_bytes(), p].concat()
}

/// Sets of levels for the page: the inputs, how much their gate and compressor take away, and left and right of 12 auxes, the main mix and 6 matrices, of the 4 FX sends, the 12 groups and the 8 FX returns, and the spectrum.
const LEVELS: u8 = 1;
const REDUCTIONS: u8 = 2;
const OUTPUTS: u8 = 3;
const FX_SENDS: u8 = 4;
const GROUP_LEVELS: u8 = 5;
const FX_RETURNS: u8 = 6;
const SPECTRUM: u8 = 7;
/// Where the mixes' meters have the effects, in numbers: 18 for each, with the send's level at 2 and the return's left and right at 3 and 4.
/// That, and that the groups come before the auxes, is how another remote app reads them: it was sent made-up meters.
const FX_METERS: usize = 468;
/// One UDP message of the meters, about 150 a second in 6 kinds. We know 4 of them. `on` says if a switch is on, because the gate's number moves without it too.
fn meters(d: &[u8], on: impl Fn(&str) -> bool, groups: usize, fx_in_mixes: &mut bool) -> Vec<Said> {
    let [0x7f, kind, a, b, c, e, p @ ..] = d else { return vec![] };
    if u32::from_le_bytes([*a, *b, *c, *e]) as usize != p.len() {
        return vec![];
    }
    let word = |i: usize| (i32::from(u16::from_le_bytes([p[2 * i], p[2 * i + 1]])) - 0x8000) as i16;
    // The desk counts from its normal level, and 18 dB above that is the most. The page counts from the most.
    let level = |i| word(i).saturating_sub(18 * 256);
    let set = |id, levels: Vec<i16>| Said::Meters([id, 1, 0, 0].into_iter().chain(levels.into_iter().flat_map(i16::to_le_bytes)).collect());
    match kind {
        0x06 if p.len() >= 48 * 22 => {
            let taken = |i: usize, at, switch| if on(&format!("/ch/{:02}/{switch}/on", i + 1)) { word(i * 11 + at).min(0) } else { 0 };
            vec![set(LEVELS, (0..48).map(|i| level(i * 11)).collect()), set(REDUCTIONS, (0..48).flat_map(|i| [taken(i, 8, "gate"), taken(i, 9, "dyn")]).collect())]
        }
        0x07 if p.len() >= 32 * 18 => {
            // A mix has 9 numbers for each side, and the 7th is its level. Of the 12, the groups come first and then the auxes.
            // Matrices 4 to 6 come after the first three: SQ MixPad 1.6.1 drew them so for a desk with six mono matrices. Two that are a stereo pair are both in the first one's place.
            let mix = |bus: Option<usize>| [0, 1].map(|side| bus.filter(|b| p.len() >= (2 * b + 2) * 18).map_or(i16::MIN, |b| level((2 * b + side) * 9 + 6)));
            let mut sets = vec![
                set(OUTPUTS, (0..12).map(|a| Some(groups + a).filter(|b| *b < 12)).chain((12..19).map(Some)).flat_map(mix).collect()),
                set(GROUP_LEVELS, (0..12).map(|g| Some(g).filter(|g| *g < groups)).flat_map(mix).collect()),
            ];
            if p.len() >= 2 * (FX_METERS + 8 * 18) {
                *fx_in_mixes = true;
                sets.push(set(FX_SENDS, (0..4).flat_map(|e| [level(FX_METERS + 18 * e + 2); 2]).collect()));
                sets.push(set(FX_RETURNS, (0..8).flat_map(|e| [3, 4].map(|n| level(FX_METERS + 18 * e + n))).collect()));
            }
            sets
        }
        // 40 buses, the last 4 are the FX sends. Each has left and right twice, from two places. From 0xf000 on it isn't a level.
        0x18 if p.len() >= 40 * 12 && !*fx_in_mixes => vec![set(FX_SENDS, (36..40).flat_map(|bus| [0, 1].map(|side| [0, 3].map(|tap| bus * 6 + tap + side).into_iter().filter(|i| word(*i) < 0x7000).map(level).max().unwrap_or(i16::MIN))).collect())],
        // The analyser's 61 bands, a sixth of an octave each from 20 Hz: the even ones from word 320 on, the odd ones from word 353, as SQ MixPad 1.6.1 drew made-up packets.
        // How long a real desk's packet is, and what comes before those words, isn't known.
        0x16 if p.len() >= 2 * 383 => vec![set(SPECTRUM, (0..100).map(|i| (i * 60 + 49) / 99).map(|band| level(if band % 2 == 0 { 320 } else { 353 } + band / 2)).collect())],
        // One bit per strip, from the 33rd on
        0x09 => SOLOS.iter().filter_map(|(strip, a)| Some(Said::Value(a.to_string(), Val::Int((p.get(4 + usize::from(strip / 8))? >> (strip % 8) & 1).into())))).collect(),
        _ => vec![],
    }
}

/// The opening is hrueger's, because he is the one who also changed settings. Type 0x15, the desk's users, is not looked at.
fn message(kind: u8, p: &[u8], outputs: u8) -> Option<Said> {
    Some(match (kind, p) {
        (0x00, _) => Said::Reply(frame(0x01, &[])),
        (0x02, _) => Said::Reply(frame(0x14, &[])),
        (0x15, _) => Said::Reply(frame(0x0b, &[2, 0])),
        (0x0c, [0, ..]) => Said::Full,
        (0x0c, _) => Said::Reply([frame(0x0a, &[0xff; 8192]), ASK.to_vec(), SCENES.to_vec()].concat()), // tell us about everything, and what is it now?
        (0x04, _) => Said::State(state(p, outputs)),
        (0x08, [2, 2, 0x21, ..]) => Said::Values(scenes(p)?),
        (0x08, [_, 2, 0x1b, low, high, 0xff, 0xff]) => Said::Cursor(usize::from(u16::from_le_bytes([*low, *high])) + 1),
        // A scene was saved, given another name or deleted at the desk.
        (0x08, [_, 2, 0x18 | 0x19, _, _, 0, 0, _, ..] | [_, 2, 0x1a, _, _, 0, 0]) => Said::Reply(SCENES.to_vec()),
        (0x08, [_, 0x18, 0x0d, 0, strip, _, _, r, g, b, _, on, ..]) => Said::Value(NAMES.get(strip)?.replace("/name", "/color"), colour(&[*r, *g, *b], *on)),
        // The third of these says what kind of strip has a new name. 1 and 2 are DCAs and mute groups.
        (0x08, [_, 0x18, 0x07, 1, dca @ 0..8, _, _, name @ ..]) => Said::Value(format!("/dca/{}/config/name", dca + 1), Val::Text(text(name))),
        (0x08, [_, 0x18, 0x07, 0, strip, _, _, name @ ..]) => Said::Value(NAMES.get(strip)?.to_string(), Val::Text(text(name))),
        (0x08, [_, part, number, socket, kind, strip, 0x20]) if (*part, *number) == (PATCH.0, PATCH.1) => {
            Said::Value(fed(*strip)?, source_read(*socket, *kind))
        }
        (0x08, [_, part, number, strip, kind, i, side]) if (*part, *number) == (PATCH.0, PATCH.1) => Said::Value(output(row(*i, *side, outputs)?), feed_read(*strip, *kind)),
        // Guess: the desk says that an output has nothing in the words of the app.
        (0x08, [_, 0x0b, 0x0c, _, 0, i, side]) if *side != 0x20 => Said::Value(output(row(*i, *side, outputs)?), Val::Int(0)),
        (0x08, [_, 0x0b, 0x0c, _, _, strip, 0x20]) => Said::Value(fed(*strip)?, Val::Int(0)),
        (0x08, [_, 0x13, 0x2a, strip @ 0..48, 0, from, 0]) => Said::Value(format!("/ch/{:02}/dyn/keysrc", strip + 1), key(*strip, *from)),
        (0x08, [_, 0x16, 0x0d, place @ 0..48, 0, input @ 0..48, 0]) => Said::Value(format!("/config/automix/place/{:02}", place + 1), Val::Int(i32::from(*input) + 1)),
        (0x08, [_, 0x17, 0x0c, slot @ 0..8, control, low, high]) => Said::Effect(*slot, *control, u16::from_le_bytes([*low, *high])),
        (0x08, [_, part, number, low, high, 0, 0]) if DESKWIDE.contains_key(&[*part, *number]) => {
            let (addr, kind) = DESKWIDE[&[*part, *number]];
            changed(addr, kind.read(u16::from_le_bytes([*low, *high])))
        }
        (0x08, [_, 0x07, number @ (0x1b | 0x1d), strip, bit @ 0..8, on @ 0..2, 0]) => Said::Bit(GROUPS.get(&[*number, *strip])?.to_string(), *bit, *on == 1),
        (0x08, [_, part, number, strip, sub, low, high]) => {
            let (addr, kind) = BY_NUMBER.get(&[*part, *number, *strip, *sub])?;
            changed(addr, kind.read(u16::from_le_bytes([*low, *high])))
        }
        _ => return None,
    })
}
pub fn changed(addr: &str, val: Option<Val>) -> Said {
    match val {
        Some(val) => Said::Value(addr.into(), val),
        None => Said::Odd(addr.into()),
    }
}

fn key(strip: u8, from: u8) -> Val {
    Val::Int(if from == strip { 0 } else { i32::from(from.min(48)) + 1 })
}

/// How many of the 12 mixes are set up as groups, and how many as auxes.
const MIXES: (usize, usize) = (61, 65);

fn state(p: &[u8], outputs: u8) -> Option<Vec<(String, Val)>> {
    if MARKS.iter().any(|(at, mark)| p.get(*at..*at + 4) != Some(mark)) {
        return None;
    }
    let known = PARTS.map(|(from, to, at, mark)| (from, to, p.get(at..at + 4) == Some(&mark)));
    // 40 is more than any setting takes.
    let there = |at: usize| at + 40 < p.len() && (at < SENDS.0 || known.iter().any(|(from, to, ok)| (*from..*to).contains(&at) && *ok));
    // The marks are there, so every record is.
    let record = |strip: &u8| &p[RECORDS + usize::from(*strip) * RECORD..][..RECORD];
    // The desk keeps a record for every group and aux it could have. Those it doesn't have now get no value, so they stay empty like their faders.
    let (groups, auxes) = (p[MIXES.0], p[MIXES.1]);
    let sure = u16::from(groups) + u16::from(auxes) == 12;
    let set_up = |addr: &str| {
        let up_to = |n: &str, last: u8| n.parse::<u8>().is_ok_and(|n| n <= last);
        match addr.split('/').collect::<Vec<_>>()[..] {
            [_, "grp", n, ..] => up_to(n, groups),
            [_, "bus", n, ..] => up_to(n, auxes),
            [_, _, _, "mix", to, "pre"] => up_to(to, auxes) || !up_to(to, 12),
            _ => true,
        }
    };
    let value = |(addr, what): (&String, &What)| {
        if sure && !set_up(addr) {
            return None;
        }
        let val = match what {
            What::Name(strip) => Val::Text(text(&record(strip)[..13])),
            What::Source(strip) => source_read(record(strip)[PATCH.2], record(strip)[PATCH.2 + 2]),
            What::Output(i) => {
                let at = OUTPUTS_AT + 4 * usize::from(spot(*i).0);
                if (*i >= outputs.into() && *i < 16) || !there(at) {
                    return None;
                }
                feed_read(p[at], p[at + 2])
            }
            What::Groups(.., at) => Val::Int(p[*at].into()),
            What::Solo(_) | What::Scene => return None,
            What::Member(place) => {
                let place = usize::from(*place);
                if p.len() < AUTOMIX.1 + 48 || p[AUTOMIX.0 - 4..AUTOMIX.0] != AUTOMIX.2 {
                    return None;
                }
                Val::Int(if p[AUTOMIX.0 + place / 8] >> (place % 8) & 1 == 1 { i32::from(p[AUTOMIX.1 + place]) + 1 } else { 0 })
            }
            What::Wide(at, bit) => Val::Int((p[*at] >> bit & 1).into()),
            What::Pair(i) => Val::Int((p[STEREO + usize::from(i / 8)] >> (i % 8) & 1).into()),
            What::Shares(gang, bit) if there(GANGS + 32) => Val::Int((p[GANGS + 4 * usize::from(*gang) + usize::from(bit / 8)] >> (bit % 8) & 1).into()),
            What::Listens if there(90_682) => Val::Int(p[90_682].into()),
            What::Shares(..) | What::Listens => return None,
            What::Linked(strip) => match record(strip)[308] {
                0xff => Val::Int(0),
                group @ 0..48 => Val::Int(i32::from(group) + 1),
                _ => return None,
            },
            What::Key(strip) => match record(strip)[36..39] {
                [_, _, 0] => Val::Int(0),
                [from, _, 0x0d] => key(*strip, from),
                _ => Val::Int(49),
            },
            What::Colour(_, at) if there(*at) => colour(&p[*at..*at + 3], p[*at + 4]),
            What::DcaName(at) if there(*at) => Val::Text(text(&p[*at..*at + 8])),
            What::EffectKind(at) if there(*at) => Val::Int(kind_of(p[*at]) as i32),
            What::Load(slot) if there(EFFECTS.0 + usize::from(*slot) * EFFECTS.1 + 1) => Val::Int(0),
            What::Load(_) | What::Library => return None,
            What::Ask if there(EFFECTS.0 + 1) => Val::Int(0),
            What::Ask => return None,
            What::Model(_) => Val::Int(0),
            What::Talk if there(83_077) => Val::Int(0),
            What::Talk => return None,
            What::Patch(strip) => match (record(strip)[40], record(strip)[42], record(strip)[28], record(strip)[30]) {
                (_, 0, _, 0) => Val::Int(1),
                (to @ 0..12, 1, from @ 0..16, 1) => Val::Int(2 + 16 * i32::from(to) + i32::from(from)),
                _ => Val::Int(0),
            },
            What::EffectName(at) if there(*at) => Val::Text(text(&p[*at..*at + 20])),
            What::Colour(..) | What::DcaName(_) | What::EffectKind(_) | What::EffectName(_) => return None,
            What::Set(s) | What::Desk(s) | What::Effect(_, s) if !there(s.at) => return None,
            What::Effect(kind, s) if kind_of(p[EFFECTS.0 + usize::from(s.strip) * EFFECTS.1 + 1]) != *kind => return None,
            What::Set(Place { at, kind: Kind::Bit(bit), .. }) | What::Desk(Place { at, kind: Kind::Bit(bit), .. }) => Val::Int((p[*at] >> bit & 1).into()),
            What::Set(Place { at, kind, .. }) | What::Desk(Place { at, kind, .. }) | What::Effect(_, Place { at, kind, .. }) => kind.read(if kind.is_byte() { p[*at].into() } else { u16::from_le_bytes([p[*at], p[*at + 1]]) })?,
        };
        Some((addr.clone(), val))
    };
    // What is in the slots goes first: a new effect makes the program forget the controls of the one before.
    let (mut all, rest): (Vec<_>, Vec<_>) = ALL.iter().filter_map(value).partition(|(a, _)| a.starts_with("/fx/") && a.ends_with("/type"));
    all.extend(rest);
    Some(all)
}
fn text(b: &[u8]) -> String {
    b.iter().take_while(|c| **c != 0).filter(|c| (b' '..=b'~').contains(c)).map(|c| char::from(*c)).collect()
}

impl Kind {
    /// In the state these take one byte, and the byte after it is something else.
    fn is_byte(self) -> bool {
        matches!(self, Kind::Switch | Kind::Not | Kind::High | Kind::Detector | Kind::Code(_) | Kind::Width | Kind::Percent)
    }
    /// None: a value we don't know, so the control stays empty and can't be moved.
    fn read(self, n: u16) -> Option<Val> {
        let part = |x: f32, a: f32, b: f32| Val::Float(((x - a) / (b - a)).clamp(0.0, 1.0));
        let x = f32::from(n);
        Some(match self {
            Kind::Switch | Kind::Bit(_) => Val::Int((n <= 1).then_some(n)?.into()),
            Kind::High => Val::Int([0, 1, 0x100].contains(&n).then_some(n != 0)?.into()),
            Kind::Steps(many) => Val::Int(n.checked_sub(0x8000).map(|i| i / 16).filter(|i| *i < many)?.into()),
            Kind::Raw(a, b) => part(x, a.into(), b.into()),
            Kind::Fader => Val::Float(if n == 0 { 0.0 } else { db_to_level((x - 32768.0) / 256.0).max(0.001) }),
            Kind::Not => Val::Int((n <= 1).then_some(1 - n)?.into()),
            Kind::Detector => Val::Int(n.min(10).into()),
            Kind::Code(list) => Val::Int(list.iter().position(|c| *c == n)? as i32),
            Kind::Db(a, b) => part((x - 32768.0) / 256.0, a, b),
            Kind::Hz(a, b) => part((x + 9206.0) / 15308.0, a.log10(), b.log10()),
            // 0 is off, so -60 dB must come out a little above it.
            Kind::Blend => Val::Float(if n == 0 { 0.0 } else { ((x - 32768.0) / 256.0 / 60.0 + 1.0).clamp(0.001, 1.0) }),
            Kind::Ms(a, b) => part((x - 17876.0) / 2587.0, a.ln(), b.ln()),
            Kind::Delay(max) => part(x / 96.0, 0.0, max),
            Kind::Width => part((n <= 25).then_some(x)?, 0.0, 25.0),
            Kind::Percent => part(x, 0.0, 100.0),
        })
    }
    fn out(self, v: &Val) -> Option<u16> {
        let x = match (self, v) {
            (Kind::Switch | Kind::Bit(_), Val::Int(on)) => return Some((*on != 0).into()),
            (Kind::High, Val::Int(on)) => return Some(u16::from(*on != 0) << 8),
            (Kind::Steps(many), Val::Int(i)) => return u16::try_from(*i).ok().filter(|i| *i < many).map(|i| 0x8000 + 16 * i),
            (Kind::Not, Val::Int(on)) => return Some((*on == 0).into()),
            (Kind::Detector, Val::Int(i)) => return u16::try_from(*i).ok().filter(|i| *i < 2),
            (Kind::Code(list), Val::Int(i)) => return list.get(usize::try_from(*i).ok()?).copied(),
            (_, Val::Float(f)) => f.clamp(0.0, 1.0),
            _ => return None,
        };
        let between = |a: f32, b: f32| a + (b - a) * x;
        let n = match self {
            Kind::Db(a, b) => 32768.0 + 256.0 * between(a, b),
            Kind::Hz(a, b) => 15308.0 * between(a.log10(), b.log10()) - 9206.0,
            Kind::Blend | Kind::Fader if x == 0.0 => 0.0,
            Kind::Fader => 32768.0 + 256.0 * level_to_db(x),
            Kind::Raw(a, b) => between(a.into(), b.into()),
            Kind::Blend => 32768.0 + 256.0 * between(-60.0, 0.0),
            Kind::Ms(a, b) => 17876.0 + 2587.0 * between(a.ln(), b.ln()),
            Kind::Delay(max) => 96.0 * between(0.0, max),
            Kind::Width => between(0.0, 25.0),
            Kind::Percent => between(0.0, 100.0),
            Kind::Switch | Kind::Not | Kind::High | Kind::Steps(_) | Kind::Bit(_) | Kind::Detector | Kind::Code(_) => return None,
        };
        Some(n.round() as u16)
    }
}

#[cfg(test)]
mod tests {
    use super::{super::Side as _, *};

    fn change(addr: &str, old: &Val, v: &Val) -> Vec<Vec<u8>> {
        super::change(addr, old, v, &|_| None)
    }

    fn hex(text: &str) -> Vec<u8> {
        text.split(' ').map(|b| u8::from_str_radix(b, 16).unwrap()).collect()
    }
    fn one(bytes: &str) -> Option<Said> {
        Side::default().decode(&hex(bytes)).unwrap().pop()
    }
    fn number(addr: &str, kind_value: f32) -> Vec<u8> {
        write(addr, &Val::Float(kind_value)).concat()
    }

    #[test]
    fn messages_are_as_published() {
        // hrueger's register table
        assert_eq!(write("/ch/03/gate/on", &Val::Int(1)).concat(), hex("F7 08 0F 0C 02 00 01 00"));
        assert_eq!(write("/ch/48/preamp/hpslope", &Val::Int(2)).concat(), hex("F7 38 0E 0E 2F 00 03 00"));
        assert_eq!(write("/bus/12/eq/on", &Val::Int(0)).concat(), hex("F7 38 11 1A 63 00 00 00"));
        assert_eq!(write("/main/st/eq/1/type", &Val::Int(2)).concat(), hex("F7 38 11 0F 68 00 0B 00"));
        assert_eq!(number("/ch/01/eq/4/g", 0.5), hex("F7 38 11 16 00 00 00 80")); // 0 dB is 0x8000
        assert_eq!(number("/ch/01/gate/range", 1.0), hex("F7 38 0F 0F 00 00 00 BC")); // 60 dB is 0xBC00
        assert_eq!(number("/ch/01/delay/time", 1.0), hex("F7 38 14 0D 00 00 E0 7F")); // 341 ms is 32736
        // What another remote app sent to a pretend desk: channel 3 to local 7, channel 1 to SLink 5, a ratio, the high band's type, and a matrix
        assert_eq!(write("/ch/03/config/source", &Val::Int(7)).concat(), hex("F7 FF 0B 0D 06 01 02 20"));
        assert_eq!(write("/ch/01/config/source", &Val::Int(43)).concat(), hex("F7 FF 0B 0D 04 02 00 20"));
        assert_eq!(write("/ch/01/config/source", &Val::Int(263)).concat(), hex("F7 FF 0B 0D 00 13 00 20"));
        assert_eq!(write("/ch/01/config/source", &Val::Int(0)).concat(), hex("F7 38 0B 0C 00 00 00 20"));
        assert_eq!(write("/ch/01/dyn/ratio", &Val::Int(20)).concat(), hex("F7 38 13 0F 00 00 14 00"));
        assert_eq!(write("/fxrtn/02/eq/4/type", &Val::Int(2)).concat(), hex("F7 FF 11 19 41 00 0A 00"));
        assert_eq!((number("/mtx/02/dyn/wet", 1.0), number("/mtx/02/dyn/dry", 0.0)), (hex("F7 FF 13 30 74 00 00 80"), hex("F7 FF 13 2F 74 00 00 00")));
        for bad in [Val::Int(264), Val::Int(-1), Val::Int(i32::MIN), Val::Float(1.0)] {
            assert!(write("/ch/01/config/source", &bad).is_empty());
        }
        assert_eq!(one("F7 15 0B 0D 06 01 02 20"), Some(Said::Value("/ch/03/config/source".into(), Val::Int(7))));
        assert_eq!((one("F7 15 0B 0D 06 01 30 20"), one("F7 15 0B 0C 00 00 30 20")), (None, None)); // no such input
        let fed = |bytes| match one(bytes) { Some(Said::Value(a, Val::Int(v))) if a == "/ch/03/config/source" => v, x => panic!("{x:?}") };
        assert_eq!((fed("F7 15 0B 0C 00 00 02 20"), fed("F7 15 0B 0D 28 01 02 20"), fed("F7 15 0B 0D 06 09 02 20")), (0, 264, 264)); // unpatched, and a socket and a kind that we don't list
        assert_eq!((Kind::Detector.read(5), Kind::Detector.read(77), Kind::Detector.out(&Val::Int(2))), (Some(Val::Int(5)), Some(Val::Int(10)), None));
        // The same from another remote app and from recordings of a real SQ-5: SLink socket 12, local socket 2, and strips in groups
        assert_eq!(number("/headamp/050/gain", 0.5), hex("F7 08 0C 0C 0B 02 00 9E"));
        assert_eq!((write("/headamp/002/phantom", &Val::Int(1)).concat(), write("/headamp/002/pad", &Val::Int(0)).concat()), (hex("F7 38 0C 0D 01 01 01 00"), hex("F7 38 0C 0E 01 01 00 00")));
        assert_eq!((write("/ch/28/insert/on", &Val::Int(1)).concat(), write("/ch/28/preamp/invert", &Val::Int(1)).concat()), (hex("F7 38 10 0C 1B 00 00 00"), hex("F7 38 0C 10 1B 00 01 00")));
        assert_eq!((number("/bus/04/geq/1k", 0.5), write("/bus/04/geq/on", &Val::Int(1)).concat()), (hex("F7 38 12 0E 5B 0F 00 80"), hex("F7 38 12 0C 5B 00 01 00")));
        let dcas = write("/ch/28/grp/dca", &Val::Int(0x81));
        assert_eq!((dcas.len(), &dcas[7], &dcas[1]), (8, &hex("F7 3A 07 1D 1B 07 01 00"), &hex("F7 3A 07 1D 1B 01 00 00")));
        assert_eq!(one("F7 15 07 1B 1B 02 01 00"), Some(Said::Bit("/ch/28/grp/mute".into(), 2, true)));
        assert_eq!((one("F7 15 0C 0D 01 01 01 00"), one("F7 15 0C 0D 01 03 01 00")), (Some(Said::Value("/headamp/002/phantom".into(), Val::Int(1))), None));
        assert_eq!((write("/ch/28/mix/04/pre", &Val::Int(0)).concat(), write("/fxrtn/01/mix/16/pre", &Val::Int(1)).concat()), (hex("F7 3A 07 0F 1B 13 00 00"), hex("F7 3A 07 0F 40 26 01 00")));
        assert_eq!((write("/-stat/solosw/28", &Val::Int(1)).concat(), write("/-stat/solosw/81", &Val::Int(0)).concat()), (hex("F7 08 15 0C 1B 00 01 00"), hex("F7 08 15 0C 68 00 00 00"))); // input 28 and LR
        // From the notes about a real SQ-5: the generator to aux 4, tap tempo at 863 ms, the talkback's gain, the solo source, a safe strip, and a key from input 1
        let send = |a: &str, v| write(a, &v).concat();
        assert_eq!((send("/bus/04/siggen", Val::Int(1)), send("/bus/04/talk", Val::Int(1)), send("/bus/04/talk", Val::Int(0))), (hex("F7 44 0B 0E 5B 00 01 00"), hex("F7 43 0B 0F 5B 00 00 01"), hex("F7 43 0B 0F 5B 00 00 00")));
        assert_eq!((number("/fx/tempo", 813.0 / 1950.0), number("/config/talk/gain", 0.5)), (hex("F7 40 15 22 5F 03 00 00"), hex("F7 43 0C 0C 3A 01 00 9E")));
        assert_eq!((send("/config/pafl/source", Val::Int(3)), send("/config/pafl/select", Val::Int(1)), number("/config/siggen/level", 0.8)), (hex("F7 42 07 12 6A 00 03 00"), hex("F7 42 15 0F 01 00 00 00"), hex("F7 44 15 1D 00 00 00 80")));
        assert_eq!((send("/ch/28/safe", Val::Int(1)), send("/ch/28/dyn/keysrc", Val::Int(1)), send("/ch/28/dyn/keysrc", Val::Int(0))), (hex("F7 65 03 0C 1B 00 01 00"), hex("F7 38 13 2A 1B 00 00 00"), hex("F7 38 13 2A 1B 00 1B 00")));
        assert_eq!((send("/bus/04/config/source", Val::Int(2)), send("/bus/04/config/source", Val::Int(0))), (hex("F7 FF 0B 0D 01 01 5B 20"), hex("F7 38 0B 0C 00 00 5B 20")));
        assert_eq!(send("/ch/08/config/color", Val::Int(3)), hex("7F 08 0F 00 00 00 18 18 0D 00 07 00 00 FF FF 00 00 01 00 00 00"));
        assert_eq!((one("F7 15 13 2A 1B 00 1B 00"), one("F7 15 13 2A 1B 00 00 00")), (Some(Said::Value("/ch/28/dyn/keysrc".into(), Val::Int(0))), Some(Said::Value("/ch/28/dyn/keysrc".into(), Val::Int(1)))));
        assert_eq!((one("F7 42 15 0F 01 00 00 00"), one("F7 42 15 0F 02 00 00 00"), one("F7 43 0B 0F 5B 00 00 01")), (Some(Said::Value("/config/pafl/select".into(), Val::Int(1))), Some(Said::Odd("/config/pafl/select".into())), Some(Said::Value("/bus/04/talk".into(), Val::Int(1)))));
        assert_eq!((one("7F 08 0E 00 00 00 18 18 07 01 02 00 00 44 72 75 6D 73 00 00"), one("F7 08 0B 10 01 00 00 00")), (Some(Said::Value("/dca/3/config/name".into(), Val::Text("Drums".into()))), None)); // the talk key: not shown, because it doesn't say if talk stays on
        assert_eq!((one("7F 08 0F 00 00 00 18 18 0D 00 07 00 00 40 00 02 00 01 00 00 00"), one("F7 02 02 1A 05 20 00 00")), (Some(Said::Value("/ch/08/config/color".into(), Val::Int(1))), Some(Said::Reply(SCENES.to_vec()))));
        // The same number is another control in another effect, and nothing in one we don't know
        let moved = |kind| effect(2, &Val::Int(kind), 3, 0x8140);
        assert_eq!(one("F7 40 17 0C 02 03 40 81"), Some(Said::Effect(2, 3, 0x8140)));
        assert_eq!((moved(2), moved(3)), (Some(("/fx/3/par/TAPD/07".into(), Val::Float(1.0))), Some(("/fx/3/par/ADT/03".into(), Val::Float(1.0)))));
        assert_eq!((moved(0), moved(KINDS.len() as i32 + 1), moved(-1), effect(2, &Val::Int(1), 90, 5)), (None, None, None, None));
        assert_eq!((send("/fx/8/par/TAPD/06", Val::Int(12)), number("/fx/1/par/SMR/01", 0.0), number("/fx/2/par/TAPD/01", 1.0)), (hex("F7 40 17 0C 07 0C C0 80"), hex("F7 40 17 0C 00 00 AA 29"), hex("F7 40 17 0C 01 00 8C 0A")));
        assert_eq!(one("F7 08 15 0C 1B 00 00 00"), None); // the desk says this for on and off alike
        // Remora's capture of a new name at the desk, and the same one sent
        let named = "7F 08 0E 00 00 00 18 18 07 00 07 00 00 74 65 73 74 00 00 00";
        assert_eq!(one(named), Some(Said::Value("/ch/08/config/name".into(), Val::Text("test".into()))));
        let sent = write("/ch/08/config/name", &Val::Text("test".into()));
        assert_eq!((sent.len(), &sent[1]), (2, &hex(named)));
        assert_eq!(write("/ch/08/config/name", &Val::Text("far too long".into()))[1].len(), 20);
    }

    #[test]
    fn only_what_is_offered_is_sent() {
        for (addr, what) in ALL.iter().filter(|(a, _)| !["/config/", "/talk", "/siggen", "/safe"].iter().any(|b| a.starts_with(b) || a.ends_with(b))) {
            let What::Set(p) = what else { continue };
            // 07 is the mix. In 0C, 0C to 0E are a preamp's, and only the kinds of socket that have one may ever get those.
            assert!([0x0c, 0x0e, 0x0f, 0x10, 0x11, 0x12, 0x13, 0x14].contains(&p.part) || p.part == 0x0d || [(0x07, 0x0f), (0x07, 0x19), (0x07, 0x12)].contains(&(p.part, p.number)), "{addr}");
            assert_eq!((p.part, p.number < 0x0f, p.sub == 1 || p.sub == 2) == (0x0c, true, true), addr.starts_with("/headamp/") || (p.part == 0x0c && p.number < 0x0f), "{addr}");
        }
        assert_eq!(BY_NUMBER.len() + 79, ALL.values().filter(|w| matches!(w, What::Set(_))).count()); // no two settings share a message, but OptTronik's gain on each of 79 strips
        for bad in ["/ch/49/eq/on", "/grp/01/preamp/trim", "/bus/01/dyn/keysrc", "/dca/9/config/name", "/config/talk/phantom", "/-stat/talk/A", "/fx/9/type", "/fx/1/par/01", "/fx/1/par/ADT/07", "/-snap/301/name", "/headamp/000/gain", "/headamp/033/phantom", "/headamp/038/gain", "/headamp/167/phantom", "/ch/01/geq/1k", "/main/st/grp/dca", "/ch/01/dyn/type", "/grp/01/gate/on", "/mtx/07/config/name", "/fxrtn/01/dyn/on", "/grp/01/config/source", "/ch/01/mix/fader"] {
            assert!(!has(bad) && write(bad, &Val::Int(1)).is_empty(), "{bad}");
        }
        assert_eq!((ALL.len(), NAMES.len(), GROUPS.len()), (48 * 50 + 8 * 18 + 31 * 62 + 24 * 2 + 4 + 160 * 3 + 56 * 16 + 91 + 91 + 48 + 12 * 3 + 31 * 2 + 56 + 8 * (2 + 2 + 24 + 13 + 6 + 238) + 15 + 7 + 300 + 20 + 328 + 8 + 2 + 6 + 48 + 48 + 144 + 12 + 2 + 8 + 79 * 18 + 48 * 3 + 31 + 3 + 8 * 12 + 24 + 1 + 27 + 2 + 48, 91, 80 * 2));
        // An automixer's place, as SQ MixPad 1.6.1 sent it: on, and 3 dB. The main mix's insert to outputs 1 and 2, back from socket 1.
        assert_eq!((write("/config/automix/place/02/on", &Val::Int(1)).concat(), write("/config/automix/place/02/level", &Val::Float(0.6)).concat()), (hex("F7 FF 16 10 01 00 01 00"), hex("F7 FF 16 11 01 00 00 83")));
        assert_eq!(write("/main/st/insert/patch", &Val::Int(2)).concat(), hex("7F 08 17 00 00 00 10 10 0D 68 00 00 00 00 00 1A 00 01 00 1A 00 00 00 01 00 00 00 00 00"));
        assert_eq!((write("/bus/01/insert/patch", &Val::Int(2 + 16 * 2 + 2)).concat()[10..].to_vec(), write("/ch/01/dyn/limiter/ratio", &Val::Int(2)).concat()), (hex("00 00 00 02 00 1A 00 00 00 00 00 02 00 01 00 00 00 00 00"), hex("F7 FF 13 1D 00 00 02 00")));
        // What all direct outs follow, as SQ MixPad 1.6.1 sent it, and where a real SQ-5's state has it.
        let direct = |a: &str, v| write(&format!("/config/dirout/{a}"), &Val::Int(v)).concat();
        assert_eq!((direct("source", 4), direct("source", 6), direct("mute", 0), direct("fader", 1), direct("mutegroup", 1)), (hex("F7 3A 07 13 04 00 00 00"), hex("F7 3A 07 13 06 00 00 00"), hex("F7 3A 07 14 00 00 00 00"), hex("F7 3A 07 15 01 00 00 00"), hex("F7 3A 07 18 01 00 00 00")));
        assert!(direct("source", 7).is_empty() && !unproven("/config/dirout/dcamute") && !unproven("/ch/03/dirout/level") && !unproven("/ch/03/preamp/trim"));
        assert_eq!(write("/ch/03/dirout/level", &Val::Float(db_to_level(-6.0))).concat(), hex("F7 38 07 19 02 00 00 7A"));
        // As another remote app sent them: an automixer off, where aux 1 takes its sound, and the tube stage of input 1.
        let sent = |a: &str, v: Val| write(a, &v).concat();
        assert_eq!((sent("/config/automix/1/on", Val::Int(0)), sent("/config/automix/2/on", Val::Int(1))), (hex("F7 FF 16 0C 00 00 01 00"), hex("F7 FF 16 0C 01 00 00 00")));
        assert_eq!((sent("/bus/01/config/tap", Val::Int(2)), sent("/ch/01/preamp/tube/mode", Val::Int(4)), sent("/ch/01/preamp/tube/level", Val::Float(0.75))), (hex("F7 FF 07 12 58 00 04 00"), hex("F7 FF 0D 15 00 00 04 00"), hex("F7 FF 0D 14 00 00 00 83")));
        assert!(!unproven("/config/automix/2/on") && !unproven("/bus/03/config/tap") && unproven("/ch/09/preamp/tube/on") && !unproven("/config/mutename/1"));
        // Where an insert goes, as SQ MixPad 1.6.1 sent it for input 5: to output 2 and back from socket 7, and then to nowhere.
        let goes = |v| write("/ch/05/insert/patch", &Val::Int(v)).concat();
        assert_eq!((goes(2 + 16 + 6), goes(1)), (hex("7F 08 17 00 00 00 10 10 0D 04 00 00 00 01 00 1A 00 00 00 00 00 06 00 01 00 00 00 00 00"), hex("7F 08 17 00 00 00 10 10 0D 04 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 01 00 00")));
        assert_eq!(goes(193)[13..25], hex("0B 00 1A 00 00 00 00 00 0F 00 01 00"));
        assert!(goes(0).is_empty() && goes(194).is_empty() && !unproven("/ch/05/insert/patch") && has("/bus/01/insert/patch") && !has("/fxrtn/01/insert/patch"));
        // Loading an effect: entry 1 is the library's place 0, and nothing goes out for no entry or one past the end.
        assert_eq!((write("/fx/3/load", &Val::Int(1)), write("/fx/8/load", &Val::Int(110))), (vec![hex("F7 00 04 0F 02 01 00 00")], vec![hex("F7 00 04 0F 07 01 6D 00")]));
        assert!(write("/fx/3/load", &Val::Int(0)).is_empty() && write("/fx/3/load", &Val::Int(513)).is_empty() && unproven("/fx/1/load") && !unproven("/fx/1/type") && !fixed("/fx/1/load"));
        // The desk's own list: asked for with one message, and read from records of 35 bytes.
        assert_eq!((write("/fx/library/ask", &Val::Int(1)), write("/fx/8/load", &Val::Int(300))), (vec![hex("F7 04 04 29 00 00 00 00"), hex("F7 04 04 25 00 00 00 00")], vec![hex("F7 00 04 0F 07 01 2B 01")]));
        assert!(write("/fx/library/ask", &Val::Int(0)).is_empty() && unproven("/fx/library/ask") && fixed("/fx/library") && !unproven("/fx/library"));
        let mut list = vec![4, 4, 0x2a, 0, 0, 0, 0];
        for (used, name) in [(1, "Empty Rack"), (1, "Hall 480"), (0, "gone"), (1, "Eighteen letters ok")] {
            let mut r = vec![used, 8, 2];
            r.extend(name.bytes().take(18));
            r.resize(35, 0);
            list.extend(r);
        }
        let listed = |names: &str, factory| Some(vec![Said::Values(vec![("/fx/library".into(), Val::Text(names.into())), ("/fx/library/factory".into(), Val::Int(factory))])]);
        let mut desk = Side::default();
        // The user's own list comes after the factory's. Its channel settings (kind 1) and the empty places at its end are left out, and alone it says nothing.
        let mut own = vec![4, 4, 0x26, 0, 0, 0, 0];
        for (used, kind, name) in [(1, 1, "My gate"), (1, 8, "My Verb"), (0, 8, "gone"), (1, 8, "My Echo"), (0, 0, "")] {
            let mut r = vec![used, kind, 0];
            r.extend(name.bytes());
            r.resize(35, 0);
            own.extend(r);
        }
        assert_eq!(desk.decode(&frame(8, &own)), Some(vec![]));
        assert_eq!(desk.decode(&frame(8, &list)), listed("Empty Rack\nHall 480\n\nEighteen letters o\n\nMy Verb\n\nMy Echo", 4));
        assert_eq!(Side::default().decode(&frame(8, &list)), listed("Empty Rack\nHall 480\n\nEighteen letters o", 4));
        // So with 4 factory entries, entry 6 is the user's second: the other op, from 0. Without the desk's list every entry is the factory's.
        let load = |i, factory: Option<i32>| super::change("/fx/2/load", &Val::Int(0), &Val::Int(i), &|a| match a {
            "/fx/library/factory" => factory.map(Val::Int),
            "/fx/library" => factory.map(|n| Val::Text(if n == 0 { String::new() } else { "Empty Rack\nHall 480\n\nEighteen letters o\n\nMy Verb\n\nMy Echo".into() })),
            _ => None,
        }).concat();
        assert_eq!((load(6, Some(4)), load(4, Some(4)), load(6, None)), (hex("F7 00 04 10 01 01 01 00"), hex("F7 00 04 0F 01 01 03 00"), hex("F7 00 04 0F 01 01 05 00")));
        assert!(load(4 + 513, Some(4)).is_empty() && load(0, Some(4)).is_empty() && load(i32::MIN, Some(4)).is_empty());
        // A place that the desk didn't name as an effect is never loaded: the user's first here is a channel setting, and the factory's third isn't used.
        assert!(load(5, Some(4)).is_empty() && load(7, Some(4)).is_empty() && load(3, Some(4)).is_empty() && load(9, Some(4)).is_empty());
        // An empty factory list is no list: the page shows our own table, and every entry of it is the factory's.
        assert_eq!((load(23, Some(0)), Side::default().decode(&frame(8, &[4, 4, 0x2a, 0, 0, 0, 0]))), (hex("F7 00 04 0F 01 01 16 00"), listed("", 0)));
        let mut empty = Side::default();
        assert_eq!((empty.decode(&frame(8, &own)), empty.decode(&hex("F7 04 04 2A 00 00 00 00"))), (Some(vec![]), listed("", 0)));
        // The desk says that a library entry was stored or deleted: the lists are asked for again, but only if they were asked for before.
        let both = hex("F7 04 04 29 00 00 00 00 F7 04 04 25 00 00 00 00");
        assert_eq!((desk.decode(&hex("F7 00 04 1F 00 01 03 00")), desk.decode(&frame(8, &[0, 4, 0x1e, 0, 1, 3, 0])), Side::default().decode(&hex("F7 00 04 1F 00 01 03 00"))), (Some(vec![Said::Reply(both.clone())]), Some(vec![Said::Reply(both)]), Some(vec![])));
        // The Tube Stage model, as SQ MixPad 1.6.1 loads it onto an input: unproven, and it reads as nothing.
        assert_eq!((write("/ch/05/preamp/tube/load", &Val::Int(1)).concat(), write("/ch/05/preamp/tube/load", &Val::Int(2)).len(), write("/ch/05/preamp/tube/load", &Val::Int(0)).len()), (hex("F7 FF 04 0C 04 01 01 00"), 0, 0));
        assert!(unproven("/ch/05/preamp/tube/load") && !has("/bus/01/preamp/tube/load"));
        // The insert of a stereo aux or group sends its right side to the next output, as the main mix does. A mono one, a matrix and the last output don't.
        let goes_wide = |a: &str, v, stereo: i32| super::change(a, &Val::Int(1), &Val::Int(v), &|x| Some(Val::Int(stereo)).filter(|_| x.ends_with("/config/stereo"))).concat()[13..20].to_vec();
        assert_eq!((goes_wide("/bus/01/insert/patch", 2 + 16 * 2 + 2, 1), goes_wide("/grp/02/insert/patch", 2, 1)), (hex("02 00 1A 00 03 00 1A"), hex("00 00 1A 00 01 00 1A")));
        assert_eq!((goes_wide("/bus/01/insert/patch", 2 + 16 * 2 + 2, 0), goes_wide("/mtx/01/insert/patch", 2, 1), goes_wide("/bus/01/insert/patch", 2 + 16 * 11, 1), goes_wide("/main/st/insert/patch", 2, 0)), (hex("02 00 1A 00 00 00 00"), hex("00 00 1A 00 00 00 00"), hex("0B 00 1A 00 00 00 00"), hex("00 00 1A 00 01 00 1A")));
        // Talk, as it is sent to a real SQ-6: unproven, because the desk never says if it is on.
        assert_eq!((write("/config/talk/on", &Val::Int(1)), write("/config/talk/on", &Val::Int(2))), (vec![hex("F7 08 0B 10 00 00 01 00")], vec![hex("F7 08 0B 10 00 00 00 00")]));
        assert!(write("/config/talk/on", &Val::Int(0)).is_empty() && write("/config/talk/on", &Val::Int(3)).is_empty() && unproven("/config/talk/on") && !unproven("/config/talk/latch"));
        let looked: Vec<_> = ALL.keys().filter(|a| fixed(a)).collect();
        assert_eq!(looked.len(), 16 + 16 + 300 + 1 + 8 + 2);
        assert!(looked.iter().all(|a| write(a, &Val::Int(1)).is_empty() && write(a, &Val::Text("x".into())).is_empty()));
    }

    #[test]
    fn values_survive_the_way_there_and_back() {
        for (addr, what) in ALL.iter().filter(|(a, _)| ["/ch/01/", "/main/", "/headamp/001/", "/fx/1/", "/config/"].iter().any(|b| a.starts_with(b))) {
            let (What::Set(Place { kind, .. }) | What::Desk(Place { kind, .. }) | What::Effect(_, Place { kind, .. })) = what else { continue };
            for i in 0..=100u8 {
                let v = match kind {
                    Kind::Switch | Kind::Not | Kind::High | Kind::Bit(_) | Kind::Detector => Val::Int(i32::from(i % 2)),
                    Kind::Steps(many) => Val::Int(i32::from(i) % i32::from(*many)),
                    Kind::Code(list) => Val::Int(i32::from(i) % list.len() as i32),
                    Kind::Width => Val::Float(f32::from(i % 26) / 25.0),
                    _ => Val::Float(f32::from(i) / 100.0),
                };
                match (kind.read(kind.out(&v).unwrap()).unwrap(), v) {
                    (Val::Float(a), Val::Float(b)) => assert!((a - b).abs() < if matches!(kind, Kind::Raw(..)) { 0.0065 } else { 0.0011 }, "{addr} {a} {b}"),
                    (a, b) => assert_eq!(a, b, "{addr}"),
                }
            }
        }
        // What the desk can't mean stays empty, and a wrong type or place is never sent.
        assert_eq!((Kind::Switch.read(2), Kind::Code(&[0, 6, 11]).read(5), Kind::Width.read(26), Kind::Code(&RATIOS).read(41)), (None, None, None, None));
        assert_eq!((Kind::Code(&[1]).out(&Val::Int(1)), Kind::Code(&[1]).out(&Val::Int(-1)), GAIN.out(&Val::Int(1)), Kind::Switch.out(&Val::Float(1.0))), (None, None, None, None));
        // What a real SQ-5 had: 100 Hz, −30 dB, and an EQ band at 2.5 kHz
        let is = |kind: Kind, n, want: f32| matches!(kind.read(n), Some(Val::Float(v)) if (v - want).abs() < 0.001);
        assert!(is(Kind::Hz(20., 2000.), 0x5396, 0.3492) && is(Kind::Db(-72., 18.), 0x6200, 0.4667) && is(FREQ, 0xa72e, 0.6988));
        // Times that another remote app showed for these numbers, and the hold that the SQ-5 had
        for (n, ms) in [(8802, 0.03f32), (12376, 0.119), (21823, 4.6), (25626, 20.), (30841, 150.), (31916, 228.), (35514, 914.)] {
            let Some(Val::Float(v)) = Kind::Ms(0.01, 1000.).read(n) else { panic!() };
            assert!((0.01 * 100_000f32.powf(v) / ms - 1.0).abs() < 0.01, "{n}");
        }
        assert!(is(Kind::Blend, 0, 0.0) && is(Kind::Blend, 0x8000, 1.0) && is(Kind::Blend, 0x8000 - 30 * 256, 0.5) && !is(Kind::Blend, 1, 0.0));
    }

    #[test]
    fn the_opening_answers_step_by_step_and_a_full_desk_is_noticed() {
        for (heard, reply) in [("7F 00 02 00 00 00 12 34", "7F 01 00 00 00 00"), ("7F 02 02 00 00 00 01 01", "7F 14 00 00 00 00"), ("7F 15 01 00 00 00 00", "7F 0B 02 00 00 00 02 00")] {
            assert_eq!(one(heard), Some(Said::Reply(hex(reply))));
        }
        let Some(Said::Reply(last)) = one("7F 0C 02 00 00 00 01 00") else { panic!() };
        assert_eq!((last.len(), &last[..6], &last[8198..]), (6 + 8192 + 6 + 8, &hex("7F 0A 00 20 00 00")[..], &[&ASK[..], &SCENES[..]].concat()[..]));
        assert_eq!(one("7F 0C 02 00 00 00 00 00"), Some(Said::Full));
    }

    #[test]
    fn messages_can_arrive_in_any_pieces() {
        // A stray zero, a status message, the selected channel, a mute group's name, and an unused preamp or a fader are all skipped.
        let bytes = hex("00 F7 15 0F 0C 01 00 01 00 7F 08 02 00 00 00 F7 F7 F7 09 09 0C 00 00 01 07 7F 08 0E 00 00 00 18 18 07 02 00 00 00 41 00 00 00 00 00 00 F7 08 0C 0C 39 01 00 90 F7 08 11 0C 02 00 00 80");
        let want = vec![Said::Value("/ch/02/gate/on".into(), Val::Int(1)), Said::Value("/ch/03/eq/1/g".into(), Val::Float(0.5))];
        assert_eq!(Side::default().decode(&bytes), Some(want));
        let mut d = Side::default();
        assert_eq!(bytes.iter().map(|b| d.decode(&[*b]).unwrap().len()).sum::<usize>(), 2);
        assert_eq!(Side::default().decode(&hex("7F 04 FF FF FF 7F")), None);
    }

    #[test]
    fn gangs_and_stereo_pairs_are_told_whole() {
        use std::collections::HashMap;
        let mut now: HashMap<String, Val> = (0..24u8).map(|i| (pair(i), Val::Int(0))).collect();
        let sent = |now: &HashMap<String, Val>, a: &str, old: i32, new: i32| super::change(a, &Val::Int(old), &Val::Int(new), &|x| now.get(x).cloned()).concat();
        // As SQ MixPad 1.6.1 sent them: gang 1 with fader, mute and pan for inputs 1, 5 and 11, and gang 5 with pan only, where inputs 7 and 8 are a stereo pair.
        for (a, v) in [("/ch/01/config/linked", 1), ("/ch/05/config/linked", 1), ("/ch/11/config/linked", 1), ("/config/gang/1/fader", 1), ("/config/gang/1/mute", 1), ("/config/gang/1/pan", 1)] {
            now.insert(a.into(), Val::Int(v));
        }
        assert_eq!(sent(&now, "/ch/11/config/linked", 0, 1), frame(8, &hex("2F 2F 0C 00 00 00 00 80 03 00 00 03 00 04 0A 00 00 00 00 00 00 00 00 00 00 00 00")));
        for (a, v) in [("/ch/15/config/linked", 5), ("/ch/07/config/linked", 5), ("/ch/08/config/linked", 5), ("/ch/16/config/linked", 5), ("/config/gang/5/pan", 1), ("/config/stereo/in/04", 1)] {
            now.insert(a.into(), Val::Int(v));
        }
        assert_eq!(sent(&now, "/config/gang/5/pan", 0, 1)[6..19], hex("2F 2F 0C 04 00 00 00 00 02 00 00 03 06")[..]);
        assert_eq!(sent(&now, "/config/gang/5/pan", 0, 1)[19..22], hex("0E 0F 00")[..]);
        // Out of a gang, or over to another: the old gang is told its shorter list first. A guess, so only with the switch.
        now.insert("/ch/11/config/linked".into(), Val::Int(5));
        let both = sent(&now, "/ch/11/config/linked", 1, 5);
        assert_eq!((both.len(), &both[6..21], both[33 + 9], both[33 + 17]), (66, &hex("2F 2F 0C 00 00 00 00 80 03 00 00 02 00 04 00")[..], 4, 4));
        assert!(unproven_value("/ch/11/config/linked", &Val::Int(1)) && !unproven_value("/ch/11/config/linked", &Val::Int(0)) && !unproven_value("/config/gang/5/pan", &Val::Int(1)) && !fixed("/ch/11/config/linked"));
        // More than 12 don't fit, and a gang above 8 isn't one.
        for ch in 20..32 {
            now.insert(format!("/ch/{ch}/config/linked"), Val::Int(2));
        }
        assert!(!sent(&now, "/ch/31/config/linked", 0, 2).is_empty());
        now.insert("/ch/40/config/linked".into(), Val::Int(2));
        assert!(sent(&now, "/ch/40/config/linked", 0, 2).is_empty() && sent(&now, "/ch/40/config/linked", 0, 9).is_empty());
        // The stereo pairs: all 24 bits, as MixPad sent them for inputs 1 and 2 with 41 to 48 already paired. Nothing while one isn't known.
        for i in [0, 20, 21, 22, 23] {
            now.insert(pair(i), Val::Int(1));
        }
        now.insert(pair(3), Val::Int(0));
        assert_eq!(sent(&now, "/config/stereo/in/01", 0, 1), hex("F7 01 01 0D 01 00 F0 00"));
        now.remove(&pair(9));
        assert!(sent(&now, "/config/stereo/in/01", 0, 1).is_empty() && !unproven("/config/stereo/in/01") && fixed("/-stat/rta/source"));
        // Stereo mixes, as MixPad sent them for a desk with 2 groups: group 1, auxes 1 to 3 and all matrices. Groups and auxes the desk doesn't have aren't known, and then exactly 12 are.
        for n in 1..=12u8 {
            now.insert(format!("/grp/{n:02}/config/stereo"), Val::Int((n == 1).into()));
            now.insert(format!("/bus/{n:02}/config/stereo"), Val::Int((n <= 3).into()));
        }
        for n in 1..=3 {
            now.insert(format!("/mtx/0{n}/config/stereo"), Val::Int(1));
        }
        assert!(sent(&now, "/bus/02/config/stereo", 0, 1).is_empty()); // 24 mixes: the state didn't say which ones there are
        for a in (3..=12).map(|n| format!("/grp/{n:02}/config/stereo")).chain((11..=12).map(|n| format!("/bus/{n}/config/stereo"))) {
            now.remove(&a);
        }
        assert_eq!(sent(&now, "/bus/02/config/stereo", 0, 1), hex("F7 01 01 0E 1D 70 00 00"));
        now.remove("/mtx/02/config/stereo");
        assert!(sent(&now, "/bus/02/config/stereo", 0, 1).is_empty() && !unproven("/bus/02/config/stereo") && !has("/mtx/04/config/stereo") && !has("/main/st/config/stereo"));
        // Read from a state: the pairs at its start, and what each gang shares further on.
        let mut p = vec![0u8; 97_376];
        for (at, mark) in MARKS {
            p[at..at + 4].copy_from_slice(&mark);
        }
        p[87_400..87_404].copy_from_slice(&PARTS[2].3);
        (p[STEREO], p[GANGS + 28], p[GANGS + 29], p[RECORDS + 308]) = (0x18, 0xa8, 0x09, 7);
        (p[88], p[90], p[91], p[93]) = (0xfd, 0x05, 0x02, 0x28);
        let all: HashMap<_, _> = state(&p, 12).unwrap().into_iter().collect();
        let read = |a: &str| all[a].clone();
        assert_eq!([read("/config/stereo/in/04"), read("/config/stereo/in/05"), read("/config/stereo/in/03"), read("/config/gang/8/eq"), read("/config/gang/8/dirout"), read("/config/gang/8/pan"), read("/config/gang/1/fader"), read("/ch/01/config/linked")],
            [1, 1, 0, 1, 1, 0, 0, 8].map(Val::Int));
        assert_eq!(["/grp/01/config/stereo", "/grp/02/config/stereo", "/bus/01/config/stereo", "/bus/02/config/stereo", "/bus/03/config/stereo", "/bus/10/config/stereo", "/mtx/01/config/stereo", "/mtx/02/config/stereo", "/mtx/03/config/stereo"].map(read),
            [1, 0, 1, 0, 1, 1, 1, 0, 1].map(Val::Int));
    }

    #[test]
    fn meters_are_read_and_rubbish_is_not() {
        let packet = |kind, words: Vec<u16>| frame(kind, &words.into_iter().flat_map(u16::to_le_bytes).collect::<Vec<_>>());
        let sets = |said: Vec<Said>| said.into_iter().map(|s| if let Said::Meters(b) = s { (b[0], b[4..].chunks(2).map(|c| f32::from(i16::from_le_bytes([c[0], c[1]])) / 256.0).collect::<Vec<_>>()) } else { panic!() }).collect::<Vec<_>>();
        let mut inputs = vec![0u16; 48 * 11];
        inputs[11] = 0x8000 + 18 * 256; // input 2 clips
        (inputs[11 + 8], inputs[11 + 9]) = (0x8000 - 20 * 256, 0x8000 - 6 * 256);
        let mut fx = false;
        let got = sets(meters(&packet(6, inputs), |a| a != "/ch/02/gate/on", 0, &mut fx));
        assert_eq!((got.len(), got[0].0, got[0].1.len(), got[0].1[1], got[0].1[0]), (2, 1, 48, 0.0, -128.0));
        assert_eq!((got[1].0, got[1].1.len(), got[1].1[2], got[1].1[3]), (2, 96, 0.0, -6.0)); // its gate is off
        let mut outputs = vec![0u16; 32 * 9];
        outputs[25 * 9 + 6] = 0x8000; // the right of LR
        let got = sets(meters(&packet(7, outputs.clone()), |_| true, 0, &mut fx));
        assert_eq!((got.len(), got[0].0, got[0].1.len(), got[0].1[25], got[0].1[24], got[0].1[32], fx), (2, 3, 38, -18.0, -128.0, -128.0, false));
        // With 2 groups those are the first two mixes, and aux 1 is the third. A longer packet also has the effects.
        outputs.resize(FX_METERS + 8 * 18, 0);
        (outputs[9 + 6], outputs[4 * 9 + 6], outputs[FX_METERS + 18 + 2], outputs[FX_METERS + 7 * 18 + 4]) = (0x8000 - 256, 0x8000 - 512, 0x8000 - 768, 0x8000 - 1024);
        let got = sets(meters(&packet(7, outputs), |_| true, 2, &mut fx));
        assert_eq!((got[0].1[0], got[0].1[20], got[0].1[25], got[1].0, got[1].1[1], got[1].1[4]), (-20.0, -128.0, -18.0, 5, -19.0, -128.0));
        assert_eq!((got[2].0, &got[2].1[2..4], got[3].0, got[3].1[15], got[3].1.len(), fx), (4, &[-21.0, -21.0][..], 6, -22.0, 16, true));
        fx = false;
        let mut buses = vec![0u16; 40 * 6];
        buses[37 * 6..][..6].copy_from_slice(&[0x7000, 0x8000, 0, 0x7800, 0xf000, 0xffff]); // FX send 2: the louder of two places, and what isn't a level
        let got = sets(meters(&packet(0x18, buses.clone()), |_| true, 0, &mut fx));
        assert!(meters(&packet(0x18, buses), |_| true, 0, &mut true).is_empty()); // not once the mixes' meters had the effects
        assert_eq!(got, [(4, vec![-128.0, -128.0, -26.0, -18.0, -128.0, -128.0, -128.0, -128.0])]);
        // Matrices 4 to 6 in a longer packet, and the spectrum: band 0 from word 320, band 1 from word 353, the last (60) from word 350.
        let mut six = vec![0u16; 19 * 18];
        (six[16 * 18 + 6], six[18 * 18 + 15]) = (0x8000 - 256, 0x8000 - 512);
        let got = sets(meters(&packet(7, six), |_| true, 0, &mut fx));
        assert_eq!((got[0].1.len(), got[0].1[32], got[0].1[37], got[0].1[33]), (38, -19.0, -20.0, -128.0));
        let mut bands = vec![0u16; 400];
        (bands[320], bands[353], bands[350], bands[382]) = (0x8000 + 18 * 256, 0x8000, 0x8000 - 256, 0x8000 - 512);
        let got = sets(meters(&packet(0x16, bands), |_| true, 0, &mut fx));
        assert_eq!((got[0].0, got[0].1.len(), got[0].1[0], got[0].1[2], got[0].1[99], got[0].1[97]), (SPECTRUM, 100, 0.0, -18.0, -19.0, -20.0));
        let mut keys = [0u8; 24];
        keys[4 + 3] = 1 << 3; // input 0x1b
        let lit: Vec<_> = meters(&frame(9, &keys), |_| true, 0, &mut fx).into_iter().filter_map(|s| if let Said::Value(a, Val::Int(1)) = s { Some(a) } else { None }).collect();
        assert_eq!(lit, ["/-stat/solosw/28"]);
        for bad in [&[][..], &[0x7f], &frame(6, &[0; 20]), &frame(7, &[0; 575]), &frame(9, &[]), &frame(0x18, &[0; 479]), &frame(0x16, &[0; 764]), &frame(6, &[0; 1056])[..1000]] {
            assert!(meters(bad, |_| true, 0, &mut fx).is_empty());
        }
    }

    #[test]
    fn an_output_can_be_fed_from_another_mix() {
        let sent = |i| write("/outputs/local/11/src", &Val::Int(i)).concat();
        assert_eq!((sent(1), sent(2)), (hex("F7 0B 0B 0D 68 0F 0A 1A"), hex("F7 0B 0B 0D 68 10 0A 1A"))); // main left and right
        assert_eq!((sent(3), sent(63), sent(79), sent(127)), (hex("F7 0B 0B 0D 58 0F 0A 1A"), hex("F7 0B 0B 0D 00 16 0A 1A"), hex("F7 0B 0B 0D 00 0F 0A 1A"), hex("F7 0B 0B 0D 00 11 0A 1A")));
        assert_eq!(feeds().count(), 132);
        for nothing in [0, -1, 133, 1000] {
            assert!(sent(nothing).is_empty()); // how to take a source away isn't known, and "something else" is only shown
        }
        // Outputs 13 to 16, the jacks A and B and AES, as SQ MixPad 1.6.1 sent them. Unproven, and so is setting any output to nothing.
        let to = |n: u8| write(&format!("/outputs/local/{n}/src"), &Val::Int(1)).concat();
        assert_eq!((to(13), to(16), to(17), to(18), to(19), to(20)), (hex("F7 0B 0B 0D 68 0F 0C 1A"), hex("F7 0B 0B 0D 68 0F 0F 1A"), hex("F7 0B 0B 0D 68 0F 20 1A"), hex("F7 0B 0B 0D 68 0F 21 1A"), hex("F7 0B 0B 0D 68 0F 28 1A"), hex("F7 0B 0B 0D 68 0F 29 1A")));
        assert!(!has("/outputs/local/21/src") && !has("/outputs/local/00/src") && !has("/outputs/slink/129/src") && !has("/outputs/me/41/src"));
        // The other kinds of outputs: the first and last SLink, personal mixer, USB and I/O Port output, and a USB output set to nothing.
        let far = |a: &str| write(a, &Val::Int(1)).concat()[6..].to_vec();
        assert_eq!([far("/outputs/slink/001/src"), far("/outputs/slink/128/src"), far("/outputs/me/01/src"), far("/outputs/me/40/src"), far("/outputs/usb/01/src"), far("/outputs/usb/32/src"), far("/outputs/io/001/src"), far("/outputs/io/128/src")],
            [[0, 0x1c], [0x7f, 0x1c], [0x14, 0x1b], [0x3b, 0x1b], [0, 0x1d], [0x1f, 0x1d], [0, 0x1e], [0x7f, 0x1e]].map(|x| x.to_vec()));
        assert_eq!(change("/outputs/usb/02/src", &Val::Int(3), &Val::Int(0)).concat(), hex("F7 0B 0B 0C 58 00 01 1D"));
        assert!(!unproven("/outputs/usb/01/src") && !unproven("/outputs/io/128/src") && !unproven("/outputs/me/01/src"));
        assert_eq!((message(8, &hex("15 0B 0D 68 10 01 1C"), 12), message(8, &hex("15 0B 0D 68 0F 15 1B"), 12)), (Some(Said::Value("/outputs/slink/002/src".into(), Val::Int(2))), Some(Said::Value("/outputs/me/02/src".into(), Val::Int(1)))));
        // Outputs 13 to 16 and AES are checked too: as an SQ-7, SQ MixPad 1.6.1 drew a changed state's places 12 to 15 and 28, 29 (hex) there.
        assert!(!unproven("/outputs/local/13/src") && !unproven("/outputs/local/16/src") && !unproven("/outputs/local/19/src") && !unproven("/outputs/local/20/src") && !fixed("/outputs/local/13/src"));
        // Nothing, for an input's direct out on a local output, as MixPad sent it.
        assert_eq!(change("/outputs/local/04/src", &feed_read(0, 0x0f), &Val::Int(0)).concat(), hex("F7 0B 0B 0C 00 00 03 1A"));
        assert_eq!((change("/outputs/local/01/src", &Val::Int(3), &Val::Int(0)).concat(), change("/outputs/local/02/src", &Val::Int(4), &Val::Int(0)).concat()), (hex("F7 0B 0B 0C 58 00 00 1A"), hex("F7 0B 0B 0C 58 00 01 1A")));
        assert!(change("/outputs/local/01/src", &Val::Int(133), &Val::Int(0)).is_empty() && change("/outputs/local/01/src", &Val::Int(0), &Val::Int(0)).is_empty()); // what feeds it isn't known
        assert_eq!(change("/outputs/local/11/src", &Val::Int(5), &Val::Int(2)), write("/outputs/local/11/src", &Val::Int(2)));
        assert_eq!((message(8, &hex("15 0B 0C 58 00 00 1A"), 12), message(8, &hex("15 0B 0D 68 10 21 1A"), 12)), (Some(Said::Value("/outputs/local/01/src".into(), Val::Int(0))), Some(Said::Value("/outputs/local/18/src".into(), Val::Int(2)))));
        for i in 1..=132 {
            let [.., strip, kind, n, _] = sent(i)[..] else { panic!() };
            assert_eq!((feed_read(strip, kind), n), (Val::Int(i), 10));
        }
        assert_eq!(message(8, &hex("15 0B 0D 68 10 00 1A"), 12), Some(Said::Value("/outputs/local/01/src".into(), Val::Int(2))));
        assert_eq!((message(8, &hex("15 0B 0D 68 10 0C 1A"), 12), message(8, &hex("15 0B 0D 68 10 0C 1A"), 14)), (None, Some(Said::Value("/outputs/local/13/src".into(), Val::Int(2)))));
        // Inputs 27 and 28 are linked: the right one is sent as input 27 with 10
        assert_eq!((message(8, &hex("0B 0B 0D 1A 0F 00 1A"), 12), message(8, &hex("0B 0B 0D 1A 10 01 1A"), 12)), (Some(Said::Value("/outputs/local/01/src".into(), Val::Int(79 + 26))), Some(Said::Value("/outputs/local/02/src".into(), Val::Int(79 + 27)))));
        assert_eq!(feed_read(47, 0x10), Val::Int(133));
        for (version, last) in [("01", 16), ("02", 18), ("03", 20), ("04", 16)] { // only the desk's own are counted: the message says 1A
            let mut d = Side::default();
            d.decode(&hex(&format!("7F 02 01 00 00 00 {version}")));
            let shown = (0..0x30u8).filter(|i| d.decode(&[0xf7, 0x15, 0x0b, 0x0d, 0x68, 0x0f, *i, 0x1a]).unwrap().len() == 1).count();
            assert_eq!(shown, last, "{version}");
        }
        let mut p = vec![0u8; 97_376];
        for (at, mark) in MARKS.iter().copied().chain([PREAMPS_END, (83_096, [10, 0xa5, 0xa5, 0xa5])]) {
            p[at..at + 4].copy_from_slice(&mark);
        }
        p[81_292..][..12].copy_from_slice(&hex("58 00 0F FE 05 00 01 FE 00 00 00 FE"));
        let at = |p: &[u8], n: &str| state(p, 14).unwrap().into_iter().find(|(a, _)| a == &format!("/outputs/local/{n}/src")).map(|(_, v)| v);
        assert_eq!((at(&p, "01"), at(&p, "02"), at(&p, "03")), (Some(Val::Int(3)), Some(Val::Int(133)), Some(Val::Int(0)))); // aux 1, one of the desk's own inputs, nothing
        // The automixers, as SQ MixPad 1.6.1 drew them: input 11 in the first place, input 12 in the second place of automixer 2. Without the mark before them, nothing.
        let member = |p: &[u8], n: &str| state(p, 14).unwrap().into_iter().find(|(a, _)| a == &format!("/config/automix/place/{n}")).map(|(_, v)| v);
        (p[89_904], p[89_907], p[90_020], p[90_045]) = (1, 2, 10, 11);
        assert_eq!(member(&p, "01"), None);
        p[89_900..89_904].copy_from_slice(&AUTOMIX.2);
        assert_eq!((member(&p, "01"), member(&p, "02"), member(&p, "26"), member(&p, "48")), (Some(Val::Int(11)), Some(Val::Int(0)), Some(Val::Int(12)), Some(Val::Int(0))));
        assert_eq!((write("/config/automix/place/25", &Val::Int(2)).concat(), write("/config/automix/place/02", &Val::Int(0)).concat()), (hex("F7 FF 16 0D 18 00 01 00"), hex("F7 FF 16 0E 01 00 00 00")));
        assert_eq!(message(8, &hex("16 16 0D 01 00 02 00"), 12), Some(Said::Value("/config/automix/place/02".into(), Val::Int(3))));
        // A place's own switch and level, where MixPad drew them from: place 3 on, place 2 at 3 dB.
        (p[89_912], p[89_922], p[89_923]) = (4, 0, 0x83);
        p[87_400..87_404].copy_from_slice(&PARTS[2].3);
        let read = |p: &[u8], a: &str| state(p, 14).unwrap().into_iter().find(|(x, _)| x == a).map(|(_, v)| v);
        assert_eq!((read(&p, "/config/automix/place/03/on"), read(&p, "/config/automix/place/02/on"), read(&p, "/config/automix/place/02/level")), (Some(Val::Int(1)), Some(Val::Int(0)), Some(Val::Float(0.6))));
        // Where an insert goes, as MixPad drew it: nowhere, then aux 1 to output 3 and back from socket 3, then a return from something else than the desk's own sockets.
        let bus = RECORDS + 88 * RECORD;
        assert_eq!(read(&p, "/bus/01/insert/patch"), Some(Val::Int(1)));
        p[bus + 28..][..4].copy_from_slice(&hex("02 00 01 FE"));
        p[bus + 40..][..4].copy_from_slice(&hex("02 00 01 FE"));
        assert_eq!(read(&p, "/bus/01/insert/patch"), Some(Val::Int(2 + 16 * 2 + 2)));
        p[bus + 30] = 4;
        assert_eq!(read(&p, "/bus/01/insert/patch"), Some(Val::Int(0)));
        p[bus + 28..][..4].fill(0);
        p[bus + 40..][..4].fill(0);
        // Another type of compressor is loaded from the library, also on the way back to peak. Between peak and RMS it is the old message, and a mix has no such message.
        let load = |a: &str, old: i32, new: i32| change(a, &Val::Int(old), &Val::Int(new)).concat();
        assert_eq!((load("/ch/02/dyn/det", 0, 7), load("/ch/01/dyn/det", 3, 0), load("/ch/01/dyn/det", 0, 1)), (hex("F7 FF 04 0C 01 01 27 00"), hex("F7 FF 04 0C 00 01 20 00"), hex("F7 38 13 0D 00 00 01 00")));
        assert_eq!((load("/main/st/dyn/det", 0, 9), load("/ch/01/dyn/det", 0, 10).len()), (hex("F7 FF 04 0C 68 01 29 00"), 0));
        // Both automixers' filter and whether they follow the faders, as MixPad sent them.
        assert_eq!((write("/config/automix/follow", &Val::Int(1)).concat(), ALL.get("/config/automix/hpf").map(|w| if let What::Desk(p) = w { p.kind.read(30_009) } else { None })), (hex("F7 FF 16 14 01 00 00 00"), Some(Kind::Hz(20., 20000.).read(30_009))));
        // The other types' dials, as MixPad sent them: a ducker's attack of 13.5 ms and its depth of 0 dB, a 16T's output of 1 dB.
        let dial = |a: &str, v: f32| { let Some(What::Set(p)) = ALL.get(a) else { panic!("{a}") }; (p.number, p.kind.out(&Val::Float(p.kind.read(v as u16).and_then(|v| if let Val::Float(f) = v { Some(f) } else { None }).unwrap())).unwrap()) };
        assert_eq!((dial("/ch/04/dyn/duck/attack", 24617.), dial("/ch/04/dyn/duck/depth", 32768.), dial("/ch/02/dyn/out", 35080.)), ((0x18, 24617), (0x1b, 32768), (0x23, 35080)));
        // The other types' dials are checked: SQ MixPad 1.6.1 drew a changed state with each of them where we read it. Not the Opto's recovery, which it wasn't seen sending.
        assert!(!unproven("/ch/04/dyn/duck/hold") && !unproven("/main/dyn/out") && !unproven("/ch/01/dyn/opto/burn") && !unproven("/ch/05/dyn/limiter/input") && !unproven("/ch/07/dyn/tronik/gain") && unproven("/ch/01/dyn/opto/recovery") && !unproven("/config/automix/place/01"));
        p[81_292 + 4 * 0x21..][..4].copy_from_slice(&hex("68 00 10 FE"));
        assert_eq!((at(&p, "14"), at(&p, "15"), at(&p, "17"), at(&p, "18")), (Some(Val::Int(0)), None, Some(Val::Int(0)), Some(Val::Int(2))));
        // A USB output is at place 236 of the table, and the first one for personal mixers at 64.
        p[81_292 + 4 * 236..][..4].copy_from_slice(&hex("68 00 0F FE"));
        p[81_292 + 4 * 64..][..4].copy_from_slice(&hex("58 00 0F FE"));
        let far = |a: &str| state(&p, 14).unwrap().into_iter().find(|(x, _)| x == a).map(|(_, v)| v);
        assert_eq!((far("/outputs/usb/01/src"), far("/outputs/me/01/src"), far("/outputs/slink/001/src")), (Some(Val::Int(1)), Some(Val::Int(3)), Some(Val::Int(0)))); // an SQ-6 has 14, and jack B plays the main mix's right side
        p[83_096] = 0;
        assert_eq!(at(&p, "01"), None); // another layout
    }

    #[test]
    fn mixes_that_arent_set_up_stay_empty() {
        let mut p = vec![0u8; 97_376];
        for (at, mark) in MARKS.iter().copied().chain([PREAMPS_END]) {
            p[at..at + 4].copy_from_slice(&mark);
        }
        let has = |p: &[u8]| {
            let all: HashMap<_, _> = state(p, 12).unwrap().into_iter().collect();
            ["/grp/02/eq/on", "/grp/03/config/name", "/bus/10/config/color", "/bus/11/talk", "/ch/01/mix/10/pre", "/ch/01/mix/11/pre", "/ch/01/mix/13/pre", "/mtx/06/eq/on"].map(|a| all.contains_key(a))
        };
        (p[61], p[65]) = (2, 10);
        assert_eq!(has(&p), [true, false, true, false, true, false, true, true]);
        (p[61], p[65]) = (12, 0);
        assert_eq!(has(&p), [true, true, false, false, false, false, true, true]);
        (p[61], p[65]) = (2, 9); // not 12 together, so these bytes mean something else
        assert_eq!(has(&p), [true; 8]);
    }

    #[test]
    fn a_scene_is_only_changed_by_a_message_that_makes_sense() {
        let edit = |v: Value| Edit::from(&serde_json::json!({ "scene": v }));
        let sent = |v| edit(v).map(|e| (e.select(), e.message()));
        assert_eq!(sent(serde_json::json!(["save", 1, "", "Song"])), Some((hex("F7 00 02 1B 00 00 FF FF"), hex("F7 00 02 0C 00 20 00 00"))));
        assert_eq!(sent(serde_json::json!(["delete", 256, "Old"])), Some((hex("F7 00 02 1B FF 00 FF FF"), hex("F7 00 02 17 FF 20 00 00"))));
        assert_eq!(edit(serde_json::json!(["rename", 3, "Old", " Song "])).unwrap().message(), hex("7F 08 18 00 00 00 00 02 18 02 40 00 00 53 6F 6E 67 00 00 00 00 00 00 00 00 00 00 00 00 00"));
        // Scenes 257 to 300 have the rest of their number in the byte with 20 or 40: scene 273 as SQ MixPad 1.6.1 stored it. Unproven, and 256 is not.
        assert_eq!(sent(serde_json::json!(["save", 273, "", "Song"])), Some((hex("F7 00 02 1B 10 01 FF FF"), hex("F7 00 02 0C 10 21 00 00"))));
        assert_eq!(sent(serde_json::json!(["delete", 300, "Old"])), Some((hex("F7 00 02 1B 2B 01 FF FF"), hex("F7 00 02 17 2B 21 00 00"))));
        assert_eq!(edit(serde_json::json!(["rename", 257, "Old", "Song"])).unwrap().message()[..13].to_vec(), hex("7F 08 18 00 00 00 00 02 18 00 41 00 00"));
        assert!(edit(serde_json::json!(["save", 257, "", "Song"])).unwrap().unproven() && !edit(serde_json::json!(["save", 256, "", "Song"])).unwrap().unproven());
        for bad in [
            serde_json::json!(["save", 0, "", "Song"]),
            serde_json::json!(["save", 301, "", "Song"]),
            serde_json::json!(["save", 1.5, "", "Song"]),
            serde_json::json!(["save", 1, null, "Song"]), // the page doesn't know yet what is there
            serde_json::json!(["save", 1, "", " "]),
            serde_json::json!(["save", 1, "", "12345678901234567"]),
            serde_json::json!(["save", 1, "", "Söng"]),
            serde_json::json!(["save", 1, ""]),
            serde_json::json!(["rename", 1, "", "Song"]),
            serde_json::json!(["delete", 1, ""]),
            serde_json::json!(["load", 1, "Old", "Song"]),
            serde_json::json!([]),
        ] {
            assert_eq!(edit(bad.clone()), None, "{bad}");
        }
        assert_eq!(message(8, &hex("02 02 1B 28 01 FF FF"), 12), Some(Said::Cursor(297)));
    }

    #[test]
    fn effects_scenes_and_the_audio_setup_are_read() {
        let mut p = vec![0u8; 97_376];
        for (at, mark) in MARKS.iter().copied().chain([PREAMPS_END, (83_096, [10, 0xa5, 0xa5, 0xa5]), (87_400, [13, 0xa5, 0xa5, 0xa5])]) {
            p[at..at + 4].copy_from_slice(&mark);
        }
        let mut put = |at: usize, bytes: &[u8]| p[at..at + bytes.len()].copy_from_slice(bytes);
        put(87_404, &[2, 0x23]); // slot 1: the tap delay, with 500 ms on the left
        put(87_406, b"Slap\0old");
        put(87_426, &500u16.to_le_bytes());
        put(87_404 + 154, &[2, 0x77]); // slot 2: something else
        put(89_868, &863u16.to_le_bytes());
        put(83_080, &[0, 0x80]);
        put(83_088, &[0b0100_0100]);
        put(36_828, &[3]);
        put(41_880 + 24, &[0, 0, 200, 0, 1]); // DCA 2 is blue
        put(41_880 + 24 + 11, b"Band");
        put(RECORDS + 16, &[9, 9, 9, 0, 0]); // a colour that is switched off
        put(RECORDS + 336 + 36, &[0, 0, 0x0d]); // input 2 is keyed from input 1
        put(RECORDS + 272, &[1]); // a soft knee, where a real SQ-5 had it
        let read = |p: &[u8]| state(p, 12).unwrap();
        let all = read(&p);
        assert!(all[..8].iter().all(|(a, _)| a.ends_with("/type")), "the controls would be forgotten again");
        let at = |a: &str| all.iter().find(|(x, _)| x == a).map(|(_, v)| v.clone());
        let is = |a: &str, want: f32| matches!(at(a), Some(Val::Float(v)) if (v - want).abs() < 0.001);
        assert_eq!((at("/fx/1/type"), at("/fx/2/type"), at("/fx/3/type"), at("/fx/1/name")), (Some(Val::Int(2)), Some(Val::Int(KINDS.len() as i32 + 1)), Some(Val::Int(0)), Some(Val::Text("Slap".into()))));
        assert_eq!(all.iter().filter(|(a, _)| a.contains("/par/")).map(|(a, _)| &a[..11]).collect::<std::collections::HashSet<_>>(), ["/fx/1/par/T"].into());
        assert!(is("/fx/1/par/TAPD/01", 495.0 / 2695.0) && is("/fx/tempo", 813.0 / 1950.0) && is("/config/pafl/level", 0.75));
        assert_eq!((at("/config/pafl/select"), at("/config/pafl/mix"), at("/config/pafl/additive"), at("/config/pafl/source")), (Some(Val::Int(1)), Some(Val::Int(1)), Some(Val::Int(0)), Some(Val::Int(3))));
        assert_eq!((at("/dca/2/config/color"), at("/dca/2/config/name"), at("/ch/01/config/color")), (Some(Val::Int(4)), Some(Val::Text("Band".into())), Some(Val::Int(0))));
        assert_eq!((at("/ch/01/dyn/keysrc"), at("/ch/02/dyn/keysrc")), (Some(Val::Int(0)), Some(Val::Int(1))));
        assert_eq!((at("/ch/01/dyn/knee"), at("/ch/02/dyn/knee")), (Some(Val::Int(1)), Some(Val::Int(0))));
        // Without its mark, each part stays empty and the rest goes on.
        for (mark, gone, stays) in [(87_400, "/fx/tempo", "/config/pafl/level"), (83_096, "/config/pafl/level", "/fx/tempo"), (PREAMPS_END.0, "/config/talk/gain", "/fx/1/type")] {
            let mut p = p.clone();
            p[mark] = 0;
            let has = |a: &str| read(&p).iter().any(|(x, _)| x == a);
            assert!(!has(gone) && has(stays), "{gone}");
        }
        assert!(read(&p[..41_880]).iter().all(|(a, _)| !a.starts_with("/dca/") && !a.starts_with("/fx/"))); // cut short is no crash
        let mut list = vec![2, 2, 0x21, 0, 0, 0, 0];
        list.resize(7 + 300 * 18, 0);
        list[7..13].copy_from_slice(b"\x01Gig\0x");
        list[7 + 299 * 18] = 1;
        let Some(Said::Values(names)) = message(8, &list, 12) else { panic!() };
        let name = |i: usize| (names[i].0.as_str(), names[i].1.clone());
        assert_eq!((names.len(), name(0), name(1), name(299)), (300, ("/-snap/01/name", Val::Text("Gig".into())), ("/-snap/02/name", Val::Text(String::new())), ("/-snap/300/name", Val::Text("No name".into()))));
        assert_eq!(message(8, &list[..5000], 12), None);
    }

    /// SQ_STATE=file cargo test real_state -- --ignored: a real desk's state, or its first 41,880 bytes. It belongs to another project, so it isn't in this one.
    #[test]
    #[ignore = "needs a file that isn't in this project"]
    fn a_real_state_reads_completely() {
        let file = std::env::var("SQ_STATE").expect("SQ_STATE=file");
        let mut p = std::fs::read(file).unwrap();
        (p[MIXES.0], p[MIXES.1]) = (0, 0); // so that the mixes that aren't set up are read too
        let all: HashMap<_, _> = state(&p, 14).unwrap().into_iter().collect();
        assert_eq!(ALL.keys().filter(|a| !all.contains_key(*a) && !["/headamp/", "/-stat/", "/-snap/", "/config/", "/fx/", "/dca/", "/outputs/"].iter().any(|b| a.starts_with(b)) && !a.ends_with("/pre")).collect::<Vec<_>>(), Vec::<&String>::new());
        // Set up like that on that desk: talkback to the 8 auxes, and the usual source for the solo bus
        assert_eq!((1..=12).map(|i| all[&format!("/bus/{i:02}/talk")].clone()).collect::<Vec<_>>(), (1..=12).map(|i| Val::Int((i <= 8).into())).collect::<Vec<_>>());
        assert_eq!((&all["/config/pafl/source"], &all["/ch/01/safe"], &all["/ch/01/dyn/keysrc"]), (&Val::Int(3), &Val::Int(0), &Val::Int(0)));
        for a in ["config/source", "dyn/thr", "dyn/ratio", "dyn/mgain", "dyn/attack", "dyn/release", "dyn/filter/f", "dyn/dry", "dyn/wet", "gate/filter/f", "eq/4/type"] {
            println!("{a}: {:?}", ["/ch/01", "/ch/16", "/ch/41", "/ch/47", "/grp/01", "/mtx/06"].map(|s| all.get(&format!("{s}/{a}"))));
        }
    }

    #[test]
    fn a_state_is_only_read_if_it_is_laid_out_as_we_know_it() {
        let mut p = vec![0u8; 97_376];
        assert_eq!(state(&p, 12), None);
        for (at, mark) in MARKS {
            p[at..at + 4].copy_from_slice(&mark);
        }
        p[RECORDS + 72 * RECORD..][..3].copy_from_slice(b"hhs");
        // This is how a real SQ-5 had them: the low band's width and type are one byte each.
        p[RECORDS + 72 * RECORD + 124..][..12].copy_from_slice(&hex("00 80 00 60 10 0B C5 79 1A 6D 0A 00"));
        p[RECORDS + 24..][..4].copy_from_slice(&hex("08 00 03 FE")); // USB 9
        p[RECORDS + 332] = 0xfb; // inverted and muted, and other bits that a real one had
        p[RECORDS + 336 + 332] = 0xfa;
        p[RECORDS + 316] = 0x81;
        p[43_520 + 300 + 3 * 6 + 4] = 3; // Ch 2 to aux 4: on and before the fader
        p[43_520 + 300 + 114 + 3 * 6 + 4] = 2;
        p[80_028 + 70 * 4..][..4].copy_from_slice(&hex("00 9E 01 00")); // SLink 12
        assert!(!state(&p, 12).unwrap().iter().any(|(a, _)| a.starts_with("/headamp/"))); // the mark after them is missing
        p[81_288..][..4].copy_from_slice(&PREAMPS_END.1);
        let all: HashMap<_, _> = state(&p, 12).unwrap().into_iter().collect();
        assert_eq!((&all["/grp/01/config/name"], &all["/grp/01/eq/1/type"], &all["/grp/01/eq/1/q"], &all["/grp/01/eq/2/q"]), (&Val::Text("hhs".into()), &Val::Int(2), &Val::Float(0.64), &Val::Float(0.4)));
        assert_eq!((&all["/headamp/050/gain"], &all["/headamp/050/phantom"], &all["/headamp/050/pad"], &all["/headamp/049/phantom"]), (&Val::Float(0.5), &Val::Int(1), &Val::Int(0), &Val::Int(0)));
        assert_eq!((&all["/ch/02/mix/04/pre"], &all["/ch/02/mix/16/pre"], &all["/ch/02/mix/03/pre"]), (&Val::Int(1), &Val::Int(0), &Val::Int(0)));
        assert_eq!((&all["/ch/01/preamp/invert"], &all["/ch/02/preamp/invert"], &all["/ch/01/grp/dca"], &all["/ch/01/insert/on"]), (&Val::Int(1), &Val::Int(0), &Val::Int(0x81), &Val::Int(1)));
        assert_eq!((&all["/ch/01/config/source"], &all["/ch/02/config/source"]), (&Val::Int(38 + 128 + 9), &Val::Int(0)));
        assert_eq!(state(&p[..41_878], 12), None);
    }
}
