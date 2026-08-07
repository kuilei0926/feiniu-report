// Local static server for the feiniu-report deploy repo.
//
// This is a copy of the mirror's scripts/serve.mjs (Desktop\music) but pointed
// at this deploy repo's root, so you can preview exactly what Cloudflare Pages
// serves, with the report data injected via the #report-payload hash.
//
// Because this repo has no scripts/certs, the HTTPS self-signed certs are loaded
// from the mirror project (Desktop\music\scripts\certs). If that folder is
// missing, it falls back to a self-signed cert generated at first run.
//
// Usage:
//   node scripts/serve.mjs                  # serve this repo (auto-open browser)
//   node scripts/serve.mjs --no-open        # don't auto-open a browser
//   PORT=9090 node scripts/serve.mjs        # override port (default 8786)
//   node scripts/serve.mjs demo_payload.json  # serve + inject a mock data file
//
// Preview URL: https://localhost:8786/?dev=1&animate=1#report-payload=...
import http from 'http';
import https from 'https';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const MIRROR = ROOT; // this repo root IS the site root
const DATA_FILE = process.argv.find(a => a.endsWith('.json')) || null;
const NO_OPEN = process.argv.includes('--no-open');
const PORT = Number(process.env.PORT || 8786);

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
};

let dataCache = null;
if (DATA_FILE) {
  try { dataCache = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); console.log(`[mock] loaded ${DATA_FILE}`); }
  catch (e) { console.warn(`[mock] could not load ${DATA_FILE}: ${e.message}`); }
}

// /y.gtimg.cn/<p>  /dldir1.qq.com/<p>  /y.qq.com/<p>  →  <root>/assets/<p>
const LEGACY_DOMAIN = /^\/(?:y\.gtimg\.cn|dldir1\.qq\.com|y\.qq\.com)\/(.+)$/;

function sendFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=3600' });
  fs.createReadStream(filePath).pipe(res);
}

const handler = (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = decodeURIComponent(url.pathname);

  // --- API mock: any musics.fcg call returns the mock data (if provided) ---
  if (pathname.includes('musics.fcg')) {
    if (dataCache) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify(dataCache));
      console.log(`[mock] musics.fcg -> ${DATA_FILE}`);
    } else {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end('{"code":500001,"msg":"no mock data (pass a .json file to serve.mjs)"}');
    }
    return;
  }

  // --- avatar: /avatar/xxx.jpg serves local file from <root>/avatar/ ---
  if (pathname.startsWith('/avatar/')) {
    const fname = pathname.slice('/avatar/'.length);
    const filePath = path.join(MIRROR, 'avatar', fname);
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': mime[ext] || 'image/jpeg', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=86400' });
      fs.createReadStream(filePath).pipe(res);
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('404 not found: ' + fname);
    }
    return;
  }

  // --- URL rewrite: legacy domain-prefixed assets → <root>/assets/ ---
  const legacy = LEGACY_DOMAIN.exec(pathname);
  if (legacy) {
    let filePath = path.join(MIRROR, 'assets', legacy[1]);
    if (!(fs.existsSync(filePath) && fs.statSync(filePath).isFile())) {
      const alt = filePath.replace(/_out\.png$/, '_loop.png');
      if (alt !== filePath && fs.existsSync(alt) && fs.statSync(alt).isFile()) {
        console.log(`[fallback] ${legacy[1]} -> ${path.basename(alt)}`);
        filePath = alt;
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('404 not found: ' + pathname);
        return;
      }
    }
    sendFile(res, filePath);
    return;
  }

  // --- static files ---
  let filePath = path.join(MIRROR, pathname);
  if (pathname === '/') filePath = path.join(MIRROR, 'index.html');
  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('404 Not Found: ' + pathname);
    console.log(`[404] ${pathname}`);
    return;
  }
  sendFile(res, filePath);
};

// HTTPS server (Chromium upgrades localhost to HTTPS; self-signed cert + ignoreHTTPSErrors)
// Cert is loaded from the mirror project; fall back to an in-repo cert if present.
function boot() {
  const MIRROR_CERT = path.join(__dirname, '..', '..', 'music', 'scripts', 'certs');
  const LOCAL_CERT = path.join(__dirname, 'certs');
  let KEY, CERT;
  if (fs.existsSync(path.join(MIRROR_CERT, 'key2.pem'))) {
    KEY = path.join(MIRROR_CERT, 'key2.pem');
    CERT = path.join(MIRROR_CERT, 'cert2.pem');
    console.log('[cert] using mirror certs (Desktop\\music\\scripts\\certs)');
  } else if (fs.existsSync(path.join(LOCAL_CERT, 'key2.pem'))) {
    KEY = path.join(LOCAL_CERT, 'key2.pem');
    CERT = path.join(LOCAL_CERT, 'cert2.pem');
    console.log('[cert] using repo-local certs (scripts\\certs)');
  } else {
    // Last resort: no certs anywhere. HTTPS needs scripts/certs/key2.pem + cert2.pem.
    console.warn('[cert] no cert found — HTTPS requires scripts/certs/key2.pem + cert2.pem');
    console.warn('[cert] copy them from Desktop\\music\\scripts\\certs or regenerate.');
    console.warn('[cert] falling back to plain HTTP (Chromium may block some features).');
    // Plain HTTP only
    http.createServer(handler).listen(PORT, '127.0.0.1', () => {
      const url = `http://localhost:${PORT}/?dev=1&animate=1`;
      console.log('==============================================');
      console.log('  feiniu-report 本地预览已就绪 (HTTP)');
      console.log('  预览地址: ' + url);
      console.log('==============================================');
      if (!NO_OPEN) {
        const opened = spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' });
        opened.unref();
      }
    });
    return;
  }

  const server = https.createServer({ key: fs.readFileSync(KEY), cert: fs.readFileSync(CERT) }, handler);
  // also plain HTTP on 127.0.0.1:PORT+1 for curl / plain browsers
  http.createServer(handler).listen(PORT + 1, '127.0.0.1');

  server.listen(PORT, () => {
    const url = `https://localhost:${PORT}/?dev=1&animate=1`;
    console.log('==============================================');
    console.log('  feiniu-report 本地预览已就绪');
    console.log('  预览地址: ' + url);
    console.log('==============================================');
    if (!NO_OPEN) {
      const opened = spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' });
      opened.unref();
    }
  });
}

boot();
