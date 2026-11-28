'use strict';
/* Samdo menu server: static site + JSON API backed by PostgreSQL.
   Runs behind nginx on 127.0.0.1:PORT (default 3006). */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require('pg');

const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

const PORT = parseInt(process.env.PORT || '3006', 10);
const HOST = '127.0.0.1';
const ROOT = __dirname;
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
if (!ADMIN_PASSWORD) { console.error('ADMIN_PASSWORD missing in .env'); process.exit(1); }

const pool = new Pool({
  host: process.env.PGHOST || '127.0.0.1',
  port: parseInt(process.env.PGPORT || '5432', 10),
  user: process.env.PGUSER || 'samdo_app',
  password: process.env.PGPASSWORD || '',
  database: process.env.PGDATABASE || 'samdo_db',
  max: 5,
});

const sessions = new Map();
const SESSION_TTL = 12 * 60 * 60 * 1000;
function newSession() {
  const t = crypto.randomBytes(24).toString('hex');
  sessions.set(t, Date.now() + SESSION_TTL);
  return t;
}
function validSession(t) {
  if (!t || !sessions.has(t)) return false;
  if (sessions.get(t) < Date.now()) { sessions.delete(t); return false; }
  sessions.set(t, Date.now() + SESSION_TTL);
  return true;
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

function sendJson(res, code, obj, headers) {
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers || {}));
  res.end(JSON.stringify(obj));
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
function bearer(req) {
  const m = (req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : '';
}
function samePwd(a, b) {
  const ba = Buffer.from(String(a)), bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}
async function getMenu() {
  const r = await pool.query('SELECT data FROM menu_data WHERE id = 1');
  return r.rows.length ? r.rows[0].data : null;
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost');
    const p = u.pathname;

    if (p === '/api/menu' && req.method === 'GET') {
      const data = await getMenu();
      if (!data) return sendJson(res, 404, { message: 'no data' });
      return sendJson(res, 200, data, { 'Cache-Control': 'no-store' });
    }

    if (p === '/api/admin/login' && req.method === 'POST') {
      let body = {};
      try { body = JSON.parse((await readBody(req, 64 * 1024)).toString('utf8') || '{}'); } catch (e) {}
      if (samePwd(body.user || '', ADMIN_USER) && samePwd(body.password || '', ADMIN_PASSWORD)) {
        return sendJson(res, 200, { token: newSession() });
      }
      return sendJson(res, 401, { message: 'invalid credentials' });
    }

    if (p.startsWith('/api/admin/')) {
      if (!validSession(bearer(req))) return sendJson(res, 401, { message: 'unauthorized' });

      if (p === '/api/admin/menu' && req.method === 'GET') {
        return sendJson(res, 200, { data: await getMenu() });
      }
      if (p === '/api/admin/menu' && req.method === 'PUT') {
        const raw = await readBody(req, 4 * 1024 * 1024);
        let data;
        try { data = JSON.parse(raw.toString('utf8')); } catch (e) { return sendJson(res, 400, { message: 'invalid json' }); }
        if (!data || !Array.isArray(data.cats) || !Array.isArray(data.items) || typeof data.settings !== 'object') {
          return sendJson(res, 400, { message: 'bad shape' });
        }
        await pool.query(
          'INSERT INTO menu_data (id, data, updated_at) VALUES (1, $1, now()) ON CONFLICT (id) DO UPDATE SET data = $1, updated_at = now()',
          [JSON.stringify(data)]);
        return sendJson(res, 200, { ok: true });
      }
      if (p === '/api/admin/upload' && req.method === 'POST') {
        const raw = await readBody(req, 8 * 1024 * 1024);
        let body;
        try { body = JSON.parse(raw.toString('utf8')); } catch (e) { return sendJson(res, 400, { message: 'invalid json' }); }
        const m = String(body.dataUrl || '').match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
        if (!m) return sendJson(res, 400, { message: 'bad image' });
        const buf = Buffer.from(m[2], 'base64');
        if (!buf.length || buf.length > 3 * 1024 * 1024) return sendJson(res, 400, { message: 'too large' });
        const ext = m[1] === 'jpeg' ? '.jpg' : '.' + m[1];
        let name = path.basename(String(body.path || '')).replace(/[^A-Za-z0-9._-]/g, '');
        if (!/^[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$/i.test(name)) {
          name = 'u' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex') + ext;
        }
        const dir = path.join(ROOT, 'img', 'u');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, name), buf);
        return sendJson(res, 200, { path: 'img/u/' + name });
      }
      return sendJson(res, 404, { message: 'not found' });
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { message: 'method not allowed' });
    let rel = decodeURIComponent(p);
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(ROOT, rel));
    if (file.indexOf(ROOT + path.sep) !== 0) return sendJson(res, 403, { message: 'forbidden' });
    const base = path.basename(file);
    if (base === '.env' || base === 'server.js' || base === 'schema.sql' || base === 'package.json' || base === 'package-lock.json'
        || file.indexOf(path.join(ROOT, '.git') + path.sep) === 0
        || file.indexOf(path.join(ROOT, 'scripts') + path.sep) === 0
        || file.indexOf(path.join(ROOT, 'node_modules') + path.sep) === 0
        || file.indexOf(path.join(ROOT, 'nginx') + path.sep) === 0) {
      return sendJson(res, 404, { message: 'not found' });
    }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) return sendJson(res, 404, { message: 'not found' });
      const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
      const cache = /^\/(img|logo|favicon)/.test(rel) ? 'public, max-age=3600' : 'no-cache';
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': cache });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    });
  } catch (e) {
    console.error(e);
    try { sendJson(res, 500, { message: 'server error' }); } catch (_) {}
  }
});

server.listen(PORT, HOST, () => console.log('samdo-menu listening on http://' + HOST + ':' + PORT));
