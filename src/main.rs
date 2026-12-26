//! Faderway: a bridge between one X32/M32 mixer (OSC over UDP) and any number of browsers (WebSocket).
//! The server knows no mixer parameters by name. The browser asks for addresses, the server fetches and caches them.

use axum::{
    Router,
    body::Bytes,
    extract::{
        State,
        ws::{Message, WebSocket, WebSocketUpgrade},
    },
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
    routing::get,
};
use rosc::{OscMessage, OscPacket, OscType};
use serde_json::{Map, Value, json};
use std::{
    collections::{BTreeMap, HashMap, HashSet, VecDeque},
    net::{IpAddr, Ipv4Addr, SocketAddr},
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant},
};
use tokio::{net::UdpSocket, sync::broadcast};

const MIXER_PORT: u16 = 10023;
const HTTP_PORT: u16 = 8032;
const OFFLINE_AFTER: Duration = Duration::from_secs(5);
/// Meters arrive every 50 ms and ping replies every PING_EVERY, so this much silence means changes may have been lost.
const DROPOUT: Duration = Duration::from_secs(1);
const PING_EVERY: Duration = Duration::from_millis(400);
const RETRY_AFTER: Duration = Duration::from_millis(400);
const MAX_TRIES: u8 = 5;
/// After a change we read the value back, because UDP may have lost it and the mixer never echoes our own changes.
const VERIFY_AFTER: Duration = Duration::from_millis(300);
/// Moves delayed longer than this (a phone coming back into Wi-Fi range) are dropped instead of surprising the audience.
const MAX_MOVE_DELAY_MS: i64 = 1000;
const READS_PER_TICK: usize = 15;
const MAX_QUEUE: usize = 20_000;

#[derive(Clone, Debug, PartialEq)]
enum Val {
    Int(i32),
    Float(f32),
    Text(String),
}

impl Val {
    fn from_osc(t: OscType) -> Option<Val> {
        match t {
            OscType::Int(i) => Some(Val::Int(i)),
            OscType::Float(f) => Some(Val::Float(f)),
            OscType::String(s) => Some(Val::Text(s)),
            _ => None,
        }
    }
    fn to_osc(&self) -> OscType {
        match self {
            Val::Int(i) => OscType::Int(*i),
            Val::Float(f) => OscType::Float(*f),
            Val::Text(s) => OscType::String(s.clone()),
        }
    }
    fn to_json(&self) -> Value {
        match self {
            Val::Int(i) => json!(i),
            Val::Float(f) => json!(f),
            Val::Text(s) => json!(s),
        }
    }
    /// Accept a browser value only if it has the type the mixer itself reported for that address.
    fn same_type(&self, v: &Value) -> Option<Val> {
        match self {
            Val::Int(_) => Some(Val::Int(i32::try_from(v.as_i64()?).ok()?)),
            Val::Float(_) => Some(Val::Float((v.as_f64()? as f32).clamp(0.0, 1.0))),
            Val::Text(_) => Some(Val::Text(
                v.as_str()?.chars().filter(|c| (' '..='~').contains(c)).take(12).collect(),
            )),
        }
    }
}

#[derive(Clone)]
enum Out {
    /// (browser that made the change or 0, address, value)
    Val(u64, String, Val),
    Text(String),
    Meters(Bytes),
}

struct Mixer {
    ip: Option<Ipv4Addr>,
    name: String,
    model: String,
    online: bool,
    last_heard: Instant,
    cache: HashMap<String, Val>,
    queue: VecDeque<String>,
    queued: HashSet<String>,
    pending: HashMap<String, (Instant, u8)>,
    verify: HashMap<String, Instant>,
    found: BTreeMap<Ipv4Addr, (String, String)>,
    resync_at: Option<Instant>,
}

struct App {
    mixer: Mutex<Mixer>,
    socket: UdpSocket,
    out: broadcast::Sender<Out>,
    next_id: AtomicU64,
}

