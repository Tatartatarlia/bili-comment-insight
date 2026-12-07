import {
  authorize,
  hitRateLimit,
  loadProtectedConfig,
  publicProfiles,
  takeProfile,
} from './gate.mjs';

function json(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 2_000_000) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function normalizeEndpoint(baseUrl) {
  let endpoint = String(baseUrl || '').trim();
  if (!/^https?:\/\//i.test(endpoint)) {
    throw new Error('接口地址必须以 http(s):// 开头');
  }
  endpoint = endpoint.replace(/\/+$/, '');
  if (
    /\/chat\/completions$/i.test(endpoint) ||
    /\/completions$/i.test(endpoint) ||
    /\/messages$/i.test(endpoint) ||
    /\/responses$/i.test(endpoint) ||
    /:generateContent$/i.test(endpoint)
  ) {
    return endpoint;
  }
  return `${endpoint}/chat/completions`;
}

function parseExtraHeaders(raw) {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return Object.fromEntries(
      Object.entries(raw).filter(([key, value]) => key && value != null),
    );
  }
  if (typeof raw !== 'string') return {};
  const headers = {};
  for (const line of raw.split(/\r?\n/)) {
    const index = line.indexOf(':');
    if (index <= 0) continue;
    const key = line.slice(0, index).trim();
    const value = line.slice(index + 1).trim();
    if (key && value) headers[key] = value;
  }
  return headers;
}

function textFromContent(content) {
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (!part || typeof part !== 'object') return '';
        if (part.type === 'reasoning' || part.type === 'thinking') return '';
        return part.text ?? part.content ?? '';
      })
      .join('')
      .trim();
  }
  if (content && typeof content === 'object') {
    const text = content.text ?? content.content ?? '';
    return typeof text === 'string' ? text.trim() : '';
  }
  return '';
}

function textFromChoice(choice) {
  if (!choice || typeof choice !== 'object') return '';
  return (
    textFromContent(choice.message?.content) ||
    textFromContent(choice.delta?.content) ||
    textFromContent(choice.text)
  );
}

export function extractSse(raw) {
  if (typeof raw !== 'string' || !raw.includes('data:')) return '';
  let content = '';
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      content += textFromChoice(JSON.parse(payload).choices?.[0]);
    } catch {
      /* 跳过无法解析的事件 */
    }
  }
  return content.trim();
}

export function extractText(data, raw = '') {
  if (typeof data === 'string' && data.trim()) return data.trim();
  const payloads = [data, data?.data, data?.result].filter(
    (item) => item && typeof item === 'object',
  );

  for (const payload of payloads) {
    const fromChoice = textFromChoice(payload.choices?.[0]);
    if (fromChoice) return fromChoice;

    if (typeof payload.output_text === 'string' && payload.output_text.trim()) {
      return payload.output_text.trim();
    }
    if (Array.isArray(payload.output)) {
      const joined = payload.output
        .flatMap((item) => item?.content ?? [])
        .map((part) => textFromContent(part))
        .join('')
        .trim();
      if (joined) return joined;
    }

    const fromContent = textFromContent(payload.content);
    if (fromContent) return fromContent;

    const gemini = payload.candidates?.[0]?.content?.parts;
    if (Array.isArray(gemini)) {
      const joined = gemini.map((part) => textFromContent(part)).join('').trim();
      if (joined) return joined;
    }

    if (typeof payload.response === 'string' && payload.response.trim()) {
      return payload.response.trim();
    }
    if (typeof payload.text === 'string' && payload.text.trim()) {
      return payload.text.trim();
    }
  }

  return extractSse(raw || data?.raw || '');
}

function choiceOf(data) {
  return data?.choices?.[0] ?? data?.data?.choices?.[0] ?? null;
}

function thinkingConsumedOutput(data) {
  const choice = choiceOf(data);
  if (!choice) return false;
  const hasAnswer = Boolean(textFromChoice(choice));
  if (hasAnswer) return false;
  return (
    choice.finish_reason === 'length' ||
    Boolean(choice.message?.reasoning_content || choice.delta?.reasoning_content)
  );
}

function describeNetworkError(error) {
  const code = error?.cause?.code || error?.code;
  if (error?.name === 'TimeoutError' || code === 'UND_ERR_CONNECT_TIMEOUT') {
    return 'AI 接口超时（60 秒）';
  }
  if (code === 'ECONNREFUSED') {
    return '无法连接该接口（连接被拒绝），请确认地址、端口和服务是否在运行';
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return '接口域名无法解析，请检查地址是否写对';
  }
  if (code === 'CERT_HAS_EXPIRED' || /certificate|SSL|TLS/i.test(String(error))) {
    return 'HTTPS 证书校验失败，自签证书接口暂不支持';
  }
  if (error?.message) return `AI 接口请求失败：${error.message}`;
  return 'AI 接口请求失败，请检查地址和网络';
}

function upstreamError(data, status) {
  return (
    data?.error?.message ||
    data?.error?.msg ||
    data?.message ||
    data?.msg ||
    data?.detail ||
    (typeof data?.error === 'string' ? data.error : '') ||
    `上游接口返回 HTTP ${status}`
  );
}

async function postJson(endpoint, headers, body) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  const raw = await response.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = raw ? { raw } : null;
  }
  return { response, data, raw };
}

