import { forwardLlm } from '../server/llm.mjs';
import {
  authorize,
  hitRateLimit,
  loadProtectedConfig,
  publicProfiles,
  takeProfile,
} from '../server/gate.mjs';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function allowedOrigin(request, env) {
  const origin = request.headers.get('Origin') || '';
  if (!origin) return '';
  const list = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (list.includes(origin)) return origin;
  if (list.length === 0 && /^https:\/\/[a-z0-9-]+\.github\.io$/i.test(origin)) {
    return origin;
  }
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return origin;
  return '';
}

function withCors(response, origin) {
  const headers = new Headers(response.headers);
  if (origin) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Vary', 'Origin');
  }
  headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Access-Token');
  headers.set('Access-Control-Max-Age', '86400');
  return new Response(response.body, {
    status: response.status,
    headers,
  });
}

function json(data, status, origin) {
  return withCors(
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    }),
    origin,
  );
}

function clientIp(request) {
  return request.headers.get('CF-Connecting-IP') || 'unknown';
}

async function proxyBili(request, url) {
  const target = `https://api.bilibili.com${url.pathname.replace(/^\/bili/, '')}${url.search}`;
  const upstream = await fetch(target, {
    headers: {
      'User-Agent': UA,
      Referer: 'https://www.bilibili.com/',
      Origin: 'https://www.bilibili.com',
      Accept: 'application/json, text/plain, */*',
    },
    signal: AbortSignal.timeout(20000),
  });
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function resolveShort(url) {
  const target = url.searchParams.get('url') || '';
  let parsed;
  try {
    parsed = new URL(target);
  } catch {
    return json({ error: '短链格式不正确' }, 400, '');
  }
  if (!/(^|\.)b23\.tv$/.test(parsed.hostname)) {
    return json({ error: '只支持 b23.tv 短链' }, 400, '');
  }
  const response = await fetch(parsed.toString(), {
    redirect: 'follow',
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(15000),
  });
  const html = await response.text();
  const match = html.match(/BV([0-9A-Za-z]{10})/) || response.url.match(/BV([0-9A-Za-z]{10})/);
  if (!match) return json({ error: '没有解析出 BV 号' }, 404, '');
  return json({ bvid: `BV${match[1]}` }, 200, '');
}

function guardConfig(config) {
  if (config.parseError || !config.token || config.profiles.length === 0) {
    return {
      status: 503,
      error: config.parseError || '服务端还没配齐访问口令和模型列表，已拒绝调用',
    };
  }
  return null;
}

async function handleProfiles(request, env) {
  const config = loadProtectedConfig(env);
  const blocked = guardConfig(config);
  if (blocked) return json({ error: blocked.error }, blocked.status, '');
  const auth = await authorize(request.headers.get('X-Access-Token'), config.token);
  if (!auth.ok) return json({ error: auth.error }, auth.status, '');
  return json({ profiles: publicProfiles(config.profiles) }, 200, '');
}

async function handleLlm(request, env) {
  const config = loadProtectedConfig(env);
  const blocked = guardConfig(config);
  if (blocked) return json({ error: blocked.error }, blocked.status, '');
  const auth = await authorize(request.headers.get('X-Access-Token'), config.token);
  if (!auth.ok) return json({ error: auth.error }, auth.status, '');

  const limited = hitRateLimit(`llm:${clientIp(request)}`);
  if (!limited.ok) {
    return json(
      { error: `调用过于频繁，请 ${limited.retryAfter} 秒后再试` },
      429,
      '',
    );
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: '请求体不是合法 JSON' }, 400, '');
  }
  const profile = takeProfile(config.profiles, payload?.profileId);
  if (!profile) return json({ error: '没有这个模型，或服务端还没配置模型' }, 400, '');
  if (!payload?.prompt) return json({ error: '缺少 prompt' }, 400, '');

  const result = await forwardLlm({
    baseUrl: profile.baseUrl,
    apiKey: profile.apiKey,
    model: profile.model,
    extraHeaders: profile.extraHeaders,
    system: payload.system,
    prompt: payload.prompt,
  });
  return json(result.data, result.status, '');
}

export default {
  async fetch(request, env) {
    const origin = allowedOrigin(request, env);
    const requestOrigin = request.headers.get('Origin');
    if (requestOrigin && !origin) {
      return json({ error: '这个来源不允许访问接口' }, 403, '');
    }

    if (request.method === 'OPTIONS') {
      return withCors(new Response(null, { status: 204 }), origin);
    }

    const url = new URL(request.url);
    try {
      let response;
      if (url.pathname.startsWith('/bili/')) {
        response = await proxyBili(request, url);
      } else if (url.pathname === '/api/resolve') {
        response = await resolveShort(url);
      } else if (url.pathname === '/api/llm/profiles' && request.method === 'GET') {
        response = await handleProfiles(request, env);
      } else if (url.pathname === '/api/llm' && request.method === 'POST') {
        response = await handleLlm(request, env);
      } else if (url.pathname === '/api/health') {
        response = json({ ok: true }, 200, '');
      } else {
        response = json({ error: '没有这个接口' }, 404, '');
      }
      return withCors(response, origin);
    } catch (error) {
      const message = error?.name === 'TimeoutError' ? '上游超时' : '接口请求失败';
      return json({ error: message }, 504, origin);
    }
  },
};
