# Royal Ludo — MastiKhor Edition

Handcrafted, physically realistic **2–4 Player + CPU Ludo** browser game built for **MastiKhor** (`https://www.mastikhor.cv/`).

**Live Demo:** https://mastikhor-ludo.vercel.app/

## Highlights
- **High-DPI Canvas 2D Tabletop:** Procedural walnut wood-grain mitered frame with brass inlays & rivets, linen-lacquer ivory enamel board, inlaid gold 5-point stars, recessed circular token wells, and marquetry center finish triangle with brass rosette medallion.
- **Lathe-Turned 3D-Shaded Pawns & Tumbling Die:** Glossy specular highlights, brass collars, dynamic grounded lift shadows, clean token fanning, and a 3D-projected tumbling ivory die sitting in a velvet felt tray with velocity-scaled bounce clacks.
- **Zero-Asset Procedural Web Audio Foley:** Dice cup rattle, bounce clacks, hollow pawn hop tocks (ascending pentatonically up the home lane), capture impact + swoosh, safe star brass chimes, timer ticks, and victory fanfare.
- **Authentic Configurable Rules:** 2P opposite corners (`Red` vs `Gold`), 3P, or 4P; Human/CPU mix (`Easy`, `Medium`, `Hard`); `Classic` (4 home) & `Quick` (2 home); optional turn timer; collapsible house rules (require 6, extra turns, triple-6 forfeit, same-color blockade, exact roll, auto-move single option).

## Architecture
- `src/engine/` — Pure deterministic game engine (`board.ts`, `prng.ts`, `rules.ts`, `types.ts`) with zero DOM/Canvas imports.
- `src/ai/bot.ts` — Threat-aware CPU move selector (`easy`, `medium`, `hard`).
- `src/transport/` — `MatchTransport` interface, immediate `LocalMatchTransport`, and typed `MastiKhorRoomTransport` stub for server-authoritative **5-character room codes**.
- `src/audio/sound.ts` — Procedural Web Audio API foley synthesizer with persisted mute preference.
- `src/renderer/` — Cached offscreen textures, particle bursts/confetti, 3D-shaded pawns, 3D-projected tumbling die, and animation loop.
- `src/ui/` — Responsive MastiKhor-matched DOM HUD, setup card, rules guide, and podium standings.

## Scripts
```bash
npm install
npm run dev           # Frontend dev server (http://localhost:5173)
npm run dev:server    # WebSocket room server (ws://localhost:8787)
npm test              # Engine + AI + RoomManager unit & anti-cheat tests
npm run build         # Type-check client & server + build dist/
npm run build:server  # Bundle standalone Node server -> dist-server/index.js
npm run start:server  # Run production WebSocket server
```

## Deploying Online Multiplayer (5-Character Room Codes)
1. **Deploy the WebSocket server** (`ludo/` includes [Dockerfile](Dockerfile) & [render.yaml](render.yaml)):
   - **Render (1-click Blueprint):** Push `ludo/` to GitHub → New Blueprint Instance → detects `render.yaml` (`healthCheckPath: /health`, `ALLOWED_ORIGINS=https://www.mastikhor.cv,https://mastikhor.cv`).
   - **Railway / Fly.io / VPS:** Use `Dockerfile` (exposes port `8787`, runs `node dist-server/index.js`).
2. **Build the frontend pointing at your server:**
   ```bash
   VITE_LUDO_WS_URL=wss://your-ludo-server.onrender.com npm run build
   ```
   *(Or override at runtime via `?ws=wss://...` query parameter; defaults automatically to `ws://localhost:8787` during local dev!)*
3. **Copy `dist/` to MastiKhor** (`public/ludo-runtime/`) and embed `/ludo-runtime/index.html` in `/games/ludo`. Pass `?room=ABCDE` straight through if you want shared invite links to open the room code pre-filled!

## Integrating into MastiKhor
1. **Static `<iframe>` runtime (same pattern as Apex Rush):**
   Deploy `dist/` to `/ludo-runtime/` and embed `<iframe src="/ludo-runtime/index.html" allow="fullscreen; autoplay" />` inside MastiKhor's rounded white stage card.
2. **Direct component mount:**
   Import `mountLudoGame(containerEl, { transport, skipSetup })` from `src/mount.ts` and pass a `MastiKhorRoomTransport` wired to your WebSocket room endpoint. Server owns `rngState` and dice rolls (client never supplies `forcedValue` in room mode).

### Host Bridge Events (`window.parent.postMessage`)
When embedded inside MastiKhor's `<iframe>`, the game emits safe lifecycle events you can listen for to run inter-match ads, XP/coin rewards, analytics, and social share tracking:
- `mastikhor:ludo:ready` — game initialized and interactive.
- `mastikhor:ludo:match_start` — `{ mode, playerCount, humanCount }`.
- `mastikhor:ludo:match_complete` — `{ mode, winner, winnerName, winnerIsHuman, rankings, durationSec, capturesByWinner, sixesByWinner, turnsTotal }`.
- `mastikhor:ludo:ad_break_ready` — `{ reason: 'rematch' | 'new_setup', matchesCompleted }` (safe between-match break for ad SDK cooldowns — never interrupts gameplay).
- `mastikhor:ludo:share` — `{ text, url }` when a player clicks **Share Win / Challenge Friend**.

### Pre-Revenue Checklist (Before Expecting Earnings)
- **Ready today:** Standalone solo vs CPU + local 2–4 player Ludo, autosave/resume, career stats & win streaks, `1× / 2×` speed toggle, share button, inline SVG favicon, OpenGraph tags, and zero-error `dist/` bundle.
- **Add on MastiKhor host side:**
  1. Connect `MastiKhorRoomTransport` to your live 5-character WebSocket room backend so friends can play online.
  2. Listen for `mastikhor:ludo:ad_break_ready` on `/games/ludo` to trigger rate-limited interstitial ads (e.g., max 1 per 2–3 minutes / after completed matches) plus non-overlapping banner placement outside the board stage.
  3. Optionally tie `mastikhor:ludo:match_complete` into MastiKhor's account XP/coins or server-verified leaderboard.
