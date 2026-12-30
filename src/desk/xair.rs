//! Behringer X Air and Midas M Air: XR12, XR16, XR18, X18, MR12, MR18. Nearly the X32's language, on its own port.

use super::{Desk, Event, Order, Port, Then, Val, osc, plain, plain_address};
use rosc::OscType;
use serde_json::Value;

pub struct XAir;

impl Desk for XAir {
    fn family(&self) -> &'static str {
        "xair"
    }
    fn port(&self) -> Port {
        Port::Udp(10024)
    }
    fn probe(&self) -> Vec<Vec<u8>> {
        vec![osc::message("/xinfo", vec![])]
    }
    fn keep_alive(&self) -> Vec<Vec<u8>> {
        let sets = [1, 3, 4, 6, 7, 8].map(|set| osc::message("/meters", vec![osc::text(format!("/meters/{set}"))]));
        // What the recorder does is asked again, so that a lost message can't leave the page saying that it records.
        ["/xremote", osc::TAPE, FILE, FOLDER, COUNT].map(|a| osc::message(a, vec![])).into_iter().chain(sets).collect()
    }
    fn read(&self, addr: &str) -> Option<Vec<u8>> {
        Some(osc::message(addr, vec![]))
    }
    fn write(&self, addr: &str, v: &Val) -> Vec<Vec<u8>> {
        // Winding (5 and 6) and anything unknown is never sent to the recorder.
        if addr == osc::TAPE && !matches!(v, Val::Int(0..=4)) {
            return vec![];
        }
        vec![osc::message(addr, vec![osc::from_val(v)])]
    }
    fn decode(&mut self, bytes: &[u8]) -> Option<Vec<Event>> {
        let msg = osc::parse(bytes)?;
        Some(match msg.addr.as_str() {
            "/xinfo" => vec![osc::who(&msg)],
            "/-snap/load" => vec![Event::Reload { hold: true }, Event::Done("load", true)], // also when another remote loaded it
            "/-snap/save" => vec![Event::Done("save", true)],
            "/-snap/delete" => vec![Event::Done("delete", true)],
            a if a.starts_with("/meters/") => osc::meters(msg, 1).into_iter().collect(),
            _ => osc::setting(msg).into_iter().collect(),
        })
    }
    fn writable(&self, a: &str) -> bool {
        const OK: [&str; 12] = [
            "/ch/", "/rtn/", "/bus/", "/fxsend/", "/lr/", "/dca/", "/fx/", "/config/", "/headamp/", "/routing/", "/-stat/solosw/", "/-stat/rta/",
        ];
        a == osc::TAPE || a == "/-prefs/playnext" || plain_address(a) && OK.iter().any(|p| a.starts_with(p))
    }
    fn readable(&self, a: &str) -> bool {
        // A page that opens just before the mixer connects still asks for the X32's 80 solos. Without an answer they would hold up the rest.
        if let Some(n) = a.strip_prefix("/-stat/solosw/") {
            return n.len() == 2 && n.parse().is_ok_and(|n: u8| (1..=54).contains(&n));
        }
        self.writable(a) || ["/-prefs/hardmute", "/-snap/index", "/-stat/tape/rtime", FOLDER, COUNT].contains(&a) || osc::TAPE_SHOWN.contains(&a) || snapshot_field(a) || stick_field(a)
    }
    fn longest_name(&self) -> usize {
        16
    }
    // shortcut: fewer questions at once, as it may be talking over its own small Wi-Fi. Raise it if screens fill too slowly.
    fn reads_per_tick(&self) -> usize {
        7
    }
    /// A mute group presses the Mute of every strip in it. And another folder on the stick has other files, also if it has as many.
    fn also_changes(&self, changed: &str, other: &str) -> bool {
        if changed == FOLDER || changed == COUNT {
            return stick_field(other) || changed == FOLDER && other == COUNT;
        }
        if changed.starts_with("/config/linkcfg/") {
            return ["/ch/", "/bus/", "/headamp/"].iter().any(|s| other.starts_with(s)); // it may copy one side of a pair over the other
        }
        changed.starts_with("/config/mute/") && other.ends_with("/mix/on")
    }
    /// Snapshots 1 to 64: {"snap": ["load", 5]}, {"snap": ["save", 5, "name"]}, {"snap": ["delete", 5, "name"]}, which only counts while it is called that. When saving the name goes first, then the order itself.
    /// Load and save can end with a scope: which parts of the snapshot take part, as 59 times + or -. The mixer keeps that per number, so it is set and read back before the order goes.
    /// {"snap": ["rename", 5, "New", "Old"]} only counts while it is still called that.
    fn order(&self, v: &Value) -> Option<Order> {
        if let Some(order) = stick_order(&v["play"]) {
            return Some(order);
        }
        if let Some((addr, name, old)) = rename(&v["snap"]) {
            let then = Then::Confirm { only_if: vec![(addr.clone(), Value::from(name.as_str()))], send: vec![] };
            return Some(Order { first: vec![], send: vec![osc::message(&addr, vec![osc::text(name)])], only_if: vec![(addr, old)], then });
        }
        let (n, orders) = snapshot_message(v)?;
        let then = if orders[0].0 == LOAD { Then::Reload { hold: true } } else { Then::ReadAgain(vec![format!("/-snap/{n:02}/name"), "/-snap/index".into()]) };
        let scope = match v["snap"][0].as_str()? {
            "load" => &v["snap"][2],
            "delete" => &Value::Null,
            _ => &v["snap"][3],
        };
        let mut first = vec![];
        let mut only_if = vec![];
        if v["snap"][0] == "delete" && v["snap"][2].is_string() {
            only_if.push((format!("/-snap/{n:02}/name"), v["snap"][2].clone()));
        }
        if !scope.is_null() {
            let text = scope.as_str().filter(|s| s.len() == 59 && s.contains('+') && s.bytes().all(|b| b == b'+' || b == b'-'))?;
            let at = format!("/-snap/{n:02}/scope");
            first.push(osc::message(&at, vec![osc::text(text)]));
            only_if.push((at, scope.clone()));
        }
        Some(Order { first, send: orders.into_iter().map(|(a, arg)| osc::message(a, vec![arg])).collect(), only_if, then })
    }
}