export async function forwardLlm(payload) {
  const { baseUrl, apiKey, model, system, prompt, extraHeaders } = payload || {};
  if (!baseUrl || !model || !prompt) {
    return { status: 400, data: { error: '缺少 baseUrl / model / prompt' } };
  }

  let endpoint;
  try {
    endpoint = normalizeEndpoint(baseUrl);
  } catch (error) {
    return { status: 400, data: { error: error.message } };
  }

  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...parseExtraHeaders(extraHeaders),
  };
  const key = String(apiKey || '').trim();
  const hasAuth = Object.keys(headers).some((name) =>
    /^(authorization|api-key|x-api-key)$/i.test(name),
  );
  if (key && !hasAuth) {
    headers.Authorization = `Bearer ${key}`;
  }

  const messages = [
    {
      role: 'system',
      content:
        system ||
        '你是中文视频社区的舆情分析师，只基于给定材料回答，不编造。',
    },
    { role: 'user', content: prompt },
  ];
  const isGlm = /glm/i.test(String(model));
  const fullBody = {
    model,
    temperature: 0.5,
    max_tokens: 4096,
    messages,
    ...(isGlm ? { reasoning_effort: 'low' } : {}),
  };
  const compatibleBody = { model, messages, max_tokens: 4096 };

  try {
    let { response, data, raw } = await postJson(endpoint, headers, fullBody);

    if (
      !response.ok &&
      (response.status === 400 || response.status === 422)
    ) {
      const retry = await postJson(endpoint, headers, compatibleBody);
      if (retry.response.ok || retry.response.status !== response.status) {
        response = retry.response;
        data = retry.data;
        raw = retry.raw;
      }
    }

    if (
      response.ok &&
      !extractText(data, raw) &&
      thinkingConsumedOutput(data)
    ) {
      const retry = await postJson(endpoint, headers, {
        model,
        messages,
        max_tokens: 8192,
        reasoning_effort: 'low',
      });
      if (retry.response.ok) {
        response = retry.response;
        data = retry.data;
        raw = retry.raw;
      }
    }

    if (!response.ok) {
      const snippet =
        typeof raw === 'string' && raw && !data?.error
          ? raw.slice(0, 240)
          : '';
      return {
        status: 502,
        data: {
          error: snippet
            ? `${upstreamError(data, response.status)}；响应片段：${snippet}`
            : upstreamError(data, response.status),
        },
      };
    }

    const text = extractText(data, raw);
    if (!text) {
      const choice = choiceOf(data);
      const finish = choice?.finish_reason;
      const error = thinkingConsumedOutput(data)
        ? `模型把输出额度用在思考上，正文是空的${finish ? `（finish_reason=${finish}）` : ''}。GLM-5.3-Flash 无法关闭思考，请确认接口接受 reasoning_effort=low。`
        : `上游接口没有返回文本内容${finish ? `（finish_reason=${finish}）` : ''}`;
      return { status: 502, data: { error } };
    }
    return { status: 200, data: { text } };
  } catch (error) {
    return { status: 504, data: { error: describeNetworkError(error) } };
  }
}

function headerValue(req, name) {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value || '';
}

function clientIp(req) {
  const forwarded = headerValue(req, 'x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return req.socket?.remoteAddress || 'local';
}

export async function handleLlmHttp(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  const profilesRoute =
    url.pathname === '/profiles' || url.pathname.endsWith('/profiles');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const config = loadProtectedConfig();
  if (config.enabled) {
    if (config.parseError || !config.token || config.profiles.length === 0) {
      json(res, 503, {
        error: config.parseError || '服务端还没配齐访问口令和模型列表，已拒绝调用',
      });
      return;
    }
    const auth = await authorize(headerValue(req, 'x-access-token'), config.token);
    if (!auth.ok) {
      json(res, auth.status, { error: auth.error });
      return;
    }
    if (req.method === 'GET' && profilesRoute) {
      json(res, 200, { profiles: publicProfiles(config.profiles) });
      return;
    }
    if (req.method !== 'POST' || profilesRoute) {
      json(res, 405, { error: '只支持 POST' });
      return;
    }
    const limited = hitRateLimit(`llm:${clientIp(req)}`);
    if (!limited.ok) {
      json(res, 429, { error: `调用过于频繁，请 ${limited.retryAfter} 秒后再试` });
      return;
    }

    let payload;
    try {
      payload = JSON.parse((await readBody(req)) || '{}');
    } catch {
      json(res, 400, { error: '请求体不是合法 JSON' });
      return;
    }
    const profile = takeProfile(config.profiles, payload?.profileId);
    if (!profile) {
      json(res, 400, { error: '没有这个模型，或服务端还没配置模型' });
      return;
    }
    if (!payload?.prompt) {
      json(res, 400, { error: '缺少 prompt' });
      return;
    }
    const result = await forwardLlm({
      baseUrl: profile.baseUrl,
      apiKey: profile.apiKey,
      model: profile.model,
      extraHeaders: profile.extraHeaders,
      system: payload.system,
      prompt: payload.prompt,
    });
    json(res, result.status, result.data);
    return;
  }

  if (profilesRoute) {
    json(res, 404, { error: '当前是本地自备 Key 模式，没有服务端模型列表' });
    return;
  }
  if (req.method !== 'POST') {
    json(res, 405, { error: '只支持 POST' });
    return;
  }

  let payload;
  try {
    payload = JSON.parse((await readBody(req)) || '{}');
  } catch {
    json(res, 400, { error: '请求体不是合法 JSON' });
    return;
  }

  const result = await forwardLlm(payload);
  json(res, result.status, result.data);
}
