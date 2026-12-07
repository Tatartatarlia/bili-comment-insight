import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { handleLlmHttp } from './server/llm.mjs';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const BILI_HEADERS = {
  Referer: 'https://www.bilibili.com/',
  Origin: 'https://www.bilibili.com',
  'User-Agent': UA,
};

const proxy = {
  '/bili': {
    target: 'https://api.bilibili.com',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/bili/, ''),
    headers: BILI_HEADERS,
  },
};

function attachApi(server: { middlewares: { use: (path: string, fn: (req: unknown, res: unknown) => void) => void } }) {
  server.middlewares.use('/api/llm', (req, res) => {
    void handleLlmHttp(req as never, res as never);
  });
}

function shortLinkResolver(): Plugin {
  return {
    name: 'b23-resolve',
    configureServer(server) {
      attachApi(server);
      server.middlewares.use('/api/resolve', async (req, res) => {
        const requestUrl = new URL(req.url ?? '', 'http://localhost');
        const target = requestUrl.searchParams.get('url') ?? '';
        res.setHeader('Content-Type', 'application/json; charset=utf-8');

        try {
          const parsed = new URL(target);
          if (!/(^|\.)b23\.tv$/.test(parsed.hostname)) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: '只支持 b23.tv 短链' }));
            return;
          }
          const response = await fetch(parsed.toString(), {
            redirect: 'follow',
            headers: { 'User-Agent': UA },
          });
          const html = await response.text();
          const match =
            html.match(/BV([0-9A-Za-z]{10})/) ??
            response.url.match(/BV([0-9A-Za-z]{10})/);
          if (!match) {
            res.statusCode = 404;
            res.end(JSON.stringify({ error: '没有解析出 BV 号' }));
            return;
          }
          res.end(JSON.stringify({ bvid: `BV${match[1]}` }));
        } catch {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: '短链解析失败' }));
        }
      });
    },
    configurePreviewServer(server) {
      attachApi(server);
    },
  };
}

function pagesBase(): string {
  const fromEnv = process.env.BASE_PATH?.trim();
  if (fromEnv) return fromEnv.endsWith('/') ? fromEnv : `${fromEnv}/`;
  const repo = process.env.GITHUB_REPOSITORY || '';
  const [owner, name] = repo.split('/');
  if (!name || name === `${owner}.github.io`) return '/';
  return `/${name}/`;
}

// https://vite.dev/config/
export default defineConfig({
  base: pagesBase(),
  plugins: [react(), shortLinkResolver()],
  server: {
    port: 5173,
    proxy,
  },
  preview: {
    port: 4173,
    proxy,
  },
});
