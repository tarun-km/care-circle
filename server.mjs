// Serves the app and a tiny relay for encrypted data. No dependencies. Node 20+.
// The relay cannot read anything it stores: phones encrypt first and the key never reaches this server.
import { createServer } from 'node:http';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
};
const STATIC = /^\/(index\.html|styles\.css|sw\.js|icon\.svg|manifest\.webmanifest|src\/[a-z]+\.js)$/;
const API = /^\/api\/c\/([0-9a-f]{32})(?:\/m\/(m-[0-9a-f]{8,64}))?$/;
const MAX_BODY = 2 * 1024 * 1024;
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-cache',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
};

async function readBody(req) {
  const parts = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) return null;
    parts.push(chunk);
  }
  return Buffer.concat(parts).toString('utf8');
}
const readOrNull = (file) => readFile(file, 'utf8').catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
const countIn = (dir) => readdir(dir).then((f) => f.length, () => 0);
const tag = (body) => `"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"`;

export function createApp({ dataDir = path.join(ROOT, 'data'), maxCircles = 200, maxMedia = 100 } = {}) {
  const queues = new Map(); // one write at a time per circle, so the version check and the write cannot interleave
  const inTurn = (room, work) => {
    const next = (queues.get(room) || Promise.resolve()).then(work, work);
    queues.set(room, next);
    const done = () => { if (queues.get(room) === next) queues.delete(room); };
    next.then(done, done);
    return next;
  };

  async function api(req, room, mediaId) {
    const dir = path.join(dataDir, room);
    const file = path.join(dir, mediaId || 'state');
    if (req.method === 'GET') {
      const body = await readOrNull(file);
      if (body === null) return [404, '', {}];
      const etag = tag(body);
      return req.headers['if-none-match'] === etag ? [304, '', { ETag: etag }] : [200, body, { ETag: etag }];
    }
    if (req.method !== 'PUT') return [405, '', {}];
    const body = await readBody(req);
    if (body === null) return [413, '', { Connection: 'close' }];
    if (!/^[\w-]+\.[\w-]+$/.test(body)) return [400, '', {}];
    return inTurn(room, async () => {
      const current = await readOrNull(file);
      const wanted = req.headers['if-match'];
      if (!mediaId && (current === null ? !!wanted : wanted !== tag(current))) return [409, '', {}];
      if (current === null) {
        if (mediaId ? (await countIn(dir)) > maxMedia : (await countIn(dataDir)) >= maxCircles) return [507, '', {}];
        if (mediaId && (await readOrNull(path.join(dir, 'state'))) === null) return [404, '', {}];
      }
      await mkdir(dir, { recursive: true });
      const temp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
      await writeFile(temp, body);
      await rename(temp, file); // a crash half-way never leaves a broken file
      return [204, '', { ETag: tag(body) }];
    });
  }

  return createServer(async (req, res) => {
    let status = 500;
    let body = '';
    let extra = {};
    try {
      const { pathname } = new URL(req.url, 'http://local');
      const match = API.exec(pathname);
      if (match) [status, body, extra] = await api(req, match[1], match[2]);
      else {
        const name = pathname === '/' ? '/index.html' : pathname;
        if (STATIC.test(name) && ['GET', 'HEAD'].includes(req.method)) {
          body = await readFile(path.join(ROOT, name));
          status = 200;
          extra = { 'Content-Type': TYPES[path.extname(name)] };
        } else status = 404;
      }
    } catch (e) {
      if (e.code === 'ENOENT') status = 404;
      else console.error(e.message);
    }
    res.writeHead(status, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8', ...extra });
    res.end(req.method === 'HEAD' || status === 304 ? undefined : body);
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const port = Number(process.env.PORT) || 8080;
  const host = process.env.HOST || '127.0.0.1';
  createApp({ dataDir: process.env.DATA_DIR || undefined }).listen(port, host, () => {
    console.log(`Care Circle: http://${host === '127.0.0.1' ? 'localhost' : host}:${port}`);
  });
}
