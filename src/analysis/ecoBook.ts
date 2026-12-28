import { Chess } from 'chess.js';

export interface OpeningEntry {
  eco: string;
  name: string;
  /** Space-separated SAN moves from starting position */
  moves: string;
}

/**
 * Compact curated ECO opening dictionary covering the most common lines
 * across A, B, C, D, and E codes (~110 high-frequency openings/variations).
 */
export const OPENING_ENTRIES: OpeningEntry[] = [
  // A — Flank Openings
  { eco: 'A00', name: 'Polish (Orangutan) Opening', moves: 'b4' },
  { eco: 'A00', name: 'Bird Opening', moves: 'f4' },
  { eco: 'A01', name: 'Nimzowitsch-Larsen Attack', moves: 'b3' },
  { eco: 'A04', name: 'Réti Opening', moves: 'Nf3' },
  { eco: 'A05', name: 'Réti Opening: King’s Indian Attack', moves: 'Nf3 Nf6 g3' },
  { eco: 'A06', name: 'Réti Opening', moves: 'Nf3 d5' },
  { eco: 'A09', name: 'Réti Opening: Advance Variation', moves: 'Nf3 d5 c4' },
  { eco: 'A10', name: 'English Opening', moves: 'c4' },
  { eco: 'A13', name: 'English Opening: Agincourt Defense', moves: 'c4 e6' },
  { eco: 'A15', name: 'English Opening: Anglo-Indian Defense', moves: 'c4 Nf6' },
  { eco: 'A20', name: 'English Opening: King’s English', moves: 'c4 e5' },
  { eco: 'A21', name: 'English Opening: King’s English', moves: 'c4 e5 Nc3' },
  { eco: 'A22', name: 'English Opening: Two Knights Variation', moves: 'c4 e5 Nc3 Nf6' },
  { eco: 'A25', name: 'English Opening: Sicilian Reversed', moves: 'c4 e5 Nc3 Nc6' },
  { eco: 'A30', name: 'English Opening: Symmetrical Variation', moves: 'c4 c5' },
  { eco: 'A40', name: 'Queen’s Pawn Game', moves: 'd4' },
  { eco: 'A45', name: 'Trompowsky Attack', moves: 'd4 Nf6 Bg5' },
  { eco: 'A46', name: 'Torre Attack', moves: 'd4 Nf6 Nf3 e6 Bg5' },
  { eco: 'A48', name: 'London System', moves: 'd4 Nf6 Nf3 g6 Bf4' },
  { eco: 'A50', name: 'Indian Defense', moves: 'd4 Nf6 c4' },
  { eco: 'A51', name: 'Budapest Gambit', moves: 'd4 Nf6 c4 e5' },
  { eco: 'A56', name: 'Benoni Defense', moves: 'd4 Nf6 c4 c5' },
  { eco: 'A57', name: 'Benko Gambit', moves: 'd4 Nf6 c4 c5 d5 b5' },
  { eco: 'A60', name: 'Modern Benoni', moves: 'd4 Nf6 c4 c5 d5 e6' },
  { eco: 'A80', name: 'Dutch Defense', moves: 'd4 f5' },

  // B — Semi-Open Games
  { eco: 'B00', name: 'King’s Pawn Opening', moves: 'e4' },
  { eco: 'B01', name: 'Scandinavian Defense', moves: 'e4 d5' },
  { eco: 'B01', name: 'Scandinavian Defense: Mieses-Kotroc', moves: 'e4 d5 exd5 Qxd5 Nc3 Qa5' },
  { eco: 'B01', name: 'Scandinavian Defense: Modern Variation', moves: 'e4 d5 exd5 Nf6' },
  { eco: 'B02', name: 'Alekhine Defense', moves: 'e4 Nf6' },
  { eco: 'B06', name: 'Modern Defense', moves: 'e4 g6' },
  { eco: 'B07', name: 'Pirc Defense', moves: 'e4 d6 d4 Nf6 Nc3' },
  { eco: 'B07', name: 'Pirc Defense: Austrian Attack', moves: 'e4 d6 d4 Nf6 Nc3 g6 f4' },
  { eco: 'B10', name: 'Caro-Kann Defense', moves: 'e4 c6' },
  { eco: 'B12', name: 'Caro-Kann Defense: Advance Variation', moves: 'e4 c6 d4 d5 e5' },
  { eco: 'B13', name: 'Caro-Kann Defense: Exchange Variation', moves: 'e4 c6 d4 d5 exd5 cxd5' },
  { eco: 'B14', name: 'Caro-Kann Defense: Panov-Botvinnik Attack', moves: 'e4 c6 d4 d5 exd5 cxd5 c4' },
  { eco: 'B15', name: 'Caro-Kann Defense: Main Line', moves: 'e4 c6 d4 d5 Nc3' },
  { eco: 'B18', name: 'Caro-Kann Defense: Classical Variation', moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5' },
  { eco: 'B20', name: 'Sicilian Defense', moves: 'e4 c5' },
  { eco: 'B21', name: 'Sicilian Defense: Smith-Morra Gambit', moves: 'e4 c5 d4 cxd4 c3' },
  { eco: 'B22', name: 'Sicilian Defense: Alapin Variation', moves: 'e4 c5 c3' },
  { eco: 'B23', name: 'Sicilian Defense: Closed', moves: 'e4 c5 Nc3' },
  { eco: 'B27', name: 'Sicilian Defense: Hyperaccelerated Dragon', moves: 'e4 c5 Nf3 g6' },
  { eco: 'B30', name: 'Sicilian Defense: Old Sicilian', moves: 'e4 c5 Nf3 Nc6' },
  { eco: 'B31', name: 'Sicilian Defense: Rossolimo Attack', moves: 'e4 c5 Nf3 Nc6 Bb5' },
  { eco: 'B33', name: 'Sicilian Defense: Sveshnikov Variation', moves: 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5' },
  { eco: 'B40', name: 'Sicilian Defense: French Variation', moves: 'e4 c5 Nf3 e6' },
  { eco: 'B44', name: 'Sicilian Defense: Taimanov Variation', moves: 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6' },
  { eco: 'B50', name: 'Sicilian Defense: Modern Variations', moves: 'e4 c5 Nf3 d6' },
  { eco: 'B52', name: 'Sicilian Defense: Canal-Sokolsky Attack', moves: 'e4 c5 Nf3 d6 Bb5+' },
  { eco: 'B54', name: 'Sicilian Defense: Open', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4' },
  { eco: 'B70', name: 'Sicilian Defense: Dragon Variation', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6' },
  { eco: 'B80', name: 'Sicilian Defense: Scheveningen Variation', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6' },
  { eco: 'B90', name: 'Sicilian Defense: Najdorf Variation', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6' },

  // C — Open Games & French
  { eco: 'C00', name: 'French Defense', moves: 'e4 e6' },
  { eco: 'C01', name: 'French Defense: Exchange Variation', moves: 'e4 e6 d4 d5 exd5 exd5' },
  { eco: 'C02', name: 'French Defense: Advance Variation', moves: 'e4 e6 d4 d5 e5' },
  { eco: 'C03', name: 'French Defense: Tarrasch Variation', moves: 'e4 e6 d4 d5 Nd2' },
  { eco: 'C10', name: 'French Defense: Rubinstein Variation', moves: 'e4 e6 d4 d5 Nc3 dxe4' },
  { eco: 'C11', name: 'French Defense: Classical Variation', moves: 'e4 e6 d4 d5 Nc3 Nf6' },
  { eco: 'C15', name: 'French Defense: Winawer Variation', moves: 'e4 e6 d4 d5 Nc3 Bb4' },
  { eco: 'C20', name: 'Open Game', moves: 'e4 e5' },
  { eco: 'C21', name: 'Center Game', moves: 'e4 e5 d4 exd4' },
  { eco: 'C23', name: 'Bishop’s Opening', moves: 'e4 e5 Bc4' },
  { eco: 'C25', name: 'Vienna Game', moves: 'e4 e5 Nc3' },
  { eco: 'C28', name: 'Vienna Game: Falkbeer Variation', moves: 'e4 e5 Nc3 Nf6 Bc4' },
  { eco: 'C30', name: 'King’s Gambit', moves: 'e4 e5 f4' },
  { eco: 'C33', name: 'King’s Gambit Accepted', moves: 'e4 e5 f4 exf4' },
  { eco: 'C40', name: 'King’s Knight Opening', moves: 'e4 e5 Nf3' },
  { eco: 'C41', name: 'Philidor Defense', moves: 'e4 e5 Nf3 d6' },
  { eco: 'C41', name: 'Philidor Defense: Hanham/Exchange', moves: 'e4 e5 Nf3 d6 d4' },
  { eco: 'C42', name: 'Petrov’s Defense', moves: 'e4 e5 Nf3 Nf6' },
  { eco: 'C44', name: 'Scotch Game', moves: 'e4 e5 Nf3 Nc6 d4' },
  { eco: 'C45', name: 'Scotch Game: Classical', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4' },
  { eco: 'C46', name: 'Three Knights Opening', moves: 'e4 e5 Nf3 Nc6 Nc3' },
  { eco: 'C47', name: 'Four Knights Game', moves: 'e4 e5 Nf3 Nc6 Nc3 Nf6' },
  { eco: 'C48', name: 'Four Knights Game: Spanish Variation', moves: 'e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5' },
  { eco: 'C50', name: 'Italian Game', moves: 'e4 e5 Nf3 Nc6 Bc4' },
  { eco: 'C50', name: 'Italian Game: Giuoco Piano', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5' },
  { eco: 'C51', name: 'Evans Gambit', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4' },
  { eco: 'C53', name: 'Italian Game: Giuoco Pianissimo', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3' },
  { eco: 'C55', name: 'Two Knights Defense', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6' },
  { eco: 'C57', name: 'Two Knights Defense: Fried Liver Attack', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7' },
  { eco: 'C60', name: 'Ruy López (Spanish Opening)', moves: 'e4 e5 Nf3 Nc6 Bb5' },
  { eco: 'C62', name: 'Ruy López: Steinitz Defense', moves: 'e4 e5 Nf3 Nc6 Bb5 d6' },
  { eco: 'C65', name: 'Ruy López: Berlin Defense', moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6' },
  { eco: 'C68', name: 'Ruy López: Exchange Variation', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6' },
  { eco: 'C70', name: 'Ruy López: Morphy Defense', moves: 'e4 e5 Nf3 Nc6 Bb5 a6' },
  { eco: 'C78', name: 'Ruy López: Morphy Defense', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6' },
  { eco: 'C80', name: 'Ruy López: Open Variation', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Nxe4' },
  { eco: 'C84', name: 'Ruy López: Closed Variation', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7' },
  { eco: 'C88', name: 'Ruy López: Closed', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3' },
  { eco: 'C89', name: 'Ruy López: Marshall Attack', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O c3 d5' },

  // D — Closed Games
  { eco: 'D00', name: 'Queen’s Pawn Game', moves: 'd4 d5' },
  { eco: 'D02', name: 'London System', moves: 'd4 d5 Nf3 Nf6 Bf4' },
  { eco: 'D02', name: 'London System', moves: 'd4 d5 Bf4' },
  { eco: 'D06', name: 'Queen’s Gambit', moves: 'd4 d5 c4' },
  { eco: 'D07', name: 'Queen’s Gambit Declined: Chigorin Defense', moves: 'd4 d5 c4 Nc6' },
  { eco: 'D08', name: 'Queen’s Gambit Declined: Albin Countergambit', moves: 'd4 d5 c4 e5' },
  { eco: 'D10', name: 'Slav Defense', moves: 'd4 d5 c4 c6' },
  { eco: 'D15', name: 'Slav Defense: Main Line', moves: 'd4 d5 c4 c6 Nf3 Nf6 Nc3' },
  { eco: 'D20', name: 'Queen’s Gambit Accepted', moves: 'd4 d5 c4 dxc4' },
  { eco: 'D30', name: 'Queen’s Gambit Declined', moves: 'd4 d5 c4 e6' },
  { eco: 'D35', name: 'Queen’s Gambit Declined: Exchange Variation', moves: 'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5' },
  { eco: 'D37', name: 'Queen’s Gambit Declined: Three Knights', moves: 'd4 d5 c4 e6 Nc3 Nf6 Nf3' },
  { eco: 'D43', name: 'Semi-Slav Defense', moves: 'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6' },
  { eco: 'D52', name: 'Queen’s Gambit Declined: Cambridge Springs', moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7 e3 c6 Nf3 Qa5' },
  { eco: 'D70', name: 'Grünfeld Defense', moves: 'd4 Nf6 c4 g6 Nc3 d5' },
  { eco: 'D85', name: 'Grünfeld Defense: Exchange Variation', moves: 'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4' },

  // E — Indian Defenses
  { eco: 'E00', name: 'Catalan Opening', moves: 'd4 Nf6 c4 e6 g3' },
  { eco: 'E04', name: 'Catalan Opening: Open Variation', moves: 'd4 Nf6 c4 e6 g3 d5 Bg2 dxc4' },
  { eco: 'E12', name: 'Queen’s Indian Defense', moves: 'd4 Nf6 c4 e6 Nf3 b6' },
  { eco: 'E15', name: 'Queen’s Indian Defense', moves: 'd4 Nf6 c4 e6 Nf3 b6 g3' },
  { eco: 'E20', name: 'Nimzo-Indian Defense', moves: 'd4 Nf6 c4 e6 Nc3 Bb4' },
  { eco: 'E32', name: 'Nimzo-Indian Defense: Classical', moves: 'd4 Nf6 c4 e6 Nc3 Bb4 Qc2' },
  { eco: 'E46', name: 'Nimzo-Indian Defense: Rubinstein', moves: 'd4 Nf6 c4 e6 Nc3 Bb4 e3' },
  { eco: 'E60', name: 'King’s Indian Defense', moves: 'd4 Nf6 c4 g6' },
  { eco: 'E61', name: 'King’s Indian Defense', moves: 'd4 Nf6 c4 g6 Nc3 Bg7' },
  { eco: 'E70', name: 'King’s Indian Defense: Normal Variation', moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6' },
  { eco: 'E76', name: 'King’s Indian Defense: Four Pawns Attack', moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f4' },
  { eco: 'E80', name: 'King’s Indian Defense: Sämisch Variation', moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3' },
  { eco: 'E90', name: 'King’s Indian Defense: Classical Variation', moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2' },
  { eco: 'E97', name: 'King’s Indian Defense: Mar del Plata', moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6 d5 Ne7' },
];

// Index exact move prefixes AND intermediate prefixes? Only exact theory lines mark as "Book"
// so arbitrary blunders on move 3 don't falsely get Book unless matching an actual theory line.
const EXACT_BOOK_MAP = new Map<string, { eco: string; name: string }>();

for (const entry of OPENING_ENTRIES) {
  EXACT_BOOK_MAP.set(entry.moves.trim(), { eco: entry.eco, name: entry.name });
}

// Also build prefix map for identifying the deepest known opening name in the game header
const PREFIX_BOOK_MAP = new Map<string, { eco: string; name: string }>();
for (const entry of OPENING_ENTRIES) {
  const parts = entry.moves.trim().split(/\s+/);
  for (let i = parts.length; i >= 1; i--) {
    const prefix = parts.slice(0, i).join(' ');
    if (!PREFIX_BOOK_MAP.has(prefix)) {
      PREFIX_BOOK_MAP.set(prefix, { eco: entry.eco, name: entry.name });
    }
  }
}

export const DEFAULT_START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// Transposition-safe FEN index (board + turn + castling rights) built lazily on first lookup
let fenBookMap: Map<string, { eco: string; name: string }> | null = null;

function positionKey(fen: string): string {
  return fen.trim().split(/\s+/).slice(0, 3).join(' ');
}

function getFenBookMap(): Map<string, { eco: string; name: string }> {
  if (fenBookMap) return fenBookMap;
  fenBookMap = new Map();
  for (const entry of OPENING_ENTRIES) {
    try {
      const board = new Chess();
      const tokens = entry.moves.trim().split(/\s+/);
      for (const tok of tokens) {
        const mv = board.move(tok);
        if (!mv) break;
        const key = positionKey(board.fen());
        if (!fenBookMap.has(key)) {
          fenBookMap.set(key, { eco: entry.eco, name: entry.name });
        }
      }
    } catch {
      // ignore invalid entry
    }
  }
  return fenBookMap;
}

/**
 * Transposition-safe lookup: finds an ECO opening matching a board FEN position
 * regardless of the move order used to reach it.
 */
export function lookupBookPosition(fen: string): { eco: string; name: string } | null {
  return getFenBookMap().get(positionKey(fen)) ?? null;
}

/**
 * Checks whether the SAN move history up to and including `sanMoves` matches an exact
 * known opening line OR a prefix of one of our bundled ECO book lines.
 * Falls back to transposition-safe FEN lookup if `fenAfter` is provided.
 */
export function lookupBookMove(
  sanMoves: string[],
  initialFen: string = DEFAULT_START_FEN,
  fenAfter?: string,
): { eco: string; name: string } | null {
  if (!initialFen.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR')) {
    return null;
  }
  const key = sanMoves.join(' ').trim();
  if (!key) return null;
  const direct = EXACT_BOOK_MAP.get(key) ?? PREFIX_BOOK_MAP.get(key);
  if (direct) return direct;
  if (fenAfter) {
    return lookupBookPosition(fenAfter);
  }
  return null;
}

/**
 * Finds the deepest recognized opening for a full sequence of SAN moves.
 */
export function detectGameOpening(
  sanMoves: string[],
  initialFen: string = DEFAULT_START_FEN,
): { eco: string; name: string } | null {
  if (!initialFen.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR')) {
    return null;
  }
  const maxCheck = Math.min(sanMoves.length, 20);
  for (let i = maxCheck; i >= 1; i--) {
    const found = lookupBookMove(sanMoves.slice(0, i), initialFen);
    if (found) return found;
  }
  return null;
}
