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
        let sets = [1, 3, 4, 6, 7].map(|set| osc::message("/meters", vec![osc::text(format!("/meters/{set}"))]));
        // What the recorder does is asked again, so that a lost message can't leave the page saying that it records.
        ["/xremote", osc::TAPE].map(|a| osc::message(a, vec![])).into_iter().chain(sets).collect()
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
        a == osc::TAPE || plain_address(a) && OK.iter().any(|p| a.starts_with(p))
    }
    fn readable(&self, a: &str) -> bool {
        self.writable(a) || a == "/-prefs/hardmute" || a == "/-snap/index" || osc::TAPE_SHOWN.contains(&a) || snapshot_field(a)
    }
    fn longest_name(&self) -> usize {
        16
    }
    // shortcut: fewer questions at once, as it may be talking over its own small Wi-Fi. Raise it if screens fill too slowly.
    fn reads_per_tick(&self) -> usize {
        7
    }
    /// A mute group presses the Mute of every strip in it.
    fn also_changes(&self, changed: &str, other: &str) -> bool {
        changed.starts_with("/config/mute/") && other.ends_with("/mix/on")
    }
    /// Snapshots 1 to 64: {"snap": ["load", 5]}, {"snap": ["save", 5, "name"]}, {"snap": ["delete", 5]}. The name goes first, then the order itself.
    /// Load and save can end with a scope: which parts of the snapshot take part, as 59 times + or -. The mixer keeps that per number, so it is set and read back before the order goes.
    fn order(&self, v: &Value) -> Option<Order> {
        let (n, orders) = snapshot_message(v)?;
        let then = if orders[0].0 == LOAD { Then::Reload { hold: true } } else { Then::ReadAgain(vec![format!("/-snap/{n:02}/name"), "/-snap/index".into()]) };
        let scope = match v["snap"][0].as_str()? {
            "load" => &v["snap"][2],
            _ => &v["snap"][3],
        };
        let mut first = vec![];
        let mut only_if = None;
        if !scope.is_null() {
            let text = scope.as_str().filter(|s| s.len() == 59 && s.contains('+') && s.bytes().all(|b| b == b'+' || b == b'-'))?;
            let at = format!("/-snap/{n:02}/scope");
            first.push(osc::message(&at, vec![osc::text(text)]));
            only_if = Some((at, scope.clone()));
        }
        Some(Order { first, send: orders.into_iter().map(|(a, arg)| osc::message(a, vec![arg])).collect(), only_if, then })
    }
}

const LOAD: &str = "/-snap/load";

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
            vec![("/-snap/name", osc::text(name)), order("/-snap/save")]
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
    fn a_mute_group_reads_the_mutes_again() {
        assert!(XAir.also_changes("/config/mute/1", "/ch/01/mix/on") && !XAir.also_changes("/config/mute/1", "/ch/01/mix/fader") && !XAir.also_changes("/ch/01/mix/on", "/ch/02/mix/on"));
    }

    #[test]
    fn a_scope_is_set_first_and_must_be_whole() {
        let some = format!("{}{}", "+".repeat(40), "-".repeat(19));
        let order = |v: Value| XAir.order(&json!({ "snap": v }));
        let load = order(json!(["load", 5, some])).unwrap();
        assert_eq!((osc::parse(&load.first[0]).unwrap().addr.as_str(), load.only_if), ("/-snap/05/scope", Some(("/-snap/05/scope".into(), json!(some)))));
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
        assert_eq!(snapshot_message(&json!({"snap": ["save", 5, "Söng"]})), Some((5, vec![("/-snap/name", OscType::String("Sng".into())), int("/-snap/save", 5)])));
        for bad in [json!(["load", 0]), json!(["load", 65]), json!(["load", 1.5]), json!(["load"]), json!([]), json!(["save", 5]), json!(["save", 5, " "]), json!(["initall", 1]), json!(null)] {
            assert_eq!(snapshot_message(&json!({"snap": bad})), None, "{bad}");
        }
    }
}
