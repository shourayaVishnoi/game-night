# Game Night

Online multiplayer party games that run in the browser. Create a room, share the 5-letter code, and play.

Live: https://game-night-xi.vercel.app

## How it works
- Static site (plain HTML, CSS and ES modules, no build step), hosted on Vercel. Every push to `main` deploys.
- Real-time play is peer-to-peer over WebRTC using [PeerJS](https://peerjs.com) (vendored in `vendor/`). The player who creates a room is the host and runs the game and lobby logic; everyone else connects to the host. The room closes when the host leaves.
- UI implemented from the Figma "Neon Arcade" mockups (Home and Room Lobby frames). Fonts (Orbitron, Chakra Petch) are self-hosted in `fonts/`.

## Code map
- `js/net.js` — `Room` class: host/join, `send` (to host), `broadcast` (host to all), handlers.
- `js/app.js` — home page, lobby (players, ready-up, game pick, settings), chat.
- `js/games/index.js` — game registry and card data. Add a game by writing a module with `start(ctx)` and setting `ready: true`.
- `js/games/warmup.js` — Bumper Warm-up, the first playable game.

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
- **Ring Rumble**: wrestling for 2–4. Strikes, grapples, submissions, corner dives, signatures and finishers. Win by pinfall or tap-out.

## Run locally
```
python3 -m http.server 8000
```
Then open http://localhost:8000 in two browser windows.
