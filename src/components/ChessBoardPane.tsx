import React, { useEffect, useId, useMemo, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import { Chessboard, defaultArrowOptions } from 'react-chessboard';
import type {
  Arrow,
  PieceDropHandlerArgs,
  PieceHandlerArgs,
  SquareHandlerArgs,
} from 'react-chessboard';
import { Palette } from 'lucide-react';
import type { MoveClassification } from '../types/chess';
import { CLASSIFICATION_META } from '../types/chess';
import {
  BOARD_THEMES,
  readBoardSettings,
  saveBoardSettings,
  type BoardSettings,
  type BoardThemeId,
} from '../training/boardSettings';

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
  showLegalMovesBar?: boolean;
  onMoveAttempt?: (from: string, to: string, promotion?: string) => boolean;
}

const PIECE_NAMES: Record<string, string> = {
  p: 'Pawn',
  n: 'Knight',
  b: 'Bishop',
  r: 'Rook',
  q: 'Queen',
  k: 'King',
};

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
  showLegalMovesBar = true,
  onMoveAttempt,
}: ChessBoardPaneProps) {
  const boardId = useId();
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [boardSettings, setBoardSettings] = useState<BoardSettings>(readBoardSettings);
  const [showThemePicker, setShowThemePicker] = useState(false);
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: string;
    to: string;
    color: 'w' | 'b';
  } | null>(null);

  useEffect(() => {
    const sync = (e: Event) => {
      const detail = (e as CustomEvent<BoardSettings>).detail;
      if (detail) setBoardSettings(detail);
      else setBoardSettings(readBoardSettings());
    };
    window.addEventListener('pawnlens:board-settings-changed', sync);
    return () => window.removeEventListener('pawnlens:board-settings-changed', sync);
  }, []);

  const updateBoardSetting = (patch: Partial<BoardSettings>) => {
    const next = { ...boardSettings, ...patch };
    setBoardSettings(next);
    saveBoardSettings(next);
  };

  const activeTheme = BOARD_THEMES[boardSettings.theme] ?? BOARD_THEMES['classic-green'];

  useEffect(() => {
    setSelectedSquare(null);
    setPendingPromotion(null);
  }, [fen]);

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

  const isInCheck = useMemo(() => chess.inCheck(), [chess]);
  const isCheckmate = useMemo(() => chess.isCheckmate(), [chess]);

  const selectedPiece = useMemo(() => {
    if (!selectedSquare) return null;
    return chess.get(selectedSquare as Square) ?? null;
  }, [chess, selectedSquare]);

  const legalMovesForSelected = useMemo(() => {
    if (!selectedSquare) return [];
    const piece = chess.get(selectedSquare as Square);
    if (!piece || piece.color !== chess.turn()) return [];
    return chess.moves({ square: selectedSquare as Square, verbose: true });
  }, [chess, selectedSquare]);

  const legalTargets = useMemo(() => {
    const map = new Map<string, { isCapture: boolean; isCheck: boolean }>();
    for (const m of legalMovesForSelected) {
      const prev = map.get(m.to);
      map.set(m.to, {
        isCapture: Boolean(prev?.isCapture || m.captured),
        isCheck: Boolean(prev?.isCheck || m.san.includes('+') || m.san.includes('#')),
      });
    }
    return map;
  }, [legalMovesForSelected]);

  const checkSquare = useMemo(() => {
    if (!isInCheck) return null;
    const turn = chess.turn();
    for (const row of chess.board()) {
      for (const sq of row) {
        if (sq && sq.type === 'k' && sq.color === turn) {
          return sq.square;
        }
      }
    }
    return null;
  }, [chess, isInCheck]);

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
    setSelectedSquare(null);
    if (!targetSquare || sourceSquare === targetSquare) return false;
    return tryMove(sourceSquare, targetSquare);
  };

  const handlePieceDrag = ({ square }: PieceHandlerArgs): void => {
    if (!interactive || !square) return;
    const piece = chess.get(square as Square);
    if (piece && piece.color === chess.turn()) {
      setSelectedSquare(square);
    }
  };

  const handlePieceDragCancel = (): void => {
    setSelectedSquare(null);
  };

  const handleSquareClick = ({ square }: SquareHandlerArgs): void => {
    if (interactive && selectedSquare && legalTargets.has(square)) {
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
        const isKingInCheckHere = checkSquare === square;
        const targetInfo = legalTargets.get(square);
        const isLastMoveHere = Boolean(
          lastMove && (lastMove.from === square || lastMove.to === square),
        );
        const isSelectedHere = selectedSquare === square;
        const isHintHere = hintSquare === square;
        const isBestHere = Boolean(
          bestMoveSquares && (bestMoveSquares.from === square || bestMoveSquares.to === square),
        );

        return (
          <div className="relative h-full w-full">
            {/* Explicit Chess.com-style background tints (guaranteed above react-chessboard square color) */}
            {isLastMoveHere && !isKingInCheckHere && !isSelectedHere && (
              <div
                className="pointer-events-none absolute inset-0 z-0"
                style={{
                  backgroundColor:
                    lastMove?.to === square
                      ? 'rgba(255, 255, 51, 0.48)'
                      : 'rgba(255, 255, 51, 0.34)',
                }}
              />
            )}
            {isHintHere && !isKingInCheckHere && (
              <div
                className="pointer-events-none absolute inset-0 z-0"
                style={{
                  backgroundColor: 'rgba(56, 189, 248, 0.28)',
                  boxShadow: 'inset 0 0 0 4px rgba(56, 189, 248, 0.9)',
                }}
              />
            )}
            {isBestHere && !isKingInCheckHere && (
              <div
                className="pointer-events-none absolute inset-0 z-0"
                style={{
                  backgroundColor: 'rgba(34, 197, 94, 0.30)',
                  boxShadow: 'inset 0 0 0 3px rgba(34, 197, 94, 0.92)',
                }}
              />
            )}
            {isSelectedHere && !isKingInCheckHere && (
              <div
                className="pointer-events-none absolute inset-0 z-0"
                style={{ backgroundColor: 'rgba(255, 255, 51, 0.56)' }}
              />
            )}
            {isKingInCheckHere && (
              <div
                className="pointer-events-none absolute inset-0 z-0"
                style={{
                  background: isCheckmate
                    ? 'radial-gradient(circle, rgba(220, 38, 38, 0.96) 0%, rgba(185, 28, 28, 0.90) 60%, rgba(127, 29, 29, 0.78) 100%)'
                    : 'radial-gradient(circle, rgba(239, 68, 68, 0.94) 0%, rgba(220, 38, 38, 0.72) 55%, rgba(185, 28, 28, 0.38) 88%, rgba(185, 28, 28, 0.18) 100%)',
                  boxShadow:
                    isSelectedHere
                      ? 'inset 0 0 0 4px rgba(254, 202, 202, 0.95), inset 0 0 18px rgba(220, 38, 38, 0.95)'
                      : 'inset 0 0 0 3px rgba(239, 68, 68, 0.98)',
                }}
              />
            )}

            {/* Piece & notation children */}
            <div className="relative z-10 h-full w-full">{children}</div>

            {/* Chess.com-style legal move dot (quiet) & hollow capture ring */}
            {targetInfo && !targetInfo.isCapture && (
              <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
                <span
                  className="h-[32%] w-[32%] rounded-full"
                  style={{ backgroundColor: 'rgba(0, 0, 0, 0.16)' }}
                />
              </div>
            )}
            {targetInfo && targetInfo.isCapture && (
              <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
                <span
                  className="h-[88%] w-[88%] rounded-full border-[5px] sm:border-[6px]"
                  style={{ borderColor: 'rgba(0, 0, 0, 0.16)' }}
                />
              </div>
            )}

            {isKingInCheckHere && (
              <div
                className="pointer-events-none absolute top-0.5 left-0.5 z-30 rounded bg-red-600/95 px-1 py-[1px] text-[8px] font-black uppercase leading-none tracking-wide text-white shadow"
                title={isCheckmate ? 'Checkmate!' : 'King is in check'}
              >
                {isCheckmate ? '#' : '!'}
              </div>
            )}
            {showBadge && (
              <div
                className="pointer-events-none absolute top-0.5 right-0.5 z-30 flex h-5 w-5 sm:h-6 sm:w-6 items-center justify-center rounded-full border-2 border-[#0e1116] text-[9px] sm:text-[10px] font-extrabold text-white shadow-lg"
                style={{ backgroundColor: badgeMeta.color }}
                title={badgeMeta.label}
              >
                {badgeMeta.symbol === '📖' ? 'B' : badgeMeta.symbol}
              </div>
            )}
          </div>
        );
      },
    [
      badgeMeta,
      classificationSquare,
      checkSquare,
      isCheckmate,
      legalTargets,
      lastMove,
      selectedSquare,
      hintSquare,
      bestMoveSquares,
    ],
  );

  const uniqueMovesForBar = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ san: string; from: string; to: string; promotion?: string; isCapture: boolean; isCheck: boolean }> = [];
    for (const m of legalMovesForSelected) {
      // Collapse promotion variants into one clickable chip per destination if many? Keep exact SAN so user sees all.
      if (seen.has(m.san)) continue;
      seen.add(m.san);
      out.push({
        san: m.san,
        from: m.from,
        to: m.to,
        promotion: m.promotion,
        isCapture: Boolean(m.captured),
        isCheck: m.san.includes('+') || m.san.includes('#'),
      });
    }
    return out;
  }, [legalMovesForSelected]);

  return (
    <div className="flex w-full max-w-[600px] flex-col gap-1.5">
      <div
        className={`relative aspect-square w-full overflow-hidden rounded-lg border shadow-2xl shadow-black/40 ${
          checkSquare
            ? 'border-red-500/90 ring-2 ring-red-500/50'
            : 'border-slate-700/80'
        }`}
      >
        <Chessboard
          options={{
            id: boardId,
            position: fen,
            boardOrientation: flipped ? 'black' : 'white',
            allowDragging: interactive,
            allowDrawingArrows: true,
            arrows: rcArrows,
            clearArrowsOnPositionChange: true,
            animationDurationInMs: boardSettings.animations ? 180 : 0,
            darkSquareStyle: { backgroundColor: activeTheme.dark },
            lightSquareStyle: { backgroundColor: activeTheme.light },
            dropSquareStyle: { boxShadow: 'inset 0 0 0 4px rgba(255, 255, 255, 0.65)' },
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
            onPieceDrag: handlePieceDrag,
            onPieceDragCancel: handlePieceDragCancel,
            onPieceDrop: handleDrop,
            onSquareClick: handleSquareClick,
            squareRenderer,
          }}
        />

        {/* Subtle board theme button */}
        <button
          type="button"
          onClick={() => setShowThemePicker((v) => !v)}
          className="absolute bottom-1.5 right-1.5 z-20 flex h-6 w-6 items-center justify-center rounded-md bg-black/45 text-slate-200 backdrop-blur-sm transition hover:bg-black/75 hover:text-white"
          title="Board theme & animation settings"
          aria-label="Board theme settings"
        >
          <Palette className="h-3.5 w-3.5" />
        </button>

        {showThemePicker && (
          <div
            className="absolute bottom-9 right-1.5 z-30 w-48 rounded-xl border border-slate-700 bg-[#12161f]/95 p-2.5 text-[11px] shadow-2xl backdrop-blur"
            role="dialog"
            aria-label="Board appearance settings"
          >
            <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Board Theme
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(Object.keys(BOARD_THEMES) as BoardThemeId[]).map((id) => {
                const th = BOARD_THEMES[id];
                const active = boardSettings.theme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateBoardSetting({ theme: id })}
                    className={`flex items-center gap-1.5 rounded-lg border px-1.5 py-1 text-left transition ${
                      active
                        ? 'border-emerald-400 bg-emerald-500/15 text-white'
                        : 'border-slate-700 bg-slate-800/70 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <span className="flex h-3 w-3 shrink-0 overflow-hidden rounded-sm">
                      <span className="h-full w-1/2" style={{ backgroundColor: th.light }} />
                      <span className="h-full w-1/2" style={{ backgroundColor: th.dark }} />
                    </span>
                    <span className="truncate text-[10px] font-medium">{th.label.split(' ')[0]}</span>
                  </button>
                );
              })}
            </div>
            <label className="mt-2 flex cursor-pointer items-center justify-between text-[10px] text-slate-300">
              <span>Move animations</span>
              <input
                type="checkbox"
                checked={boardSettings.animations}
                onChange={(e) => updateBoardSetting({ animations: e.target.checked })}
                className="accent-emerald-500"
              />
            </label>
            <label className="mt-1 flex cursor-pointer items-center justify-between text-[10px] text-slate-300">
              <span>Legal moves list</span>
              <input
                type="checkbox"
                checked={boardSettings.showLegalMovesBar}
                onChange={(e) => updateBoardSetting({ showLegalMovesBar: e.target.checked })}
                className="accent-emerald-500"
              />
            </label>
          </div>
        )}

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

      {/* Check status & Selected Piece Legal Moves Bar */}
      {showLegalMovesBar && boardSettings.showLegalMovesBar && (checkSquare || (selectedSquare && selectedPiece)) && (
        <div
          className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-800 bg-[#12161f] px-2.5 py-1.5 text-[11px]"
          aria-live="polite"
        >
          {checkSquare && (
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-black uppercase tracking-wider text-white ${
                isCheckmate ? 'bg-red-700' : 'bg-red-600 animate-pulse'
              }`}
            >
              {isCheckmate
                ? `Checkmate! (${checkSquare})`
                : `Check! (${chess.turn() === 'w' ? 'White' : 'Black'} King on ${checkSquare})`}
            </span>
          )}
          {selectedSquare && selectedPiece && (
            <>
              <span className="font-semibold text-emerald-300">
                {PIECE_NAMES[selectedPiece.type]} on {selectedSquare}
                <span className="ml-1 font-mono text-[10px] text-slate-400">
                  ({uniqueMovesForBar.length} legal {uniqueMovesForBar.length === 1 ? 'move' : 'moves'}):
                </span>
              </span>
              {uniqueMovesForBar.length === 0 ? (
                <span className="text-slate-500">No legal moves</span>
              ) : (
                <div className="flex flex-wrap items-center gap-1">
                  {uniqueMovesForBar.map((m) => (
                    <button
                      key={m.san}
                      type="button"
                      disabled={!interactive || !onMoveAttempt}
                      onClick={() => {
                        if (!interactive || !onMoveAttempt) return;
                        setSelectedSquare(null);
                        onMoveAttempt(m.from, m.to, m.promotion);
                      }}
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold transition ${
                        m.isCheck
                          ? 'bg-red-500/20 text-red-200 ring-1 ring-red-500/40 hover:bg-red-500/35'
                          : m.isCapture
                            ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-500/40 hover:bg-amber-500/35'
                            : 'bg-slate-800 text-emerald-200 hover:bg-emerald-600/30'
                      } disabled:cursor-default disabled:opacity-80`}
                      title={interactive ? `Play ${m.san}` : m.san}
                    >
                      {m.san}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
