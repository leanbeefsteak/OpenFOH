//! Behringer X32 and Midas M32, every version. Its names for settings are the ones all of OpenFOH uses.

use super::{Desk, Event, Order, Port, Then, Val, osc, plain, plain_address};
use rosc::OscType;
use serde_json::Value;

/// The recorder of the X-LIVE card: 0 stop, 1 pause, 2 play, 3 record.
const CARD: &str = "/-stat/urec/state";
const CARD_SHOWN: [&str; 5] = ["/-stat/urec/etime", "/-urec/sd1state", "/-urec/sd2state", "/-urec/sd1info", "/-urec/sd2info"];
/// The folder that is open on the USB stick. The names in it mean something else once another one is opened.
const STICK: [&str; 2] = ["/-usb/path", "/-usb/dir/maxpos"];
const CARD_AT: [&str; 5] = ["/-urec/sessionmax", "/-urec/sessionpos", "/-urec/sessionlen", "/-urec/markermax", "/-urec/markerpos"];
const CUES: &str = "/-show/showfile/cue/";

pub struct X32;

impl Desk for X32 {
    fn family(&self) -> &'static str {
        "x32"
    }
    fn port(&self) -> Port {
        Port::Udp(10023)
    }
    fn probe(&self) -> Vec<Vec<u8>> {
        vec![osc::message("/xinfo", vec![])]
    }
    fn keep_alive(&self) -> Vec<Vec<u8>> {
        let sets = [1, 2, 3, 9, 15, 16].map(|set| osc::message("/meters", vec![osc::text(format!("/meters/{set}")), OscType::Int(0), OscType::Int(0), OscType::Int(1)]));
        // What the recorders do is asked again, so that a lost message can't leave the page saying that it records.
        // And so is the socket each input plays from: with an old one, 48 V would go to another microphone.
        let sockets = (0..40).map(|n| osc::message(&format!("/-ha/{n:02}/index"), vec![]));
        ["/xremote", osc::TAPE, CARD].into_iter().chain(STICK).chain(CARD_AT).map(|a| osc::message(a, vec![])).chain(sockets).chain(sets).collect()
    }
    fn read(&self, addr: &str) -> Option<Vec<u8>> {
        Some(osc::message(addr, vec![]))
    }
    fn write(&self, addr: &str, v: &Val) -> Vec<Vec<u8>> {
        // Winding (5 and 6) and anything unknown is never sent to a recorder.
        let most = match addr {
            osc::TAPE => 4,
            CARD => 3,
            _ => i32::MAX,
        };
        if most < i32::MAX && !matches!(v, Val::Int(i) if (0..=most).contains(i)) {
            return vec![];
        }
        vec![osc::message(addr, vec![osc::from_val(v)])]
    }
    fn decode(&mut self, bytes: &[u8]) -> Option<Vec<Event>> {
        let msg = osc::parse(bytes)?;
        let done = |name| Event::Done(name, matches!(msg.args.last(), Some(OscType::Int(1))));
        Some(match msg.addr.as_str() {
            "/xinfo" => vec![osc::who(&msg)],
            "/-show/prepos/current" => vec![Event::Reload { hold: true }], // a scene recall, or maybe only the highlight in the desk's list moving: see x32.md
            "/load" => vec![Event::Reload { hold: true }, done("load")], // a slow load may have changed things after the first re-read
            "/save" => vec![done("save")],
            "/copy" => vec![done("copy")],
            "/add" => vec![done("add")],
            "/delete" => vec![done("delete")],
            "/rename" => vec![done("rename")],
            "/meters/16" => osc::automix_gain(&msg).into_iter().collect(),
            a if a.starts_with("/meters/") => osc::meters(msg, 0).into_iter().collect(),
            _ => osc::setting(msg).into_iter().collect(),
        })
    }
    /// Only mix parameters, scene safes, what a cue loads, which strip the spectrum analyser listens to, and what the recorders do.
    /// Leaves out scene load/delete, console preferences and shutdown. Also choosing a file on the stick, because that loads it if it is a scene.
    fn writable(&self, a: &str) -> bool {
        const OK: [&str; 15] = [
            "/ch/", "/auxin/", "/fxrtn/", "/bus/", "/mtx/", "/main/", "/dca/", "/fx/", "/config/", "/outputs/", "/headamp/",
            "/-stat/solosw/", "/-stat/talk/", "/-stat/osc/", "/-show/showfile/show/",
        ];
        ["/-stat/rtasource", osc::TAPE, CARD].contains(&a) || cue_setting(a).is_some() || plain_address(a) && OK.iter().any(|p| a.starts_with(p)) && a != "/-show/showfile/show/name"
    }
    fn readable(&self, a: &str) -> bool {
        self.writable(a) || a == "/-prefs/hardmute" || osc::TAPE_SHOWN.contains(&a) || CARD_SHOWN.contains(&a) || STICK.contains(&a) || CARD_AT.contains(&a)
            || plain_address(a) && ["/-ha/", "/-show/showfile/", "/-usb/dir/", "/-urec/session/", "/-urec/marker/", "/-libs/"].iter().any(|p| a.starts_with(p))
    }
    fn longest_name(&self) -> usize {
        12
    }
    /// Routing decides which mic preamp feeds a channel. An old answer could switch 48 V on for the wrong socket.
    /// And a mute group may press the Mute of every strip in it.
    fn also_changes(&self, changed: &str, other: &str) -> bool {
        if changed.starts_with("/config/mute/") {
            return other.ends_with("/mix/on");
        }
        if STICK.contains(&changed) {
            return other.starts_with("/-usb/dir/") && other.ends_with("/name");
        }
        if changed == CARD_AT[1] || changed == CARD_AT[3] {
            return other.starts_with("/-urec/marker/"); // another recording has other markers
        }
        if changed == CARD_AT[0] {
            return other.starts_with("/-urec/session/");
        }
        (changed.ends_with("/config/source") || changed.starts_with("/config/routing/") || changed.starts_with("/config/userrout/in/")) && other.starts_with("/-ha/")
    }
    fn decided_by(&self, a: &str) -> Option<&'static str> {
        a.starts_with("/headamp/").then_some("/-ha/")
    }
    fn order(&self, v: &Value) -> Option<Order> {
        if let Some((addr, arg, only_if)) = play_message(&v["play"]) {
            let mut only_if: Vec<_> = only_if.into_iter().collect();
            if v["play"][0] == "usb" && v["play"][1] != "start" {
                only_if.push((osc::TAPE.into(), v["seen"].as_u64().filter(|n| *n < 3)?.into())); // choosing another file may end a recording that was started meanwhile
            }
            return Some(Order { first: vec![], send: vec![osc::message(addr, vec![OscType::Int(arg)])], only_if, then: Then::ReadAgain(CARD_AT.map(String::from).to_vec()) });
        }
        if let Some((from, slot, to)) = preset_copy(&v["copy"]) {
            let send = vec![osc::message("/copy", vec![osc::text(slot.0), OscType::Int(from), OscType::Int(to)])];
            let at = |n| format!("/-libs/{}/{n:03}", slot.1);
            // Also the place before it: if the mixer counts from 1 after all, the copy is there, and the page must show it.
            let again = [to, to + 1].into_iter().filter(|n| *n > 0).flat_map(|n| [format!("{}/name", at(n)), format!("{}/hasdata", at(n))]).collect();
            return Some(Order { first: vec![], send, only_if: vec![(format!("{}/hasdata", at(to + 1)), Value::from(0))], then: Then::ReadAgain(again) });
        }
        if let Some((addr, args)) = recall_message(&v["recall"]) {
            let only_if = (addr == GO_CUE).then(|| cue_check(v["recall"][1].as_i64(), &v["numb"])).into_iter().collect();
            return Some(Order { first: vec![], send: vec![osc::message(addr, args)], only_if, then: Then::Reload { hold: false } });
        }
        let Edit { addr, kind, n, args, filters } = edit_message(v)?;
        let slot = format!("/-show/showfile/{kind}/{n:03}");
        // Only saved once the mixer has all of them, or the snippet would hold what the slot held before.
        let filters: Vec<_> = FILTERS.iter().zip(filters).map(|(k, bits)| (format!("{slot}/{k}"), bits)).collect();
        let fields: &[&str] = match kind {
            "scene" => &["name", "notes", "hasdata"],
            "snippet" => &["name", "hasdata", "eventtyp", "channels", "auxbuses", "maingrps"],
            _ => &["name"],
        };
        Some(Order {
            first: filters.iter().map(|(a, bits)| osc::message(a, vec![OscType::Int(*bits)])).collect(),
            send: vec![osc::message(addr, args)],
            only_if: if kind == "cue" && addr != "/add" { vec![cue_check(Some(n.into()), &v["numb"])] } else { filters.into_iter().map(|(a, bits)| (a, Value::from(bits))).collect() },
            then: if kind == "cue" && addr != "/rename" { Then::ListMoves } else { Then::ReadAgain(fields.iter().map(|k| format!("{slot}/{k}")).collect()) },
        })
    }
    /// Adding or deleting a cue moves the ones after it, so an old position could load or delete the wrong cue.
    fn list(&self) -> Option<&'static str> {
        Some(CUES)
    }
    fn list_item(&self, a: &str) -> Option<String> {
        cue_setting(a).map(|n| format!("{CUES}{n}/numb"))
    }
}

