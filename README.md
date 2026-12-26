# Faderway

Free, open-source remote control for Behringer X32 and Midas M32 mixers. One small program runs on a laptop; you mix from that laptop or from any phone or tablet browser on the same Wi-Fi.

**Status: early.** Tested against an X32 emulator, not yet on a real console. Try it on a desk that isn't live first.

## Use it

1. Put the laptop on the same network as the mixer and run `faderway`. Your browser opens.
2. Under **Connect**, search the network or type the mixer's IP address (on the console: Setup, Network).
3. On a phone or tablet, open the address shown under **Phones and tablets**. If Windows Firewall asks, allow private networks.

To skip step 2, start it with the address: `faderway 192.168.1.50`.

## What it does

- Faders, mutes, solo, pan, names, colours and live meters for channels, aux, FX returns, buses, matrices, mains and DCAs
- All on the main screen for every channel: input, mic gain, 48 V, gate, EQ and compressor switches with small graphs, gain reduction, mute, solo, pan and fader. Tap a graph or a name for the full settings
- Side buttons for layers and buses. **Fine** slows every control down five times. Turn **Mute Enable** off to lock the mutes against stray taps
- Bus sends on faders for monitor mixes, plus each strip's sends with tap points
- Mic gain, phantom power, low cut, delay, gate, compressor, EQ, inserts, DCA and mute groups
- All 8 effect slots: choose the effect and edit its parameters
- Input, output, AES50, card, Ultranet and user routing

Not included yet: scenes and shows, the spectrum analyser, custom layouts, talkback, the USB recorder, automix and Allen & Heath mixers.

## Safe to connect

- Connecting only reads. Nothing is written until someone moves a control.
- Faders move relative to your finger, so a tap never makes a level jump. Hold Shift or press **Fine** for fine moves. On a touch screen, drag gain and pan up and down; sideways scrolls the desk.
- If the mixer stops answering, the controls grey out and lock.
- Routing starts locked. Phantom power and changing an effect ask first.
- If a phone drops off Wi-Fi, its controls lock within about two seconds, and late moves are thrown away.
- Connect the laptop to the mixer's network by cable if you can. The mixer doesn't resend lost updates. After more than a second of silence Faderway reads everything again, but a shorter gap can leave a control showing an old value until you reload.
- There is no password, and the X32 has none either. Anyone on the network can mix, so keep it private.

## First time on a real desk

Mute the PA, then check these, because the emulator can't prove them:

- A fader, a mute and a name change on the desk show up in the browser, and the other way round.
- The effect names in each slot match the desk's screen. Published lists disagree on their order.
- Loading a scene on the desk updates the browser. If not, use **Reload from mixer**.
- Stereo-linked channels move together in the browser.

## Build and test

Needs [Rust](https://rustup.rs).

```
cargo build --release
cargo test
node --test test/schema.test.mjs test/bridge.test.mjs
```

`test/bridge.test.mjs` starts the release build against a small fake mixer and checks lost messages, late moves and network dropouts. Close Faderway first.

`test/e2e.mjs` checks every setting against [Patrick-Gilles Maillot's X32 emulator](https://github.com/pmaillot/X32-Behringer). It overwrites settings, so never run it on a desk in use.

`src/main.rs` is the bridge between the mixer and browsers. `ui/schema.js` describes every parameter. `ui/app.js` draws the interface.

## Credits

Protocol details come from Maillot's [Unofficial X32/M32 OSC Remote Protocol](https://sites.google.com/site/patrickmaillot/x32). No code from any other mixer app is used. Behringer, Midas, X32 and M32 are trademarks of their owners, who are not involved in this project. MIT licence.
