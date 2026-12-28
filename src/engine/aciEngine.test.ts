import { describe, expect, it } from 'vitest';
import {
  ACI_TENSOR_SIZE,
  encodeFenToBoardTensor,
  formatAciEval,
  maskPolicyLogits,
  squareToIndex,
} from './aciEngine';

describe('ACI v3 ONNX encoding & policy masking', () => {
  it('maps algebraic squares to 0..63 (a1=0, h8=63)', () => {
    expect(squareToIndex('a1')).toBe(0);
    expect(squareToIndex('h1')).toBe(7);
    expect(squareToIndex('a2')).toBe(8);
    expect(squareToIndex('e4')).toBe(3 * 8 + 4);
    expect(squareToIndex('a8')).toBe(56);
    expect(squareToIndex('h8')).toBe(63);
  });

  it('encodes the starting position into 18x8x8 tensor accurately', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const t = encodeFenToBoardTensor(fen);
    expect(t).toHaveLength(ACI_TENSOR_SIZE);

    // White pawn on a2 -> channel 0, rank 2 (row = 7 - 1 = 6), col 0
    expect(t[0 * 64 + 6 * 8 + 0]).toBe(1);
    // White knight on b1 -> channel 1, row 7, col 1
    expect(t[1 * 64 + 7 * 8 + 1]).toBe(1);
    // White king on e1 -> channel 5, row 7, col 4
    expect(t[5 * 64 + 7 * 8 + 4]).toBe(1);
    // Black bishop on c8 -> channel 8 (b), row 0, col 2
    expect(t[8 * 64 + 0 * 8 + 2]).toBe(1);
    // Black rook on a8 -> channel 9 (r), row 0, col 0
    expect(t[9 * 64 + 0 * 8 + 0]).toBe(1);
    // Black king on e8 -> channel 11 (k), row 0, col 4
    expect(t[11 * 64 + 0 * 8 + 4]).toBe(1);
    // Empty square e4 -> all piece channels 0
    for (let ch = 0; ch < 12; ch++) {
      expect(t[ch * 64 + 4 * 8 + 4]).toBe(0);
    }
    // Channel 12: White to move = all 1s
    expect(t[12 * 64]).toBe(1);
    expect(t[12 * 64 + 63]).toBe(1);
    // Castling channels 13..16 all 1s
    for (let ch = 13; ch <= 16; ch++) {
      expect(t[ch * 64]).toBe(1);
    }
    // En passant channel 17 all 0s
    for (let sq = 0; sq < 64; sq++) {
      expect(t[17 * 64 + sq]).toBe(0);
    }
  });

  it('encodes Black to move, partial castling, and en passant square', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b Kq e3 0 1';
    const t = encodeFenToBoardTensor(fen);

    // Channel 12: Black to move -> 0
    expect(t[12 * 64]).toBe(0);
    // Castling: K=1, Q=0, k=0, q=1
    expect(t[13 * 64]).toBe(1);
    expect(t[14 * 64]).toBe(0);
    expect(t[15 * 64]).toBe(0);
    expect(t[16 * 64]).toBe(1);
    // En passant e3 -> col 4, rankIdx 2, row = 7 - 2 = 5
    expect(t[17 * 64 + 5 * 8 + 4]).toBe(1);
    // Other squares in channel 17 are 0
    expect(t[17 * 64 + 2 * 8 + 4]).toBe(0);
  });

  it('masks policy_logits strictly to legal moves and applies stable softmax', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const logits = new Float32Array(4096).fill(-10);

    // Give an ILLEGAL move (e1->e8) an enormous logit — must be ignored
    logits[squareToIndex('e1') * 64 + squareToIndex('e8')] = 9999;

    // Give e2->e4 and d2->d4 strong logits
    logits[squareToIndex('e2') * 64 + squareToIndex('e4')] = 5;
    logits[squareToIndex('d2') * 64 + squareToIndex('d4')] = 4;

    const top = maskPolicyLogits(fen, logits, 20);
    expect(top[0].uci).toBe('e2e4');
    expect(top[0].san).toBe('e4');
    expect(top[1].uci).toBe('d2d4');
    expect(top[1].san).toBe('d4');
    expect(top.some((m) => m.uci === 'e1e8')).toBe(false);

    // Probabilities across all 20 legal opening moves must sum to 1
    const sum = top.reduce((acc, m) => acc + m.prob, 0);
    expect(sum).toBeCloseTo(1, 5);
  });

  it('deduplicates multi-promotion pairs preferring queen promotion', () => {
    const fen = '7k/4P3/8/8/8/8/8/4K3 w - - 0 1';
    const logits = new Float32Array(4096).fill(0);
    logits[squareToIndex('e7') * 64 + squareToIndex('e8')] = 10;
    const top = maskPolicyLogits(fen, logits, 5);
    const e8Moves = top.filter((m) => m.uci.startsWith('e7e8'));
    expect(e8Moves).toHaveLength(1);
    expect(e8Moves[0].uci).toBe('e7e8q');
    expect(e8Moves[0].prob).toBeGreaterThan(0.99);
  });

  it('formats ACI centipawns cleanly', () => {
    expect(formatAciEval(0)).toBe('0.00');
    expect(formatAciEval(145)).toBe('+1.45');
    expect(formatAciEval(-230)).toBe('-2.30');
  });
});