impl Mixer {
    fn enqueue(&mut self, addr: &str) {
        if self.queue.len() < MAX_QUEUE && !self.pending.contains_key(addr) && self.queued.insert(addr.to_string()) {
            self.queue.push_back(addr.to_string());
        }
    }
    fn forget(&mut self) {
        self.cache.clear();
        self.queue.clear();
        self.queued.clear();
        self.pending.clear();
        self.verify.clear();
        self.resync_at = None;
    }
    /// A different effect in a slot gives every parameter of that slot a new meaning.
    fn forget_effect(&mut self, addr: &str) {
        if let Some(slot) = addr.strip_suffix("/type").filter(|a| a.starts_with("/fx/")) {
            let par = format!("{slot}/par/");
            self.cache.retain(|a, _| !a.starts_with(&par));
            self.verify.retain(|a, _| !a.starts_with(&par));
        }
    }
    /// Routing decides which mic preamp feeds a channel. An old answer could switch 48 V on for the wrong socket.
    fn recheck_preamps(&mut self, changed: &str) {
        if changed.ends_with("/config/source")
            || changed.starts_with("/config/routing/")
            || changed.starts_with("/config/userrout/in/")
        {
            let at = Instant::now() + VERIFY_AFTER;
            let known: Vec<_> = self.cache.keys().filter(|a| a.starts_with("/-ha/")).cloned().collect();
            self.verify.extend(known.into_iter().map(|a| (a, at)));
        }
    }
    fn status(&self) -> String {
        let found: Vec<_> =
            self.found.iter().map(|(ip, (n, m))| json!({"ip": ip.to_string(), "name": n, "model": m})).collect();
        let reach = self.ip.and_then(local_ip_towards).or_else(|| local_ip_towards(Ipv4Addr::new(192, 168, 0, 1)));
        json!({"status": {
            "online": self.online,
            "ip": self.ip.map(|i| i.to_string()),
            "name": self.name,
            "model": self.model,
            "found": found,
            "url": reach.map(|i| format!("http://{i}:{HTTP_PORT}")),
        }})
        .to_string()
    }
}

impl App {
    fn lock(&self) -> MutexGuard<'_, Mixer> {
        self.mixer.lock().unwrap()
    }
    fn tell(&self, o: Out) {
        let _ = self.out.send(o); // an error only means no browser is open
    }
    async fn send(&self, to: Ipv4Addr, addr: &str, args: Vec<OscType>) {
        let msg = OscPacket::Message(OscMessage { addr: addr.into(), args });
        if let Ok(buf) = rosc::encoder::encode(&msg) {
            let _ = self.socket.send_to(&buf, (to, MIXER_PORT)).await; // loss is handled by retry and verify
        }
    }
}

/// Which local address other devices on that network can reach us at. Sends nothing.
fn local_ip_towards(ip: Ipv4Addr) -> Option<IpAddr> {
    let s = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect((ip, MIXER_PORT)).ok()?;
    Some(s.local_addr().ok()?.ip())
}

fn readable(a: &str) -> bool {
    a.starts_with("/-ha/") || writable(a)
}

/// Only mix parameters. Leaves out scene load/delete, console preferences, the recorder and shutdown.
fn writable(a: &str) -> bool {
    const OK: [&str; 11] = [
        "/ch/", "/auxin/", "/fxrtn/", "/bus/", "/mtx/", "/main/", "/dca/", "/fx/", "/config/", "/outputs/", "/headamp/",
    ];
    a.len() < 48
        && a.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'/' || b == b'-')
        && (OK.iter().any(|p| a.starts_with(p)) || a.starts_with("/-stat/solosw/"))
}

/// The other half of a possible stereo pair: /ch/03/x <-> /ch/04/x.
fn pair_of(a: &str) -> Option<String> {
    let mut p: Vec<String> = a.split('/').map(String::from).collect();
    if !matches!(p.get(1)?.as_str(), "ch" | "auxin" | "fxrtn" | "bus" | "mtx") {
        return None;
    }
    let n = p.get(2)?.parse::<u8>().ok().filter(|n| (1..99).contains(n))?;
    p[2] = format!("{:02}", if n % 2 == 1 { n + 1 } else { n - 1 });
    Some(p.join("/"))
}

