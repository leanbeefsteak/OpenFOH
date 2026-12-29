//! OSC, the language of the Behringer and Midas mixers.

use super::Val;
use rosc::{OscMessage, OscPacket, OscType};

pub fn message(addr: &str, args: Vec<OscType>) -> Vec<u8> {
    let msg = OscPacket::Message(OscMessage { addr: addr.into(), args });
    rosc::encoder::encode(&msg).unwrap_or_default() // a plain message always fits
}
pub fn parse(bytes: &[u8]) -> Option<OscMessage> {
    match rosc::decoder::decode_udp(bytes) {
        Ok((_, OscPacket::Message(msg))) => Some(msg),
        _ => None,
    }
}
pub fn text(s: impl Into<String>) -> OscType {
    OscType::String(s.into())
}
pub fn to_val(t: OscType) -> Option<Val> {
    match t {
        OscType::Int(i) => Some(Val::Int(i)),
        OscType::Float(f) if f.is_finite() => Some(Val::Float(f)), // the X Air answers NaN for controls an effect doesn't have
        OscType::String(s) => Some(Val::Text(s)),
        _ => None,
    }
}
pub fn from_val(v: &Val) -> OscType {
    match v {
        Val::Int(i) => OscType::Int(*i),
        Val::Float(f) => OscType::Float(*f),
        Val::Text(s) => OscType::String(s.clone()),
    }
}
/// /xinfo answers with its address, name and model.
pub fn who(msg: &OscMessage) -> super::Event {
    let at = |i: usize| match msg.args.get(i) {
        Some(OscType::String(s)) => s.clone(),
        _ => String::new(),
    };
    super::Event::Who { name: at(1), model: at(2) }
}
/// A /meters/7 message for the browser. The mixer puts the number of bytes or levels in front, which the browser doesn't need.
pub fn meters(msg: OscMessage, format: u8) -> Option<super::Event> {
    let id = msg.addr.strip_prefix("/meters/")?.parse::<u8>().ok()?;
    let Some(OscType::Blob(b)) = msg.args.into_iter().next().filter(|b| matches!(b, OscType::Blob(b) if b.len() > 4)) else { return None };
    let mut v = vec![id, format, 0, 0];
    v.extend_from_slice(&b[4..]);
    Some(super::Event::Meters(v))
}
/// The stereo recorder on a USB stick, of the X32 and the small X Airs. Its state: 0 stop, 1 pause, 2 play, 3 record paused, 4 record.
pub const TAPE: &str = "/-stat/tape/state";
pub const TAPE_SHOWN: [&str; 3] = ["/-stat/tape/file", "/-stat/tape/etime", "/-stat/usbmounted"];

/// One setting with its value.
pub fn setting(msg: OscMessage) -> Option<super::Event> {
    if msg.args.len() != 1 {
        return None;
    }
    let val = to_val(msg.args.into_iter().next()?)?;
    Some(super::Event::Value(msg.addr, val))
}
