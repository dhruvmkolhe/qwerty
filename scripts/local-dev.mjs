// Local exploration server: serves the built frontend (dist/) and the
// Vercel-style api/*.js handlers on one origin (default port 3001), so the
// MySQL-mode app runs end-to-end without `vercel dev`.
// Usage: npm run build && node scripts/local-dev.mjs   (env from .env.local)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Load .env.local before importing any api handler (db-client reads env at import).
try {
  for (const line of fs.readFileSync(path.join(root, '.env.local'), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch { /* env defaults in db-client apply */ }

const PORT = Number(process.env.LOCAL_PORT || 3001);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

function wrapRes(res) {
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (o) => { if (!res.headersSent) res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); return res; };
  res.send = (b) => { res.end(b); return res; };
  return res;
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size > 64 * 1024 * 1024) req.destroy(); else chunks.push(c); });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString();
      if (!raw) return resolve(undefined);
      try { resolve(JSON.parse(raw)); } catch { resolve(raw); }
    });
    req.on('error', () => resolve(undefined));
  });
}

function serveStatic(req, res, pathname) {
  const candidates = [
    path.join(root, 'public', pathname), // /uploads/*, /seed/* written at runtime
    path.join(root, 'dist', pathname),
  ];
  for (const file of candidates) {
    const resolved = path.resolve(file);
    if (!resolved.startsWith(root)) continue;
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      res.setHeader('Content-Type', MIME[path.extname(resolved)] || 'application/octet-stream');
      fs.createReadStream(resolved).pipe(res);
      return true;
    }
  }
  return false;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) {
      const name = url.pathname.slice(5);
      if (!/^[a-z-]+$/.test(name)) { res.statusCode = 404; return res.end('Not found'); }
      req.query = Object.fromEntries(url.searchParams);
      req.body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBody(req);
      const mod = await import(pathToFileURL(path.join(root, 'api', `${name}.js`)).href);
      return mod.default(wrapRes(req), wrapRes(res));
    }
    if (req.method === 'GET' && serveStatic(req, res, url.pathname)) return;
    // SPA fallback
    res.setHeader('Content-Type', 'text/html');
    fs.createReadStream(path.join(root, 'dist', 'index.html')).pipe(res);
  } catch (e) {
    console.error('local-dev error', e);
    if (!res.headersSent) { res.statusCode = 500; res.setHeader('Content-Type', 'application/json'); }
    res.end(JSON.stringify({ error: e.message }));
  }
});

server.listen(PORT, '127.0.0.1', () => console.log(`FieldProof local (MySQL mode) at http://localhost:${PORT}`));