async fn receive(app: Arc<App>) {
    let mut buf = [0u8; 4096];
    loop {
        // Windows reports an earlier unreachable send as a receive error; the mixer may just be off.
        let Ok((n, SocketAddr::V4(from))) = app.socket.recv_from(&mut buf).await else {
            tokio::time::sleep(Duration::from_millis(5)).await;
            continue;
        };
        let Ok((_, OscPacket::Message(msg))) = rosc::decoder::decode_udp(&buf[..n]) else { continue };
        let from = *from.ip();
        let mut m = app.lock();
        if msg.addr == "/xinfo" {
            let text = |i: usize| match msg.args.get(i) {
                Some(OscType::String(s)) => s.clone(),
                _ => String::new(),
            };
            let who = (text(1), text(2));
            let new = m.found.insert(from, who.clone()).as_ref() != Some(&who);
            if m.ip == Some(from) {
                (m.name, m.model) = who;
            }
            if new {
                app.tell(Out::Text(m.status()));
            }
        }
        if m.ip != Some(from) {
            continue;
        }
        if m.online && m.last_heard.elapsed() > DROPOUT {
            m.resync_at = Some(Instant::now());
        }
        m.last_heard = Instant::now();
        if !m.online {
            m.online = true;
            m.forget();
            app.tell(Out::Text(m.status()));
            app.tell(Out::Text(json!({"reset": true}).to_string()));
        }
        if msg.addr.starts_with("/meters/") {
            if let (Some(OscType::Blob(b)), Ok(id)) = (msg.args.into_iter().next(), msg.addr[8..].parse::<u8>())
                && b.len() > 4
            {
                // Browser format: 4 bytes (meter set number, then padding), then little-endian floats.
                let mut v = vec![id, 0, 0, 0];
                v.extend_from_slice(&b[4..]);
                app.tell(Out::Meters(v.into()));
            }
            continue;
        }
        if msg.addr == "/-show/prepos/current" {
            m.resync_at = Some(Instant::now() + Duration::from_secs(1)); // probably a scene recall
        }
        if msg.args.len() != 1 || !readable(&msg.addr) {
            continue;
        }
        let Some(val) = msg.args.into_iter().next().and_then(Val::from_osc) else { continue };
        let asked = m.pending.remove(&msg.addr).is_some();
        if m.verify.contains_key(&msg.addr) {
            continue; // a browser is moving this right now and it will be read back, so an older value must not pull it
        }
        let changed = m.cache.get(&msg.addr) != Some(&val);
        if changed {
            m.forget_effect(&msg.addr);
            m.recheck_preamps(&msg.addr);
            m.cache.insert(msg.addr.clone(), val.clone());
        }
        if asked || changed {
            app.tell(Out::Val(0, msg.addr, val));
        }
    }
}

