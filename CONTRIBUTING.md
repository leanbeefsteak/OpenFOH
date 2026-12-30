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
- Never code taken out of a program or firmware, and never firmware files, icons or artwork from a maker or another app. Facts that somebody read from a maker's published firmware or from the maker's own app must be marked as such, with the version, because a real desk may still do something else. Give them a source of their own in the desk's notes, and never send a message that rests on them alone.

What you contribute is under the [MIT licence](LICENSE).
