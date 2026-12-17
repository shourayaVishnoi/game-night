# Game Night

Online multiplayer party games that run in the browser. Create a room, share the 5-letter code, and play.

Live: https://game-night-xi.vercel.app

## How it works
- Static site (plain HTML, CSS and ES modules, no build step), hosted on Vercel. Every push to `main` deploys.
- Real-time play is peer-to-peer over WebRTC using [PeerJS](https://peerjs.com) (vendored in `vendor/`). The player who creates a room is the host and runs the game and lobby logic; everyone else connects to the host.
- If the host leaves, the player who has been in the room longest takes over the room code and everyone reconnects (the current game ends, the lobby and scoreboard stay). The host can also hand the room to someone, or remove a player.
- Each tab keeps a player id in sessionStorage, so a refresh or a short drop puts you back in the same seat (seats are held for 25 seconds).
- TURN relay: `api/turn.js` is a Vercel function that gives the browser relay credentials so players on mobile data or strict wifi can connect. Set either `METERED_DOMAIN` + `METERED_API_KEY` (metered.ca) or `CF_TURN_KEY_ID` + `CF_TURN_API_TOKEN` (Cloudflare Realtime TURN) in the Vercel project's environment variables. Without them the site uses direct connections only.
- Game modules load only when a game starts (or is picked in the lobby). The lobby only loads small `*-data.js` files for picker options.
- Installable app: `manifest.webmanifest` and `sw.js` (network first, cache only used offline).
- Anyone who arrives mid-game watches it (a 👀 WATCHING badge shows), or drops straight in where the game allows it (for example Blast Arena and Brawl Ball). Racers who refresh come back where they were on the track.
- When a game ends, everyone votes on what's next: rematch, one of three suggested games, or back to the lobby. The host can go with the leader at any time.
- Computer players (`js/games/bots.js`, run by the host): a chess engine with three levels, Ludo and Snakes & Ladders bots, and a darts bot. A player alone in the room always gets a bot opponent in those games.
- Pass-and-play (`js/local.js`): "Play on one device" seats several people on one screen for Ludo, Chess, Snakes & Ladders, Darts and Archery, with no network. `LocalRoom` has the same API as the networked room, and its `myId` follows whoever is up, so the games run unchanged. Bots can join too.
- Brawl Ball and Ring Rumble have team picks and a health handicap; Ring Rumble has a tag-team mode.
- A how-to-play card (rules plus controls, from `howto` and `controls` in `js/games/index.js`) shows the first two times someone plays a game, and from the "? How to play" button.
- End-of-night awards (`js/awards.js`) are worked out from the night's results and drawn as a shareable image.
- UI implemented from the Figma "Neon Arcade" mockups (Home and Room Lobby frames). Fonts (Orbitron, Chakra Petch) are self-hosted in `fonts/`.

## Code map
- `js/net.js` — `Room` class: host/join, `send` (to host), `broadcast` (host to all), handlers.
- `js/app.js` — home page, lobby (players, ready-up, game pick, settings), chat.
- `js/games/index.js` — game registry and card data. Add a game by writing a module with `start(ctx)` and setting `ready: true`.
- `js/games/warmup.js` — Bumper Warm-up, the first playable game.
- `js/games/touch.js` — on-screen joystick and buttons for touch screens; they press the same keys as the keyboard.
- `js/sfx.js` — synth sound effects and lobby music (Web Audio, no files).
- Games call `room.result(winnerIds)` on the host when a match ends; wins go on the room's night scoreboard. A game can handle `{ t: 'rejoin' }` in `room.onHost` to resend its state to a player who came back.

## Games
| Game | Status |
| --- | --- |
| Bumper Warm-up | Playable |
| Sketch Showdown (draw & guess) | Playable |
| Neon Turf (territory capture) | Playable |
| Turbo Rush (racing) | Playable |
| Blast Arena (first-person shooter, three.js) | Playable |
| Neon Chess (2 players + spectators) | Playable |
| Neon Ludo (2–4 players) | Playable |
| Snakes & Ladders (2–6 players) | Playable |
| Neon Darts (2 players) | Playable |
| Neon Archery (1–10 players) | Playable |
| Brawl Ball (2 teams, 2–10 players) | Playable |
| Stick Brawl (2–4 players, melee weapons) | Playable |
| Ring Rumble (2–4 players, wrestling: strikes, grapples, submissions, dives, finishers) | Playable |

## Tests
`npm install && npx playwright install chromium`, then `npm test`. The tests open real browser tabs that play together (PeerJS is swapped for `tests/mock-peer.js`, which links tabs through BroadcastChannel, so no network is needed). Every game is started with 2 players, one refreshes mid-game, and a third arrives to watch; the bots, vote, teams, how-to card and awards have their own tests. GitHub runs them on every pull request (`.github/workflows/tests.yml`). `node tests/run.mjs chess ludo` runs only the tests whose names match. `node tests/screens.mjs <folder>` saves fresh home and lobby screenshots.

## Run locally
```
python3 -m http.server 8000
```
Then open http://localhost:8000 in two browser windows.
