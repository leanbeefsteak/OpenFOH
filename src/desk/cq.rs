//! Allen & Heath CQ-12T, CQ-18T and CQ-20B: the SQ's messages, so everything but the numbers is in sq.rs. The MIDI channel is always 1, there is
//! only one fader law, and nothing can be assigned: every send is just a level.
//! Where each fact comes from, and what is still a guess, is in docs/desks/cq.md. The pretend mixer is test/fake-cq.mjs.

use super::sq::{DCA_MUTES, LEVEL, MUTE_GROUPS, PAN};

/// What keeps the connection: the balances of the last effect and of Bluetooth to LR. They do no harm if old firmware takes the question for
/// "one step up". The maker doesn't say which model has what, so there are two, and either answer will do.
pub const FIRST: [u16; 2] = [PAN + 0x3f, PAN + 0x1e];
/// Scenes that can be loaded. The desk has only one bank of them.
pub const SCENES: u64 = 128;
/// The value the maker gives for the centre of a pan. On the SQ and Qu it is one less.
pub const CENTRE: u16 = 0x40 << 7;

/// Every setting in the maker's tables, for all three models. Sends are numbered as in ui/cq.js: 1 to 6 outputs, 13 to 16 effects.
pub fn settings() -> Vec<(String, u16)> {
    let mut all = vec![];
    let strips = |name: &'static str, n: u16, first: u16, apart: u16| (0..n).map(move |i| (format!("/{name}/{:02}", i + 1), first + i * apart));
    // ST1, ST2, USB and Bluetooth are stereo, with every second number.
    for (s, i) in strips("ch", 16, 0, 1).chain(strips("auxin", 4, 0x18, 2)).chain(strips("fxrtn", 4, 0x3c, 1)) {
        let effect = i.checked_sub(0x3c);
        // An effect has one mute, at the number that the SQ has for what goes into it.
        all.extend([(format!("{s}/mix/on"), effect.map_or(i, |e| 0x51 + e)), (format!("{s}/mix/fader"), LEVEL + i), (format!("{s}/mix/pan"), PAN + i)]);
        for t in 0..6 {
            let n = 0x44 + i * 12 + t;
            all.push((format!("{s}/mix/{:02}/level", t + 1), LEVEL + n));
            if t % 2 == 0 { // the outputs can only be stereo in pairs
                all.push((format!("{s}/mix/{:02}/pan", t + 1), PAN + n));
            }
        }
        all.extend((0..4).filter(|t| effect != Some(*t)).map(|t| (format!("{s}/mix/{:02}/level", t + 13), LEVEL + (0x0c << 7) + 0x14 + i * 4 + t)));
    }
    let outputs = LEVEL + (0x0f << 7);
    for (s, i) in std::iter::once(("/main/st".to_string(), 0)).chain(strips("bus", 6, 1, 1)) {
        all.extend([(format!("{s}/mix/on"), 0x44 + i), (format!("{s}/mix/fader"), outputs + i)]);
    }
    all.extend(strips("fxsend", 4, 0x0d, 1).map(|(s, i)| (format!("{s}/mix/fader"), outputs + i)));
    for i in 0..4 {
        all.extend([(format!("/dca/{}/on", i + 1), DCA_MUTES + i), (format!("/dca/{}/fader", i + 1), outputs + 0x20 + i), (format!("/config/mute/{}", i + 1), MUTE_GROUPS + i)]);
    }
    all
}
