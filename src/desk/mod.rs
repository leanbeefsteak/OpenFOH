//! What OpenFOH needs to know about a mixer family. Everything shared (cache, retries, late moves, dropouts, browsers) is in main.rs.
//! To add a family: write a file here, add it to `FAMILIES`, and add its screens in ui/. See docs/ADDING-DESKS.md.
//!
//! Every family uses the same names for settings, the X32's: /ch/01/mix/fader. A desk that calls it something else translates here.
//! Numbers run from 0 to 1 on the page's scale. Fader levels follow `level_to_db`.

mod cq;
mod cqside;
mod digico;
mod dlive;
mod osc;
mod qu;
mod quold;
mod quoldside;
mod sq;
pub mod sqside;
mod tiny;
mod wing;
mod x32;
mod xair;
mod yamaha;

use serde_json::{Value, json};
use sqside::{Edit, Said};
use std::time::Duration;

/// The first one is what the program starts as.
const FAMILIES: &[fn() -> Box<dyn Desk>] = &[
    || Box::new(x32::X32),
    || Box::new(xair::XAir),
    || Box::<sq::Sq>::default(),
    || Box::new(sq::Sq::qu()),
    || Box::new(sq::Sq::cq()),
    || Box::<dlive::Dlive>::default(),
    || Box::<quold::Quold>::default(),
    || Box::<yamaha::Yamaha>::default(),
    || Box::<wing::Wing>::default(),
    || Box::<digico::Digico>::default(),
    || Box::<tiny::Tiny>::default(),
];

pub fn all() -> impl Iterator<Item = Box<dyn Desk>> {
    FAMILIES.iter().map(|new| new())
}
pub fn named(family: &str) -> Option<Box<dyn Desk>> {
    all().find(|d| d.family() == family)
}
pub fn first() -> Box<dyn Desk> {
    FAMILIES[0]()
}

/// Allen & Heath desks on TCP answer a search on this UDP port with their name. Each listens for a word of its own.
pub const FINDER: u16 = 51320;
pub const FINDS: [&str; 3] = ["SQ Find", "CQ Find", "QU Find"];

