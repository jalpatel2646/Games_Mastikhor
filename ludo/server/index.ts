import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { ClientToServerMessage, ServerToClientMessage } from './protocol.ts';
import { LudoRoomManager, type SocketHandle } from './roomManager.ts';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const ALLOWED_ORIGINS_RAW = (process.env.ALLOWED_ORIGINS || '*').trim();
const ALLOWED_ORIGINS =
  ALLOWED_ORIGINS_RAW === '*'
    ? null
    : new Set(
        ALLOWED_ORIGINS_RAW.split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      );

const startedAt = Date.now();
const manager = new LudoRoomManager();

function isOriginAllowed(origin: string | undefined): boolean {
  if (!ALLOWED_ORIGINS || !origin) return true;
  return ALLOWED_ORIGINS.has(origin);
}

const server = http.createServer((req, res) => {
  const origin = req.headers.origin;
  if (isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        service: 'mastikhor-ludo-ws',
        rooms: manager.getRoomCount(),
        connections: manager.getActiveConnectionCount(),
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      }),
    );
    return;
  }

  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      service: 'MastiKhor Royal Ludo Multiplayer Server',
      health: '/health',
      wsPath: '/ws',
    }),
  );
});

const wss = new WebSocketServer({
  server,
  maxPayload: 16 * 1024, // 16 KB cap against abusive payloads
  verifyClient: ({ origin }, cb) => {
    if (!isOriginAllowed(origin)) {
      cb(false, 403, 'Origin not allowed');
      return;
    }
    cb(true);
  },
});

interface AliveSocket extends WebSocket {
  isAlive?: boolean;
}

wss.on('connection', (rawWs: AliveSocket) => {
  const socketId = randomUUID();
  rawWs.isAlive = true;

  // Lightweight sliding-window rate limiter (35 msgs / 2s per socket)
  let msgCount = 0;
  let windowStart = Date.now();

  const handle: SocketHandle = {
    id: socketId,
    isOpen: () => rawWs.readyState === WebSocket.OPEN,
    send: (msg: ServerToClientMessage) => {
      if (rawWs.readyState === WebSocket.OPEN) {
        rawWs.send(JSON.stringify(msg));
      }
    },
  };

  rawWs.on('pong', () => {
    rawWs.isAlive = true;
  });

  rawWs.on('message', (data) => {
    const now = Date.now();
    if (now - windowStart > 2000) {
      windowStart = now;
      msgCount = 0;
    }
    msgCount += 1;
    if (msgCount > 35) {
      handle.send({
        type: 'ERROR',
        code: 'RATE_LIMITED',
        message: 'Too many requests — slow down.',
        serverTimestamp: now,
      });
      return;
    }

    try {
      const parsed = JSON.parse(String(data)) as ClientToServerMessage;
      if (!parsed || typeof parsed.type !== 'string') return;
      manager.handleMessage(handle, parsed);
    } catch {
      handle.send({
        type: 'ERROR',
        code: 'BAD_JSON',
        message: 'Invalid message format.',
        serverTimestamp: Date.now(),
      });
    }
  });

  rawWs.on('close', () => {
    manager.handleDisconnect(socketId);
  });

  rawWs.on('error', () => {
    manager.handleDisconnect(socketId);
  });
});

// Keep-alive heartbeat to detect silently dropped mobile/Wi-Fi sockets
const heartbeat = setInterval(() => {
  for (const client of wss.clients) {
    const ws = client as AliveSocket;
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 25_000);

heartbeat.unref?.();

function shutdown(): void {
  clearInterval(heartbeat);
  manager.dispose();
  wss.close();
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  console.log(`[ludo-ws] Listening on http://${HOST}:${PORT} (health: /health)`);
});
