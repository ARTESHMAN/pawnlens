import { Chess } from 'chess.js';
import type { PvLine, Side } from '../types/chess';
import { evalToCp } from '../analysis/metrics';

export type BotStyle = 'balanced' | 'aggressive' | 'solid' | 'tactical' | 'gambiteer';

export interface TimeControlOption {
  id: string;
  label: string;
  baseMs: number; // 0 = unlimited
  incrementMs: number;
}

export const TIME_CONTROLS: TimeControlOption[] = [
  { id: '1+0', label: '1+0 Bullet', baseMs: 60_000, incrementMs: 0 },
  { id: '3+2', label: '3+2 Blitz', baseMs: 180_000, incrementMs: 2_000 },
  { id: '5+0', label: '5+0 Blitz', baseMs: 300_000, incrementMs: 0 },
  { id: '10+0', label: '10+0 Rapid', baseMs: 600_000, incrementMs: 0 },
  { id: '15+10', label: '15+10 Rapid', baseMs: 900_000, incrementMs: 10_000 },
  { id: 'unlimited', label: 'Unlimited', baseMs: 0, incrementMs: 0 },
];

export const BOT_STYLES: Array<{ id: BotStyle; label: string; description: string }> = [
  { id: 'balanced', label: 'Balanced', description: 'Well-rounded, plays objectively best moves.' },
  { id: 'aggressive', label: 'Aggressive', description: 'Prioritizes attacks, checks, and king pressure.' },
  { id: 'solid', label: 'Solid', description: 'Favors safe, positional, low-risk moves.' },
  { id: 'tactical', label: 'Tactical', description: 'Seeks sharp captures, forks, and forcing lines.' },
  { id: 'gambiteer', label: 'Gambiteer', description: 'Loves active pawn breaks and early sacrifices.' },
];

export interface BotConfig {
  elo: number; // 600..2600
  style: BotStyle;
  timeControlId: string;
  colorChoice: 'w' | 'b' | 'random';
}

export function eloToSkillLevel(elo: number): number {
  const clamped = Math.max(600, Math.min(2600, elo));
  return Math.round(((clamped - 600) / 2000) * 20);
}

export function eloToSearchDepth(elo: number): number {
  if (elo < 900) return 2;
  if (elo < 1200) return 4;
  if (elo < 1500) return 6;
  if (elo < 1800) return 9;
  if (elo < 2100) return 11;
  return 13;
}

export function eloToMoveTimeMs(elo: number): number {
  if (elo < 1000) return 200;
  if (elo < 1400) return 350;
  if (elo < 1800) return 550;
  return 800;
}

export function formatClockMs(ms: number): string {
  if (ms <= 0) return '0:00';
  if (ms < 10_000) {
    const floorSec = Math.floor(ms / 1000);
    const tenths = Math.floor((ms % 1000) / 100);
    return `0:${floorSec.toString().padStart(2, '0')}.${tenths}`;
  }
  const totalSec = Math.ceil(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Selects a move from Stockfish's `MultiPV` candidates according to the bot's
 * playing style and difficulty level (pure & testable with injectable RNG).
 */
export function chooseStyledBotMove(
  fen: string,
  pvLines: PvLine[],
  style: BotStyle,
  elo: number,
  rng: () => number = Math.random,
): string | null {
  const board = new Chess(fen);
  const side: Side = board.turn();
  const dir = side === 'w' ? 1 : -1;

  const candidates = pvLines
    .filter((l) => l.pv.length > 0 && l.pv[0].length >= 4)
    .map((l) => {
      const uci = l.pv[0];
      const scoreForBot = dir * evalToCp(l.score);
      const sim = new Chess(fen);
      let mv = null;
      try {
        mv = sim.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci.length > 4 ? uci[4] : undefined,
        });
      } catch {
        mv = null;
      }
      return { uci, scoreForBot, mv, isCheck: mv ? sim.isCheck() : false, isMate: mv ? sim.isCheckmate() : false };
    })
    .filter((c) => c.mv !== null);

  if (candidates.length === 0) {
    const legal = board.moves({ verbose: true });
    if (legal.length === 0) return null;
    const pick = legal[Math.floor(rng() * legal.length)];
    return `${pick.from}${pick.to}${pick.promotion ?? ''}`;
  }

  // Always take immediate checkmate
  const mate = candidates.find((c) => c.isMate);
  if (mate) return mate.uci;

  const bestScore = Math.max(...candidates.map((c) => c.scoreForBot));
  // Allowed centipawn drop scales down with higher Elo
  const tolerance = elo >= 2100 ? 25 : elo >= 1600 ? 60 : elo >= 1100 ? 120 : 220;

  // Score each candidate with style preference bonuses
  const scored = candidates.map((c) => {
    const drop = Math.max(0, bestScore - c.scoreForBot);
    let bonus = 0;
    const mv = c.mv!;

    if (style === 'aggressive') {
      if (c.isCheck) bonus += 45;
      if (mv.captured) bonus += 25;
      if (mv.flags.includes('b')) bonus += 15; // pawn push
    } else if (style === 'tactical') {
      if (mv.captured) bonus += 40;
      if (c.isCheck) bonus += 35;
      if (mv.promotion) bonus += 50;
    } else if (style === 'solid') {
      if (!mv.captured && !c.isCheck) bonus += 25;
      if (mv.flags.includes('k') || mv.flags.includes('q')) bonus += 40; // castling
    } else if (style === 'gambiteer') {
      if (mv.piece === 'p' && (mv.to[1] === '4' || mv.to[1] === '5')) bonus += 35;
      if (mv.captured && mv.piece === 'p') bonus += 20;
      if (c.isCheck) bonus += 25;
    }

    const noise = (rng() - 0.5) * (tolerance * 0.6);
    const eligible = drop <= tolerance;
    return { uci: c.uci, rank: eligible ? c.scoreForBot + bonus + noise : -1e9 + c.scoreForBot };
  });

  scored.sort((a, b) => b.rank - a.rank);
  return scored[0].uci;
}