/// Name, model and family of the desk that sent this answer, such as "SQ-5" or "CQ12T_2225".
/// Whether a desk stays silent on another one's word is unknown, so only the name decides.
pub fn found(answer: &[u8]) -> Option<(String, String, &'static str)> {
    let text = std::str::from_utf8(answer).ok()?.trim_end_matches('\0');
    if text.len() > 40 || !text.bytes().all(|b| b.is_ascii_graphic() || b == b' ') {
        return None;
    }
    let (model, name) = text.split_once('_').unwrap_or((text, ""));
    let family = match (model.get(..2)?.to_ascii_uppercase().as_str(), model[2..].trim_start_matches('-')) {
        ("SQ", rest) if rest.starts_with(|c: char| c.is_ascii_digit()) => "sq",
        ("CQ", rest) if rest.starts_with(|c: char| c.is_ascii_digit()) => "cq",
        ("QU", "5" | "6" | "7") => "qu",
        ("QU", rest) if ["16", "24", "32", "PAC", "SB"].contains(&rest.to_ascii_uppercase().as_str()) => "quold",
        _ => return None,
    };
    Some((name.into(), model.into(), family))
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Port {
    Udp(u16),
    /// Can't be asked who it is before it is connected. It is reached by its address and the family the person picked. If nothing arrives for 2 seconds
    /// the connection is made again, because TCP would otherwise deliver old moves late.
    Tcp(u16),
}

pub trait Desk: Send {
    /// Short name, the same as in ui/schema.js.
    fn family(&self) -> &'static str;
    fn port(&self) -> Port;
    /// Its messages may come from another port than the one it listens to. Only counts once a person has picked this family.
    fn any_source(&self) -> bool {
        false
    }

    /// Asks who is there. Sent to unknown addresses, so it must never change anything. Also sent every 400 ms while connected:
    /// without any answer for 5 seconds the mixer counts as gone.
    fn probe(&self) -> Vec<Vec<u8>>;
    /// Sent every 2 seconds while connected, for subscriptions that run out.
    fn keep_alive(&self) -> Vec<Vec<u8>> {
        vec![]
    }
    /// Asks for every setting at once, on connecting and whenever everything may have changed. For desks where `read` gives None.
    fn read_all(&self) -> Vec<Vec<u8>> {
        vec![]
    }
    /// Asks for one setting, or None if this desk can't be asked for just one. Then it must report every change made by others.
    fn read(&self, addr: &str) -> Option<Vec<u8>>;
    fn write(&self, addr: &str, v: &Val) -> Vec<Vec<u8>>;
    /// What the mixer sent. With UDP this is one packet. With TCP it can be half a message or several, so keep the rest in self.
    /// None: not something this family sends.
    fn decode(&mut self, bytes: &[u8]) -> Option<Vec<Event>>;

    /// Settings a browser may change. Leave out scene load and delete, console preferences, network, firmware and shutdown.
    fn writable(&self, addr: &str) -> bool;
    /// Settings a browser may see. Values with other names are ignored.
    fn readable(&self, addr: &str) -> bool {
        self.writable(addr)
    }
    fn longest_name(&self) -> usize;
    /// How many settings to ask for every 10 ms.
    fn reads_per_tick(&self) -> usize {
        15
    }

    /// Does the mixer change `other` by itself when `changed` changes? Then it is read again.
    fn also_changes(&self, _changed: &str, _other: &str) -> bool {
        false
    }
    /// This setting is reached through others, starting with what this gives. While those are being read again it may belong to something else, so it isn't changed.
    fn decided_by(&self, _addr: &str) -> Option<&'static str> {
        None
    }
    /// Settings starting with this mean something else once `changed` changes: the controls of a newly loaded effect.
    fn replaces(&self, changed: &str) -> Option<String> {
        changed.strip_suffix("/type").filter(|a| a.starts_with("/fx/")).map(|slot| format!("{slot}/par/"))
    }
    /// Linking a stereo pair makes the mixer copy settings from one side to the other without telling us.
    fn is_link(&self, addr: &str) -> bool {
        addr.strip_prefix("/config/").and_then(|r| r.split('/').next()).is_some_and(|k| k.ends_with("link"))
    }

    /// This desk also has a second connection, like the one in sqside.rs. The program then opens it beside the first one, which works on without it.
    fn side(&self) -> Option<&'static SidePlan> {
        None
    }
    /// Is this a control whose message was only read in the maker's own app or firmware, and never seen at work? It is only sent once the user has asked for such controls.
    fn unproven(&self, _addr: &str) -> bool {
        false
    }
    /// The same for one value of a control that is proven otherwise.
    fn unproven_value(&self, _addr: &str, _old: &Val, _new: &Val) -> bool {
        false
    }
    /// An unproven control whose question is a guess too, and close to a message that changes something. It isn't even asked for until the user has asked for such controls.
    fn unproven_read(&self, _addr: &str) -> bool {
        false
    }
    /// A change to a stored scene that is a guess on this desk: what to tell the user when it is held back. Only the SQ's second connection has one.
    fn unproven_edit(&self, edit: &Edit) -> Option<&'static str> {
        self.side().filter(|plan| std::ptr::eq(*plan, &sqside::PLAN) && edit.unproven()).map(|_| sqside::SCENE_UNPROVEN)
    }
    /// Does this setting go over that second connection? Then `read` gives None for it, and `write` gives messages for that connection only.
    fn on_side(&self, _addr: &str) -> bool {
        false
    }
    /// What the second connection says about this setting only counts once the first one has told this other one: the model may not have that strip.
    fn told_by(&self, _addr: &str) -> Option<String> {
        None
    }
    /// As `write`, for a desk where it matters what the setting was before. `look` gives any other setting as it is now.
    fn change(&self, addr: &str, _old: &Val, new: &Val, _look: &dyn Fn(&str) -> Option<Val>) -> Vec<Vec<u8>> {
        self.write(addr, new)
    }

    /// Meters that go to a UDP port of their own once they are asked for over TCP: the TCP port, what to send there (at first, and then every 2 seconds),
    /// and what one UDP packet says, as in `Event::Meters`.
    fn meter_port(&self) -> Option<u16> {
        None
    }
    fn ask_meters(&self, _to: u16, _first: bool) -> Vec<u8> {
        vec![]
    }
    fn meters(&self, _packet: &[u8]) -> Vec<Vec<u8>> {
        vec![]
    }

    /// Scenes, snapshots and the like, from the browser's message. Check everything in it: it comes from the network.
    fn order(&self, _msg: &Value) -> Option<Order> {
        None
    }
    /// A list whose items move when one is added or deleted, by the start of its addresses.
    fn list(&self) -> Option<&'static str> {
        None
    }
    /// For a setting of an item in that list: the address that says which item it is.
    fn list_item(&self, _addr: &str) -> Option<String> {
        None
    }
}