const LOAD: &str = "/-snap/load";
/// The USB stick of the XR12, XR16 and MR12: the file that is chosen, the folder that is open, and how many entries it has.
const FILE: &str = "/-stat/tape/file";
const FOLDER: &str = "/-stat/usb/path";
const COUNT: &str = "/-stat/usb/count";

/// /-stat/usb/007/name and /-stat/usb/007/type
fn stick_field(a: &str) -> bool {
    a.strip_prefix("/-stat/usb/").and_then(|s| s.strip_suffix("/name").or(s.strip_suffix("/type"))).is_some_and(|n| n.len() == 3 && n.bytes().all(|b| b.is_ascii_digit()))
}

/// {"play": ["usb", "start", 1]} plays on if the state is still 1. {"play": ["usb", "file", 3, "Candy.wav", "/Music"]} plays entry 3 of that folder, ["usb", "folder", 1, "Music", ""] opens it, and ["usb", "up", "/Music"] opens the one above.
/// Choosing a file ends a recording. So these only go out while the recorder is stopped, and while the entry is still what the person saw.
fn stick_order(v: &Value) -> Option<Order> {
    let text = |i: usize| v[i].as_str().filter(|s| s.len() < 200 && !s.contains(char::is_control));
    let folder = |i| text(i).filter(|s| s.is_empty() || s.starts_with('/') && !s.ends_with('/'));
    let go = |to: String| vec![osc::message(FOLDER, vec![osc::text(to)])];
    let what = v[1].as_str().filter(|_| v[0] == "usb")?;
    let stopped = (osc::TAPE.to_string(), Value::from(0));
    let play = || vec![osc::message(osc::TAPE, vec![OscType::Int(2)])];
    // Nothing to read again: the mixer tells the new state, and `keep_alive` asks for it as well.
    let mut then = Then::ReadAgain(vec![]);
    if what == "start" {
        let seen = v[2].as_u64().filter(|n| *n < 2)?; // stopped or paused, so it never ends a recording
        return Some(Order { first: vec![], send: play(), only_if: vec![(osc::TAPE.into(), seen.into())], then });
    }
    let (mut only_if, send) = if what == "up" {
        let open = folder(2)?;
        (vec![(FOLDER.to_string(), Value::from(open))], go(open.rsplit_once('/')?.0.into()))
    } else {
        let (n, name, open) = (v[2].as_u64().filter(|n| (1..=200).contains(n))?, text(3).filter(|s| !s.is_empty() && !s.contains('/'))?, folder(4)?);
        let inside = format!("{open}/{name}");
        let (kind, send) = match what {
            "folder" => (1, go(inside)),
            "file" if name.to_ascii_lowercase().ends_with(".wav") => {
                let file = if open.is_empty() { name.into() } else { inside }; // a file in no folder has no slash
                let send = vec![osc::message(FILE, vec![osc::text(&file)])];
                then = Then::Confirm { only_if: vec![(FILE.into(), file.into()), stopped.clone()], send: play() }; // or it would play the file chosen before
                (0, send)
            }
            _ => return None,
        };
        let at = |k| format!("/-stat/usb/{n:03}/{k}");
        (vec![(FOLDER.to_string(), Value::from(open)), (at("name"), Value::from(name)), (at("type"), Value::from(kind))], send)
    };
    only_if.push(stopped);
    Some(Order { first: vec![], send, only_if, then })
}