async fn tick(app: Arc<App>) {
    let mut every = tokio::time::interval(Duration::from_millis(10));
    every.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    // Real time, not tick counts: Windows stretches a 10 ms tick to about 16.
    let (mut next_ping, mut next_renewal) = (Instant::now(), Instant::now());
    loop {
        every.tick().await;
        let now = Instant::now();
        let mut reads = vec![];
        let (ip, online) = {
            let mut m = app.lock();
            if m.online && now - m.last_heard > OFFLINE_AFTER {
                m.online = false;
                m.forget();
                app.tell(Out::Text(m.status()));
            }
            if m.online {
                if m.resync_at.is_some_and(|t| t <= now) {
                    m.forget();
                    app.tell(Out::Text(json!({"reset": true}).to_string()));
                }
                let due: Vec<String> = m.verify.iter().filter(|(_, t)| **t <= now).map(|(a, _)| a.clone()).collect();
                for a in due {
                    m.verify.remove(&a);
                    m.enqueue(&a);
                    if let Some(p) = pair_of(&a).filter(|p| m.cache.contains_key(p)) {
                        m.enqueue(&p); // a linked partner may have moved too
                    }
                }
                let late: Vec<(String, u8)> = m
                    .pending
                    .iter()
                    .filter(|(_, (t, _))| now - *t > RETRY_AFTER)
                    .map(|(a, (_, tries))| (a.clone(), *tries))
                    .take(READS_PER_TICK)
                    .collect();
                for (a, tries) in late {
                    if tries >= MAX_TRIES {
                        m.pending.remove(&a); // this mixer or firmware has no such parameter
                    } else {
                        m.pending.insert(a.clone(), (now, tries + 1));
                        reads.push(a);
                    }
                }
                while reads.len() < READS_PER_TICK {
                    let Some(a) = m.queue.pop_front() else { break };
                    m.queued.remove(&a);
                    m.pending.insert(a.clone(), (now, 1));
                    reads.push(a);
                }
            }
            (m.ip, m.online)
        };
        if let Some(ip) = ip {
            if now >= next_ping {
                next_ping = now + PING_EVERY;
                app.send(ip, "/xinfo", vec![]).await;
            }
            // Subscriptions run out after 10 s. Renewing every 4 s survives one lost packet.
            if online && now >= next_renewal {
                next_renewal = now + Duration::from_secs(4);
                subscribe(&app, ip).await;
            }
            for a in reads {
                app.send(ip, &a, vec![]).await;
            }
        }
    }
}

async fn subscribe(app: &App, ip: Ipv4Addr) {
    app.send(ip, "/xremote", vec![]).await;
    for set in 1..=3 {
        let args = vec![OscType::String(format!("/meters/{set}")), OscType::Int(0), OscType::Int(0), OscType::Int(1)];
        app.send(ip, "/meters", args).await;
    }
}

/// Refuse other websites' pages: the page must come from us, under a name public DNS cannot fake.
fn origin_ok(host: Option<&str>, origin: Option<&str>) -> bool {
    let Some(host) = host else { return false };
    let name = host.rsplit_once(':').map_or(host, |(n, _)| n);
    let local = name.parse::<Ipv4Addr>().is_ok() || !name.contains('.') || name.ends_with(".local");
    local && origin.is_none_or(|o| o.strip_prefix("http://") == Some(host))
}

async fn upgrade(State(app): State<Arc<App>>, headers: HeaderMap, ws: WebSocketUpgrade) -> Response {
    let h = |n| headers.get(n).and_then(|v| v.to_str().ok());
    if !origin_ok(h(header::HOST), h(header::ORIGIN)) {
        return StatusCode::FORBIDDEN.into_response();
    }
    ws.max_message_size(256 * 1024).on_upgrade(move |s| browser(app, s))
}

async fn browser(app: Arc<App>, mut ws: WebSocket) {
    let id = app.next_id.fetch_add(1, Ordering::Relaxed);
    // The browser returns the last time it got from us, so a move's age never depends on the browser's own clock.
    let start = Instant::now();
    let mut stamp = tokio::time::interval(Duration::from_millis(200));
    stamp.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut rx = app.out.subscribe();
    let hello = app.lock().status();
    if ws.send(Message::Text(hello.into())).await.is_err() {
        return;
    }
    loop {
        tokio::select! {
            _ = stamp.tick() => {
                let t = json!({"t": start.elapsed().as_millis() as i64}).to_string();
                if ws.send(Message::Text(t.into())).await.is_err() { return }
            }
            got = rx.recv() => {
                // A browser that fell behind is dropped. It reconnects and asks again, so it never shows old values.
                let Ok(first) = got else { return };
                let mut vals = Map::new();
                let mut rest = vec![];
                let mut next = Some(first);
                while let Some(o) = next {
                    match o {
                        Out::Val(from, a, v) if from != id => { vals.insert(a, v.to_json()); }
                        Out::Val(..) => {}
                        Out::Text(t) => {
                            // Keep the order between values and status or reset.
                            if !vals.is_empty() { rest.push(vals_msg(std::mem::take(&mut vals))); }
                            rest.push(Message::Text(t.into()));
                        }
                        Out::Meters(b) => rest.push(Message::Binary(b)),
                    }
                    next = match rx.try_recv() {
                        Ok(o) => Some(o),
                        Err(broadcast::error::TryRecvError::Empty) => None,
                        Err(_) => return,
                    };
                }
                if !vals.is_empty() { rest.push(vals_msg(vals)); }
                for m in rest {
                    if ws.send(m).await.is_err() { return }
                }
            }
            got = ws.recv() => {
                let Some(Ok(msg)) = got else { return };
                let Message::Text(t) = msg else { continue };
                let Ok(v) = serde_json::from_str::<Value>(&t) else { continue };
                let reply = command(&app, id, &v, start.elapsed().as_millis() as i64).await;
                if !reply.is_empty() && ws.send(vals_msg(reply)).await.is_err() { return }
            }
        }
    }
}

