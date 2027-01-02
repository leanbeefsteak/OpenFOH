//! OpenFOH: a bridge between one mixer and any number of browsers (WebSocket).
//! The browser asks for addresses, the server fetches and caches them. What differs per mixer family is in desk/.

mod desk;

use axum::{
    Router,
    serve::ListenerExt,
    body::Bytes,
    extract::{
        State,
        ws::{Message, WebSocket, WebSocketUpgrade},
    },
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
    routing::get,
};
use desk::{
    Desk, Event, Order, Port, SidePlan, Then, Val, linked_strips, pair_of,
    sqside::{self, Act, Edit, Said},
};
use serde_json::{Map, Value, json};
use std::{
    collections::{BTreeMap, HashMap, HashSet, VecDeque},
    net::{IpAddr, Ipv4Addr, SocketAddr, SocketAddrV4},
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant},
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpStream, UdpSocket},
    sync::{broadcast, mpsc},
    time::{timeout, timeout_at},
};

const HTTP_PORT: u16 = 8032; // --port 8040 picks another
const UDP_PORT: u16 = 7000;
const OFFLINE_AFTER: Duration = Duration::from_secs(5);
/// Meters arrive every 50 ms and ping replies every PING_EVERY, so this much silence means changes may have been lost.
const DROPOUT: Duration = Duration::from_secs(1);
const PING_EVERY: Duration = Duration::from_millis(400);
/// Subscriptions run out after 10 s, and an X Air's levels after 5. So this survives one lost packet.
const RENEW_EVERY: Duration = Duration::from_secs(2);
/// TCP keeps what it couldn't deliver and delivers it later, so after this much silence the connection is cut and made again.
const TCP_SILENCE: Duration = Duration::from_secs(2);
/// The same two for the second connection. There the desk was seen to say something a few times a second.
const SIDE_DROPOUT: Duration = Duration::from_millis(1500);
const SIDE_SILENCE: Duration = Duration::from_secs(3);
/// So long the second connection may take until it has told everything.
const SIDE_OPENING: Duration = Duration::from_secs(6);
/// So long we wait after the meters failed.
const METERS_FAILED: Duration = Duration::from_secs(10);
/// The whole state should be here by then, or we ask again.
const SIDE_ANSWER: Duration = Duration::from_secs(2);
/// And after so many times without any, we hang up.
const SIDE_QUIET: u8 = 5;
/// Anybody on the network can answer a search, so the list has an end.
const MAX_FOUND: usize = 64;
const RETRY_AFTER: Duration = Duration::from_millis(400);
const MAX_TRIES: u8 = 5;
/// After a change we read the value back, because UDP may have lost it and the mixer never echoes our own changes.
const VERIFY_AFTER: Duration = Duration::from_millis(300);
/// Moves delayed longer than this (a phone coming back into Wi-Fi range) are dropped instead of surprising the audience.
const MAX_MOVE_DELAY_MS: i64 = 1000;
/// How long the mixer gets to finish a big change of its own (a scene, a stereo link) before everything is read again.
const SETTLE: Duration = Duration::from_millis(1500);
const MAX_QUEUE: usize = 20_000;
/// How many questions may wait for an answer at once.
const MAX_PENDING: usize = 2000;
/// A WING stops sending meters 5 seconds after it was last asked.
const METERS_AGAIN: Duration = Duration::from_secs(2);

#[derive(Clone)]
enum Out {
    /// (browser that made the change or 0, address, value)
    Val(u64, String, Val),
    Text(String),
    /// For one browser only.
    Only(u64, String),
    Meters(Bytes),
}