fn rename(a: &Value) -> Option<(String, String, Value)> {
    let n = a[1].as_u64().filter(|n| a[0] == "rename" && (1..=64).contains(n))?;
    let old = a[3].as_str().filter(|s| !s.is_empty())?; // a place without a name counts as empty
    Some((format!("/-snap/{n:02}/name"), plain(&a[2], 16).map(|s| s.trim().to_string()).filter(|s| !s.is_empty())?, old.into()))
}

/// /-snap/07/name and /-snap/07/scope. The neighbouring /-snap/load, save and delete are orders and never settings.
fn snapshot_field(a: &str) -> bool {
    a.strip_prefix("/-snap/").and_then(|s| s.strip_suffix("/name").or(s.strip_suffix("/scope"))).is_some_and(|n| n.len() == 2 && n.bytes().all(|b| b.is_ascii_digit()))
}

fn snapshot_message(v: &Value) -> Option<(i32, Vec<(&'static str, OscType)>)> {
    let a = v["snap"].as_array()?;
    let n = i32::try_from(a.get(1)?.as_i64()?).ok().filter(|n| (1..65).contains(n))?;
    let order = |addr| (addr, OscType::Int(n));
    let orders = match a[0].as_str()? {
        "load" => vec![order(LOAD)],
        "delete" => vec![order("/-snap/delete")],
        "save" => {
            let name = plain(a.get(2)?, 16).filter(|s| !s.trim().is_empty())?;
            // Twice, since a lost one would save it under the name that the mixer held before.
            let name = || ("/-snap/name", osc::text(&name));
            vec![name(), name(), order("/-snap/save")]
        }
        _ => return None,
    };
    Some((n, orders))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_mix_parameters_can_be_written() {
        for a in ["/ch/01/mix/fader", "/-stat/solosw/01", "/rtn/aux/mix/fader", "/bus/1/geq/31.5", "/lr/mix/on", "/routing/main/01/src", "/-stat/rta/source"] {
            assert!(XAir.writable(a), "{a}");
        }
        assert!(XAir.readable("/-prefs/hardmute") && !XAir.readable("/-prefs/lan/mode") && XAir.readable("/-snap/07/name") && XAir.readable("/-snap/index"));
        for bad in ["/-snap/load", "/-snap/save", "/-snap/delete", "/-snap/7/name", "/-snap/xx/name", "/-action/initall"] {
            assert!(!XAir.readable(bad), "{bad}");
        }
    }

    #[test]
    fn a_file_is_only_played_while_nothing_else_happens_and_if_it_is_still_the_same_one() {
        let order = |v: Value| XAir.order(&json!({ "play": v }));
        let sent = |o: &Order| o.send.iter().map(|b| osc::parse(b).unwrap()).map(|m| (m.addr, m.args[0].clone())).collect::<Vec<_>>();
        let text = |s: &str| OscType::String(s.into());
        let file = order(json!(["usb", "file", 3, "Candy.WAV", "/Music/Old"])).unwrap();
        assert_eq!(sent(&file), [(FILE.into(), text("/Music/Old/Candy.WAV"))]);
        let Then::Confirm { only_if, send } = &file.then else { panic!("it must not play before the mixer has the file") };
        assert_eq!(*only_if, [(FILE.to_string(), json!("/Music/Old/Candy.WAV")), (osc::TAPE.into(), json!(0))]);
        assert_eq!(*send, [osc::message(osc::TAPE, vec![OscType::Int(2)])]);
        let start = order(json!(["usb", "start", 1])).unwrap();
        assert_eq!((sent(&start), start.only_if), (vec![(osc::TAPE.into(), OscType::Int(2))], vec![(osc::TAPE.into(), json!(1))]));
        assert!([json!(["usb", "start", 4]), json!(["usb", "start"]), json!(["usb", "start", 3])].into_iter().all(|v| order(v).is_none()));
        assert_eq!(XAir.order(&json!({"snap": ["delete", 5, "Old"]})).unwrap().only_if, [("/-snap/05/name".to_string(), json!("Old"))]);
        let want = [(FOLDER, json!("/Music/Old")), ("/-stat/usb/003/name", json!("Candy.WAV")), ("/-stat/usb/003/type", json!(0)), (osc::TAPE, json!(0))];
        assert!(file.first.is_empty(), "nothing may go out before the checks");
        assert_eq!(file.only_if, want.map(|(a, v)| (a.to_string(), v)));
        assert_eq!(sent(&order(json!(["usb", "file", 1, "a.wav", ""])).unwrap())[0].1, text("a.wav"));
        let folder = order(json!(["usb", "folder", 1, "Music", ""])).unwrap();
        assert_eq!((sent(&folder), folder.only_if[2].1.clone(), folder.only_if[3].clone()), (vec![(FOLDER.into(), text("/Music"))], json!(1), (osc::TAPE.into(), json!(0))));
        assert_eq!(sent(&order(json!(["usb", "folder", 1, "Old", "/Music"])).unwrap()), [(FOLDER.into(), text("/Music/Old"))]);
        for (from, to) in [("/Music/Old", "/Music"), ("/Music", "")] {
            assert_eq!(sent(&order(json!(["usb", "up", from])).unwrap()), [(FOLDER.into(), text(to))]);
        }
        for bad in [json!(["usb", "file", 3, "Main.scn", ""]), json!(["usb", "file", 0, "a.wav", ""]), json!(["usb", "file", 201, "a.wav", ""]), json!(["usb", "file", 3, "a.wav"]), json!(["usb", "file", 3, "../a.wav", ""]),
            json!(["usb", "file", 3, "a.wav", "Music"]), json!(["usb", "file", 3, "a.wav", "/Music/"]), json!(["usb", "folder", 1, "", ""]), json!(["usb", "up", ""]), json!(["usb", "skip", 1]), json!(["card", "file", 1, "a.wav", ""]), json!(null)] {
            assert!(order(bad.clone()).is_none(), "{bad}");
        }
        // A plain write would go around all of that.
        assert!(![FILE, FOLDER, COUNT, "/-stat/usb/001/name", "/-stat/tape/rtime", "/-prefs/name"].iter().any(|a| XAir.writable(a)));
        assert!(XAir.writable("/-prefs/playnext") && [FILE, FOLDER, COUNT, "/-stat/usb/001/type", "/-stat/tape/rtime"].iter().all(|a| XAir.readable(a)));
        assert!(XAir.also_changes(FOLDER, "/-stat/usb/001/name") && XAir.also_changes(FOLDER, COUNT) && XAir.also_changes(COUNT, "/-stat/usb/001/type") && !XAir.also_changes(COUNT, FOLDER));
        assert!(XAir.also_changes("/config/linkcfg/eq", "/ch/02/eq/1/g") && !XAir.also_changes("/config/linkcfg/eq", "/lr/mix/fader"));
    }

    #[test]
    fn a_snapshot_is_only_renamed_if_it_still_has_the_old_name() {
        let order = |v: Value| XAir.order(&json!({ "snap": v }));
        let o = order(json!(["rename", 5, "Söng", "Old"])).unwrap();
        let m = osc::parse(&o.send[0]).unwrap();
        assert_eq!((o.send.len(), m.addr.as_str(), m.args, o.only_if), (1, "/-snap/05/name", vec![OscType::String("Sng".into())], vec![("/-snap/05/name".into(), json!("Old"))]));
        for bad in [json!(["rename", 5, "New", ""]), json!(["rename", 5, "New"]), json!(["rename", 5, " ", "Old"]), json!(["rename", 0, "New", "Old"]), json!(["rename", 65, "New", "Old"])] {
            assert!(order(bad.clone()).is_none(), "{bad}");
        }
    }

    #[test]
    fn only_its_own_solos_are_asked_for() {
        assert!(XAir.readable("/-stat/solosw/54") && !["/-stat/solosw/55", "/-stat/solosw/80", "/-stat/solosw/00", "/-stat/solosw/1"].iter().any(|a| XAir.readable(a)));
    }

    #[test]
    fn a_mute_group_reads_the_mutes_again() {
        assert!(XAir.also_changes("/config/mute/1", "/ch/01/mix/on") && !XAir.also_changes("/config/mute/1", "/ch/01/mix/fader") && !XAir.also_changes("/ch/01/mix/on", "/ch/02/mix/on"));
    }

    #[test]
    fn a_scope_is_set_first_and_must_be_whole() {
        let some = format!("{}{}", "+".repeat(40), "-".repeat(19));
        let order = |v: Value| XAir.order(&json!({ "snap": v }));
        let load = order(json!(["load", 5, some])).unwrap();
        assert_eq!((osc::parse(&load.first[0]).unwrap().addr.as_str(), load.only_if), ("/-snap/05/scope", vec![("/-snap/05/scope".into(), json!(some))]));
        assert_eq!(order(json!(["save", 5, "A", some])).unwrap().first.len(), 1);
        assert!(order(json!(["load", 5])).unwrap().first.is_empty());
        for bad in [json!("+"), json!("-".repeat(59)), json!("+".repeat(60)), json!(format!("{}x", "+".repeat(58))), json!(5)] {
            assert!(order(json!(["load", 5, bad])).is_none(), "{bad}");
        }
    }

    #[test]
    fn snapshot_orders_are_checked() {
        let int = |a, n| (a, OscType::Int(n));
        assert_eq!(snapshot_message(&json!({"snap": ["load", 64]})), Some((64, vec![int("/-snap/load", 64)])));
        assert_eq!(snapshot_message(&json!({"snap": ["delete", 1]})), Some((1, vec![int("/-snap/delete", 1)])));
        assert_eq!(snapshot_message(&json!({"snap": ["save", 5, "Söng"]})), Some((5, vec![("/-snap/name", OscType::String("Sng".into())), ("/-snap/name", OscType::String("Sng".into())), int("/-snap/save", 5)])));
        for bad in [json!(["load", 0]), json!(["load", 65]), json!(["load", 1.5]), json!(["load"]), json!([]), json!(["save", 5]), json!(["save", 5, " "]), json!(["initall", 1]), json!(null)] {
            assert_eq!(snapshot_message(&json!({"snap": bad})), None, "{bad}");
        }
    }
}
