//! The second connection of an older Allen & Heath Qu, on TCP port 51326, the one that Qu-Pad uses. Only what MIDI can't do goes there: which inputs are linked and the names of the scenes are read, and the ducker of an input and the preset of an effect unit are read and set. Nothing else is ever sent.
//! Allen & Heath publishes nothing about it. The facts were measured on a Qu-SB by frnno967/qu-sb-remote: see docs/desks/quold.md, "Qu-Pad's connection". The pretend desk is test/fake-quoldside.mjs.

use super::{SidePlan, Val, sqside::Said};
use std::time::Duration;

/// The whole state (02) and the list of scenes (0F). It changes nothing.
const ASK: [u8; 12] = [0x7f, 4, 2, 0, 2, 0, 0x7f, 4, 2, 0, 0x0f, 0];
pub static PLAN: SidePlan = SidePlan {
    new: |port| Box::new(Side { port, ..Side::default() }),
    ask: &ASK,
    // As often as the program that this comes from. The answers are also how we notice that the desk is still there.
    look: Duration::from_millis(1500),
    // The desk takes several apps, so there is no place to leave free for long.
    again: Duration::from_secs(10),
    stated: |a| !a.starts_with("/-snap/"),
    scenes: false,
    full: SILENT,
    strange: "This desk keeps its settings in an order that OpenFOH doesn’t know, probably because of its model or firmware. So linked inputs, the ducker, effect presets and the names of scenes aren’t there. Everything else works.",
    silent: SILENT,
};
const SILENT: &str = "The desk’s second connection (port 51326) doesn’t answer, so linked inputs, the ducker, effect presets and the names of scenes aren’t there. Everything else works.";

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
/// "/fx/3/type" gives unit 3.
fn unit(addr: &str) -> Option<usize> {
    let n = addr.strip_prefix("/fx/")?.strip_suffix("/type")?;
    n.parse().ok().filter(|i| (1..=UNITS).contains(i) && n.len() == 1)
}
pub fn has(addr: &str) -> bool {
    let number = |start, end| addr.strip_prefix(start).and_then(|a| a.strip_suffix(end)).and_then(|n| n.parse::<usize>().ok().filter(|i| format!("{i:02}") == n)).unwrap_or(0);
    (1..=INPUTS).contains(&number("/ch/", "/config/linked")) || (1..=SCENES).contains(&number("/-snap/", "/name")) || writable(addr)
}
pub fn writable(addr: &str) -> bool {
    ducker(addr).is_some() || unit(addr).is_some()
}
/// Every message is F7 and 8 bytes, and gets no answer: the state tells how it went.
pub fn write(addr: &str, v: &Val) -> Vec<Vec<u8>> {
    if let (Some(n), Val::Int(preset @ 0..=82)) = (unit(addr), v) {
        return vec![vec![0xf7, 0x11, 0x11, 0x09, 0, n as u8 - 1, 0, *preset as u8, 0]];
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
}
impl super::Side for Side {
    fn open(&self) -> Vec<u8> {
        [&[0x7f, 0, 2, 0][..], &self.port.to_le_bytes()].concat()
    }
    fn alive(&mut self) -> (Vec<u8>, Option<(u16, Vec<u8>)>) {
        (vec![], Some((self.theirs, vec![0x7f, 0x25, 0, 0])))
    }
    fn meters(&self, _packet: &[u8], _on: &dyn Fn(&str) -> bool) -> Vec<Said> {
        vec![] // MIDI has them too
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
                (0x06, _) => said.push(Said::State(state(p))),
                (0x16, [1, 0, list @ ..]) => said.extend(names(list)),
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
    for (i, r) in p.chunks(RECORD).skip(1).take(INPUTS).enumerate() {
        // All of an input's ducker or nothing: one impossible value means that the others can't be trusted either.
        let own: Option<Vec<_>> = DUCKER.iter().map(|(name, at, _, kind)| Some((format!("/ch/{:02}/duck/{name}", i + 1), kind.read(&r[*at..])?))).collect();
        all.extend(own.unwrap_or_default());
    }
    for n in 0..UNITS {
        let name = &p[UNIT_AT + UNIT * n..][..20];
        let name = &name[..name.iter().position(|c| *c == 0).unwrap_or(20)];
        // One more than the list has: something that isn't one of the maker's, like a preset of the user's.
        let preset = PRESETS.iter().position(|p| p.as_bytes() == name).unwrap_or(PRESETS.len());
        all.push((format!("/fx/{}/type", n + 1), Val::Int(preset as i32)));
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
        p[UNIT_AT + UNIT..][..4].copy_from_slice(b"Mine");
        let said = Side::default().decode(&long(6, &p)).unwrap();
        let [Said::State(Some(all))] = &said[..] else { panic!() };
        let of = |a: &str| all.iter().find(|(x, _)| x == a).map(|(_, v)| v.clone());
        let near = |a: &str, want: f32| matches!(of(a), Some(Val::Float(n)) if (n - want).abs() < 0.001);
        assert_eq!([of("/ch/03/duck/on"), of("/ch/03/duck/slot"), of("/ch/03/duck/gang"), of("/ch/03/duck/src")], [1, 1, 0, 47].map(|n| Some(Val::Int(n))));
        assert!(near("/ch/03/duck/thr", 0.4) && near("/ch/03/duck/depth", 1. / 3.) && near("/ch/03/duck/attack", (275f32 / 20.).ln() / 30f32.ln()) && near("/ch/03/duck/hold", (200f32 / 40.).ln() / 250f32.ln()) && near("/ch/03/duck/release", (800f32 / 250.).ln() / 20f32.ln()));
        // An input whose numbers the desk can't mean has no ducker here, and a preset that isn't the maker's is the one after the last.
        assert_eq!([of("/ch/04/duck/on"), of("/fx/4/type"), of("/fx/2/type"), of("/fx/1/type"), of("/fx/5/type")], [None, Some(Val::Int(20)), Some(Val::Int(83)), Some(Val::Int(83)), None]);

        // What is sent gives the same bytes back.
        for (a, v, bytes) in [("/ch/03/duck/thr", Val::Float(0.4), [0x44, 0x44, 0x09, 0, 2, 0, 0x00, 0x5c]), ("/ch/03/duck/attack", Val::Float((275f32 / 20.).ln() / 30f32.ln()), [0x44, 0x44, 0x0b, 0, 2, 0, 0x98, 0x7e]),
            ("/ch/32/duck/src", Val::Int(84), [0x44, 0x44, 0x0e, 0, 31, 0, 84, 0]), ("/ch/01/duck/slot", Val::Int(1), [0x47, 0x47, 0x06, 0, 0, 0, 1, 0]), ("/ch/01/duck/gang", Val::Int(1), [0x44, 0x44, 0x08, 0, 0, 0, 1, 0]),
            ("/ch/01/duck/depth", Val::Float(1.), [0x44, 0x44, 0x0a, 0, 0, 0, 0x00, 0xbc]), ("/fx/4/type", Val::Int(20), [0x11, 0x11, 0x09, 0, 3, 0, 20, 0]), ("/fx/1/type", Val::Int(82), [0x11, 0x11, 0x09, 0, 0, 0, 82, 0])] {
            assert_eq!(write(a, &v), [[&[0xf7][..], &bytes].concat()], "{a}");
        }
        for (a, v) in [("/fx/1/type", Val::Int(83)), ("/fx/1/type", Val::Int(-1)), ("/fx/5/type", Val::Int(1)), ("/fx/01/type", Val::Int(1)), ("/fx/1/type", Val::Float(0.5)), ("/ch/01/duck/src", Val::Int(75)), ("/ch/01/duck/src", Val::Int(85)),
            ("/ch/01/duck/on", Val::Int(2)), ("/ch/01/duck/thr", Val::Float(1.01)), ("/ch/01/duck/thr", Val::Float(f32::NAN)), ("/ch/01/duck/thr", Val::Int(1)), ("/ch/33/duck/on", Val::Int(1)), ("/st/01/duck/on", Val::Int(1)),
            ("/ch/01/duck/other", Val::Int(1)), ("/ch/01/config/linked", Val::Int(1)), ("/-snap/01/name", Val::Text("x".into()))] {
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
