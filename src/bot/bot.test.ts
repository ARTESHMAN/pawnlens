import { describe, expect, it } from 'vitest';
import type { PvLine } from '../types/chess';
import { chooseStyledBotMove, eloToSkillLevel, formatClockMs } from './botEngine';

describe('Phase 2D Chess Bot engine', () => {
  it('maps Elo ratings to Stockfish Skill Level and formats clocks', () => {
    expect(eloToSkillLevel(600)).toBe(0);
    expect(eloToSkillLevel(1600)).toBe(10);
    expect(eloToSkillLevel(2600)).toBe(20);
    expect(formatClockMs(180_000)).toBe('3:00');
    expect(formatClockMs(9_400)).toBe('0:09.4');
    expect(formatClockMs(0)).toBe('0:00');
  });

  it('always plays immediate checkmate regardless of style or Elo', () => {
    const fen = '6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1';
    const lines: PvLine[] = [
      { multipv: 1, depth: 8, score: { type: 'mate', value: 1 }, pv: ['e1e8'] },
      { multipv: 2, depth: 8, score: { type: 'cp', value: 0 }, pv: ['g1f1'] },
    ];
    expect(chooseStyledBotMove(fen, lines, 'solid', 600)).toBe('e1e8');
  });

  it('biases move selection toward style preferences within tolerance', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const lines: PvLine[] = [
      { multipv: 1, depth: 8, score: { type: 'cp', value: 30 }, pv: ['e2e4'] },
      { multipv: 2, depth: 8, score: { type: 'cp', value: 25 }, pv: ['g1f3'] },
    ];
    const gambitPick = chooseStyledBotMove(fen, lines, 'gambiteer', 1400, () => 0.5);
    expect(gambitPick).toBe('e2e4');
  });
});
