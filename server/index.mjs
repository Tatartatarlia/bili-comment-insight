import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleLlmHttp } from './llm.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, '..', 'dist');
const port = Number(process.env.PORT || 4173);

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

function json(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

async function proxyBili(req, res, url) {
  const target =
    'https://api.bilibili.com' +
    url.pathname.replace(/^\/bili/, '') +
    url.search;

  const headers = {
    'User-Agent': UA,
    Referer: 'https://www.bilibili.com/',
    Origin: 'https://www.bilibili.com',
    Accept: 'application/json, text/plain, */*',
  };
  if (req.headers.cookie) headers.Cookie = req.headers.cookie;

  try {
    const upstream = await fetch(target, {
      headers,
      signal: AbortSignal.timeout(20000),
    });
    res.statusCode = upstream.status;
    res.setHeader(
      'Content-Type',
      upstream.headers.get('content-type') || 'application/json; charset=utf-8',
    );
    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.end(buffer);
  } catch {
    json(res, 502, { code: -502, message: '连接 B 站接口失败' });
  }
}

async function resolveShort(req, res, url) {
  const target = url.searchParams.get('url') || '';
  try {
    const parsed = new URL(target);
    if (!/(^|\.)b23\.tv$/.test(parsed.hostname)) {
      json(res, 400, { error: '只支持 b23.tv 短链' });
      return;
    }
    const response = await fetch(parsed.toString(), {
      redirect: 'follow',
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(15000),
    });
    const html = await response.text();
    const match =
      html.match(/BV([0-9A-Za-z]{10})/) ||
      response.url.match(/BV([0-9A-Za-z]{10})/);
    if (!match) {
      json(res, 404, { error: '没有解析出 BV 号' });
      return;
    }
    json(res, 200, { bvid: `BV${match[1]}` });
  } catch {
    json(res, 500, { error: '短链解析失败' });
  }
}

async function serveStatic(res, pathname) {
  let filePath = path.join(
    dist,
    pathname === '/' ? 'index.html' : decodeURIComponent(pathname),
  );
  const relative = path.relative(dist, filePath);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fs.stat(filePath);
    if (stat.isDirectory()) filePath = path.join(filePath, 'index.html');
  } catch {
    filePath = path.join(dist, 'index.html');
  }

  try {
    const content = await fs.readFile(filePath);
    res.statusCode = 200;
    res.setHeader(
      'Content-Type',
      MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
    );
    res.setHeader(
      'Cache-Control',
      filePath.endsWith('index.html')
        ? 'no-cache'
        : 'public, max-age=31536000, immutable',
    );
    res.end(content);
  } catch {
    res.statusCode = 404;
    res.end('Not found');
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${port}`);

  if (url.pathname.startsWith('/bili/')) {
    await proxyBili(req, res, url);
    return;
  }
  if (url.pathname === '/api/resolve') {
    await resolveShort(req, res, url);
    return;
  }
  if (url.pathname === '/api/llm' || url.pathname === '/api/llm/profiles') {
    await handleLlmHttp(req, res);
    return;
  }
  if (url.pathname === '/api/health') {
    json(res, 200, { ok: true });
    return;
  }
  await serveStatic(res, url.pathname);
});

server.listen(port, () => {
  console.log(`Bili comment insight running at http://localhost:${port}`);
});
