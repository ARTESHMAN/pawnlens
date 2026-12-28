import { useCallback, useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  Copy,
  Flag,
  Handshake,
  RefreshCw,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { Side } from '../../types/chess';
import { ChessBoardPane } from '../../components/ChessBoardPane';
import { playChessSound, soundForSan } from '../../services/audio';
import { STORES, dbGetAll, dbPut, type OnlineGameHistoryRecord } from '../../persistence/db';
import {
  buildInviteUrl,
  generateRoomCode,
  type OnlineMessage,
  type OnlineTransport,
} from '../../online/protocol';
import { BroadcastChannelTransport, WebSocketTransport } from '../../online/transports';

interface OnlineModeProps {
  soundEnabled: boolean;
  onAnalyzeFinishedGame: (pgn: string, myColor: Side) => void;
}

const DEFAULT_WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? '';

export function OnlineMode({ soundEnabled, onAnalyzeFinishedGame }: OnlineModeProps) {
  const [wsUrl, setWsUrl] = useState(DEFAULT_WS_URL);
  const [roomId, setRoomId] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('room')?.toUpperCase() || generateRoomCode();
  });
  const [playerName, setPlayerName] = useState('Player');
  const [myColor, setMyColor] = useState<Side>('w');
  const [opponentName, setOpponentName] = useState('Waiting for opponent...');
  const [connected, setConnected] = useState(false);
  const [transportKind, setTransportKind] = useState<'local-tab' | 'websocket'>('local-tab');
  const [status, setStatus] = useState('Create or join a private room');
  const [fen, setFen] = useState(() => new Chess().fen());
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [gameOver, setGameOver] = useState(false);
  const [drawOfferedByOpp, setDrawOfferedByOpp] = useState(false);
  const [rematchRequested, setRematchRequested] = useState(false);
  const [history, setHistory] = useState<OnlineGameHistoryRecord[]>([]);

  const chessRef = useRef(new Chess());
  const transportRef = useRef<OnlineTransport | null>(null);

  const loadHistory = useCallback(async () => {
    const rows = await dbGetAll<OnlineGameHistoryRecord>(STORES.onlineHistory);
    rows.sort((a, b) => b.endedAt - a.endedAt);
    setHistory(rows);
  }, []);

  useEffect(() => {
    void loadHistory();
    return () => {
      transportRef.current?.close();
    };
  }, [loadHistory]);

  const recordOnlineGame = useCallback(
    async (res: string) => {
      const rec: OnlineGameHistoryRecord = {
        id: `online_${Date.now().toString(36)}`,
        roomId,
        opponent: opponentName,
        myColor,
        result: res,
        pgn: chessRef.current.pgn(),
        timeControl: 'casual',
        endedAt: Date.now(),
      };
      await dbPut(STORES.onlineHistory, rec as unknown as Record<string, unknown>, 'id');
      await loadHistory();
    },
    [loadHistory, myColor, opponentName, roomId],
  );

  const handleIncoming = useCallback(
    (msg: OnlineMessage) => {
      if (msg.type === 'join' && msg.playerName !== playerName) {
        setOpponentName(msg.playerName);
        setStatus(`Connected with ${msg.playerName}`);
      } else if (msg.type === 'joined') {
        setMyColor(msg.assignedColor);
        if (msg.opponentName) setOpponentName(msg.opponentName);
      } else if (msg.type === 'move' && msg.by !== myColor) {
        const board = chessRef.current;
        try {
          const mv = board.move({
            from: msg.uci.slice(0, 2),
            to: msg.uci.slice(2, 4),
            promotion: msg.uci.length > 4 ? msg.uci[4] : undefined,
          });
          if (mv) {
            playChessSound(soundForSan(mv.san, mv.captured), soundEnabled);
            setFen(board.fen());
            setLastMove({ from: mv.from, to: mv.to });
            if (board.isGameOver()) {
              setGameOver(true);
              const res = board.isCheckmate() ? (board.turn() === 'w' ? '0-1' : '1-0') : '1/2-1/2';
              setStatus(`Game Over (${res})`);
              void recordOnlineGame(res);
            }
          }
        } catch {
          // ignore desynced move
        }
      } else if (msg.type === 'resign' && msg.by !== myColor) {
        const res = myColor === 'w' ? '1-0' : '0-1';
        setGameOver(true);
        setStatus(`Opponent resigned — You win (${res})!`);
        void recordOnlineGame(res);
      } else if (msg.type === 'offer_draw' && msg.by !== myColor) {
        setDrawOfferedByOpp(true);
      } else if (msg.type === 'accept_draw') {
        setGameOver(true);
        setDrawOfferedByOpp(false);
        setStatus('Game drawn by agreement (1/2-1/2).');
        void recordOnlineGame('1/2-1/2');
      } else if (msg.type === 'rematch_request' && msg.by !== myColor) {
        setRematchRequested(true);
      } else if (msg.type === 'rematch_accept') {
        chessRef.current = new Chess();
        setFen(chessRef.current.fen());
        setLastMove(null);
        setGameOver(false);
        setRematchRequested(false);
        setDrawOfferedByOpp(false);
        setMyColor((c) => (c === 'w' ? 'b' : 'w'));
        setStatus('Rematch started!');
      } else if (msg.type === 'error') {
        setStatus(msg.message);
      }
    },
    [myColor, playerName, recordOnlineGame, soundEnabled],
  );

  const connectRoom = async (mode: 'local-tab' | 'websocket', asColor: Side) => {
    transportRef.current?.close();
    setStatus('Connecting...');
    setTransportKind(mode);
    setMyColor(asColor);
    chessRef.current = new Chess();
    setFen(chessRef.current.fen());
    setLastMove(null);
    setGameOver(false);

    try {
      const transport: OnlineTransport =
        mode === 'websocket' && wsUrl.trim()
          ? new WebSocketTransport(wsUrl.trim())
          : new BroadcastChannelTransport(roomId);
      await transport.connect();
      transportRef.current = transport;
      transport.onMessage(handleIncoming);
      transport.send({ type: 'join', roomId, playerName, preferredColor: asColor });
      setConnected(true);
      setStatus(
        mode === 'websocket'
          ? `Joined room ${roomId} via WebSocket relay`
          : `Room ${roomId} ready (open this invite link in a 2nd tab to play offline!)`,
      );
    } catch (err) {
      setConnected(false);
      setStatus(err instanceof Error ? err.message : 'Connection failed.');
    }
  };

  const handleMove = (from: string, to: string, promotion?: string): boolean => {
    if (!connected || gameOver) return false;
    const board = chessRef.current;
    if (board.turn() !== myColor) return false;
    try {
      const mv = board.move({ from, to, promotion });
      if (!mv) return false;
      playChessSound(soundForSan(mv.san, mv.captured), soundEnabled);
      const uci = `${mv.from}${mv.to}${mv.promotion ?? ''}`;
      setFen(board.fen());
      setLastMove({ from: mv.from, to: mv.to });
      transportRef.current?.send({
        type: 'move',
        roomId,
        uci,
        san: mv.san,
        fen: board.fen(),
        by: myColor,
        ts: Date.now(),
      });
      if (board.isGameOver()) {
        setGameOver(true);
        const res = board.isCheckmate() ? (board.turn() === 'w' ? '0-1' : '1-0') : '1/2-1/2';
        setStatus(`Game Over (${res})`);
        void recordOnlineGame(res);
      }
      return true;
    } catch {
      return false;
    }
  };

  return (
    <main className="mx-auto grid w-full max-w-[1360px] flex-1 grid-cols-1 gap-5 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_420px]">
      <section className="flex flex-col items-center gap-2.5">
        <div className="flex w-full max-w-[600px] items-center justify-between px-1 text-xs">
          <span className="flex items-center gap-1.5 font-semibold text-slate-200">
            {connected ? (
              <Wifi className="h-4 w-4 text-emerald-400" />
            ) : (
              <WifiOff className="h-4 w-4 text-slate-500" />
            )}
            {opponentName}
          </span>
          <span className="font-mono text-[11px] text-slate-400">
            Room: {roomId} • {transportKind}
          </span>
        </div>

        <ChessBoardPane
          fen={fen}
          flipped={myColor === 'b'}
          lastMove={lastMove}
          interactive={connected && !gameOver && chessRef.current.turn() === myColor}
          onMoveAttempt={handleMove}
        />

        <div className="flex w-full max-w-[600px] flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#12161f] px-3 py-2 text-xs">
          <span className="text-slate-300">{status}</span>
          {connected && !gameOver && (
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => transportRef.current?.send({ type: 'offer_draw', roomId, by: myColor })}
                className="flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
              >
                <Handshake className="h-3.5 w-3.5" />
                Draw
              </button>
              <button
                type="button"
                onClick={() => {
                  const res = myColor === 'w' ? '0-1' : '1-0';
                  transportRef.current?.send({ type: 'resign', roomId, by: myColor });
                  setGameOver(true);
                  setStatus(`You resigned (${res}).`);
                  void recordOnlineGame(res);
                }}
                className="flex items-center gap-1 rounded bg-rose-500/20 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/30"
              >
                <Flag className="h-3.5 w-3.5" />
                Resign
              </button>
            </div>
          )}
        </div>
      </section>

      <aside className="space-y-3">
        <div className="rounded-xl border border-slate-800 bg-[#12161f] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-bold text-slate-100">Private Rooms</h3>
          </div>

          <input
            type="text"
            value={playerName}
            onChange={(e) => setPlayerName(e.target.value)}
            placeholder="Your display name"
            className="w-full rounded-lg border border-slate-700 bg-[#0c0f15] px-2.5 py-1.5 text-xs text-slate-100"
          />

          <div className="flex gap-2">
            <input
              type="text"
              value={roomId}
              onChange={(e) => setRoomId(e.target.value.toUpperCase())}
              className="flex-1 rounded-lg border border-slate-700 bg-[#0c0f15] px-2.5 py-1.5 font-mono text-xs text-slate-100"
            />
            <button
              type="button"
              onClick={() => void navigator.clipboard?.writeText(buildInviteUrl(roomId))}
              className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              title="Copy invite link"
            >
              <Copy className="h-3.5 w-3.5" />
              Invite
            </button>
          </div>

          <input
            type="text"
            value={wsUrl}
            onChange={(e) => setWsUrl(e.target.value)}
            placeholder="Optional WebSocket relay URL (ws://localhost:8080)"
            className="w-full rounded-lg border border-slate-700 bg-[#0c0f15] px-2.5 py-1.5 font-mono text-[11px] text-slate-100"
          />

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void connectRoom(wsUrl.trim() ? 'websocket' : 'local-tab', 'w')}
              className="rounded-lg bg-emerald-600 py-2 text-xs font-bold text-white hover:bg-emerald-500"
            >
              Host as White
            </button>
            <button
              type="button"
              onClick={() => void connectRoom(wsUrl.trim() ? 'websocket' : 'local-tab', 'b')}
              className="rounded-lg bg-sky-600 py-2 text-xs font-bold text-white hover:bg-sky-500"
            >
              Join as Black
            </button>
          </div>

          {drawOfferedByOpp && (
            <button
              type="button"
              onClick={() => {
                transportRef.current?.send({ type: 'accept_draw', roomId, by: myColor });
                setGameOver(true);
                setDrawOfferedByOpp(false);
                setStatus('Game drawn by agreement (1/2-1/2).');
                void recordOnlineGame('1/2-1/2');
              }}
              className="w-full rounded-lg bg-amber-600 py-1.5 text-xs font-bold text-white"
            >
              Accept Draw Offer
            </button>
          )}

          {gameOver && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  if (rematchRequested) {
                    transportRef.current?.send({ type: 'rematch_accept', roomId, by: myColor });
                    handleIncoming({ type: 'rematch_accept', roomId, by: myColor });
                  } else {
                    transportRef.current?.send({ type: 'rematch_request', roomId, by: myColor });
                    setStatus('Rematch requested...');
                  }
                }}
                className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-sky-600 py-1.5 text-xs font-bold text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {rematchRequested ? 'Accept Rematch' : 'Rematch'}
              </button>
              <button
                type="button"
                onClick={() => onAnalyzeFinishedGame(chessRef.current.pgn(), myColor)}
                className="flex-1 rounded-lg bg-emerald-600 py-1.5 text-xs font-bold text-white"
              >
                Analyze
              </button>
            </div>
          )}
        </div>

        {/* Persistent Online Game History */}
        <div className="rounded-xl border border-slate-800 bg-[#12161f] p-3">
          <div className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
            Online Game History ({history.length})
          </div>
          {history.length === 0 ? (
            <p className="text-xs text-slate-500">Completed room games appear here automatically.</p>
          ) : (
            <div className="max-h-48 space-y-1.5 overflow-y-auto">
              {history.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => onAnalyzeFinishedGame(h.pgn, h.myColor)}
                  className="flex w-full items-center justify-between rounded-lg bg-[#0c0f15] px-2.5 py-2 text-left text-xs hover:bg-slate-800"
                >
                  <div>
                    <div className="font-semibold text-slate-200">
                      vs {h.opponent} ({h.roomId})
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">
                      {new Date(h.endedAt).toLocaleString()}
                    </div>
                  </div>
                  <span className="font-mono font-bold text-emerald-300">{h.result}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>
    </main>
  );
}
