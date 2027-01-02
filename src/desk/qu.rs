//! Allen & Heath Qu-5, Qu-6 and Qu-7: the same messages as the SQ, so everything but the numbers is in sq.rs. Not for the older Qu-16, 24 and 32.
//! Where each fact comes from, and what is still a guess, is in docs/desks/qu.md. The pretend mixer is test/fake-qu.mjs.

use super::sq::{ASSIGN, DCA_MUTES, LEVEL, MUTE_GROUPS, PAN};

/// The first question, and the one that keeps the connection: the balance of the last effect return to LR. It does no harm if old firmware
/// takes it for "one step up". The SQ asks about its eighth return, which a Qu doesn't have, and then about a balance to matrix 1, which may
/// stay unanswered here while that matrix is mono.
pub const FIRST: u16 = PAN + 0x41;

/// Every setting in the maker's tables. Sends are numbered as in ui/qu.js: 1 to 12 auxes, 13 to 16 effects, 17 to 19 matrices.
/// The desk has 12 mixes, each an aux or a group. Their mutes, outputs and matrix sends go by the mix's number, so a group has no mute of its own.
pub fn settings() -> Vec<(String, u16)> {
    let mut all = vec![];
    let strips = |name: &'static str, n: u16, first: u16, apart: u16| (0..n).map(move |i| (format!("/{name}/{:02}", i + 1), first + i * apart));
    // ST1, ST2 and USB are stereo and go by the number of their left side.
    for (s, i) in strips("ch", 32, 0, 1).chain(strips("auxin", 3, 0x20, 2)).chain(strips("grp", 12, 0x30, 1)).chain(strips("fxrtn", 6, 0x3c, 1)) {
        let group = s.starts_with("/grp").then(|| i - 0x30);
        if group.is_none() {
            all.push((format!("{s}/mix/on"), i));
        }
        all.extend([(format!("{s}/mix/fader"), LEVEL + i), (format!("{s}/mix/pan"), PAN + i), (format!("{s}/mix/st"), ASSIGN + i)]);
        for t in (0..12).filter(|t| group != Some(*t)) { // a mix that is a group can't be an aux too
            let n = 0x44 + i * 12 + t;
            all.extend([("level", LEVEL), ("on", ASSIGN)].map(|(what, kind)| (format!("{s}/mix/{:02}/{what}", t + 1), kind + n)));
            if t >= 6 || t % 2 == 0 { // the first six auxes are stereo in pairs
                all.push((format!("{s}/mix/{:02}/pan", t + 1), PAN + n));
            }
        }
        for t in 0..4 {
            let n = (0x0c << 7) + 0x14 + i * 4 + t;
            all.extend([("level", LEVEL), ("on", ASSIGN)].map(|(what, kind)| (format!("{s}/mix/{:02}/{what}", t + 13), kind + n)));
        }
        if group.is_none() {
            // The document has this table for the effect returns only, from 6B 34. That is where the SQ's own table has its returns, after 48 rows
            // of inputs from 66 74. So the rows before it are taken for the Qu's inputs: a guess, see `unproven`.
            let row = if s.starts_with("/fxrtn") { i - 0x3c + 48 } else { i };
            all.extend((0..12).map(|t| (format!("{s}/to/{:02}", t + 1), ASSIGN + (0x06 << 7) + 0x74 + row * 12 + t)));
        }
    }
    let main = ("/main/st".to_string(), 0);
    for (s, i) in std::iter::once(main).chain(strips("bus", 12, 1, 1)).chain(strips("fxsend", 4, 13, 1)).chain(strips("mtx", 3, 17, 1)) {
        all.extend([(format!("{s}/mix/on"), 0x44 + i), (format!("{s}/mix/fader"), LEVEL + (0x0f << 7) + i)]);
        for t in 0..if i <= 12 { 3 } else { 0 } {
            let n = (0x0e << 7) + 0x24 + i * 3 + t;
            all.extend([("level", LEVEL), ("on", ASSIGN)].map(|(what, kind)| (format!("{s}/mix/{:02}/{what}", t + 17), kind + n)));
            if t != 1 { // matrices 1 and 2 are a pair
                all.push((format!("{s}/mix/{:02}/pan", t + 17), PAN + n));
            }
        }
    }
    for i in 0..8 {
        all.extend([(format!("/dca/{}/on", i + 1), DCA_MUTES + i), (format!("/dca/{}/fader", i + 1), LEVEL + (0x0f << 7) + 0x20 + i), (format!("/config/mute/{}", i + 1), MUTE_GROUPS + i)]);
    }
    all
}

/// Inputs to groups: the maker's document for the Qu has no such table. The numbers are the SQ's, which fit the gap in the Qu's tables exactly.
pub fn unproven(addr: &str) -> bool {
    (addr.starts_with("/ch/") || addr.starts_with("/auxin/")) && addr.contains("/to/")
}