/// The position of a cue in /-show/showfile/cue/004/scene and the like. "bit" is the mixer's word for a cue's snippet.
fn cue_setting(a: &str) -> Option<&str> {
    let (n, k) = a.strip_prefix(CUES)?.split_once('/')?;
    (n.len() == 3 && n.bytes().all(|b| b.is_ascii_digit()) && ["skip", "scene", "bit", "miditype", "midichan", "midipara1", "midipara2"].contains(&k)).then_some(n)
}
/// Is the cue the browser means still at this position?
fn cue_check(n: Option<i64>, numb: &Value) -> (String, Value) {
    (format!("{CUES}{:03}/numb", n.unwrap_or(-1)), numb.clone())
}

/// For the recorders: {"play": ["usb", "start", 0]} or "card" plays if the state is still 0 (or 1, paused), so that it never ends a recording. {"play": ["usb", "skip", 1]} or -1, {"play": ["usb", "file", 6, "Candy.wav"]}, {"play": ["card", "session", 2]}, {"play": ["card", "marker", 3]} and {"play": ["card", "mark"]}, which sets a marker.
/// Choosing a file on the stick also does what the file is for, so a scene would load. That is why it must be a recording, and still be the one the person saw.
fn play_message(v: &Value) -> Option<(&'static str, i32, Option<(String, Value)>)> {
    let n = v[2].as_i64().and_then(|n| i32::try_from(n).ok());
    let upto = |most| n.filter(|n| (1..=most).contains(n));
    match (v[0].as_str()?, v[1].as_str()?) {
        (id @ ("usb" | "card"), "start") => {
            let (at, seen) = (if id == "usb" { osc::TAPE } else { CARD }, n.filter(|n| [0, 1].contains(n))?);
            Some((at, 2, Some((at.into(), seen.into()))))
        }
        ("usb", "skip") => Some(("/-action/playtrack", n.filter(|n| [-1, 1].contains(n))?, None)),
        ("usb", "file") => {
            let (n, name) = (upto(999)?, v[3].as_str().filter(|s| s.to_ascii_lowercase().ends_with(".wav"))?);
            Some(("/-action/recselect", n, Some((format!("/-usb/dir/{n:03}/name"), Value::from(name)))))
        }
        ("card", "session") => Some(("/-action/selsession", upto(100)?, None)),
        ("card", "marker") => Some(("/-action/selmarker", upto(100)?, None)),
        ("card", "mark") => Some(("/-action/addmarker", 1, None)),
        _ => None,
    }
}
/// {"copy": ["ch", 5, 7]} copies channel preset 5 to the free place 7. Also "fx" and "r", for routing. The lists count from 1, and the order from 0.
fn preset_copy(v: &Value) -> Option<(i32, (&'static str, &'static str), i32)> {
    let kind = [("libchan", "ch"), ("libfx", "fx"), ("librout", "r")].into_iter().find(|(_, k)| v[0] == *k)?;
    let at = |i: usize| v[i].as_i64().and_then(|n| i32::try_from(n).ok()).filter(|n| (1..=100).contains(n)).map(|n| n - 1);
    let (from, to) = (at(1)?, at(2)?);
    (from != to).then_some((from, kind, to))
}

