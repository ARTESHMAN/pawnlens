# PawnLens

A local-first **Chess Game Review & Analysis** web app inspired by Chess.com Game Review — built for **post-game review, PGN/FEN study, and mistake training**.

> **Fair Play Notice:** PawnLens is intended strictly for post-game analysis, offline boards, and learning. Do **not** use engine analysis during live online rated games.

## Features

- **In-Browser Stockfish 19 Engine (`MultiPV = 3`)**
  - Runs the single-threaded `stockfish-19-lite-single.wasm` build locally inside a Web Worker (no backend or COOP/COEP headers required).
  - Configurable depth (`10–20`, default `14`), live progress bar, cancel & resume, and IndexedDB caching keyed by game + depth.
- **Chess.com Game Import (`My Games`)**
  - Enter your Chess.com username to fetch monthly archives via the public Chess.com API (using a lightweight Vite dev proxy in development, with graceful PGN fallback).
  - Remembers your username locally, filters by time class (`rapid`, `blitz`, `bullet`, `daily`), shows **W / L / D** outcomes and **Cached** status, and automatically flips the board to your color when opening a game.
- **PGN, `.pgn` Upload, FEN & Sample Games**
  - Supports single and multi-game `.pgn` files, arbitrary FEN positions, plus 3 built-in sample games.
- **Win%, Accuracy & Move Classifications**
  - Uses the open-source Lichess `Win%` and `Accuracy%` formulas (plus a volatility-weighted + harmonic mean player score) as a transparent approximation of Chess.com's Expected Points & CAPS2 models.
  - Labels moves as **Forced**, **Book**, **Brilliant (`!!`)**, **Great (`!`)**, **Best (`★`)**, **Excellent**, **Good**, **Inaccuracy (`?!`)**, **Mistake (`?`)**, **Miss (`✗`)**, and **Blunder (`??`)**.
- **Prominent `Best Move` Button (`B`)**
  - Always available below the board in Review, Free Analysis, and Retry Mistakes modes.
  - Shows a bright green best-move arrow, highlights source/target squares, and computes on-demand if a position isn't cached yet — with one-click **Play Move / Preview**.
- **Interactive Dashboard**
  - Animated vertical Eval Bar, clickable Recharts Win% graph, top 3 engine lines with clickable PV board preview, rule-based **Coach** explanations (no external LLM API key needed), **Free Analysis** mode, **Retry Mistakes** trainer, and toggleable Web Audio move sounds.

## Tech Stack

- React 19 + TypeScript + Vite + Tailwind CSS
- `chess.js` & `react-chessboard` v5
- Stockfish 19 lite WASM (`stockfish`)
- Recharts & `lucide-react`
- Vitest

## Development

```bash
npm install
npm run dev      # Start dev server (with /api/chesscom proxy)
npm test         # Run unit tests
npm run build    # Type-check and build production bundle
```