fn vals_msg(vals: Map<String, Value>) -> Message {
    Message::Text(json!({"v": vals}).to_string().into())
}

/// Handle one browser message. Returns the values that are already known.
async fn command(app: &App, id: u64, v: &Value, now: i64) -> Map<String, Value> {
    let mut known = Map::new();
    let late = v["t"].as_i64().is_some_and(|sent| now.saturating_sub(sent) > MAX_MOVE_DELAY_MS);
    if let Some(list) = v["get"].as_array() {
        let mut m = app.lock();
        for a in list.iter().filter_map(Value::as_str).filter(|a| readable(a)) {
            match m.cache.get(a) {
                Some(val) => {
                    known.insert(a.into(), val.to_json());
                }
                None if m.online => m.enqueue(a),
                None => {} // coming online tells every browser to ask again
            }
        }
    }
    if let Some(list) = v["set"].as_array() {
        for item in list {
            let Some(a) = item[0].as_str().filter(|a| writable(a)) else { continue };
            let (ip, val) = {
                let mut m = app.lock();
                let (Some(ip), true) = (m.ip, m.online) else { break };
                if late {
                    if let Some(val) = m.cache.get(a) {
                        known.insert(a.into(), val.to_json()); // show the browser where the control really is
                    }
                    continue;
                }
                let Some(val) = m.cache.get(a).and_then(|old| old.same_type(&item[1])) else { continue };
                m.forget_effect(a);
                m.recheck_preamps(a);
                m.cache.insert(a.into(), val.clone());
                m.verify.insert(a.into(), Instant::now() + VERIFY_AFTER);
                app.tell(Out::Val(id, a.into(), val.clone()));
                (ip, val)
            };
            app.send(ip, a, vec![val.to_osc()]).await;
        }
    }
    if let Some(ip) = v["connect"].as_str().and_then(|s| s.trim().parse::<Ipv4Addr>().ok()) {
        connect(app, ip).await;
    }
    if v["scan"] == true {
        // shortcut: only searches the network Windows treats as the main one; a VPN can hide a mixer, so typing the IP
        // always works. List every network adapter if that proves annoying.
        app.send(Ipv4Addr::BROADCAST, "/xinfo", vec![]).await;
    }
    if v["resync"] == true {
        app.lock().resync_at = Some(Instant::now());
    }
    known
}

async fn connect(app: &App, ip: Ipv4Addr) {
    {
        let mut m = app.lock();
        m.forget();
        m.ip = Some(ip);
        m.online = false;
        (m.name, m.model) = m.found.get(&ip).cloned().unwrap_or_default();
        app.tell(Out::Text(m.status()));
    }
    // The reply is what marks us online. Connecting only ever reads.
    app.send(ip, "/xinfo", vec![]).await;
    subscribe(app, ip).await;
}

