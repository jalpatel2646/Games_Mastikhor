# Imposter — MastiKhor Edition

Online **3–10 player** word deduction party game (*"Who is the Imposter?"*) built for **MastiKhor** (`https://www.mastikhor.cv/`).

Zero external image assets, zero external audio files, zero third-party CDNs/fonts, zero ads, and zero trackers.

## Highlights
- **True Server-Authoritative Secret Isolation:** Classic Imposters **never** receive the secret word over the WebSocket (`word: null` in `buildSecretFor`). Civilians cannot spoil the exact secret word in clues or chat.
- **Two Viral Modes:**
  - **Classic:** Civilians share the secret word; Imposter sees only `"IMPOSTER"` (+ optional category hint) and gets a **Last-Chance Word Guess** to steal the win if caught.
  - **Undercover:** Imposter receives a closely related **decoy word** (e.g. `Biryani` vs `Pulao`, `Pizza` vs `Lasagna`).
- **8 Curated Word Packs (96 entries):** `India Special`, `Food & Drinks`, `Places`, `Movies & Entertainment`, `Tech & Gadgets`, `Animals`, `Sports & Games`, `Everyday Objects`.
- **5-Character Private Rooms + Smart CPU Bots:** Instant invite links (`?room=CODE`), token-based auto-reconnect, live discussion chat & reaction pills, and `+ Add Bot` for solo or small-group play.
- **Tactile Spy-Dossier Theme & Procedural Web Audio:** Midnight-velvet parlor table, 3D-flipping dossier cards with wax seal, chunky bevelled 3D game buttons, splash screen (skipped on `?room=CODE`), and synthesized audio SFX.

## Scripts
```bash
npm install
npm test              # RoomManager, secret isolation, voting & Undercover tests
npm run build         # Type-check client + server & build dist/
npm run build:server  # Bundle standalone Node WS server -> dist-server/index.js
npm run dev           # Frontend dev server (http://localhost:5174)
npm run dev:server    # WebSocket room server (ws://localhost:8788, health: /health)
npm run start:server  # Run production server
```

## Deploy (Same Pattern as Royal Ludo)
1. **Backend (Render / Railway / Fly.io):**
   - Root Directory: `imposter` · Language: `Docker` ([Dockerfile](Dockerfile))
   - Health Check Path: `/health`
   - Env Var: `ALLOWED_ORIGINS=https://www.mastikhor.cv,https://mastikhor.cv,https://<your-vercel-url>`
2. **Frontend (Vercel / Cloudflare Pages):**
   - Root Directory: `imposter` · Build: `npm run build` · Output: `dist`
   - Env Var (`Config`): `VITE_IMPOSTER_WS_URL=wss://<your-render-service>.onrender.com`
