//! The second connection of an older Allen & Heath Qu, on TCP port 51326, the one that Qu-Pad uses. Only what MIDI can't tell is read there: which inputs are linked, and the names of the scenes. Nothing is ever changed over it.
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
    stated: |a| a.ends_with("/linked"),
    scenes: false,
    full: SILENT,
    strange: "This desk keeps its settings in an order that OpenFOH doesn’t know, probably because of its model or firmware. So linked inputs and the names of scenes aren’t shown. Everything else works.",
    silent: SILENT,
};
const SILENT: &str = "The desk’s second connection (port 51326) doesn’t answer, so linked inputs and the names of scenes aren’t shown. Everything else works.";

/// The only size that was seen. With another one the places may be others too.
const STATE: usize = 25_888;
/// One record per input, after one that is something else. Its first byte says if the input is linked.
const RECORD: usize = 192;
const INPUTS: usize = 32;
const SCENES: usize = 100;
/// Its number from 0 (2 bytes), if it is stored, 5 unknown bytes, and the name.
const SCENE: usize = 40;

pub fn has(addr: &str) -> bool {
    let number = |start, end| addr.strip_prefix(start).and_then(|a| a.strip_suffix(end)).and_then(|n| n.parse::<usize>().ok().filter(|i| format!("{i:02}") == n)).unwrap_or(0);
    (1..=INPUTS).contains(&number("/ch/", "/config/linked")) || (1..=SCENES).contains(&number("/-snap/", "/name"))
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
                (0x06, _) => said.push(Said::State(links(p))),
                (0x16, [1, 0, list @ ..]) => said.extend(names(list)),
                _ => {}
            }
            b = &b[head + len..];
        }
        self.rest = b.to_vec();
        Some(said)
    }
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
            assert_eq!(links.iter().filter(|(_, v)| *v != Val::Int(0)).cloned().collect::<Vec<_>>(), [("/ch/03/config/linked".into(), Val::Int(2)), ("/ch/04/config/linked".into(), Val::Int(2))]);
            assert_eq!(names.iter().filter(|(_, v)| *v != Val::Text(String::new())).cloned().collect::<Vec<_>>(), [("/-snap/02/name".into(), Val::Text("Encore".into())), ("/-snap/100/name".into(), Val::Text("No name".into()))]);
            assert!(links.len() == 32 && names.len() == 100 && links.iter().chain(names).all(|(a, _)| has(a)));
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
