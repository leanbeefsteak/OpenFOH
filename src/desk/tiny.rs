//! A made-up mixer with only faders, mutes and names, for tests. It is not in the menu.
//! It is the smallest possible desk, and does what the real ones here don't: lines of text over TCP, faders in dB, and no way to ask for
//! one setting. It sends everything after "all" and every change made by someone else. The pretend mixer is test/fake-tiny.mjs.

use super::{Desk, Event, Port, Val, db_to_level, level_to_db};

#[derive(Default)]
pub struct Tiny {
    /// The start of a line whose end hasn't arrived yet.
    rest: Vec<u8>,
}

const STRIPS: std::ops::RangeInclusive<u8> = 1..=8;
const LONGEST_LINE: usize = 200;

impl Desk for Tiny {
    fn family(&self) -> &'static str {
        "tiny"
    }
    fn port(&self) -> Port {
        Port::Tcp(10099)
    }
    fn probe(&self) -> Vec<Vec<u8>> {
        vec![b"hello\n".to_vec()]
    }
    fn read_all(&self) -> Vec<Vec<u8>> {
        vec![b"all\n".to_vec()]
    }
    fn read(&self, _addr: &str) -> Option<Vec<u8>> {
        None
    }
    fn write(&self, addr: &str, v: &Val) -> Vec<Vec<u8>> {
        let Some((strip, what)) = split(addr) else { return vec![] };
        let line = match (what, v) {
            ("mix/fader", Val::Float(f)) if *f <= 0.0 => format!("fader {strip} off\n"),
            ("mix/fader", Val::Float(f)) => format!("fader {strip} {:.1}\n", level_to_db(*f)),
            ("mix/on", Val::Int(on)) => format!("mute {strip} {}\n", i32::from(*on == 0)),
            ("config/name", Val::Text(name)) => format!("name {strip} {name}\n"),
            _ => return vec![],
        };
        vec![line.into_bytes()]
    }
    fn decode(&mut self, bytes: &[u8]) -> Option<Vec<Event>> {
        self.rest.extend_from_slice(bytes);
        let mut events = vec![];
        while let Some(end) = self.rest.iter().position(|b| *b == b'\n') {
            let line: Vec<u8> = self.rest.drain(..=end).collect();
            events.extend(std::str::from_utf8(&line[..end]).ok().and_then(event));
        }
        if self.rest.len() > LONGEST_LINE {
            self.rest.clear(); // not this mixer's language
        }
        Some(events)
    }
    fn writable(&self, addr: &str) -> bool {
        split(addr).is_some()
    }
    fn longest_name(&self) -> usize {
        8
    }
}

/// /ch/03/mix/fader -> ("3", "mix/fader")
fn split(addr: &str) -> Option<(String, &str)> {
    let (strip, what) = match addr.strip_prefix("/main/st/") {
        Some(what) => ("main".into(), what),
        None => {
            let (n, what) = addr.strip_prefix("/ch/")?.split_once('/')?;
            let n = n.parse().ok().filter(|i| n == format!("{i:02}") && STRIPS.contains(i))?;
            (n.to_string(), what)
        }
    };
    ["mix/fader", "mix/on", "config/name"].contains(&what).then_some((strip, what))
}

/// "fader 3 -10.0", "mute main 1", "name 3 Bass"
fn event(line: &str) -> Option<Event> {
    let (word, rest) = line.split_once(' ')?;
    if word == "hello" {
        return Some(Event::Who { name: rest.into(), model: "Tiny".into() });
    }
    let (strip, value) = rest.split_once(' ')?;
    let base = match strip {
        "main" => "/main/st".into(),
        n => format!("/ch/{:02}", n.parse::<u8>().ok().filter(|n| STRIPS.contains(n))?),
    };
    Some(match word {
        "fader" if value == "off" => Event::Value(format!("{base}/mix/fader"), Val::Float(0.0)),
        "fader" => Event::Value(format!("{base}/mix/fader"), Val::Float(db_to_level(value.parse().ok().filter(|d: &f32| d.is_finite())?))),
        "mute" => Event::Value(format!("{base}/mix/on"), Val::Int(i32::from(value == "0"))),
        "name" => Event::Value(format!("{base}/config/name"), Val::Text(value.into())),
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lines_can_arrive_in_pieces_or_together() {
        let mut d = Tiny::default();
        assert_eq!(d.decode(b"hello Ha"), Some(vec![]));
        assert_eq!(d.decode(b"ll\nfader 3 -10.0\nmute main 1\nna"), Some(vec![
            Event::Who { name: "Hall".into(), model: "Tiny".into() },
            Event::Value("/ch/03/mix/fader".into(), Val::Float(0.5)),
            Event::Value("/main/st/mix/on".into(), Val::Int(0)),
        ]));
        assert_eq!(d.decode(b"me 8 Bass Gtr\n"), Some(vec![Event::Value("/ch/08/config/name".into(), Val::Text("Bass Gtr".into()))]));
        for bad in ["fader 9 0\n", "fader 0 0\n", "fader 1 NaN\n", "fader 1\n", "fader\n", "\n", "off 1 1\n"] {
            assert_eq!(d.decode(bad.as_bytes()), Some(vec![]), "{bad}");
        }
        d.decode(&[b'x'; 500]);
        assert_eq!(d.decode(b"mute 1 0\n").map(|e| e.len()), Some(1)); // a flood without a line end is thrown away
    }

    #[test]
    fn settings_are_written_the_way_the_mixer_counts() {
        let d = Tiny::default();
        let line = |a, v| String::from_utf8(d.write(a, &v).concat()).unwrap();
        assert_eq!(line("/ch/03/mix/fader", Val::Float(0.75)), "fader 3 0.0\n");
        assert_eq!(line("/main/st/mix/fader", Val::Float(0.0)), "fader main off\n");
        assert_eq!(line("/ch/01/mix/on", Val::Int(1)), "mute 1 0\n");
        assert_eq!(line("/ch/01/config/name", Val::Text("Kick".into())), "name 1 Kick\n");
        for bad in ["/ch/09/mix/fader", "/ch/00/mix/on", "/ch/1/mix/on", "/ch/01/gate/on", "/ch/01/mix", "/main/m/mix/on", "/shutdown"] {
            assert!(!d.writable(bad), "{bad}");
        }
    }
}
