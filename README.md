# Placar Studio Live

**Live football broadcast graphics for OBS Studio, run from a web control panel on your own computer.**

Placar Studio Live gives a one-person broadcast the graphics package of a TV match: an animated scoreboard, lineups, standings, brackets, lower thirds, VAR, penalty shootouts and full-screen bumpers. The operator works in a browser. OBS shows the result as a transparent 1920 × 1080 Browser source.

The interface is in Brazilian Portuguese ("placar" means scoreboard).

![Live control panel](docs/images/panel-live.png)

## Used on air

The graphics were used live in the 2026 *Copa Doe Gols*, the football tournament of sportvland (sportv's experience on Roblox), streamed on YouTube by Uncover Studios:

| Date | Broadcast |
|---|---|
| Dec 1, 2026 | [Group stage, matchday 1](https://www.youtube.com/watch?v=yjvldTPQN6g) |
| Dec 2, 2026 | [Group stage, matchday 2](https://www.youtube.com/watch?v=TNMJdz200EY) |
| Dec 3, 2026 | [Group stage, matchday 3](https://www.youtube.com/watch?v=gCkELWw6Mho) |
| Dec 7, 2026 | [Quarterfinals, day 1](https://www.youtube.com/watch?v=wXcjoe1Vx8I) |
| Dec 8, 2026 | [Quarterfinals, day 2](https://www.youtube.com/watch?v=cHeLm31IadY) |
| Dec 9, 2026 | [Semifinals](https://www.youtube.com/watch?v=Ago0BR7qGWQ) |
| Dec 13, 2026 | [Final](https://www.youtube.com/watch?v=6Y8gaBhJ3MU) |

## What it does

- **Scoreboard and clock:** goals, own goals, red cards, stoppage time, extra time, penalty shootouts and aggregate scores, for halves of any length.
- **Five scoreboard styles:** pick one in the sidebar and every scene follows. If a style lacks a graphic, an optional fallback list borrows it from another.
- **On-demand graphics:** team intro, lineup, substitutions, cards, VAR, standings, knockout bracket, fixtures, match statistics, top scorers, interviews, polls, ticker and more.
- **Competition database:** teams, players, groups, tiebreakers and knockout brackets. Group positions can be dragged onto any bracket slot.
- **OBS direction:** preview and program monitors, scene switching, bumpers that hide the cut, audio and recording, over obs-websocket.
- **Optional match data:** a background reader can fill in the score, clock, lineups and statistics. Every field can also be run by hand.
- **Remote control:** phone layout, Stream Deck page and plugin, and a temporary protected link through Cloudflare Tunnel.

![Competition database](docs/images/panel-database.png)

## Getting started

You need Node.js 18 or later and OBS Studio. The launcher, the background data reader and the tray program are for Windows.

```bash
npm install
npm start
```

1. Open the control panel at `http://127.0.0.1:4567/control.html`.
2. In OBS, add a **Browser** source at 1920 × 1080 pointing to `http://127.0.0.1:4567/overlay.html?visual=visual_1`.

On Windows you can double-click `INICIAR-PLACAR.bat` instead.

## How it is built

- **Server:** one Node.js process with a single runtime dependency, [`ws`](https://github.com/websockets/ws). It keeps the state in a local JSON file.
- **Panel and overlay:** plain HTML, CSS and JavaScript, with no framework and no build step. Animations use the Web Animations API, SVG and WebGL.
- **Shared rules:** standings, brackets, clock and event logic are pure functions, used by the server, the panel and the overlay.
- **Tests:** more than 1,100, run with `npm test`. About a quarter of the test files drive a real Chrome or Edge window and need one installed.

The project was designed and directed by one person and written with AI coding assistants, mainly Claude Code.

## License

The source code is released under the [MIT License](LICENSE.txt).

The MIT License does **not** cover third-party material in this repository. Names, logos, fonts, sounds and visual identities of broadcasters, clubs and competitions belong to their owners, and trial fonts keep their original terms. They are here to demonstrate the project; replace them before using it yourself. This is an independent project, not an official product of any broadcaster. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
