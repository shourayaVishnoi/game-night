# Game Night

Online multiplayer party games that run in the browser. Create a room, share the 5-letter code, and play.

## How it works
- Static site (plain HTML, CSS and ES modules, no build step), hosted on Vercel.
- Real-time play is peer-to-peer over WebRTC using [PeerJS](https://peerjs.com). The player who creates a room is the host and runs the game logic; everyone else connects to the host. The room closes when the host leaves.
- `js/net.js` — room networking (`Room` class: host/join, send, broadcast, handlers).
- `js/games/` — one module per game, registered in `js/games/index.js`.

## Games
| Game | Status |
| --- | --- |
| Bumper Warm-up | Playable |
| Sketch Showdown (draw & guess) | Coming soon |
| Neon Turf (territory capture) | Coming soon |
| Turbo Rush (racing) | Coming soon |
| Blast Arena (top-down shooter) | Coming soon |

## Run locally
```
npx serve .
```
Then open the printed URL in two browser windows.