/// How the program treats the second connection of a family.
pub struct SidePlan {
    /// For one connection. The port is where the desk should send the meters by UDP, or 0 for nowhere.
    pub new: fn(port: u16) -> Box<dyn Side>,
    /// Asks for the whole state, and changes nothing.
    pub ask: &'static [u8],
    /// How often the whole state is read again, for what the desk changes without a word.
    pub look: Duration,
    /// So long we wait after a failure.
    pub again: Duration,
    /// The whole state has this setting, so if it's missing there, nobody knows it any more.
    pub stated: fn(&str) -> bool,
    /// The desk has a list of scenes there that can be changed: this asks for it. Empty: it has none.
    pub scenes: &'static [u8],
    /// What a moved control of an effect is: the slot, the kind of effect there as the page has it, the control's number and its value.
    pub effect: fn(u8, &Val, u8, u16) -> Option<(String, Val)>,
    /// For a desk that takes a change to a scene by its number alone: the message, or None if it can't do that one.
    /// Without this the scene is first chosen in the desk's own list, as the SQ needs it.
    pub direct: Option<fn(&Edit) -> Option<Vec<u8>>>,
    /// Such a desk only counts an empty scene as stored once it has a name, so a new scene is named before it is stored.
    pub named_first: bool,
    /// What the user reads when the desk doesn't take us, when its state isn't laid out as we know it, and when nothing answers.
    pub full: &'static str,
    pub strange: &'static str,
    pub silent: &'static str,
}
/// One second connection while it lasts. `Said::State` ends its opening.
pub trait Side: Send {
    /// The first message.
    fn open(&self) -> Vec<u8>;
    /// Reads what comes in, which can be cut anywhere, and answers the opening. None: this can't be the desk's language.
    fn decode(&mut self, bytes: &[u8]) -> Option<Vec<Said>>;
    /// A message of ours on its way out, for what only this connection knows. None: it can't be sent now.
    fn out(&mut self, bytes: Vec<u8>) -> Option<Vec<u8>> {
        Some(bytes)
    }
    /// Sent every second once it is open. The second part goes to that UDP port of the desk.
    fn alive(&mut self) -> (Vec<u8>, Option<(u16, Vec<u8>)>);
    /// One UDP packet of the meters. `on` says if a switch is on.
    fn meters(&mut self, packet: &[u8], on: &dyn Fn(&str) -> bool) -> Vec<Said>;
}

