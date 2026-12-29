'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { app, BrowserWindow, shell, Menu } = require('electron');

const DIST_DIR = path.join(__dirname, '..', 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function proxyChessCom(reqUrl, res, redirectsLeft = 4) {
  const apiPath = reqUrl.replace(/^\/api\/chesscom/, '') || '/';
  const targetUrl = /^https?:\/\//i.test(reqUrl) ? reqUrl : `https://api.chess.com${apiPath}`;
  const proxyReq = https.get(
    targetUrl,
    {
      headers: {
        'User-Agent': 'PawnLens-Desktop/1.2 (local post-game chess review app)',
        Accept: 'application/json, text/plain',
      },
      timeout: 12000,
    },
    (proxyRes) => {
      const code = proxyRes.statusCode || 502;
      if (
        [301, 302, 303, 307, 308].includes(code) &&
        proxyRes.headers.location &&
        redirectsLeft > 0
      ) {
        proxyRes.resume();
        const nextUrl = new URL(proxyRes.headers.location, targetUrl).toString();
        if (nextUrl.startsWith('https://api.chess.com/')) {
          proxyChessCom(nextUrl, res, redirectsLeft - 1);
          return;
        }
      }
      res.writeHead(code, {
        'Content-Type': proxyRes.headers['content-type'] || 'application/json',
        'Access-Control-Allow-Origin': '*',
      });
      proxyRes.pipe(res);
    },
  );
  proxyReq.on('timeout', () => {
    proxyReq.destroy(new Error('Upstream request timed out'));
  });
  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: `Chess.com proxy failed: ${err.message}` }));
    }
  });
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = req.url || '/';
      if (reqUrl.startsWith('/api/chesscom')) {
        proxyChessCom(reqUrl, res);
        return;
      }

      let pathname = decodeURIComponent(reqUrl.split('?')[0]);
      if (pathname === '/') pathname = '/index.html';

      // Prevent directory traversal outside dist/
      const resolved = path.normalize(path.join(DIST_DIR, pathname));
      if (!resolved.startsWith(DIST_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      let filePath = resolved;
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        // SPA fallback only for non-asset routes
        if (!path.extname(pathname)) {
          filePath = path.join(DIST_DIR, 'index.html');
        } else {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
      }

      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000',
      });
      fs.createReadStream(filePath).pipe(res);
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

let mainWindow = null;
let localServer = null;

async function createWindow() {
  const { server, url } = await startStaticServer();
  localServer = server;

  Menu.setApplicationMenu(null);

  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 960,
    minHeight: 640,
    title: 'PawnLens — Chess Analysis & Training',
    backgroundColor: '#0e1116',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (targetUrl.startsWith('http://') || targetUrl.startsWith('https://')) {
      void shell.openExternal(targetUrl);
    }
    return { action: 'deny' };
  });

  await mainWindow.loadURL(url);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    void createWindow();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('before-quit', () => {
    if (localServer) {
      try {
        localServer.close();
      } catch {
        // ignore close error
      }
      localServer = null;
    }
  });
}