const GO_CUE: &str = "/-action/gocue";

/// {"recall": ["scene", 5]}: these change the whole desk at once, so they are not ordinary settings.
fn recall_message(v: &Value) -> Option<(&'static str, Vec<OscType>)> {
    let n = i32::try_from(v[1].as_i64()?).ok().filter(|n| (0..500).contains(n))?;
    match v[0].as_str()? {
        k @ ("scene" | "snippet") if n < 100 => Some(("/load", vec![osc::text(k), OscType::Int(n)])),
        "cue" => Some((GO_CUE, vec![OscType::Int(n)])),
        _ => None,
    }
}

#[derive(Debug, PartialEq)]
struct Edit {
    addr: &'static str,
    kind: &'static str,
    /// The slot, or for a new cue its number (2.1.0 is 210).
    n: i32,
    args: Vec<OscType>,
    /// What a snippet is to hold: its settings, channels, returns and buses, and mains. The mixer wants these before the save.
    filters: Vec<i32>,
}
const FILTERS: [&str; 4] = ["eventtyp", "channels", "auxbuses", "maingrps"];

/// Changes to the stored scenes, snippets and cues, in the form X32-Edit 4.4 sends them:
/// {"save": [5, "name", "note"]} stores the desk as a scene, {"snippet": [5, "name", ...FILTERS]} as a snippet, {"add": [210, "name"]} adds a cue,
/// {"copy": ["scene", 5, 7]} (not for snippets: the mixer can't), {"delete": ["scene", 5]}, {"rename": ["scene", 5, "name", "note"]}. Scene 0 is the factory state, so it is never touched.
fn edit_message(v: &Value) -> Option<Edit> {
    let (op, a) = ["save", "snippet", "add", "copy", "delete", "rename"].into_iter().find_map(|k| Some((k, v[k].as_array()?)))?;
    let at = |i: usize| a.get(i).unwrap_or(&Value::Null);
    let name = |i| plain(at(i), 12).filter(|s| !s.trim().is_empty()).map(osc::text);
    let (addr, kind, i) = match op {
        "save" => ("/save", "scene", 0),
        "snippet" => ("/save", "snippet", 0),
        "add" => ("/add", "cue", 0),
        "copy" if at(0) == "scene" => ("/copy", "scene", 2), // the slot that changes is the second
        "copy" => return None,
        _ => {
            let kind = ["scene", "snippet", "cue"].into_iter().find(|k| at(0) == k)?;
            (if op == "delete" { "/delete" } else { "/rename" }, kind, 1)
        }
    };
    let allowed = match (op, kind) {
        ("add", _) => 1..50_001,
        (_, "scene") => 1..100,
        (_, "snippet") => 0..100,
        _ => 0..500,
    };
    let n = i32::try_from(at(i).as_i64()?).ok().filter(|n| allowed.contains(n))?;
    let mut args = vec![osc::text(kind), OscType::Int(n)];
    if op == "copy" {
        let from = i32::try_from(at(1).as_i64()?).ok().filter(|from| allowed.contains(from) && *from != n)?;
        args.insert(1, OscType::Int(from));
    }
    let mut filters = vec![];
    match op {
        "save" | "rename" => args.extend([name(i + 1)?, osc::text(plain(at(i + 2), 24)?)]),
        "snippet" => {
            args.extend([name(1)?, osc::text(""), OscType::Int(0)]);
            filters = (2..6).map(|i| at(i).as_i64().and_then(|f| i32::try_from(f).ok())).collect::<Option<_>>()?;
            if !(1..1 << 27).contains(&filters[0]) || !(0..1 << 16).contains(&filters[3]) {
                return None;
            }
        }
        "add" => args.push(name(1)?),
        _ => {}
    }
    Some(Edit { addr, kind, n, args, filters })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_mix_parameters_can_be_written() {
        for a in ["/ch/01/mix/fader", "/config/routing/OUT/1-4", "/-stat/solosw/01", "/-stat/rtasource", "/-stat/talk/A", "/-show/showfile/show/inputs", "/-show/showfile/cue/012/scene", "/-show/showfile/cue/499/bit"] {
            assert!(X32.writable(a), "{a}");
        }
        for a in ["/-stat/osc/on", "/config/osc/dest", "/config/tape/autoplay", "/-show/showfile/cue/012/midipara2"] {
            assert!(X32.writable(a), "{a}");
        }
        for a in ["/-usb/path", "/-usb/dir/006/name", "/-urec/session/002/name", "/-urec/marker/001/time", "/-libs/ch/001/name"] {
            assert!(X32.readable(a) && !X32.writable(a), "{a}");
        }
        // The recorders: only what they do, and never winding or choosing a file, which could load a scene.
        let to = |a, i| X32.write(a, &Val::Int(i)).len();
        assert!(X32.writable(osc::TAPE) && X32.writable(CARD) && X32.readable("/-stat/tape/file") && X32.readable("/-urec/sd1state"));
        for a in ["/-stat/tape/file", "/-stat/usbmounted", "/-stat/urec/etime", "/-urec/sd1state", "/-action/recselect", "/-action/formatcard", "/-action/delsession"] {
            assert!(!X32.writable(a), "{a}");
        }
        assert_eq!((to(osc::TAPE, 4), to(osc::TAPE, 5), to(osc::TAPE, -1), to(CARD, 3), to(CARD, 4), to("/ch/01/mix/on", 1)), (1, 0, 0, 1, 0, 1));
        assert!(X32.readable("/-show/showfile/scene/001/name") && X32.readable("/-ha/00/index") && X32.readable("/-prefs/hardmute") && !X32.readable("/-prefs/ip/addr/0") && !X32.readable("/-ha/*") && !X32.readable("/-show/prepos/current"));
    }

    #[test]
    fn scene_commands_are_checked() {
        let text = |s: &str| OscType::String(s.into());
        assert_eq!(recall_message(&json!(["scene", 5])), Some(("/load", vec![text("scene"), OscType::Int(5)])));
        assert_eq!(recall_message(&json!(["cue", 0])), Some(("/-action/gocue", vec![OscType::Int(0)])));
        assert!(recall_message(&json!(["cue", 499])).is_some() && recall_message(&json!(["cue", 500])).is_none());
        for bad in [json!(["scene", 100]), json!(["scene", -1]), json!(["scene", 1.5]), json!(["libchan", 1]), json!(["scene"]), json!(null)] {
            assert_eq!(recall_message(&bad), None, "{bad}");
        }
        let edit = |v: Value| edit_message(&v).map(|e| (e.addr, e.kind, e.n, e.args));
        assert_eq!(edit(json!({"save": [5, "Söng", ""]})), Some(("/save", "scene", 5, vec![text("scene"), OscType::Int(5), text("Sng"), text("")])));
        assert_eq!(edit(json!({"snippet": [0, "Solo", 132, i32::MIN, 0, 321]})), Some(("/save", "snippet", 0, vec![text("snippet"), OscType::Int(0), text("Solo"), text(""), OscType::Int(0)])));
        assert_eq!(edit_message(&json!({"snippet": [0, "Solo", 132, i32::MIN, 0, 321]})).unwrap().filters, [132, i32::MIN, 0, 321]);
        assert_eq!(edit(json!({"add": [210, "Intro"]})), Some(("/add", "cue", 210, vec![text("cue"), OscType::Int(210), text("Intro")])));
        assert_eq!(edit(json!({"delete": ["scene", 5]})), Some(("/delete", "scene", 5, vec![text("scene"), OscType::Int(5)])));
        assert_eq!(edit(json!({"rename": ["cue", 3, "Outro", ""]})), Some(("/rename", "cue", 3, vec![text("cue"), OscType::Int(3), text("Outro"), text("")])));
        assert_eq!(edit(json!({"copy": ["scene", 5, 7]})), Some(("/copy", "scene", 7, vec![text("scene"), OscType::Int(5), OscType::Int(7)])));
        for bad in [
            json!({"copy": ["scene", 0, 7]}), json!({"copy": ["scene", 5, 0]}), json!({"copy": ["scene", 5, 100]}), json!({"copy": ["scene", 5, 5]}), json!({"copy": ["scene", 5]}), json!({"copy": ["snippet", 1, 2]}),
            json!({"save": [0, "a", ""]}), json!({"save": [100, "a", ""]}), json!({"save": [5, " ", ""]}), json!({"save": [5, "a"]}), json!({"save": ["5", "a", ""]}),
            json!({"delete": ["scene", 0]}), json!({"delete": ["scene", 100]}), json!({"delete": ["snippet", -1]}), json!({"delete": ["libchan", 1]}), json!({"delete": ["scene"]}),
            json!({"rename": ["scene", 0, "a", ""]}), json!({"rename": ["scene", 1, "", ""]}), json!({"add": [0, "a"]}), json!({"add": [50_001, "a"]}), json!({"add": [100, ""]}), json!({}),
            json!({"snippet": [1, "a"]}), json!({"snippet": [1, "a", 0, 1, 0, 0]}), json!({"snippet": [1, "a", 1 << 27, 1, 0, 0]}), json!({"snippet": [1, "a", 1, 1, 0, 1 << 16]}), json!({"snippet": [1, "a", 1, 1_i64 << 31, 0, 0]}),
        ] {
            assert_eq!(edit(bad.clone()), None, "{bad}");
        }
        let is_link = |a| X32.is_link(a);
        assert!(is_link("/config/chlink/1-2") && !is_link("/config/linkcfg/eq") && !is_link("/config/mono/link"));
    }

    #[test]
    fn a_file_is_only_played_if_it_is_a_recording_and_still_the_same_one() {
        let seen = |n: Value| X32.order(&json!({"play": ["usb", "skip", 1], "seen": n})).map(|o| o.only_if);
        assert_eq!(seen(json!(2)), Some(vec![(osc::TAPE.into(), json!(2))]));
        assert!(seen(json!(4)).is_none() && seen(json!(3)).is_none() && seen(json!(null)).is_none(), "recording, or not known");
        let asked: Vec<_> = X32.keep_alive().iter().map(|b| osc::parse(b).unwrap().addr).collect();
        assert!(["/xremote", "/-ha/00/index", "/-ha/39/index"].iter().all(|a| asked.iter().any(|b| b == a)));
        let play = |v: Value| play_message(&v);
        assert_eq!(play(json!(["usb", "start", 1])), Some((osc::TAPE, 2, Some((osc::TAPE.into(), json!(1))))));
        assert_eq!(play(json!(["card", "start", 0])), Some((CARD, 2, Some((CARD.into(), json!(0))))));
        assert!(play(json!(["usb", "start", 4])).is_none() && play(json!(["card", "start", 3])).is_none() && play(json!(["usb", "start"])).is_none());
        assert_eq!(play(json!(["usb", "file", 6, "Candy.WAV"])), Some(("/-action/recselect", 6, Some(("/-usb/dir/006/name".into(), json!("Candy.WAV"))))));
        assert_eq!((play(json!(["usb", "skip", -1])), play(json!(["card", "session", 100])), play(json!(["card", "mark"]))), (Some(("/-action/playtrack", -1, None)), Some(("/-action/selsession", 100, None)), Some(("/-action/addmarker", 1, None))));
        for bad in [
            json!(["usb", "file", 6, "Main.scn"]), json!(["usb", "file", 6, "[Songs.wav]"]), json!(["usb", "file", 6]), json!(["usb", "file", 0, "a.wav"]), json!(["usb", "file", 1000, "a.wav"]), json!(["usb", "skip", 0]), json!(["usb", "session", 1]),
            json!(["card", "session", 0]), json!(["card", "marker", 101]), json!(["card", "formatcard", 1]), json!(["card", "delsession", 1]), json!(null),
        ] {
            assert_eq!(play(bad.clone()), None, "{bad}");
        }
    }

    #[test]
    fn a_preset_is_only_copied_to_a_free_place() {
        let order = X32.order(&json!({"copy": ["fx", 5, 7]})).unwrap();
        assert_eq!((order.only_if, osc::parse(&order.send[0]).unwrap().args), (vec![("/-libs/fx/007/hasdata".into(), json!(0))], vec![OscType::String("libfx".into()), OscType::Int(4), OscType::Int(6)]));
        for bad in [json!(["ch", 5, 5]), json!(["ch", 0, 5]), json!(["ch", 5, 101]), json!(["mon", 1, 2]), json!(["ch", 1])] {
            assert!(X32.order(&json!({"copy": bad})).is_none(), "{bad}");
        }
    }

    #[test]
    fn automix_gain_becomes_db() {
        let mut blob = vec![48, 0, 0, 0];
        blob.extend([0x7f; 44 * 4]);
        for x in [0i16, -256, -512, 0, 0, 0, 0, -128] {
            blob.extend(x.to_le_bytes());
        }
        let Some(Event::Meters(m)) = X32.decode(&osc::message("/meters/16", vec![OscType::Blob(blob)])).unwrap().pop() else { panic!() };
        assert_eq!(m[..4], [16, 1, 0, 0]);
        assert_eq!(m[4..].chunks(2).map(|w| (f32::from(i16::from_le_bytes([w[0], w[1]])) / 25.6).round() / 10.0).collect::<Vec<_>>(), [0.0, -6.0, -12.0, 0.0, 0.0, 0.0, 0.0, -3.0]);
    }

    #[test]
    fn cues_are_checked_before_they_are_used() {
        let check = |v: Value| X32.order(&v).unwrap().only_if;
        let third = vec![(format!("{CUES}003/numb"), json!(210))];
        assert_eq!(check(json!({"recall": ["cue", 3], "numb": 210})), third);
        assert_eq!(check(json!({"delete": ["cue", 3], "numb": 210})), third);
        assert_eq!(check(json!({"rename": ["cue", 3, "a", ""], "numb": 210})), third);
        assert_eq!(check(json!({"delete": ["cue", 3]})), vec![(format!("{CUES}003/numb"), Value::Null)]); // never matches
        for v in [json!({"recall": ["scene", 3]}), json!({"add": [210, "a"]}), json!({"delete": ["scene", 3]})] {
            assert_eq!(check(v), []);
        }
        assert_eq!(X32.list_item("/-show/showfile/cue/012/scene").as_deref(), Some("/-show/showfile/cue/012/numb"));
        // What a snippet holds has to arrive before the order to save it.
        let snippet = X32.order(&json!({"snippet": [5, "Solo", 132, 1, 0, 0]})).unwrap();
        assert_eq!((snippet.first.len(), snippet.send.len(), snippet.only_if.len()), (4, 1, 4));
        assert_eq!(snippet.only_if[0], ("/-show/showfile/snippet/005/eventtyp".into(), json!(132)));
    }

    #[test]
    fn changed_routing_reads_the_preamps_again() {
        for a in ["/ch/01/config/source", "/config/routing/IN/1-8", "/config/userrout/in/01"] {
            assert!(X32.also_changes(a, "/-ha/00/index") && !X32.also_changes(a, "/ch/01/mix/on"), "{a}");
        }
        assert!(!X32.also_changes("/ch/01/mix/fader", "/-ha/00/index"));
        assert!(X32.also_changes("/config/mute/1", "/ch/01/mix/on") && !X32.also_changes("/config/mute/1", "/ch/01/mix/fader") && !X32.also_changes("/config/mute/1", "/-ha/00/index"));
    }
}