#[derive(Debug, PartialEq)]
pub enum Event {
    /// The answer to `probe`. This is what makes a mixer count as connected.
    Who { name: String, model: String },
    /// Something of this family answered, but not a model we know. This is what it calls itself. It stays unconnected.
    Stranger(String),
    Value(String, Val),
    /// For the browser: 4 bytes (meter set, number format, two empty), then the levels. Format 0: little-endian floats, where 1 is 0 dB.
    /// Format 1: 16-bit dB × 256. The spectrum is always the second kind.
    Meters(Vec<u8>),
    /// An order was carried out, or not.
    Done(&'static str, bool),
    /// Everything may have changed. `hold`: moves are refused until it is read again, because the mixer sends new values by itself.
    Reload { hold: bool },
}

#[derive(Debug, PartialEq)]
pub struct Order {
    /// Sent before `only_if` is asked, for desks that are told in two messages what to do. If it isn't so afterwards, the browser hears that it failed.
    pub first: Vec<Vec<u8>>,
    pub send: Vec<Vec<u8>>,
    /// Only send it if these addresses still have these values on the mixer.
    pub only_if: Vec<(String, Value)>,
    pub then: Then,
}
#[derive(Debug, PartialEq)]
pub enum Then {
    /// As `Event::Reload`, and moves made on the old values are refused.
    Reload { hold: bool },
    ReadAgain(Vec<String>),
    /// The items of `Desk::list` move.
    ListMoves,
    /// The rest only goes out once the mixer says that these addresses have these values. A message can get lost, and the next one must not act without it.
    Confirm { only_if: Vec<(String, Value)>, send: Vec<Vec<u8>> },
}

#[derive(Clone, Debug, PartialEq)]
pub enum Val {
    Int(i32),
    Float(f32),
    Text(String),
}
impl Val {
    pub fn to_json(&self) -> Value {
        match self {
            Val::Int(i) => json!(i),
            Val::Float(f) => json!(f),
            Val::Text(s) => json!(s),
        }
    }
    /// Accept a browser value only if it has the type the mixer itself reported for that address.
    pub fn same_type(&self, v: &Value, longest: usize) -> Option<Val> {
        match self {
            Val::Int(_) => Some(Val::Int(i32::try_from(v.as_i64()?).ok()?)),
            Val::Float(_) => Some(Val::Float((v.as_f64()? as f32).clamp(0.0, 1.0))),
            Val::Text(_) => Some(Val::Text(plain(v, longest)?)),
        }
    }
}

/// Mixers only know plain ASCII.
pub fn plain(v: &Value, max: usize) -> Option<String> {
    Some(v.as_str()?.chars().filter(|c| (' '..='~').contains(c)).take(max).collect())
}
pub fn plain_address(a: &str) -> bool {
    a.len() < 48 && a.bytes().all(|b| b.is_ascii_alphanumeric() || b"/-.".contains(&b))
}

/// The page's fader scale, the same as `level` in ui/schema.js. Below −90 dB is off.
pub fn level_to_db(v: f32) -> f32 {
    match v {
        v if v <= 0.0 => f32::NEG_INFINITY,
        v if v >= 0.5 => v * 40.0 - 30.0,
        v if v >= 0.25 => v * 80.0 - 50.0,
        v if v >= 0.0625 => v * 160.0 - 70.0,
        v => v * 480.0 - 90.0,
    }
}
pub fn db_to_level(d: f32) -> f32 {
    let v = match d {
        d if d >= -10.0 => (d + 30.0) / 40.0,
        d if d >= -30.0 => (d + 50.0) / 80.0,
        d if d >= -60.0 => (d + 70.0) / 160.0,
        d => (d + 90.0) / 480.0,
    };
    v.clamp(0.0, 1.0)
}

/// The point on the straight lines through `points`, which count up: a maker's table of levels.
fn along(points: impl Iterator<Item = (f32, f32)>, x: f32) -> f32 {
    let mut last: Option<(f32, f32)> = None;
    for (a, b) in points {
        if x <= a {
            return last.map_or(b, |(a0, b0)| b0 + (b - b0) * (x - a0) / (a - a0));
        }
        last = Some((a, b));
    }
    last.map_or(0.0, |(_, b)| b)
}

/// The other half of a possible stereo pair: /ch/03/x <-> /ch/04/x, /bus/3/x <-> /bus/4/x on the X Air.
/// X32 preamps count from 0 and have three digits: /headamp/000/x <-> /headamp/001/x.
pub fn pair_of(a: &str) -> Option<String> {
    let mut p: Vec<String> = a.split('/').map(String::from).collect();
    let width = p.get(2)?.len();
    if p[1] == "headamp" && width == 3 {
        p[2] = format!("{:03}", p.get(2)?.parse::<u8>().ok()? ^ 1);
        return Some(p.join("/"));
    }
    if !matches!(p[1].as_str(), "ch" | "auxin" | "fxrtn" | "bus" | "mtx" | "headamp") {
        return None;
    }
    let n = p.get(2)?.parse::<u8>().ok().filter(|n| (1..99).contains(n))?;
    p[2] = format!("{:0width$}", if n % 2 == 1 { n + 1 } else { n - 1 });
    Some(p.join("/"))
}

/// How the addresses of the two strips start that this switch links: /config/buslink/1-2 gives /bus/1/ and /bus/01/, because the X Air writes the first and the X32 the second.
pub fn linked_strips(link: &str) -> Vec<String> {
    let Some((kind, pair)) = link.strip_prefix("/config/").and_then(|l| l.split_once("link/")) else { return vec![] };
    let kind = match kind {
        "aux" => "auxin",
        "fx" => "fxrtn",
        k => k,
    };
    pair.split('-').flat_map(|n| [format!("/{kind}/{n}/"), format!("/{kind}/{n:0>2}/")]).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_name_in_the_answer_decides_the_family() {
        let of = |s: &str| found(s.as_bytes()).map(|(name, model, family)| format!("{family}|{model}|{name}"));
        for (answer, want) in [("SQ-5", "sq|SQ-5|"), ("SQ7+", "sq|SQ7+|"), ("CQ12T_2225", "cq|CQ12T|2225"), ("Qu-16", "quold|Qu-16|"), ("QU-Pac\0", "quold|QU-Pac|"), ("Qu-SB", "quold|Qu-SB|"), ("Qu-5", "qu|Qu-5|")] {
            assert_eq!(of(answer).as_deref(), Some(want));
            assert!(named(want.split('|').next().unwrap()).is_some());
        }
        let long = format!("SQ-5_{}", "x".repeat(40));
        // The words themselves too: a search can come back to the computer that sent it.
        for bad in ["", "S", "SQ", "SQ Find", "CQ Find", "QU Find", "Qu-50", "dLive", "SQ-5\n", "é5", "Sé5", &long] {
            assert_eq!(of(bad), None, "{bad}");
        }
        assert_eq!(found(&[0xff, 0x51]), None);
    }

    #[test]
    fn a_link_is_between_two_strips() {
        assert_eq!(linked_strips("/config/buslink/1-2"), ["/bus/1/", "/bus/01/", "/bus/2/", "/bus/02/"]);
        assert_eq!(linked_strips("/config/auxlink/7-8")[1], "/auxin/07/");
        assert_eq!(linked_strips("/config/fxlink/1-2")[1], "/fxrtn/01/");
        assert!(linked_strips("/config/linkcfg/eq").is_empty() && linked_strips("/ch/03/config/amp").is_empty());
    }

    #[test]
    fn families_have_their_own_name_and_port() {
        let known: Vec<_> = all().map(|d| (d.family(), format!("{:?}", d.port()))).collect();
        for (i, a) in known.iter().enumerate() {
            // On TCP the person picks the family, so two may share a port. On UDP the port is what tells them apart.
            assert!(known[..i].iter().all(|b| a.0 != b.0 && (a.1 != b.1 || a.1.starts_with("Tcp"))), "{a:?}");
        }
    }

    #[test]
    fn faders_follow_the_pages_scale() {
        for (v, db) in [(1.0, 10.0), (0.75, 0.0), (0.5, -10.0), (0.25, -30.0), (0.0625, -60.0)] {
            assert_eq!((level_to_db(v), db_to_level(db)), (db, v));
        }
        assert_eq!((level_to_db(0.0), db_to_level(f32::NEG_INFINITY), db_to_level(20.0)), (f32::NEG_INFINITY, 0.0, 1.0));
    }

    /// Every family is asked, because an address one of them doesn't know could still do harm on another.
    #[test]
    fn nothing_dangerous_can_be_written_on_any_desk() {
        for bad in ["/-show/showfile/cue/012/numb", "/-show/showfile/cue/12/scene", "/-show/showfile/cue/*/scene", "/-show/showfile/cue/012/scene/x", "/-show/showfile/snippet/001/channels", "/-show/showfile/scene/001/safes", "/rename", "/add",
            "/load", "/save", "/-action/goscene", "/-show/showfile/show/name", "/-show/showfile/scene/001/name", "/delete", "/shutdown", "/-prefs/ip/addr/0", "/-prefs/hardmute", "/-prefs/rta/source", "/-stat/rtasourcex", "/-ha/00/index", "/", "/ch/*/mix/on", "/ch/01 x"] {
            assert!(all().all(|d| !d.writable(bad)), "{bad}");
        }
        for bad in ["/-snap/07/name", "/-snap/index", "/-snap/name", "/-snap/load", "/-snap/save", "/-snap/delete", "/-action/initall", "/-prefs/lan/mode", "/-snapstore/01/scope"] {
            assert!(all().all(|d| !d.writable(bad)), "{bad}");
        }
    }

    /// Whatever arrives, a desk's decoder may ignore it but must not crash.
    #[test]
    fn broken_messages_are_survived() {
        for mut d in all() {
            for len in 0..80 {
                for start in [&b"/xinfo\0\0,ssss\0\0\0"[..], b"/meters/1\0\0\0,b\0\0", b"\n\n \n", b"\xff\xfe\n", b""] {
                    let bytes: Vec<u8> = start.iter().copied().chain((0..len).map(|i| (i * 37) as u8)).collect();
                    d.decode(&bytes);
                }
            }
        }
    }

    #[test]
    fn browser_values_must_match_the_mixers_type() {
        let f = Val::Float(0.0);
        assert_eq!(f.same_type(&json!(1), 12), Some(Val::Float(1.0))); // JavaScript writes 1.0 as 1
        assert_eq!(f.same_type(&json!(7.5), 12), Some(Val::Float(1.0)));
        assert_eq!(f.same_type(&json!("1"), 12), None);
        assert_eq!(Val::Int(0).same_type(&json!(0.5), 12), None);
        assert_eq!(Val::Int(0).same_type(&json!(5_000_000_000i64), 12), None);
        assert_eq!(Val::Text(String::new()).same_type(&json!("Käse\nlong name here"), 12), Some(Val::Text("Kselong name".into())));
    }

    #[test]
    fn stereo_partner() {
        assert_eq!(pair_of("/ch/01/mix/fader").as_deref(), Some("/ch/02/mix/fader"));
        assert_eq!(pair_of("/bus/16/eq/1/g").as_deref(), Some("/bus/15/eq/1/g"));
        assert_eq!(pair_of("/headamp/000/gain").as_deref(), Some("/headamp/001/gain"));
        assert_eq!(pair_of("/bus/1/mix/fader").as_deref(), Some("/bus/2/mix/fader"));
        assert_eq!(pair_of("/headamp/01/gain").as_deref(), Some("/headamp/02/gain"));
        assert_eq!(pair_of("/headamp/16/gain").as_deref(), Some("/headamp/15/gain"));
        assert_eq!(pair_of("/rtn/1/mix/fader"), None); // already stereo
        assert_eq!(pair_of("/main/st/mix/fader"), None);
        assert_eq!(pair_of("/ch/00/x").as_deref(), None);
    }
}
