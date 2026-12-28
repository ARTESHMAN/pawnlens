import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { lookupBookMove, lookupBookPosition } from './ecoBook';
import { countPiecesInFen, formatTablebaseCategory, parseTablebaseResponse } from './tablebase';
import { detectBackRankWeakness, detectPins, detectThreats } from './tactics';
import {
  addVariationMove,
  createVariationTree,
  deleteVariationBranch,
  getVariationPath,
  promoteVariation,
} from './variationTree';

describe('Phase 2B advanced analysis modules', () => {
  it('catches ECO opening transpositions via FEN position index', () => {
    // Reach Indian Defense via d4 e6 c4 Nf6 -> transpose of d4 Nf6 c4 e6
    const b1 = new Chess();
    b1.move('d4');
    b1.move('e6');
    b1.move('c4');
    b1.move('Nf6');
    expect(lookupBookPosition(b1.fen())).not.toBeNull();
    expect(lookupBookMove(['d4', 'e6', 'c4', 'Nf6'], undefined, b1.fen())).not.toBeNull();
  });

  it('counts pieces and parses Syzygy tablebase responses cleanly', () => {
    const fen = '8/8/8/8/8/4k3/4P3/4K3 w - - 0 1';
    expect(countPiecesInFen(fen)).toBe(3);

    const parsed = parseTablebaseResponse(fen, {
      category: 'win',
      dtz: 14,
      dtm: 21,
      checkmate: false,
      stalemate: false,
      moves: [{ uci: 'e1d1', san: 'Kd1', category: 'draw', dtz: 0, dtm: null, zeroing: false }],
    });
    expect(parsed.category).toBe('win');
    expect(parsed.pieceCount).toBe(3);
    expect(parsed.moves[0].san).toBe('Kd1');
    expect(formatTablebaseCategory(parsed.category)).toBe('Theoretical Win');
  });

  it('detects pins, back-rank weakness, and mate-in-1 threats', () => {
    // Black knight on e7 pinned to king on e8 by White rook on e1
    const pinBoard = new Chess('4k3/4n3/8/8/8/8/8/4R1K1 w - - 0 1');
    const pins = detectPins(pinBoard, 'b');
    expect(pins.some((p) => p.pinnedSquare === 'e7' && p.pinnerSquare === 'e1')).toBe(true);

    // Trapped king on g8 behind f7, g7, h7 pawns
    const brBoard = new Chess('6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1');
    expect(detectBackRankWeakness(brBoard, 'b')).toBe(true);

    const threats = detectThreats(brBoard.fen());
    expect(threats.backRankWeakness).toBe(true);
    expect(threats.mateInOneThreat).toBe('Re8#');
  });

  it('supports branching, promoting, path lookup, and deleting in variation tree', () => {
    let tree = createVariationTree('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    const b1 = addVariationMove(tree, tree.rootId, {
      fen: 'fen-e4',
      san: 'e4',
      uci: 'e2e4',
      from: 'e2',
      to: 'e4',
    });
    tree = b1.tree;
    const b2 = addVariationMove(tree, tree.rootId, {
      fen: 'fen-d4',
      san: 'd4',
      uci: 'd2d4',
      from: 'd2',
      to: 'd4',
    });
    tree = b2.tree;
    const b1Child = addVariationMove(tree, b1.nodeId, {
      fen: 'fen-e4-e5',
      san: 'e5',
      uci: 'e7e5',
      from: 'e7',
      to: 'e5',
    });
    tree = b1Child.tree;

    expect(getVariationPath(tree, b1Child.nodeId).map((n) => n.san)).toEqual(['e4', 'e5']);

    tree = promoteVariation(tree, b2.nodeId);
    expect(tree.nodes[tree.rootId].childrenIds[0]).toBe(b2.nodeId);

    tree = deleteVariationBranch(tree, b1.nodeId);
    expect(tree.nodes[b1.nodeId]).toBeUndefined();
    expect(tree.nodes[b1Child.nodeId]).toBeUndefined();
    expect(tree.nodes[b2.nodeId]).toBeDefined();
  });
});
