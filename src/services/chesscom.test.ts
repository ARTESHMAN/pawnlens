import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ChessComImportError,
  clearChessComCache,
  fetchLatestNonEmptyGames,
  fetchPlayerArchives,
  formatTimeControl,
  normalizeChessComUsername,
} from './chesscom';

describe('Chess.com PubAPI importer', () => {
  afterEach(() => {
    clearChessComCache();
    vi.restoreAllMocks();
  });

  it('normalizes plain usernames, @handles, whitespace, and profile URLs', () => {
    expect(normalizeChessComUsername('  Hikaru  ')).toBe('hikaru');
    expect(normalizeChessComUsername('@MagnusCarlsen')).toBe('magnuscarlsen');
    expect(normalizeChessComUsername('https://www.chess.com/member/GothamChess')).toBe('gothamchess');
    expect(normalizeChessComUsername('https://chess.com/member/DanielNaroditsky/games')).toBe('danielnaroditsky');
    expect(normalizeChessComUsername('   ')).toBe('');
  });

  it('formats Chess.com time controls cleanly', () => {
    expect(formatTimeControl('600')).toBe('10');
    expect(formatTimeControl('180+2')).toBe('3+2');
    expect(formatTimeControl('30+0')).toBe('30s+0');
    expect(formatTimeControl('1/86400')).toBe('1d');
  });

  it('falls back to direct api.chess.com when local proxy returns non-JSON or fails', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('<html>not json</html>', { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            archives: [
              'https://api.chess.com/pub/player/hikaru/games/2026/11',
              'https://api.chess.com/pub/player/hikaru/games/2026/12',
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );

    const archives = await fetchPlayerArchives('https://www.chess.com/member/Hikaru', true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(archives.map((a) => `${a.year}-${a.month}`)).toEqual(['2026-12', '2026-11']);
  });

  it('throws clear error on 404 unknown player', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('Not found', { status: 404 }));
    await expect(fetchPlayerArchives('nonexistent_user_xyz_1234', true)).rejects.toThrow(
      ChessComImportError,
    );
  });

  it('walks back to the newest non-empty monthly archive', async () => {
    const archives = [
      { year: '2026', month: '12', label: 'Dec 2026', url: 'u12', path: '/pub/player/u/games/2026/12' },
      { year: '2026', month: '11', label: 'Nov 2026', url: 'u11', path: '/pub/player/u/games/2026/11' },
    ];
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ games: [] }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            games: [
              {
                url: 'https://www.chess.com/game/live/1',
                pgn: '[White "a"] [Black "b"] 1. e4 e5 *',
                end_time: 1700000000,
                rules: 'chess',
                time_class: 'blitz',
                white: { username: 'a', rating: 1500, result: 'win' },
                black: { username: 'b', rating: 1500, result: 'resigned' },
              },
            ],
          }),
          { status: 200 },
        ),
      );

    const result = await fetchLatestNonEmptyGames(archives, true);
    expect(result?.archive.label).toBe('Nov 2026');
    expect(result?.games.length).toBe(1);
  });
});
