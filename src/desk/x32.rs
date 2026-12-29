//! Behringer X32 and Midas M32, every version. Its names for settings are the ones all of OpenFOH uses.

use super::{Desk, Event, Order, Port, Then, Val, osc, plain, plain_address};
use rosc::OscType;
use serde_json::Value;

/// The recorder of the X-LIVE card: 0 stop, 1 pause, 2 play, 3 record.
const CARD: &str = "/-stat/urec/state";
const CARD_SHOWN: [&str; 5] = ["/-stat/urec/etime", "/-urec/sd1state", "/-urec/sd2state", "/-urec/sd1info", "/-urec/sd2info"];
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
        let sets = [1, 2, 3, 9, 15].map(|set| osc::message("/meters", vec![osc::text(format!("/meters/{set}")), OscType::Int(0), OscType::Int(0), OscType::Int(1)]));
        // What the recorders do is asked again, so that a lost message can't leave the page saying that it records.
        ["/xremote", osc::TAPE, CARD].map(|a| osc::message(a, vec![])).into_iter().chain(sets).collect()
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
            "/-show/prepos/current" => vec![Event::Reload { hold: false }], // probably a scene recall
            "/load" => vec![Event::Reload { hold: false }, done("load")], // a slow load may have changed things after the first re-read
            "/save" => vec![done("save")],
            "/copy" => vec![done("copy")],
            "/add" => vec![done("add")],
            "/delete" => vec![done("delete")],
            "/rename" => vec![done("rename")],
            a if a.starts_with("/meters/") => osc::meters(msg, 0).into_iter().collect(),
            _ => osc::setting(msg).into_iter().collect(),
        })
    }
    /// Only mix parameters, scene safes, what a cue loads, which strip the spectrum analyser listens to, and what the recorders do.
    /// Leaves out scene load/delete, console preferences and shutdown. Also choosing a file on the stick, because that loads it if it is a scene.
    fn writable(&self, a: &str) -> bool {
        const OK: [&str; 14] = [
            "/ch/", "/auxin/", "/fxrtn/", "/bus/", "/mtx/", "/main/", "/dca/", "/fx/", "/config/", "/outputs/", "/headamp/",
            "/-stat/solosw/", "/-stat/talk/", "/-show/showfile/show/",
        ];
        ["/-stat/rtasource", osc::TAPE, CARD].contains(&a) || cue_setting(a).is_some() || plain_address(a) && OK.iter().any(|p| a.starts_with(p)) && a != "/-show/showfile/show/name"
    }
    fn readable(&self, a: &str) -> bool {
        self.writable(a) || a == "/-prefs/hardmute" || osc::TAPE_SHOWN.contains(&a) || CARD_SHOWN.contains(&a) || plain_address(a) && (a.starts_with("/-ha/") || a.starts_with("/-show/showfile/"))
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
        (changed.ends_with("/config/source") || changed.starts_with("/config/routing/") || changed.starts_with("/config/userrout/in/")) && other.starts_with("/-ha/")
    }
    fn order(&self, v: &Value) -> Option<Order> {
        if let Some((addr, args)) = recall_message(&v["recall"]) {
            let only_if = (addr == GO_CUE).then(|| cue_check(v["recall"][1].as_i64(), &v["numb"]));
            return Some(Order { first: vec![], send: vec![osc::message(addr, args)], only_if, then: Then::Reload { hold: false } });
        }
        let Edit { addr, kind, n, args, filters } = edit_message(v)?;
        let slot = format!("/-show/showfile/{kind}/{n:03}");
        let mut send: Vec<_> = FILTERS.iter().zip(filters).map(|(k, bits)| osc::message(&format!("{slot}/{k}"), vec![OscType::Int(bits)])).collect();
        send.push(osc::message(addr, args));
        let fields: &[&str] = match kind {
            "scene" => &["name", "notes", "hasdata"],
            "snippet" => &["name", "hasdata", "eventtyp", "channels", "auxbuses", "maingrps"],
            _ => &["name"],
        };
        Some(Order {
            first: vec![],
            send,
            only_if: (kind == "cue" && addr != "/add").then(|| cue_check(Some(n.into()), &v["numb"])),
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
    (n.len() == 3 && n.bytes().all(|b| b.is_ascii_digit()) && ["skip", "scene", "bit"].contains(&k)).then_some(n)
}
/// Is the cue the browser means still at this position?
fn cue_check(n: Option<i64>, numb: &Value) -> (String, Value) {
    (format!("{CUES}{:03}/numb", n.unwrap_or(-1)), numb.clone())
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
    fn cues_are_checked_before_they_are_used() {
        let check = |v: Value| X32.order(&v).unwrap().only_if;
        let third = Some((format!("{CUES}003/numb"), json!(210)));
        assert_eq!(check(json!({"recall": ["cue", 3], "numb": 210})), third);
        assert_eq!(check(json!({"delete": ["cue", 3], "numb": 210})), third);
        assert_eq!(check(json!({"rename": ["cue", 3, "a", ""], "numb": 210})), third);
        assert_eq!(check(json!({"delete": ["cue", 3]})), Some((format!("{CUES}003/numb"), Value::Null))); // never matches
        for v in [json!({"recall": ["scene", 3]}), json!({"add": [210, "a"]}), json!({"delete": ["scene", 3]})] {
            assert_eq!(check(v), None);
        }
        assert_eq!(X32.list_item("/-show/showfile/cue/012/scene").as_deref(), Some("/-show/showfile/cue/012/numb"));
        // What a snippet holds has to arrive before the order to save it.
        assert_eq!(X32.order(&json!({"snippet": [5, "Solo", 132, 1, 0, 0]})).unwrap().send.len(), 5);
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