struct Mixer {
    ip: Option<Ipv4Addr>,
    desk: Box<dyn Desk>,
    name: String,
    model: String,
    online: bool,
    last_heard: Instant,
    renew_at: Instant,
    cache: HashMap<String, Val>,
    queue: VecDeque<String>,
    queued: HashSet<String>,
    pending: HashMap<String, (Instant, u8)>,
    /// When to read a setting back, and whether a browser moved it. If not, what the mixer says meanwhile still counts.
    verify: HashMap<String, (Instant, bool)>,
    /// What the mixer said about a setting while a browser was moving it, for desks that can't be asked again.
    held: HashMap<String, Val>,
    /// Everything has to be asked for at once, for desks that work that way.
    read_all: bool,
    /// Counts connections, so that nothing from an old one is taken for the new one.
    session: u64,
    new_first: bool,
    /// What a mixer calls itself that answered but isn't supported.
    stranger: String,
    /// The way to a TCP desk.
    link: Option<mpsc::UnboundedSender<Vec<u8>>>,
    /// Name, model and family.
    found: BTreeMap<Ipv4Addr, (String, String, &'static str)>,
    resync_at: Option<Instant>,
    /// Some mixers send a scene's values by themselves, so an empty cache doesn't stop moves made on the old ones. This does, until everything is read again.
    loading: bool,
    /// The user asked for controls that nobody has seen at work on a real desk.
    unproven: bool,
    /// Until then the desk's list (cues) is in motion: nothing about it is read, shown or changed.
    list_at: Option<Instant>,
    /// The second connection, for desks that have one.
    side: Option<SideLink>,
    sides: u64,
    side_at: Instant,
    /// The connection whose meters are being asked for apart, and when that may be tried again.
    metering: Option<u64>,
    meters_at: Instant,
    /// For the browser: why part of the settings stays empty.
    note: &'static str,
}

struct SideLink {
    /// Which one it is, so that the end of an old one isn't taken for the end of this one.
    id: u64,
    plan: &'static SidePlan,
    send: mpsc::UnboundedSender<Vec<u8>>,
    heard: Instant,
    /// The desk has told its values.
    known: bool,
    /// How many times the whole state was asked for and hasn't come yet, and whether something was moved since the last time.
    asked: u32,
    asked_at: Instant,
    /// Since then a state has come, and how many times in a row none came at all.
    came: bool,
    quiet: u8,
    moved: bool,
    /// What the first connection must tell before the rest of the state counts. See `Desk::told_by`.
    waiting: HashSet<String>,
    /// Where the desk's scene list stands, counted from 1, if it said so since we last asked it to move. And whether a scene is being changed.
    cursor: Option<usize>,
    editing: bool,
}

/// Where messages for the mixer go.
#[derive(Clone)]
enum To {
    Udp(SocketAddrV4),
    Tcp(mpsc::UnboundedSender<Vec<u8>>),
}

struct App {
    http: u16,
    /// Started with --local: nothing outside this computer is reached.
    local: bool,
    /// Where answers to UDP questions arrive.
    udp: u16,
    mixer: Mutex<Mixer>,
    socket: UdpSocket,
    out: broadcast::Sender<Out>,
    next_id: AtomicU64,
}

impl SideLink {
    /// Heard a moment ago. A desk that is asked for its state as often as that only speaks to answer, so it gets the time between two questions on top.
    fn alive(&self) -> bool {
        self.heard.elapsed() <= if self.plan.look <= SIDE_DROPOUT { SIDE_DROPOUT + self.plan.look } else { SIDE_DROPOUT }
    }
}
impl Mixer {
    fn enqueue(&mut self, addr: &str) {
        if !self.unproven && self.desk.unproven_read(addr) {
            return; // not even asked for: the page asks again once the user has switched the unproven controls on
        }
        if self.queue.len() < MAX_QUEUE && self.desk.read(addr).is_some() && !self.pending.contains_key(addr) && self.queued.insert(addr.to_string()) {
            self.queue.push_back(addr.to_string());
        }
    }
    fn forget(&mut self) {
        self.cache.clear();
        self.queue.clear();
        self.queued.clear();
        self.pending.clear();
        self.verify.clear();
        self.held.clear();
        self.resync_at = None;
        self.loading = false;
        self.list_at = None;
    }
    /// Is this part of a list whose items are moving right now?
    fn is_moving(&self, addr: &str) -> bool {
        self.list_at.is_some() && self.desk.list().is_some_and(|l| addr.starts_with(l))
    }
    fn forget_list(&mut self, list: &str) {
        self.cache.retain(|a, _| !a.starts_with(list));
        self.queue.retain(|a| !a.starts_with(list));
        self.queued.retain(|a| !a.starts_with(list));
        self.pending.retain(|a, _| !a.starts_with(list));
        self.verify.retain(|a, _| !a.starts_with(list));
        self.held.retain(|a, _| !a.starts_with(list));
    }
    fn holds(&self, addr: &str, want: &Value) -> bool {
        self.cache.get(addr).is_some_and(|v| v.to_json() == *want)
    }
    /// Takes this as known, for `unmoved` to compare with what the mixer says.
    fn should_be(&mut self, addr: &str, want: &Value) {
        if let Some(val) = want.as_i64().map(|n| Val::Int(n as i32)).or_else(|| want.as_str().map(|s| Val::Text(s.into()))) {
            self.cache.insert(addr.into(), val);
        }
    }
    /// What else changes on the mixer when this setting does: some settings are read again, and some no longer mean the same.
    fn follow(&mut self, changed: &str) {
        if let Some(old) = self.desk.replaces(changed) {
            self.cache.retain(|a, _| !a.starts_with(&old));
            self.verify.retain(|a, _| !a.starts_with(&old));
            self.held.retain(|a, _| !a.starts_with(&old));
        }
        let at = Instant::now() + VERIFY_AFTER;
        // A fader that is ridden changes all the time. Waiting for it to rest would leave the others standing still until then.
        let rides = matches!(self.cache.get(changed), Some(Val::Float(_)));
        for a in self.cache.keys().filter(|a| self.desk.also_changes(changed, a)) {
            let due = self.verify.entry(a.clone()).or_insert((at, false));
            if !rides {
                due.0 = at;
            }
        }
    }
    /// A stereo link was changed. Switched on, the mixer copies one side over the other without telling, so moves made on the old values of both are refused until everything is read again.
    fn relink(&mut self, link: &str, on: bool) {
        self.resync_at = Some(Instant::now() + SETTLE);
        for strip in linked_strips(link).iter().filter(|_| on) {
            self.forget_list(strip);
        }
    }
    /// Is something that starts like this about to be read again, so that what we know of it may be old?
    fn is_unsure(&self, start: &str) -> bool {
        // What was asked and hasn't been answered yet is the most unsure of all. What is only checked now and then also has to be on some screen.
        self.queued.iter().chain(self.pending.keys()).any(|a| a.starts_with(start)) || self.verify.keys().any(|a| a.starts_with(start) && self.cache.contains_key(a))
    }
    fn to(&self) -> Option<To> {
        match self.desk.port() {
            Port::Udp(port) => self.ip.map(|ip| To::Udp(SocketAddrV4::new(ip, port))),
            Port::Tcp(_) => self.link.clone().map(To::Tcp),
        }
    }
    /// A move sent now might arrive much later, when the connection comes back to life.
    fn is_stuck(&self) -> bool {
        self.link.is_some() && self.last_heard.elapsed() > DROPOUT
    }
    /// Where a move for the second connection goes, if that is alive.
    fn to_side(&mut self) -> Option<To> {
        let side = self.side.as_mut().filter(|s| s.known && s.alive())?;
        side.moved = true;
        Some(To::Tcp(side.send.clone()))
    }
    fn ask_side(&mut self) {
        if let Some(side) = self.side.as_mut().filter(|s| s.known) {
            side.came &= side.asked > 0;
            side.asked += 1;
            side.asked_at = Instant::now();
            side.moved = false;
            let _ = side.send.send(side.plan.ask.to_vec());
        }
    }
    fn close_side(&mut self) {
        self.side = None; // its task ends when nobody can send to it any more
        self.note = "";
    }
    fn status(&self, app: &App) -> String {
        let found: Vec<_> =
            self.found.iter().map(|(ip, (n, m, f))| json!({"ip": ip.to_string(), "name": n, "model": m, "family": f})).collect();
        let reach = self.ip.and_then(local_ip_towards).or_else(|| local_ip_towards(Ipv4Addr::new(192, 168, 0, 1)));
        json!({"status": {
            "online": self.online,
            "ip": self.ip.map(|i| i.to_string()),
            "name": self.name,
            "model": self.model,
            "family": self.desk.family(),
            "found": found,
            "stranger": self.stranger,
            "note": self.note,
            "session": self.session,
            "unproven": self.unproven,
            "udp": app.udp,
            "url": reach.filter(|_| !app.local).map(|i| format!("http://{i}:{}", app.http)),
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
    async fn send(&self, to: &To, messages: Vec<Vec<u8>>) {
        for bytes in messages {
            // Loss is handled by retry and verify, or for TCP by connecting again.
            match to {
                To::Udp(at) => drop(self.socket.send_to(&bytes, *at).await),
                To::Tcp(link) => drop(link.send(bytes)),
            }
        }
    }
    /// Lists a mixer that answered a search.
    fn add_found(&self, m: &mut Mixer, ip: Ipv4Addr, who: (String, String, &'static str)) {
        if (m.found.len() < MAX_FOUND || m.found.contains_key(&ip)) && m.found.insert(ip, who.clone()) != Some(who) {
            self.tell_status(m);
        }
    }
    fn tell_status(&self, m: &Mixer) {
        self.tell(Out::Text(m.status(self)));
    }
    /// The browsers forget everything and ask again.
    fn start_again(&self, m: &mut Mixer) {
        m.forget();
        m.read_all = true;
        m.ask_side();
        if let Some(side) = m.side.as_ref().filter(|s| s.known && !s.plan.scenes.is_empty()) {
            let _ = side.send.send(side.plan.scenes.to_vec()); // the state doesn't have their names
        }
        self.tell(Out::Text(json!({"reset": true}).to_string()));
    }
    fn lost(&self, m: &mut Mixer) {
        if m.online {
            m.online = false;
            m.forget();
            // If the desk had just refused us, that still counts, or each hiccup of the Wi-Fi would be a chance to take another app's place.
            if let Some(side) = m.side.as_ref().filter(|s| !s.known) {
                m.side_at = Instant::now() + side.plan.again;
            }
            m.close_side();
            if let Some(d) = desk::named(m.desk.family()) {
                m.desk = d; // what it remembers may have changed by the time the mixer is back
            }
            self.tell_status(m);
        }
    }
}

/// Which local address other devices on that network can reach us at. Sends nothing.
fn local_ip_towards(ip: Ipv4Addr) -> Option<IpAddr> {
    let s = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect((ip, HTTP_PORT)).ok()?;
    Some(s.local_addr().ok()?.ip())
}

async fn receive(app: Arc<App>) {
    let mut buf = [0u8; 4096];
    loop {
        // Windows reports an earlier unreachable send as a receive error; the mixer may just be off.
        let Ok((n, SocketAddr::V4(from))) = app.socket.recv_from(&mut buf).await else {
            tokio::time::sleep(Duration::from_millis(5)).await;
            continue;
        };
        let (from, port) = (*from.ip(), Port::Udp(from.port()));
        let mut m = app.lock();
        if port == Port::Udp(desk::FINDER) {
            if let Some(who) = desk::found(&buf[..n]) {
                app.add_found(&mut m, from, who);
            }
            continue;
        }
        let mine = m.ip == Some(from);
        let own = mine && (port == m.desk.port() || m.desk.any_source());
        if mine && m.online && !own {
            continue;
        }
        let mut family = m.desk.family();
        let events = if own {
            m.desk.decode(&buf[..n])
        } else {
            let Some(mut d) = desk::all().find(|d| d.port() == port) else { continue };
            family = d.family();
            let events = d.decode(&buf[..n]);
            if mine && m.link.is_none() && events.as_deref().is_some_and(knows_itself) {
                m.desk = d; // the port that answers says which family this is
            }
            events
        };
        let Some(events) = events else { continue };
        for e in &events {
            if let Event::Who { name, model } = e {
                if mine && (own || port == m.desk.port()) {
                    (m.name, m.model) = (name.clone(), model.clone());
                }
                app.add_found(&mut m, from, (name.clone(), model.clone(), family));
            }
        }
        if mine && (own || port == m.desk.port()) {
            hear(&app, &mut m, events);
        }
    }
}

fn knows_itself(events: &[Event]) -> bool {
    events.iter().any(|e| matches!(e, Event::Who { .. }))
}

/// Something came from the mixer we are connected to, or connecting to.
fn hear(app: &App, m: &mut Mixer, events: Vec<Event>) {
    if let Some(Event::Stranger(name)) = events.first() && m.stranger != *name {
        m.stranger.clone_from(name);
        app.tell_status(m);
    }
    // Only Who, the answer to a probe, says for certain that this is the mixer. Without that nothing else makes sense.
    if !m.online && !knows_itself(&events) {
        return;
    }
    if m.online && m.last_heard.elapsed() > DROPOUT {
        m.resync_at.get_or_insert_with(Instant::now); // one that is planned waits for the mixer to be done with something
    }
    m.last_heard = Instant::now();
    if let Some(who) = events.iter().find_map(|e| if let Event::Who { name, model } = e { Some((name.clone(), model.clone())) } else { None }) {
        (m.name, m.model) = who;
    }
    if !m.online {
        m.online = true;
        m.renew_at = Instant::now();
        app.tell_status(m);
        app.start_again(m);
    }
    for e in events {
        match e {
            Event::Who { .. } | Event::Stranger(_) => {}
            Event::Meters(bytes) => app.tell(Out::Meters(bytes.into())),
            Event::Done(what, ok) => app.tell(Out::Text(json!({"show": {"done": what, "ok": ok}}).to_string())),
            Event::Reload { hold } => {
                m.resync_at = Some(Instant::now() + SETTLE);
                m.loading |= hold;
            }
            Event::Value(addr, val) if m.desk.readable(&addr) => learn(app, m, addr, val),
            Event::Value(..) => {}
        }
    }
}

fn learn(app: &App, m: &mut Mixer, addr: String, val: Val) {
    let asked = m.pending.remove(&addr).is_some();
    if m.is_moving(&addr) {
        return;
    }
    if m.verify.get(&addr).is_some_and(|(_, moved)| *moved) {
        if m.desk.read(&addr).is_none() {
            m.held.insert(addr, val);
        }
        return; // a browser is moving this right now and it will be read back, so an older value must not pull it
    }
    let changed = m.cache.get(&addr) != Some(&val);
    if changed {
        m.follow(&addr);
        if m.cache.insert(addr.clone(), val.clone()).is_some() && m.desk.is_link(&addr) {
            m.relink(&addr, val == Val::Int(1));
        }
    }
    if asked || changed {
        app.tell(Out::Val(0, addr, val));
    }
}

/// For desks that send their meters apart. Only for show: if it fails nothing else notices, and it is tried again.
fn open_meters(app: &Arc<App>, m: &mut Mixer) {
    if !m.online || m.metering == Some(m.session) || m.meters_at > Instant::now() {
        return;
    }
    if let (Some(ip), Some(port)) = (m.ip, m.desk.meter_port()) {
        m.metering = Some(m.session);
        tokio::spawn(meter_stream(app.clone(), m.session, SocketAddrV4::new(ip, port)));
    }
}
async fn meter_stream(app: Arc<App>, session: u64, at: SocketAddrV4) {
    let wanted = |m: &Mixer| m.online && m.session == session;
    if let Ok(Ok(mut link)) = timeout(TCP_SILENCE, TcpStream::connect(at)).await
        && let Ok(here) = link.local_addr()
        && let Ok(udp) = UdpSocket::bind((here.ip(), 0)).await
        && let Ok(own) = udp.local_addr()
    {
        let (mut again, mut first) = (tokio::time::interval(METERS_AGAIN), true);
        let (mut heard, mut levels) = ([0u8; 4096], [0u8; 4096]);
        loop {
            tokio::select! {
                _ = again.tick() => {
                    let ask = {
                        let m = app.lock();
                        if !wanted(&m) { break }
                        m.desk.ask_meters(own.port(), first)
                    };
                    first = false;
                    if !matches!(timeout(TCP_SILENCE, link.write_all(&ask)).await, Ok(Ok(()))) { break }
                }
                // Read, or the desk couldn't send any more, but of no use here.
                got = link.read(&mut heard) => if !matches!(got, Ok(1..)) { break },
                got = udp.recv_from(&mut levels) => {
                    let Ok((n, from)) = got else { continue };
                    let m = app.lock();
                    if !wanted(&m) { break }
                    if from.ip() == *at.ip() {
                        m.desk.meters(&levels[..n]).into_iter().for_each(|set| app.tell(Out::Meters(set.into())));
                    }
                }
            }
        }
    }
    let mut m = app.lock();
    if m.metering == Some(session) {
        m.metering = None;
        // Not after a dropout or another mixer: then nothing failed, and the meters should be back with the rest.
        if wanted(&m) {
            m.meters_at = Instant::now() + METERS_FAILED;
        }
    }
}

/// Opens the second connection of a desk that has one, once the desk is known.
fn open_side(app: &Arc<App>, m: &mut Mixer) {
    let (Some(ip), Some(plan)) = (m.ip.filter(|_| m.online && m.side.is_none() && m.side_at <= Instant::now()), m.desk.side()) else { return };
    let (send, messages) = mpsc::unbounded_channel();
    m.sides += 1;
    m.side = Some(SideLink { id: m.sides, plan, send, heard: Instant::now(), known: false, asked: 1, asked_at: Instant::now(), came: false, quiet: 0, moved: false, waiting: HashSet::new(), cursor: None, editing: false }); // the opening ends with asking
    tokio::spawn(side_stream(app.clone(), m.sides, plan, SocketAddrV4::new(ip, sqside::PORT), messages));
}

const SOLO: &str = "/-stat/solosw/";

/// Something came over the second connection. Only its values count: whether the desk is there is decided by the first one. Gives a reason to hang up.
fn hear_side(app: &App, id: u64, said: Vec<Said>) -> Result<Vec<Vec<u8>>, &'static str> {
    let (mut replies, mut m) = (vec![], app.lock());
    for one in said {
        let m = &mut *m;
        let Some(side) = m.side.as_mut().filter(|s| s.id == id) else { return Err("") };
        let (plan, whole) = (side.plan, matches!(one, Said::State(_)));
        let values = match one {
            Said::Reply(bytes) => {
                replies.push(bytes);
                continue;
            }
            Said::Full => return Err(side.plan.full),
            Said::State(None) => return Err(side.plan.strange),
            Said::State(Some(all)) => {
                side.asked = side.asked.saturating_sub(1);
                (side.asked_at, side.came, side.quiet) = (Instant::now(), true, 0);
                if side.asked > 0 || side.moved {
                    continue; // from before a move, which will be read back
                }
                side.waiting.clear();
                if !side.known || !m.note.is_empty() {
                    side.known = true;
                    m.note = "";
                    app.tell_status(m);
                }
                all
            }
            Said::Value(addr, val) => vec![(addr, val)],
            Said::Odd(addr) => {
                m.verify.entry(addr).or_insert((Instant::now() + VERIFY_AFTER, false)); // the whole state won't have it, and then it goes
                continue;
            }
            Said::Values(all) => all,
            Said::Effect(slot, control, n) => m.cache.get(&format!("/fx/{}/type", slot + 1)).and_then(|kind| (side.plan.effect)(slot, kind, control, n)).into_iter().collect(),
            Said::Cursor(scene) => {
                side.cursor = Some(scene);
                continue;
            }
            Said::Meters(bytes) => {
                app.tell(Out::Meters(bytes.into()));
                continue;
            }
            Said::Bit(addr, bit, on) => {
                let Some(Val::Int(old)) = m.cache.get(&addr) else { continue };
                let new = old & !(1 << bit) | i32::from(on) << bit;
                vec![(addr, Val::Int(new))]
            }
        };
        if whole {
            let (there, before): (HashSet<_>, _) = (values.iter().map(|(a, _)| a).collect(), m.cache.len());
            let Mixer { cache, desk, verify, .. } = m;
            cache.retain(|a, _| !desk.on_side(a) || !(plan.stated)(a) || there.contains(a) || verify.get(a).is_some_and(|(_, moved)| *moved));
            if cache.len() < before {
                app.tell(Out::Text(json!({"reset": true}).to_string())); // nobody can move what isn't known any more
            }
        }
        for (addr, val) in values {
            if let Some(first) = m.desk.told_by(&addr).filter(|a| !m.cache.contains_key(a)) {
                m.enqueue(&first);
                if let Some(side) = m.side.as_mut() {
                    side.waiting.insert(first);
                }
                continue;
            }
            learn(app, m, addr, val);
        }
    }
    Ok(replies)
}

async fn side_stream(app: Arc<App>, id: u64, plan: &'static SidePlan, at: SocketAddrV4, mut messages: mpsc::UnboundedReceiver<Vec<u8>>) {
    let (mut why, start) = (plan.silent, tokio::time::Instant::now());
    if let Ok(Ok(mut link)) = timeout(TCP_SILENCE, TcpStream::connect(at)).await {
        let _ = link.set_nodelay(true);
        let (mut buf, mut heard, mut open) = ([0u8; 16384], start, false);
        let mut alive = tokio::time::interval(Duration::from_secs(1));
        // The desk sends its meters by UDP, from its own address. A firewall can stop them, and then only the meters and solo are missing.
        let udp = match link.local_addr() {
            Ok(here) => UdpSocket::bind((here.ip(), 0)).await.ok(),
            Err(_) => None,
        };
        let (mut levels, mut metered) = (vec![0u8; 65536], None::<Instant>);
        let mut side = (plan.new)(udp.as_ref().and_then(|u| u.local_addr().ok()).map_or(0, |a| a.port()));
        let mut next = vec![side.open()];
        'link: loop {
            for bytes in std::mem::take(&mut next) {
                if !matches!(timeout(TCP_SILENCE, link.write_all(&bytes)).await, Ok(Ok(()))) {
                    break 'link;
                }
            }
            tokio::select! {
                got = messages.recv() => {
                    let Some(bytes) = got else { return drop(link.set_zero_linger()) };
                    next.extend(side.out(bytes));
                }
                got = async { match &udp { Some(u) => u.recv_from(&mut levels).await, None => std::future::pending().await } } => {
                    let Ok((n, from)) = got else {
                        tokio::time::sleep(Duration::from_millis(5)).await; // an earlier send that didn't arrive, as in `receive`
                        continue;
                    };
                    if from.ip() != *at.ip() {
                        continue;
                    }
                    metered = Some(Instant::now());
                    let said = { let m = app.lock(); side.meters(&levels[..n], &|a| m.cache.get(a) == Some(&Val::Int(1))) };
                    let _ = hear_side(&app, id, said);
                }
                _ = alive.tick() => {
                    // Solo comes with the meters only, so without them it may be old. Not on a desk whose solos come another way: they couldn't be asked for again.
                    if metered.is_some_and(|t| t.elapsed() > TCP_SILENCE) && app.lock().desk.on_side(&format!("{SOLO}01")) {
                        metered = None;
                        app.lock().forget_list(SOLO);
                        app.tell(Out::Text(json!({"forget": SOLO}).to_string()));
                    }
                    let mut m = app.lock();
                    if m.side.as_ref().is_some_and(|s| s.id == id && s.quiet >= SIDE_QUIET) {
                        break; // it talks, but has stopped telling its state, so what we know may be old
                    }
                    open = open || m.side.as_ref().is_some_and(|s| s.id == id && s.known);
                    // Nobody has seen what the desk says when another effect is loaded, so only the state tells.
                    if m.side.as_ref().is_some_and(|s| s.id == id && s.asked == 0 && (s.asked_at.elapsed() > plan.look || s.waiting.iter().any(|a| m.cache.contains_key(a)))) {
                        m.ask_side();
                    }
                    drop(m);
                    if open {
                        let (bytes, more) = side.alive();
                        next.push(bytes);
                        if let (Some(udp), Some((port, bytes))) = (&udp, more) {
                            let _ = udp.try_send_to(&bytes, SocketAddrV4::new(*at.ip(), port).into());
                        }
                    } else if start.elapsed() > SIDE_OPENING {
                        break;
                    }
                }
                got = timeout_at(heard + SIDE_SILENCE, link.read(&mut buf)) => {
                    let Ok(Ok(n @ 1..)) = got else { break };
                    heard = tokio::time::Instant::now();
                    if let Some(s) = app.lock().side.as_mut().filter(|s| s.id == id) { s.heard = Instant::now() }
                    let Some(said) = side.decode(&buf[..n]) else { break };
                    match hear_side(&app, id, said) {
                        Ok(replies) => next.extend(replies),
                        Err(reason) => { why = reason; break }
                    }
                }
            }
        }
        let _ = link.set_zero_linger(); // throw away moves that were never delivered
    }
    let mut lock = app.lock();
    let m = &mut *lock;
    if m.side.take_if(|s| s.id == id).is_none() {
        return;
    }
    m.side_at = Instant::now() + plan.again;
    // Its values may be old by now, and must not be moved. The mix stays: a new note makes every page ask again, and the mix is answered at once.
    m.cache.retain(|a, _| !m.desk.on_side(a));
    m.verify.retain(|a, _| !m.desk.on_side(a));
    m.held.retain(|a, _| !m.desk.on_side(a));
    if m.note != why {
        m.note = why;
        app.tell_status(m);
    }
}

async fn tick(app: Arc<App>) {
    let mut every = tokio::time::interval(Duration::from_millis(10));
    every.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    // Real time, not tick counts: Windows stretches a 10 ms tick to about 16.
    let mut next_ping = Instant::now();
    loop {
        every.tick().await;
        let now = Instant::now();
        let mut reads = vec![];
        let (to, probe, more) = {
            let mut m = app.lock();
            let batch = m.desk.reads_per_tick();
            // New questions get their share, or a mixer that ignores some would hold up all others. With one at a time they take turns.
            m.new_first ^= batch > 0;
            let new = if m.queue.is_empty() { 0 } else { (batch + usize::from(m.new_first)) / 2 };
            if m.online && now - m.last_heard > OFFLINE_AFTER {
                app.lost(&mut m);
            }
            open_side(&app, &mut m);
            open_meters(&app, &mut m);
            if m.online {
                if m.resync_at.is_some_and(|t| t <= now) {
                    app.start_again(&mut m);
                }
                if m.list_at.is_some_and(|t| t <= now) {
                    m.list_at = None;
                    if let Some(list) = m.desk.list() {
                        m.forget_list(list);
                        app.tell(Out::Text(json!({"forget": list}).to_string()));
                    }
                }
                let due: Vec<String> = m.verify.iter().filter(|(_, (t, _))| *t <= now).map(|(a, _)| a.clone()).collect();
                let mut ask_side = false;
                for a in due {
                    let moved = m.verify.remove(&a).is_some_and(|(_, moved)| moved);
                    let held = m.held.remove(&a);
                    // Two people may have moved it at once, and each page then shows what the other sent. Nothing is read back that would put that right.
                    if moved && held.is_none() && m.desk.read(&a).is_none() && let Some(val) = m.cache.get(&a) {
                        app.tell(Out::Val(0, a.clone(), val.clone()));
                    }
                    if m.desk.on_side(&a) && m.desk.side().is_some_and(|plan| (plan.stated)(&a)) {
                        ask_side = true; // the whole state says it, and is newer than what was held
                        continue;
                    }
                    if let Some(val) = held {
                        learn(&app, &mut m, a.clone(), val);
                        if moved && let Some(val) = m.cache.get(&a) {
                            app.tell(Out::Val(0, a, val.clone()));
                        }
                        continue;
                    }
                    m.enqueue(&a);
                    if let Some(p) = pair_of(&a).filter(|p| m.cache.contains_key(p)) {
                        m.enqueue(&p); // a linked partner may have moved too
                    }
                }
                if let Some(side) = m.side.as_mut().filter(|s| s.known && s.asked > 0 && s.asked_at.elapsed() > SIDE_ANSWER) {
                    // If others came, one is missing, or it gave one for two questions. If none did, they may all be late, and the first of them could be from before a move.
                    if side.came {
                        side.asked = 0;
                    } else {
                        side.quiet += 1;
                    }
                    ask_side = true;
                }
                if ask_side {
                    m.ask_side();
                }
                let late: Vec<(String, u8)> = m
                    .pending
                    .iter()
                    .filter(|(_, (t, _))| now - *t > RETRY_AFTER)
                    .map(|(a, (_, tries))| (a.clone(), *tries))
                    .take(batch - new)
                    .collect();
                for (a, tries) in late {
                    if tries >= MAX_TRIES {
                        m.pending.remove(&a); // this mixer or firmware has no such parameter
                    } else {
                        m.pending.insert(a.clone(), (now, tries + 1));
                        reads.push(a);
                    }
                }
                // With a limit, or questions that the mixer never answers would pile up faster than they are given up.
                while reads.len() < batch && m.pending.len() < MAX_PENDING {
                    let Some(a) = m.queue.pop_front() else { break };
                    m.queued.remove(&a);
                    m.pending.insert(a.clone(), (now, 1));
                    reads.push(a);
                }
            }
            let mut more = vec![];
            if m.online && now >= m.renew_at {
                m.renew_at = now + RENEW_EVERY;
                more = m.desk.keep_alive();
            }
            if m.online && std::mem::take(&mut m.read_all) {
                more.extend(m.desk.read_all());
            }
            more.extend(reads.iter().filter_map(|a| m.desk.read(a)));
            let probe = (now >= next_ping && (m.online || m.link.is_some())).then(|| m.desk.probe());
            (m.to().zip(m.ip), probe, more)
        };
        if let Some((to, ip)) = to {
            if now >= next_ping {
                next_ping = now + PING_EVERY;
                match probe {
                    Some(probe) => app.send(&to, probe).await,
                    None => probe_all(&app, ip).await,
                }
            }
            app.send(&to, more).await;
        }
    }
}

/// Until a mixer answers, any family could be at that address.
async fn probe_all(app: &App, ip: Ipv4Addr) {
    let probes: Vec<_> = desk::all().filter_map(|d| if let Port::Udp(p) = d.port() { Some((p, d.probe())) } else { None }).collect();
    for (port, probe) in probes {
        app.send(&To::Udp(SocketAddrV4::new(ip, port)), probe).await;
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
    let hello = app.lock().status(&app);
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
                let mut levels = BTreeMap::new(); // only the newest of each set, or a slow phone would fall further and further behind
                let mut next = Some(first);
                while let Some(o) = next {
                    match o {
                        Out::Val(from, a, v) if from != id => { vals.insert(a, v.to_json()); }
                        Out::Val(..) => {}
                        Out::Only(to, _) if to != id => {}
                        Out::Text(t) | Out::Only(_, t) => {
                            // Keep the order between values and status or reset.
                            if !vals.is_empty() { rest.push(vals_msg(std::mem::take(&mut vals))); }
                            rest.push(Message::Text(t.into()));
                        }
                        Out::Meters(b) => drop(levels.insert(b.first().copied(), b)),
                    }
                    next = match rx.try_recv() {
                        Ok(o) => Some(o),
                        Err(broadcast::error::TryRecvError::Empty) => None,
                        Err(_) => return,
                    };
                }
                if !vals.is_empty() { rest.push(vals_msg(vals)); }
                rest.extend(levels.into_values().map(Message::Binary));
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

/// Asks the mixer whether `a` still has this value, because the desk may move the items of its list without telling us.
/// If not, or if no answer comes, it is read again (with its whole list, if it is in one) and the caller must not act.
async fn unmoved(app: &App, a: &str, want: &Value) -> bool {
    let ask = {
        let mut m = app.lock();
        let ask = m.to().filter(|_| m.online && !m.is_moving(a) && m.holds(a, want)).zip(m.desk.read(a));
        m.cache.remove(a);
        m.verify.remove(a); // or the answer would be thrown away
        ask
    };
    if let Some((to, question)) = ask {
        for i in 0..50 {
            if i % 15 == 0 {
                app.send(&to, vec![question.clone()]).await; // the question or its answer can get lost
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
            let m = app.lock();
            if m.cache.contains_key(a) {
                if m.holds(a, want) {
                    return true;
                }
                break;
            }
        }
    }
    let mut m = app.lock();
    if let Some(list) = m.desk.list().filter(|l| a.starts_with(l)) {
        m.list_at.get_or_insert(Instant::now()); // an item being added or deleted keeps its longer wait
        app.tell(Out::Text(json!({"forget": list, "stale": true}).to_string()));
    } else {
        m.cache.remove(a);
        m.enqueue(a); // or the next try would be refused as well
    }
    false
}

const NOT_DONE: &str = "Nothing was done: something had changed at the mixer, or an answer got lost. Look again before you try once more.";
const NOT_SURE: &str = "The mixer didn’t confirm it. Check there before you try again.";
const ORDER_UNPROVEN: &str = "Loading a scene is unproven on this desk, so nothing was done. Turn on “Show unproven controls” on the Connect page first.";
const NOT_READY: &str = "The desk isn’t ready for that, so nothing was done. Try again in a moment.";

/// Saves, renames or deletes a stored scene over the second connection, once. Gives what to tell the user.
async fn edit_scene(app: &App, edit: &Edit) -> String {
    let id = {
        let mut m = app.lock();
        let ready = m.online && !m.loading && !m.is_stuck();
        let Some(side) = m.side.as_mut().filter(|s| ready && !s.plan.scenes.is_empty() && s.known && !s.editing && s.alive()) else { return NOT_READY.into() };
        side.editing = true;
        side.id
    };
    let text = change_scene(app, id, edit).await;
    if let Some(side) = app.lock().side.as_mut().filter(|s| s.id == id) {
        side.editing = false;
    }
    text
}

async fn change_scene(app: &App, id: u64, edit: &Edit) -> String {
    let n = edit.scene;
    match scene_name(app, id, n).await {
        None => return "The desk didn’t tell its scenes, so nothing was done. Try again in a moment.".into(),
        Some(now) if now != edit.old => return format!("Scene {n} on the desk isn’t what the page showed, so nothing was done. Look at the list and try again."),
        _ => {}
    }
    let (direct, named_first) = app.lock().side.as_ref().filter(|s| s.id == id).map_or((false, false), |s| (s.plan.direct.is_some(), s.plan.named_first));
    // Such a desk only counts an empty scene as stored once it has a name, and after storing its list shows nothing new. So the name goes first, as the program that this comes from does it.
    if named_first && let Act::Save(name) = &edit.act && edit.old != *name {
        let rename = Edit { act: Act::Rename(name.clone()), ..edit.clone() };
        if !at_cursor(app, id, &rename).await || scene_after(app, id, n).await.as_ref() != Some(name) {
            return format!("The desk didn’t take that name for scene {n}, so the mix wasn’t stored. Check the scene there.");
        }
    }
    // Loading goes by the desk's cursor whatever number it is given (seen on an SQ-6), so saving may too. Without the desk's word nothing is sent.
    if !at_cursor(app, id, edit).await {
        return if direct { format!("The desk can’t do that with scene {n}, so nothing was done.") } else { format!("The desk didn’t go to scene {n} in its list, so nothing was done.") };
    }
    let unsure = format!("The desk doesn’t say how that went. Check scene {n} on the desk.");
    let Some(now) = scene_after(app, id, n).await else { return unsure };
    match &edit.act {
        Act::Delete if now.is_empty() => format!("Deleted scene {n}."),
        Act::Delete => format!("The desk still has scene {n}. Check it there."),
        Act::Rename(name) if now == *name => format!("Scene {n} is now “{name}”."),
        Act::Rename(_) => format!("The desk still calls scene {n} “{now}”. Check it there."),
        Act::Save(_) if now.is_empty() => format!("The desk didn’t save scene {n}. Check it there."),
        Act::Save(name) => {
            // It has its own name for a new scene, and keeps the one that an old scene had.
            if now != *name {
                let rename = Edit { act: Act::Rename(name.clone()), ..edit.clone() };
                if !at_cursor(app, id, &rename).await || scene_after(app, id, n).await.as_ref() != Some(name) {
                    return format!("Scene {n} was saved, but maybe not with that name. Check it on the desk.");
                }
            }
            match edit.old.as_str() {
                // Named before it was stored, so the list can't tell if the mix went in.
                "" if named_first => format!("Sent. Scene {n} is now “{name}”, but the desk doesn’t say if it stored the mix, so check it there."),
                "" => format!("Saved scene {n} “{name}”."),
                old if old == name => format!("Sent. The desk doesn’t say if it replaced scene {n}, so check it there."),
                // The rename works on its own, so the old mix may now have the new name.
                _ => format!("Sent. The list shows the new name even if the desk didn’t replace scene {n}, so check it there."),
            }
        }
    }
}

/// Moves the desk's list to that scene, and sends the change in the same moment that the desk says it stands there, or not at all.
/// It asks every time: what the desk said for an earlier change may be old by now.
async fn at_cursor(app: &App, id: u64, edit: &Edit) -> bool {
    {
        let mut m = app.lock();
        let ready = m.online && !m.loading;
        let Some(side) = m.side.as_mut().filter(|s| s.id == id) else { return false };
        if let Some(direct) = side.plan.direct {
            return ready && direct(edit).is_some_and(|bytes| side.send.send(bytes).is_ok());
        }
        side.cursor = None;
        let _ = side.send.send(edit.select());
    }
    for _ in 0..100 {
        {
            let m = app.lock();
            let Some(side) = m.side.as_ref().filter(|s| s.id == id && m.online && !m.loading) else { return false };
            if side.cursor == Some(edit.scene) {
                return side.send.send(edit.message()).is_ok();
            }
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    false
}

/// The name of a scene after a change, which the desk needs a moment for.
async fn scene_after(app: &App, id: u64, n: usize) -> Option<String> {
    tokio::time::sleep(Duration::from_millis(600)).await;
    scene_name(app, id, n).await
}

/// The name of a scene as the desk has it now. Empty: there is none.
async fn scene_name(app: &App, id: u64, n: usize) -> Option<String> {
    let addr = sqside::scene(n);
    {
        let mut m = app.lock();
        let side = m.side.as_ref().filter(|s| s.id == id)?;
        side.send.send(side.plan.scenes.to_vec()).ok()?;
        m.cache.remove(&addr);
    }
    for _ in 0..100 {
        tokio::time::sleep(Duration::from_millis(10)).await;
        let m = app.lock();
        m.side.as_ref().filter(|s| s.id == id)?;
        if let Some(Val::Text(name)) = m.cache.get(&addr) {
            return Some(name.trim().to_string());
        }
    }
    None
}

/// Handle one browser message. Returns the values that are already known.
async fn command(app: &Arc<App>, id: u64, v: &Value, now: i64) -> Map<String, Value> {
    let mut known = Map::new();
    let slow = v["t"].as_i64().is_some_and(|sent| now.saturating_sub(sent) > MAX_MOVE_DELAY_MS);
    // Meant for the mixer that this page showed. Somebody may have chosen another one since.
    let session = app.lock().session;
    let late = slow || v["s"].as_u64().is_some_and(|s| s != session);
    if let Some(list) = v["get"].as_array() {
        let mut m = app.lock();
        for a in list.iter().filter_map(Value::as_str) {
            if !m.desk.readable(a) {
                continue;
            }
            match m.cache.get(a) {
                Some(val) => {
                    known.insert(a.into(), val.to_json());
                }
                None if m.online && !m.is_moving(a) => m.enqueue(a),
                None => {} // every browser is told to ask again once we're online or the list has settled
            }
        }
    }
    if let Some(list) = v["set"].as_array() {
        for item in list {
            let Some(a) = item[0].as_str() else { continue };
            let which = {
                let m = app.lock();
                if !m.desk.writable(a) {
                    continue;
                }
                m.desk.list_item(a).map(|n| (m.cache.get(&n).map_or(Value::Null, Val::to_json), n))
            };
            if let Some((seen, n)) = which
                && !late
                && !unmoved(app, &n, &seen).await
            {
                continue;
            }
            let (to, bytes) = {
                let mut m = app.lock();
                let (Some(to), true) = (m.to(), m.online) else { break };
                if m.session != session {
                    break; // another mixer since we looked
                }
                if late || m.is_stuck() {
                    if let Some(val) = m.cache.get(a) {
                        known.insert(a.into(), val.to_json()); // show the browser where the control really is
                    }
                    continue;
                }
                if m.loading {
                    continue; // the reset that ends the loading puts the control right
                }
                if m.desk.unproven(a) && !m.unproven {
                    if let Some(val) = m.cache.get(a) {
                        known.insert(a.into(), val.to_json()); // the page goes back to what the desk has
                    }
                    continue;
                }
                if let Some(start) = m.desk.decided_by(a) && m.is_unsure(start) {
                    if let Some(val) = m.cache.get(a) {
                        known.insert(a.into(), val.to_json());
                    }
                    continue;
                }
                let Some((old, val)) = m.cache.get(a).and_then(|old| Some((old.clone(), old.same_type(&item[1], m.desk.longest_name())?))) else { continue };
                let to = if m.desk.on_side(a) { m.to_side() } else { Some(to) };
                let Some(to) = to.filter(|_| m.unproven || !m.desk.unproven_value(a, &old, &val)) else {
                    known.insert(a.into(), m.cache[a].to_json());
                    continue;
                };
                m.follow(a);
                m.cache.insert(a.into(), val.clone());
                m.verify.insert(a.into(), (Instant::now() + VERIFY_AFTER, true));
                // The other half of a linked pair moves with it. While this one is ridden it has to follow on the page, or a touch there would start from its old place.
                // Not on a second connection: there one answer is the desk's whole state, too much to ask for all through a drag.
                if let Some(p) = pair_of(a).filter(|p| m.cache.contains_key(p) && !m.desk.on_side(p)) {
                    m.verify.entry(p).or_insert((Instant::now() + VERIFY_AFTER, false));
                }
                m.held.remove(a); // said before this move, so no longer true
                if m.desk.is_link(a) {
                    m.relink(a, val == Val::Int(1));
                }
                let bytes = m.desk.change(a, &old, &val, &|x| m.cache.get(x).cloned());
                app.tell(Out::Val(id, a.into(), val));
                (to, bytes)
            };
            app.send(&to, bytes).await;
        }
    }
    let order = {
        let m = app.lock();
        // A desk where loading a scene is unproven says so under this name.
        let guess = !m.unproven && m.desk.unproven("/-snap/load");
        let order = m.desk.order(v).filter(|_| !late);
        if guess && order.is_some() {
            app.tell(Out::Only(id, json!({"say": ORDER_UNPROVEN}).to_string()));
        }
        order.filter(|_| !guess)
    };
    if let Some(Order { first, send, only_if, then }) = order {
        let two = !first.is_empty();
        let mut go = true;
        if two {
            let to = {
                let m = app.lock();
                m.to().filter(|_| m.online && !m.is_stuck() && !m.loading && m.session == session)
            };
            go = to.is_some();
            if let Some(to) = to {
                app.send(&to, first).await;
            }
        }
        for (a, want) in &only_if {
            if go && two {
                app.lock().should_be(a, want);
            }
            go = go && unmoved(app, a, want).await;
        }
        if two && !go {
            let done = v["snap"][0].as_str().unwrap_or(if v["snippet"].is_array() { "save" } else { "load" });
            app.tell(Out::Only(id, json!({"show": {"done": done, "ok": false}}).to_string()));
        }
        let mut confirm = None;
        let to = {
            let mut m = app.lock();
            let to = m.to().filter(|_| go && m.online && !m.is_stuck() && m.session == session);
            let at = Instant::now() + SETTLE;
            if to.is_some() {
                match then {
                    Then::Reload { hold } => {
                        m.forget(); // refuses moves made on the old values until everything is read again
                        m.resync_at = Some(at);
                        m.loading = hold;
                    }
                    Then::Confirm { only_if, send } => confirm = Some((only_if, send)),
                    Then::ReadAgain(list) => m.verify.extend(list.into_iter().map(|a| (a, (at, false)))),
                    Then::ListMoves => {
                        m.list_at = Some(at);
                        if let Some(list) = m.desk.list() {
                            m.forget_list(list);
                            app.tell(Out::Text(json!({"forget": list}).to_string()));
                        }
                    }
                }
            }
            to
        };
        // Never repeated on its own: a second load would undo whatever was mixed since the first.
        go = to.is_some();
        let begun = go;
        if let Some(to) = to {
            app.send(&to, send).await;
        }
        if let Some((only_if, send)) = confirm {
            for (a, want) in &only_if {
                if go {
                    app.lock().should_be(a, want);
                }
                go = go && unmoved(app, a, want).await;
            }
            let to = {
                let m = app.lock();
                m.to().filter(|_| go && m.online && !m.is_stuck() && !m.loading && m.session == session)
            };
            go = to.is_some();
            if let Some(to) = to {
                app.send(&to, send).await;
            }
            if go && v["snap"][0] == "rename" {
                app.tell(Out::Only(id, json!({"show": {"done": "rename", "ok": true}}).to_string()));
            }
        }
        if go && v["play"].is_array() {
            let mut m = app.lock();
            only_if.iter().for_each(|(a, _)| m.enqueue(a)); // a desk doesn't repeat to us what we changed, and the page waits for it
        }
        // A list says by itself that it moved.
        let listed = app.lock().desk.list().is_some_and(|l| only_if.iter().any(|(a, _)| a.starts_with(l)));
        if !go && !two && !listed {
            app.tell(Out::Only(id, json!({"say": if begun { NOT_SURE } else { NOT_DONE }}).to_string()));
        }
    }
    if let Some(edit) = Edit::from(v) {
        // Not waited for, or this browser's faders would stand still.
        let app = app.clone();
        tokio::spawn(async move {
            // A change that nobody has seen an app make on this desk. The desk has the words for it.
            let guess = {
                let m = app.lock();
                m.desk.unproven_edit(&edit).filter(|_| !m.unproven)
            };
            let text = if late { NOT_READY.into() } else if let Some(why) = guess { why.into() } else { edit_scene(&app, &edit).await };
            app.tell(Out::Only(id, json!({"say": text}).to_string()));
        });
    }
    // No address that reaches every device: all of them would be asked over and over, and none could ever be the mixer.
    if let Some(ip) = v["connect"].as_str().and_then(|s| s.trim().parse::<Ipv4Addr>().ok()).filter(|ip| !(ip.is_broadcast() || ip.is_multicast() || ip.is_unspecified())) {
        if slow {
            app.tell(Out::Only(id, json!({"say": "That arrived too late, so the mixer wasn’t changed. Try again.", "unasked": true}).to_string())); // others may be mixing by now
        } else {
            connect(app, ip, v["family"].as_str()).await;
        }
    }
    if let Some(on) = v["unproven"].as_bool().filter(|_| !slow) {
        let mut m = app.lock();
        m.unproven = on;
        app.tell_status(&m);
    }
    if v["scan"] == true {
        // shortcut: only searches the network Windows treats as the main one; a VPN can hide a mixer, so typing the IP
        // always works. List every network adapter if that proves annoying.
        probe_all(app, Ipv4Addr::BROADCAST).await;
        app.send(&To::Udp(SocketAddrV4::new(Ipv4Addr::BROADCAST, desk::FINDER)), desk::FINDS.map(|w| w.into()).to_vec()).await;
    }
    if v["resync"] == true {
        // While a scene loads or a link settles everything is read again anyway, and not before that is done.
        app.lock().resync_at.get_or_insert_with(Instant::now);
    }
    known
}

/// A desk on TCP is only reached if its family is given. Otherwise every family on UDP is asked, whatever was picked.
async fn connect(app: &Arc<App>, ip: Ipv4Addr, family: Option<&str>) {
    {
        let mut m = app.lock();
        m.forget();
        m.ip = Some(ip);
        m.online = false;
        m.stranger.clear();
        m.desk = family.and_then(desk::named).unwrap_or_else(desk::first);
        m.session += 1;
        m.link = None; // ends the old connection
        m.close_side();
        m.side_at = Instant::now();
        (m.name, m.model, _) = m.found.get(&ip).cloned().unwrap_or_default();
        if app.local && !ip.is_loopback() {
            m.ip = None;
            m.note = "OpenFOH was started for this computer only, so it can’t reach a mixer. Start it without --local.";
            app.tell_status(&m);
            return;
        }
        app.tell_status(&m);
        if let Port::Tcp(port) = m.desk.port() {
            let (link, messages) = mpsc::unbounded_channel();
            m.link = Some(link);
            tokio::spawn(stream(app.clone(), m.session, SocketAddrV4::new(ip, port), messages));
            return;
        }
    }
    // The reply is what marks us online. Connecting only ever reads.
    probe_all(app, ip).await;
}

/// Keeps a TCP connection to one desk, until another mixer is chosen.
async fn stream(app: Arc<App>, session: u64, at: SocketAddrV4, mut messages: mpsc::UnboundedReceiver<Vec<u8>>) {
    let mut buf = [0u8; 4096];
    loop {
        let link = timeout(TCP_SILENCE, TcpStream::connect(at)).await;
        {
            let mut m = app.lock();
            if m.session != session {
                return;
            }
            if let Some(d) = desk::named(m.desk.family()) {
                m.desk = d; // half a message from the last connection must not be joined to this one
            }
        }
        while messages.try_recv().is_ok() {} // nothing meant for the last connection goes out on this one
        if let Ok(Ok(mut link)) = link {
            let _ = link.set_nodelay(true);
            let mut heard = tokio::time::Instant::now();
            loop {
                tokio::select! {
                    got = messages.recv() => {
                        let Some(bytes) = got else { return };
                        if !matches!(timeout(TCP_SILENCE, link.write_all(&bytes)).await, Ok(Ok(()))) { break }
                    }
                    got = timeout_at(heard + TCP_SILENCE, link.read(&mut buf)) => {
                        let Ok(Ok(n @ 1..)) = got else { break };
                        heard = tokio::time::Instant::now();
                        let mut m = app.lock();
                        if m.session != session { return }
                        if let Some(events) = m.desk.decode(&buf[..n]) { hear(&app, &mut m, events); }
                    }
                }
            }
            let _ = link.set_zero_linger(); // throw away moves that were never delivered
        }
        {
            let mut m = app.lock();
            if m.session != session {
                return;
            }
            app.lost(&mut m);
        }
        tokio::time::sleep(DROPOUT).await;
    }
}

fn page(kind: &'static str, body: &'static str) -> impl IntoResponse {
    ([(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, "no-cache"), (header::X_FRAME_OPTIONS, "DENY")], body)
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let http = args.iter().skip_while(|a| *a != "--port").nth(1).and_then(|p| p.parse().ok()).unwrap_or(HTTP_PORT);
    // Some desks only send to a port that is typed in on the desk, so ours stays the same if it can. The others answer to any port.
    let udp: u16 = args.iter().skip_while(|a| *a != "--udp-port").nth(1).and_then(|p| p.parse().ok()).unwrap_or(UDP_PORT);
    // Only for this computer: no phones, and no mixers elsewhere. Windows then has nothing to ask about its firewall, which it does for every new copy.
    let local = args.iter().any(|a| a == "--local");
    let at = if local { Ipv4Addr::LOCALHOST } else { Ipv4Addr::UNSPECIFIED };
    let socket = match UdpSocket::bind((at, udp)).await {
        Ok(s) => s,
        Err(_) => UdpSocket::bind((at, 0)).await?,
    };
    socket.set_broadcast(true)?;
    let app = Arc::new(App {
        http,
        local,
        udp: socket.local_addr()?.port(),
        mixer: Mutex::new(Mixer {
            ip: None,
            desk: desk::first(),
            name: String::new(),
            model: String::new(),
            online: false,
            last_heard: Instant::now(),
            renew_at: Instant::now(),
            cache: HashMap::new(),
            queue: VecDeque::new(),
            queued: HashSet::new(),
            pending: HashMap::new(),
            verify: HashMap::new(),
            held: HashMap::new(),
            read_all: false,
            session: 0,
            new_first: false,
            stranger: String::new(),
            link: None,
            found: BTreeMap::new(),
            resync_at: None,
            loading: false,
            unproven: false,
            list_at: None,
            side: None,
            sides: 0,
            side_at: Instant::now(),
            metering: None,
            meters_at: Instant::now(),
            note: "",
        }),
        socket,
        out: broadcast::channel(32_768).0, // shortcut: a desk's whole state must fit at once (the SQ has some 8,300 values), raise it if one ever has more
        next_id: AtomicU64::new(1), // 0 means the mixer itself
    });
    // Windows lets one program have a port for this computer and another the same port for the network, so the port being free says too little.
    let taken = matches!(timeout(Duration::from_millis(200), TcpStream::connect((Ipv4Addr::LOCALHOST, http))).await, Ok(Ok(_)));
    let listener = if taken { Err(std::io::ErrorKind::AddrInUse.into()) } else { tokio::net::TcpListener::bind((at, http)).await };
    let listener = match listener {
        Ok(l) => l,
        Err(e) => {
            eprintln!("Can't open port {http}. OpenFOH is probably already running: try http://localhost:{http} in your browser.\n({e})");
            if !args.iter().any(|a| a == "--no-open") {
                eprintln!("\nPress Enter to close this window.");
                let _ = std::io::stdin().read_line(&mut String::new()); // a double-clicked window would vanish with the message
            }
            std::process::exit(1);
        }
    };

    tokio::spawn(receive(app.clone()));
    tokio::spawn(tick(app.clone()));
    if let Some(ip) = args.iter().find_map(|a| a.parse().ok()) {
        connect(&app, ip, None).await;
    }

    let here = format!("http://localhost:{http}");
    println!("OpenFOH {} is running. Leave this window open.\n\n  On this computer:  {here}", env!("CARGO_PKG_VERSION"));
    if at.is_unspecified() {
        if let Some(ip) = local_ip_towards(Ipv4Addr::new(192, 168, 0, 1)) {
            println!("  Phone or tablet:   http://{ip}:{http}  (same Wi-Fi)");
        }
        println!("\nAnyone on this network can open that page and control the mixer, so use a private network.");
    }
    if !args.iter().any(|a| a == "--no-open") {
        let opener = if cfg!(windows) { "explorer" } else if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
        let _ = std::process::Command::new(opener).arg(&here).spawn();
    }

    let routes = Router::new()
        .route("/", get(|| async { page("text/html; charset=utf-8", include_str!("../ui/index.html")) }))
        .route("/app.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/app.js")) }))
        .route("/schema.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/schema.js")) }))
        .route("/specs.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/specs.js")) }))
        .route("/effects.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/effects.js")) }))
        .route("/x32.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/x32.js")) }))
        .route("/xair.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/xair.js")) }))
        .route("/sq.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/sq.js")) }))
        .route("/qu.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/qu.js")) }))
        .route("/cq.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/cq.js")) }))
        .route("/dlive.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/dlive.js")) }))
        .route("/quold.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/quold.js")) }))
        .route("/wing.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/wing.js")) }))
        .route("/yamaha.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/yamaha.js")) }))
        .route("/digico.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/digico.js")) }))
        .route("/tiny.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/tiny.js")) }))
        .route("/panels.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/panels.js")) }))
        .route("/consoles.js", get(|| async { page("text/javascript; charset=utf-8", include_str!("../ui/consoles.js")) }))
        .route("/style.css", get(|| async { page("text/css; charset=utf-8", include_str!("../ui/style.css")) }))
        .route("/ws", get(upgrade))
        .with_state(app);
    // Faders and levels are small messages, which would otherwise wait for each other.
    axum::serve(listener.tap_io(|s| drop(s.set_nodelay(true))), routes).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn other_websites_are_refused() {
        assert!(origin_ok(Some("192.168.1.9:8032"), Some("http://192.168.1.9:8032")));
        assert!(origin_ok(Some("localhost:8032"), Some("http://localhost:8032")));
        assert!(!origin_ok(Some("localhost:8032"), Some("https://evil.example")));
        assert!(!origin_ok(Some("evil.example:8032"), Some("http://evil.example:8032"))); // DNS rebinding
        assert!(!origin_ok(None, None));
    }
}
