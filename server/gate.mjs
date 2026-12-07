const buckets = new Map();

function headersToString(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    return Object.entries(value)
      .filter(([, item]) => item != null && item !== '')
      .map(([key, item]) => `${key}: ${item}`)
      .join('\n');
  }
  return '';
}

export function parseProfiles(raw) {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error('LLM_PROFILES 必须是非空 JSON 数组');
  }
  return data.map((item, index) => {
    if (!item?.baseUrl || !item?.model) {
      throw new Error(`LLM_PROFILES 第 ${index + 1} 项缺少 baseUrl 或 model`);
    }
    return {
      id: String(item.id || `p${index + 1}`),
      name: String(item.name || item.model),
      baseUrl: String(item.baseUrl),
      apiKey: String(item.apiKey || ''),
      model: String(item.model),
      extraHeaders: headersToString(item.extraHeaders),
    };
  });
}

export function loadProtectedConfig(env = globalThis.process?.env || {}) {
  const token = String(env.ACCESS_TOKEN || '').trim();
  const raw = env.LLM_PROFILES;
  const hasProfiles = raw != null && String(raw).trim() !== '';
  let profiles = [];
  let parseError = '';
  if (hasProfiles) {
    try {
      profiles = parseProfiles(raw);
    } catch (error) {
      parseError = error instanceof SyntaxError ? 'LLM_PROFILES 不是合法 JSON' : error.message;
    }
  }
  return {
    enabled: Boolean(token || hasProfiles),
    token,
    profiles,
    parseError,
  };
}

export function publicProfiles(profiles) {
  return profiles.map((profile) => ({
    id: profile.id,
    name: profile.name,
    model: profile.model,
  }));
}

export function takeProfile(profiles, profileId) {
  if (profileId) return profiles.find((profile) => profile.id === profileId) || null;
  return profiles.length === 1 ? profiles[0] : null;
}

async function sha256(text) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text),
  );
  return new Uint8Array(digest);
}

export async function authorize(provided, expected) {
  if (!expected) {
    return { ok: false, status: 503, error: '服务端未配置访问口令' };
  }
  const left = await sha256(String(provided || ''));
  const right = await sha256(expected);
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= left[index] ^ right[index];
  }
  if (diff !== 0) {
    return { ok: false, status: 401, error: '访问口令不正确' };
  }
  return { ok: true };
}

export function hitRateLimit(ip, limit = 10, windowMs = 60_000) {
  const now = Date.now();
  const key = ip || 'unknown';
  const current = buckets.get(key);
  if (!current || now >= current.reset) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return { ok: true, retryAfter: 0 };
  }
  current.count += 1;
  if (current.count > limit) {
    return {
      ok: false,
      retryAfter: Math.max(1, Math.ceil((current.reset - now) / 1000)),
    };
  }
  return { ok: true, retryAfter: 0 };
}
