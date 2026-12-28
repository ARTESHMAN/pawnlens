# PawnLens

A local-first **Chess Training & Intelligence Platform** inspired by Chess.com Game Review — built for **post-game analysis, AI coaching, tactical/opening/endgame training, bot play, personal analytics, and private-room multiplayer**.

> **Fair Play Notice:** PawnLens is intended strictly for post-game analysis, offline boards, training, and friendly private rooms. Do **not** use engine assistance during live online rated games.

## Core Modules

1. **Dual Chess Engines (`src/engine/`)**
   - **Stockfish 19 lite WASM** Web Worker (`MultiPV 1–5`, configurable depth `10–20`, `ucinewgame`, `Skill Level`, `UCI_LimitStrength`, `UCI_Elo`, `movetime`).
   - **ACI v3 INT8 ONNX Multi-Task ResNet** (`public/models/aci_v3_multitask_int8.onnx`) running inside a dedicated Web Worker (`src/engine/aciWorker.ts`) with exact 18×8×8 FEN encoding, legal-only policy masking, promotion deduplication, and zero main-thread blocking.

2. **Advanced Analysis (`src/analysis/`)**
   - Open-source Lichess `Win%` / `Accuracy%` formulas + volatility-weighted & harmonic player accuracy.
   - Move classifications: **Forced**, **Book**, **Brilliant (`!!`)**, **Great (`!`)**, **Best (`★`)**, **Excellent**, **Good**, **Inaccuracy (`?!`)**, **Mistake (`?`)**, **Miss (`✗`)**, **Blunder (`??`)**.
   - **Transposition-safe ECO opening book** (`lookupBookPosition`), **Lichess Syzygy 7-man tablebase** (`≤ 7` pieces, cached with offline fallback), **Threat detection** (hanging pieces, pins, back-rank weakness, mate-in-1 threats), and **immutable multi-branch variation tree**.
   - **Inline interactive exploration** directly inside Game Review (`Your line:`, `Undo`, `Back to Game` / `Esc`), prominent **`Best Move` (`B`)** button, and Chess.com PubAPI importer (**`My Games`**).

3. **AI Chess Coach (`src/coach/` & `src/i18n/`)**
   - Full **English (LTR)** and **Persian / فارسی (RTL)** coaching with one-click header toggle.
   - **Rating-calibrated explanations** (`<1200` Beginner, `1200–1700` Intermediate, `1700+` Advanced).
   - Optional pluggable **BYO-key LLM integration** (`OpenAI-compatible`, `Google Gemini`, `Anthropic Claude`, or local `Ollama`). Keys are stored **only** in browser `localStorage` — zero hardcoded keys, full offline rule-based fallback.

4. **Training Hub (`src/training/` & `src/features/training/`)**
   - **Tactical Puzzles** (`1,000` balanced Lichess puzzles from `public/puzzles/puzzles_sample.json`, rating/theme filters, streaks, `Ask ACI`).
   - **Spaced Repetition (SM-2)** queue automatically enrollable from analyzed game mistakes (`again`/`hard`/`good`/`easy`).
   - **Opening Repertoire Trainer** with auto-played theory replies.
   - **Endgame Drills** (King+Pawn, Lucena, Philidor, Queen/Rook mates, promotion races).
   - **Daily Challenge** (deterministic 3-puzzle daily seed).

5. **Chess Bot (`src/bot/` & `src/features/bot/`)**
   - Adjustable **Stockfish difficulty (`600–2600 Elo`)**, **5 playing styles** (`Balanced`, `Aggressive`, `Solid`, `Tactical`, `Gambiteer`), configurable **time controls** (`1+0`, `3+2`, `5+0`, `10+0`, `15+10`, `Unlimited`) with clocks/increments, takeback, resign, and one-click **Post-Game Analysis**.

6. **Personal Chess Intelligence (`src/analytics/` & `src/features/analytics/`)**
   - Phase accuracy breakdown (**Opening / Middlegame / Endgame**), recurring mistake motif detection, White vs. Black split, historical accuracy trend chart, and actionable training recommendations across all locally cached games.

7. **Online Multiplayer (`src/online/`, `src/features/online/`, `server/ws-relay.mjs`)**
   - Private rooms with shareable invite links, draw offers, resign, rematches, and persistent local game history.
   - Works **out-of-the-box offline across two browser tabs** via `BroadcastChannel`, or across devices using the **optional zero-dependency WebSocket relay** (`node server/ws-relay.mjs`, configured via `VITE_WS_URL` or the in-app URL field).

## Persistence (`src/persistence/db.ts`)

Versioned **IndexedDB v2** schema (`analyses`, lightweight `gameMeta` index, `gameHistory`, `trainingItems`, `onlineHistory`, `settings`) with in-memory fallback for tests/private browsing.

## Development & Tests

```bash
npm install
npm run dev                  # Start dev server (with /api/chesscom proxy)
npm test                     # Run Vitest unit & integration suite
npm run build                # Type-check and build production bundle
node server/ws-relay.mjs     # Optional: start local WebSocket multiplayer relay on :8080
```
