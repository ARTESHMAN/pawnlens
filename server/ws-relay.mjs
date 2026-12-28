/**
 * Optional zero-dependency WebSocket room relay for PawnLens Online Multiplayer.
 * Run with: `node server/ws-relay.mjs` (default port 8080, override with PORT env var).
 * No database or external npm packages required — relays JSON room messages in memory.
 */
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.PORT || 8080);
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/** @type {Map<string, Set<{ socket: import('node:net').Socket; color?: string; name?: string }>>} */
const rooms = new Map();

function encodeWsText(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  header[0] = 0x81; // FIN + text frame
  return Buffer.concat([header, payload]);
}

function decodeWsFrames(buffer) {
  const messages = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const b0 = buffer[offset];
    const b1 = buffer[offset + 1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let payloadLen = b1 & 0x7f;
    let headerLen = 2;

    if (payloadLen === 126) {
      if (offset + 4 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (payloadLen === 127) {
      if (offset + 10 > buffer.length) break;
      payloadLen = Number(buffer.readBigUInt64BE(offset + 2));
      headerLen = 10;
    }

    const maskOffset = offset + headerLen;
    const dataOffset = maskOffset + (masked ? 4 : 0);
    if (dataOffset + payloadLen > buffer.length) break;

    if (opcode === 0x8) {
      messages.push({ close: true });
      offset = dataOffset + payloadLen;
      continue;
    }

    const data = Buffer.alloc(payloadLen);
    for (let i = 0; i < payloadLen; i++) {
      data[i] = masked
        ? buffer[dataOffset + i] ^ buffer[maskOffset + (i % 4)]
        : buffer[dataOffset + i];
    }
    if (opcode === 0x1) {
      messages.push({ text: data.toString('utf8') });
    }
    offset = dataOffset + payloadLen;
  }
  return { messages, remaining: buffer.subarray(offset) };
}

function broadcast(roomId, payload, exceptSocket = null) {
  const members = rooms.get(roomId);
  if (!members) return;
  const frame = encodeWsText(JSON.stringify(payload));
  for (const m of members) {
    if (m.socket !== exceptSocket && !m.socket.destroyed) {
      m.socket.write(frame);
    }
  }
}

const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('PawnLens WebSocket relay running.\n');
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '\r\n',
    ].join('\r\n'),
  );

  /** @type {{ socket: import('node:net').Socket; color?: string; name?: string }} */
  const client = { socket };
  let joinedRoom = null;
  let buffer = Buffer.alloc(0);

  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    const { messages, remaining } = decodeWsFrames(buffer);
    buffer = remaining;

    for (const msg of messages) {
      if (msg.close) {
        socket.end();
        return;
      }
      if (!msg.text) continue;
      try {
        const data = JSON.parse(msg.text);
        if (data.type === 'join' && data.roomId) {
          const roomId = String(data.roomId).toUpperCase().slice(0, 16);
          if (!rooms.has(roomId)) rooms.set(roomId, new Set());
          const set = rooms.get(roomId);
          if (set.size >= 2) {
            socket.write(encodeWsText(JSON.stringify({ type: 'error', message: 'Room is full.' })));
            continue;
          }
          const existing = Array.from(set)[0];
          const assignedColor = existing ? (existing.color === 'w' ? 'b' : 'w') : data.preferredColor || 'w';
          client.color = assignedColor;
          client.name = String(data.playerName || 'Player').slice(0, 32);
          set.add(client);
          joinedRoom = roomId;

          socket.write(
            encodeWsText(
              JSON.stringify({
                type: 'joined',
                roomId,
                assignedColor,
                opponentName: existing?.name,
              }),
            ),
          );
          broadcast(roomId, { ...data, roomId }, socket);
        } else if (joinedRoom) {
          broadcast(joinedRoom, data, socket);
        }
      } catch {
        // ignore invalid JSON frames
      }
    }
  });

  const cleanup = () => {
    if (joinedRoom && rooms.has(joinedRoom)) {
      const set = rooms.get(joinedRoom);
      set.delete(client);
      if (set.size === 0) rooms.delete(joinedRoom);
    }
  };
  socket.on('close', cleanup);
  socket.on('error', cleanup);
});

server.listen(PORT, () => {
  console.log(`PawnLens WebSocket relay listening on ws://localhost:${PORT}`);
});
