# Helping OpenFOH

Three kinds of help matter most, and two of them need no code.

## 1. Try it on a real desk

Nobody has done that yet, for any mixer. Use a desk that isn't live, with the PA muted. Each file in [docs/desks](docs/desks) ends with what to try first, and the README has [a list for every desk](README.md#first-time-on-a-real-desk). Then open an issue with the **Desk report** form. "It all worked" is as useful as a bug.

## 2. Share what you know about a protocol

The [mixer protocol library](docs/desks/README.md) is for every project, not only this one. It marks every fact as confirmed, reported or a guess. If you can turn a guess into a fact, or know something that is missing, open an issue, even if you never use OpenFOH. If you run a project of your own, use whatever helps you, tell us what we got wrong, and ask to be added to its list. Notes for mixers that the app doesn't support are welcome too.

**Before you share a recording of a desk's network traffic:** it can hold user names, passwords and show data. Don't attach it to a public issue. Describe what you found, or post only the bytes of the one message.

## 3. Write code

Start with the README's [Build and test](README.md#build-and-test). To add a desk, read [docs/ADDING-DESKS.md](docs/ADDING-DESKS.md). For anything big, open an issue first, so that nobody does the same work twice.

- Safety comes first: this program can make loud noise in a room full of people. The rules in the guide are for every change.
- Smallest change that fully works, with a test. No new dependencies without asking.
- Say what you tested on: a real desk, an emulator or only the pretend one.

## Where facts may come from

- The makers' published documents, your own desk, and what you see on your own network.
- Other open-source projects, if you name them. Facts from any of them, code only if its licence allows it in an MIT project. That rules out GPL code.
- Never code taken out of a program or firmware, and never firmware files, icons or artwork from a maker or another app. Facts that somebody read from a maker's published firmware or from the maker's own app must be marked as such, with the version, because a real desk may still do something else. Give them a source of their own in the desk's notes, and never send a message that rests on them alone, with two exceptions. A control is **checked** if the maker's own app was seen sending exactly this message and a real desk's saved state has the value where OpenFOH reads it: it may send without a switch, says so in its hint or section (`checked` in the desk's file under `ui/`), and its notes name both sources. Anything less is a guess: a control may send such a message if the desk's file says it is unproven (`unproven` in `src/desk/mod.rs`). OpenFOH then only sends it after the user has switched on **Show unproven controls** on the Connect page, which is off at every start. Such a control says "unproven" where it appears (`unproven` in the desk's file under `ui/`), asks before it sends, and its notes say which parts are guesses. A dial can't ask at every move, so a page of unproven dials says so at its top and asks once when it opens (`doubtOf`). Never make anything checked or put anything behind that switch that could hurt people or gear at once if it went wrong, such as 48 V or a preamp's gain. A control that changes where sound goes, such as what feeds an output or where an insert goes, may be there if it asks before every change.

What you contribute is under the [MIT licence](LICENSE).
