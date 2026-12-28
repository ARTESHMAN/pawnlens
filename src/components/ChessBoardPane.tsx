import React, { useEffect, useId, useMemo, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import { Chessboard, defaultArrowOptions } from 'react-chessboard';
import type { Arrow, PieceDropHandlerArgs, SquareHandlerArgs } from 'react-chessboard';
import type { MoveClassification } from '../types/chess';
import { CLASSIFICATION_META } from '../types/chess';

interface BoardArrow {
  from: string;
  to: string;
  color: string;
}

interface ChessBoardPaneProps {
  fen: string;
  flipped: boolean;
  lastMove?: { from: string; to: string } | null;
  classification?: MoveClassification | null;
  classificationSquare?: string | null;
  arrows?: BoardArrow[];
  interactive?: boolean;
  hintSquare?: string | null;
  bestMoveSquares?: { from: string; to: string } | null;
  onMoveAttempt?: (from: string, to: string, promotion?: string) => boolean;
}

export function ChessBoardPane({
  fen,
  flipped,
  lastMove,
  classification,
  classificationSquare,
  arrows = [],
  interactive = false,
  hintSquare = null,
  bestMoveSquares = null,
  onMoveAttempt,
}: ChessBoardPaneProps) {
  const boardId = useId();
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: string;
    to: string;
    color: 'w' | 'b';
  } | null>(null);

  useEffect(() => {
    if (!pendingPromotion) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPendingPromotion(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pendingPromotion]);

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const legalTargets = useMemo(() => {
    if (!interactive || !selectedSquare) return new Map<string, boolean>();
    const map = new Map<string, boolean>();
    const moves = chess.moves({ square: selectedSquare as Square, verbose: true });
    for (const m of moves) {
      map.set(m.to, Boolean(m.captured));
    }
    return map;
  }, [chess, interactive, selectedSquare]);

  const checkSquare = useMemo(() => {
    if (!chess.inCheck()) return null;
    const turn = chess.turn();
    for (const row of chess.board()) {
      for (const sq of row) {
        if (sq && sq.type === 'k' && sq.color === turn) {
          return sq.square;
        }
      }
    }
    return null;
  }, [chess]);

  const squareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {};
    if (lastMove) {
      styles[lastMove.from] = { backgroundColor: 'rgba(246, 246, 105, 0.36)' };
      styles[lastMove.to] = { backgroundColor: 'rgba(246, 246, 105, 0.48)' };
    }
    if (checkSquare) {
      styles[checkSquare] = {
        background:
          'radial-gradient(circle, rgba(239,68,68,0.85) 0%, rgba(185,28,28,0.45) 55%, transparent 78%)',
      };
    }
    if (hintSquare) {
      styles[hintSquare] = {
        boxShadow: 'inset 0 0 0 4px rgba(56, 189, 248, 0.9)',
        backgroundColor: 'rgba(56, 189, 248, 0.28)',
      };
    }
    if (bestMoveSquares) {
      styles[bestMoveSquares.from] = {
        ...(styles[bestMoveSquares.from] ?? {}),
        boxShadow: 'inset 0 0 0 3px rgba(34, 197, 94, 0.9)',
        backgroundColor: 'rgba(34, 197, 94, 0.28)',
      };
      styles[bestMoveSquares.to] = {
        ...(styles[bestMoveSquares.to] ?? {}),
        boxShadow: 'inset 0 0 0 3px rgba(34, 197, 94, 0.95)',
        backgroundColor: 'rgba(34, 197, 94, 0.36)',
      };
    }
    if (selectedSquare) {
      styles[selectedSquare] = {
        ...(styles[selectedSquare] ?? {}),
        backgroundColor: 'rgba(52, 211, 153, 0.42)',
      };
    }
    for (const [sq, isCapture] of legalTargets.entries()) {
      styles[sq] = {
        ...(styles[sq] ?? {}),
        background: isCapture
          ? 'radial-gradient(circle, transparent 58%, rgba(15,23,42,0.45) 62%, rgba(15,23,42,0.45) 75%, transparent 78%)'
          : 'radial-gradient(circle, rgba(15,23,42,0.34) 22%, transparent 25%)',
      };
    }
    return styles;
  }, [lastMove, checkSquare, hintSquare, bestMoveSquares, selectedSquare, legalTargets]);

  const rcArrows: Arrow[] = useMemo(
    () =>
      arrows.map((a) => ({
        startSquare: a.from,
        endSquare: a.to,
        color: a.color,
      })),
    [arrows],
  );

  const tryMove = (from: string, to: string): boolean => {
    if (!interactive || !onMoveAttempt) return false;
    const moves = chess.moves({ square: from as Square, verbose: true });
    const match = moves.find((m) => m.to === to);
    if (!match) return false;
    if (match.promotion) {
      setPendingPromotion({ from, to, color: chess.turn() });
      setSelectedSquare(null);
      return false;
    }
    setSelectedSquare(null);
    return onMoveAttempt(from, to);
  };

  const handleDrop = ({ sourceSquare, targetSquare }: PieceDropHandlerArgs): boolean => {
    if (!targetSquare || sourceSquare === targetSquare) return false;
    return tryMove(sourceSquare, targetSquare);
  };

  const handleSquareClick = ({ square }: SquareHandlerArgs): void => {
    if (!interactive) return;
    if (selectedSquare && legalTargets.has(square)) {
      tryMove(selectedSquare, square);
      return;
    }
    const piece = chess.get(square as Square);
    if (piece && piece.color === chess.turn()) {
      setSelectedSquare(selectedSquare === square ? null : square);
    } else {
      setSelectedSquare(null);
    }
  };

  const badgeMeta = classification ? CLASSIFICATION_META[classification] : null;

  const squareRenderer = useMemo(
    () =>
      ({
        square,
        children,
      }: {
        square: string;
        children?: React.ReactNode;
      }) => {
        const showBadge = badgeMeta && classificationSquare === square;
        return (
          <div className="relative h-full w-full">
            {children}
            {showBadge && (
              <div
                className="pointer-events-none absolute top-0.5 right-0.5 z-20 flex h-5 w-5 sm:h-6 sm:w-6 items-center justify-center rounded-full border-2 border-[#0e1116] text-[9px] sm:text-[10px] font-extrabold text-white shadow-lg"
                style={{ backgroundColor: badgeMeta.color }}
                title={badgeMeta.label}
              >
                {badgeMeta.symbol === '📖' ? 'B' : badgeMeta.symbol}
              </div>
            )}
          </div>
        );
      },
    [badgeMeta, classificationSquare],
  );

  return (
    <div className="relative aspect-square w-full max-w-[600px] overflow-hidden rounded-lg border border-slate-700/80 shadow-2xl shadow-black/40">
      <Chessboard
        options={{
          id: boardId,
          position: fen,
          boardOrientation: flipped ? 'black' : 'white',
          allowDragging: interactive,
          allowDrawingArrows: true,
          arrows: rcArrows,
          clearArrowsOnPositionChange: true,
          animationDurationInMs: 180,
          squareStyles,
          darkSquareStyle: { backgroundColor: '#739552' },
          lightSquareStyle: { backgroundColor: '#ebecd0' },
          dropSquareStyle: { boxShadow: 'inset 0 0 0 3px rgba(52, 211, 153, 0.8)' },
          arrowOptions: {
            ...defaultArrowOptions,
            colors: {
              ...defaultArrowOptions.colors,
              default: '#22c55e',
              shift: '#f59e0b',
              ctrl: '#ef4444',
            },
            color: '#22c55e',
            secondaryColor: '#f59e0b',
            tertiaryColor: '#ef4444',
            arrowLengthReducerDenominator: 8,
            sameTargetArrowLengthReducerDenominator: 4,
            arrowWidthDenominator: 5.5,
            activeArrowWidthMultiplier: 1,
            opacity: 0.85,
            activeOpacity: 0.92,
          },
          onPieceDrop: handleDrop,
          onSquareClick: handleSquareClick,
          squareRenderer,
        }}
      />

      {/* Promotion Picker Overlay */}
      {pendingPromotion && (
        <div
          className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Choose promotion piece"
        >
          <div className="rounded-xl border border-slate-600 bg-[#161b24] p-4 shadow-2xl">
            <div className="mb-2 text-center text-xs font-semibold uppercase tracking-wider text-slate-300">
              Promote pawn to
            </div>
            <div className="flex gap-2">
              {(
                [
                  { code: 'q', label: 'Queen', glyph: pendingPromotion.color === 'w' ? '♕' : '♛' },
                  { code: 'r', label: 'Rook', glyph: pendingPromotion.color === 'w' ? '♖' : '♜' },
                  { code: 'b', label: 'Bishop', glyph: pendingPromotion.color === 'w' ? '♗' : '♝' },
                  { code: 'n', label: 'Knight', glyph: pendingPromotion.color === 'w' ? '♘' : '♞' },
                ] as const
              ).map((p) => (
                <button
                  key={p.code}
                  type="button"
                  onClick={() => {
                    const { from, to } = pendingPromotion;
                    setPendingPromotion(null);
                    onMoveAttempt?.(from, to, p.code);
                  }}
                  className="flex h-14 w-14 flex-col items-center justify-center rounded-lg border border-slate-600 bg-slate-800 text-2xl transition hover:border-emerald-400 hover:bg-slate-700"
                  title={p.label}
                  aria-label={`Promote to ${p.label}`}
                >
                  <span>{p.glyph}</span>
                  <span className="text-[10px] font-medium text-slate-300">{p.label}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setPendingPromotion(null)}
              className="mt-2.5 w-full rounded-lg border border-slate-700 bg-slate-800/70 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-700"
            >
              Cancel (Esc)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
