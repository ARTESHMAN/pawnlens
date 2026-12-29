# PawnLens

A local-first **Chess Training & Intelligence Platform** inspired by Chess.com Game Review — built for **post-game analysis, AI coaching, tactical/opening/endgame training, bot play, personal analytics, and private-room multiplayer**.

> **Fair Play Notice:** PawnLens is intended strictly for post-game analysis, offline boards, training, and friendly private rooms. Do **not** use engine assistance during live online rated games.

## Core Modules

1. **Dual Chess Engines (`src/engine/`)**
   - **Stockfish 19 lite WASM** Web Worker (`MultiPV 1–5`, configurable depth `10–20`, `ucinewgame`, `Skill Level`, `UCI_LimitStrength`, `UCI_Elo`, `movetime`).
   - **ACI v3 INT8 ONNX Multi-Task ResNet** (`public/models/aci_v3_multitask_int8.onnx`) running inside a dedicated Web Worker (`src/engine/aciWorker.ts`) with exact 18×8×8 FEN encoding, legal-only policy masking, promotion deduplication, and zero main-thread blocking.

2. **Advanced Analysis (`src/analysis/`)**
   - Open-source Lichess `Win%` / `Accuracy%` formulas + volatility-weighted & harmonic player accuracy.
   - Move classifications with configurable thresholds (`DEFAULT_CLASSIFICATION_THRESHOLDS`): **Forced**, **Book**, **Brilliant (`!!`)**, **Great (`!`)**, **Best (`★`)**, **Excellent**, **Good**, **Inaccuracy (`?!`)**, **Mistake (`?`)**, **Miss (`✗`)**, **Blunder (`??`)**, plus per-move **Centipawn Loss (CPL)**.
   - **Transposition-safe ECO opening book** (`lookupBookPosition`), **Lichess Syzygy 7-man tablebase** (`≤ 7` pieces, cached with offline fallback), **Threat detection** (hanging pieces, pins, back-rank weakness, mate-in-1 threats), and **immutable multi-branch variation tree**.
   - **Inline interactive exploration** directly inside Game Review (`Your line:`, `Undo`, `Back to Game` / `Esc`), prominent **`Best Move` (`B`)** button, and Chess.com PubAPI importer (**`My Games`**).

3. **AI Chess Coach (`src/coach/` & `src/i18n/`)**
   - Full **English (LTR)** and **Persian / فارسی (RTL)** coaching with one-click header toggle.
   - **Rating-calibrated explanations** (`<1200` Beginner, `1200–1700` Intermediate, `1700+` Advanced).
   - Optional pluggable **BYO-key LLM integration** (`OpenAI-compatible`, `Google Gemini`, `Anthropic Claude`, or local `Ollama`). Keys are stored **only** in browser `localStorage` — zero hardcoded keys, full offline rule-based fallback.

4. **Training Hub (`src/training/` & `src/features/training/`)**
   - **Multi-Move Tactical Puzzles** (`src/training/puzzleEngine.ts`, `src/training/builtinPuzzles.ts`, `src/training/puzzleStore.ts`): Mate in 1/2/3/4+ and multi-move combinations, automatic forced opponent replies, multi-branch & alternative checkmate validation, wrong-move tactical explanations (`explainWrongPuzzleMove`), **For You** adaptive weakness recommender (`recommendAdaptivePuzzles`), 2-level hints, undo/retry, interactive **Solution Review Mode**, and **Lichess Puzzle CSV** import stored in IndexedDB.
   - **Spaced Repetition (SM-2)** queue automatically enrollable from analyzed game mistakes (`again`/`hard`/`good`/`easy`).
   - **Opening Repertoire Trainer** with White/Black filters, PGN export, and auto-played theory replies.
   - **Endgame Drills** (Opposition, Triangulation, Zugzwang, Lucena, Philidor, Queen/Rook/Ladder mates, Bishop & Pawn promotion) with technique explanations.
   - **Daily Challenge** (deterministic 3-puzzle daily seed using the full multi-move engine with persistent daily completion).

5. **Chess Bot (`src/bot/` & `src/features/bot/`)**
   - Adjustable **Stockfish difficulty (`600–2600 Elo`)**, **5 playing styles** (`Balanced`, `Aggressive`, `Solid`, `Tactical`, `Gambiteer`), configurable **time controls** (`1+0`, `3+2`, `5+0`, `10+0`, `15+10`, `Unlimited`) with clocks/increments, takeback, resign, and one-click **Post-Game Analysis**.

6. **Personal Chess Intelligence (`src/analytics/` & `src/features/analytics/`)**
   - Phase accuracy breakdown (**Opening / Middlegame / Endgame**), **Average Centipawn Loss (ACPL)**, **Blunder/Mistake frequency**, **Puzzle success rate**, estimated playing-strength tier (kept explicitly separate from official Elo), recurring mistake motif detection, White vs. Black split, historical accuracy trend chart, and actionable training recommendations.

7. **Online Multiplayer (`src/online/`, `src/features/online/`, `server/ws-relay.mjs`)**
   - Private rooms with shareable invite links, draw offers, resign, rematches, and persistent local game history.
   - Works **out-of-the-box offline across two browser tabs** via `BroadcastChannel`, or across devices using the **optional zero-dependency WebSocket relay** (`node server/ws-relay.mjs`, configured via `VITE_WS_URL` or the in-app URL field).

## Persistence (`src/persistence/db.ts`)

Versioned **IndexedDB v3** schema (`analyses`, lightweight `gameMeta` index, `gameHistory`, `trainingItems`, `onlineHistory`, `settings`, `puzzles`, `puzzleProgress`) with in-memory fallback for tests/private browsing.

## Board Experience (`src/components/ChessBoardPane.tsx`, `src/training/boardSettings.ts`)

4 board themes (**Classic Green**, **Tournament Blue**, **Walnut Wood**, **Midnight Slate**), configurable move animations, prominent red check/checkmate highlighting, clickable **legal-moves SAN strip**, arrow drawing, and promotion picker.

## Development & Tests

```bash
npm install
npm run dev                  # Start dev server (with /api/chesscom proxy)
npm test                     # Run Vitest unit & integration suite
npm run build                # Type-check and build production bundle
node server/ws-relay.mjs     # Optional: start local WebSocket multiplayer relay on :8080
```