fn page(kind: &'static str, body: &'static str) -> impl IntoResponse {
    ([(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, "no-cache")], body)
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let socket = UdpSocket::bind("0.0.0.0:0").await?;
    socket.set_broadcast(true)?;
    let app = Arc::new(App {
        mixer: Mutex::new(Mixer {
            ip: None,
            name: String::new(),
            model: String::new(),
            online: false,
            last_heard: Instant::now(),
            cache: HashMap::new(),
            queue: VecDeque::new(),
            queued: HashSet::new(),
            pending: HashMap::new(),
            verify: HashMap::new(),
            found: BTreeMap::new(),
            resync_at: None,
        }),
        socket,
        out: broadcast::channel(8192).0,
        next_id: AtomicU64::new(1), // 0 means the mixer itself
    });
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", HTTP_PORT))
        .await
        .map_err(|e| format!("Can't open port {HTTP_PORT}. Is Faderway already running? ({e})"))?;

    tokio::spawn(receive(app.clone()));
    tokio::spawn(tick(app.clone()));
    if let Some(ip) = args.iter().find_map(|a| a.parse().ok()) {
        connect(&app, ip).await;
    }

    let here = format!("http://localhost:{HTTP_PORT}");
    println!("Faderway is running. Leave this window open.\n\n  On this computer:  {here}");
    if let Some(ip) = local_ip_towards(Ipv4Addr::new(192, 168, 0, 1)) {
        println!("  Phone or tablet:   http://{ip}:{HTTP_PORT}  (same Wi-Fi)");
    }
    println!("\nAnyone on this network can open that page and control the mixer, so use a private network.");
    if !args.iter().any(|a| a == "--no-open") {
        let opener = if cfg!(windows) { "explorer" } else if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
        let _ = std::process::Command::new(opener).arg(&here).spawn();
    }

    let routes = Router::new()
        .route("/", get(|| async { page("text/html; charset=utf-8", include_str!("../ui/index.html")) }))
        .route("/app.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/app.js")) }))
        .route("/schema.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/schema.js")) }))
        .route("/style.css", get(|| async { page("text/css; charset=utf-8", include_str!("../ui/style.css")) }))
        .route("/ws", get(upgrade))
        .with_state(app);
    axum::serve(listener, routes).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_mix_parameters_can_be_written() {
        assert!(writable("/ch/01/mix/fader") && writable("/config/routing/OUT/1-4") && writable("/-stat/solosw/01"));
        for bad in ["/load", "/delete", "/shutdown", "/-prefs/ip/addr/0", "/-ha/00/index", "/", "/ch/*/mix/on", "/ch/01 x"] {
            assert!(!writable(bad), "{bad}");
        }
        assert!(readable("/-ha/00/index"));
    }

    #[test]
    fn browser_values_must_match_the_mixers_type() {
        let f = Val::Float(0.0);
        assert_eq!(f.same_type(&json!(1)), Some(Val::Float(1.0))); // JavaScript writes 1.0 as 1
        assert_eq!(f.same_type(&json!(7.5)), Some(Val::Float(1.0)));
        assert_eq!(f.same_type(&json!("1")), None);
        assert_eq!(Val::Int(0).same_type(&json!(0.5)), None);
        assert_eq!(Val::Int(0).same_type(&json!(5_000_000_000i64)), None);
        assert_eq!(Val::Text(String::new()).same_type(&json!("Käse\nlong name here")), Some(Val::Text("Kselong name".into())));
    }

    #[test]
    fn other_websites_are_refused() {
        assert!(origin_ok(Some("192.168.1.9:8032"), Some("http://192.168.1.9:8032")));
        assert!(origin_ok(Some("localhost:8032"), Some("http://localhost:8032")));
        assert!(!origin_ok(Some("localhost:8032"), Some("https://evil.example")));
        assert!(!origin_ok(Some("evil.example:8032"), Some("http://evil.example:8032"))); // DNS rebinding
        assert!(!origin_ok(None, None));
    }

    #[test]
    fn stereo_partner() {
        assert_eq!(pair_of("/ch/01/mix/fader").as_deref(), Some("/ch/02/mix/fader"));
        assert_eq!(pair_of("/bus/16/eq/1/g").as_deref(), Some("/bus/15/eq/1/g"));
        assert_eq!(pair_of("/main/st/mix/fader"), None);
        assert_eq!(pair_of("/ch/00/x").as_deref(), None);
    }
}
