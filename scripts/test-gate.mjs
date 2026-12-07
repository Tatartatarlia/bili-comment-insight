import { createServer } from 'node:http';
import { authorize, publicProfiles, parseProfiles } from '../server/gate.mjs';
import worker from '../worker/index.js';

const profiles = parseProfiles(
  '[{"id":"glm","name":"GLM","baseUrl":"http://example.invalid/v1","model":"glm-5.3-flash","apiKey":"secret-key"}]',
);
const listed = JSON.stringify(publicProfiles(profiles));
if (listed.includes('secret-key') || listed.includes('example.invalid')) {
  throw new Error(`模型列表泄漏了密钥或地址：${listed}`);
}

const denied = await authorize('wrong', 'secret');
const allowed = await authorize('secret', 'secret');
if (denied.ok || denied.status !== 401 || !allowed.ok) {
  throw new Error('口令校验结果不对');
}

const calls = [];
const upstream = createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
  });
  req.on('end', () => {
    calls.push({ auth: req.headers.authorization || '', body });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: '服务端模型' } }] }));
  });
});
await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
const port = upstream.address().port;
const env = {
  ACCESS_TOKEN: 'secret',
  ALLOWED_ORIGINS: 'https://example.github.io',
  LLM_PROFILES: JSON.stringify([
    {
      id: 'glm',
      name: 'GLM',
      baseUrl: `http://127.0.0.1:${port}/v1`,
      model: 'glm-5.3-flash',
      apiKey: 'server-key',
    },
  ]),
};

const blocked = await worker.fetch(
  new Request('https://worker.test/api/llm/profiles', {
    headers: { Origin: 'https://evil.example' },
  }),
  env,
);
if (blocked.status !== 403) throw new Error(`陌生来源应被拒绝，实际 ${blocked.status}`);

const missing = await worker.fetch(
  new Request('https://worker.test/api/llm/profiles', {
    headers: { Origin: 'https://example.github.io' },
  }),
  env,
);
if (missing.status !== 401) throw new Error(`缺少口令应是 401，实际 ${missing.status}`);

const list = await worker.fetch(
  new Request('https://worker.test/api/llm/profiles', {
    headers: {
      Origin: 'https://example.github.io',
      'X-Access-Token': 'secret',
    },
  }),
  env,
);
const listBody = await list.json();
const listText = JSON.stringify(listBody);
if (!list.ok || listText.includes('server-key') || listBody.profiles?.[0]?.model !== 'glm-5.3-flash') {
  throw new Error(`模型列表异常：${list.status} ${listText}`);
}
if (list.headers.get('access-control-allow-origin') !== 'https://example.github.io') {
  throw new Error('没有回写允许的来源');
}

const generated = await worker.fetch(
  new Request('https://worker.test/api/llm', {
    method: 'POST',
    headers: {
      Origin: 'https://example.github.io',
      'Content-Type': 'application/json',
      'X-Access-Token': 'secret',
    },
    body: JSON.stringify({
      profileId: 'glm',
      apiKey: 'browser-key',
      baseUrl: 'https://attacker.example/v1',
      model: 'stolen',
      prompt: 'hi',
    }),
  }),
  env,
);
const generatedBody = await generated.json();
upstream.close();
if (generatedBody.text !== '服务端模型') {
  throw new Error(`生成结果异常：${generated.status} ${JSON.stringify(generatedBody)}`);
}
if (calls[0]?.auth !== 'Bearer server-key' || calls[0].body.includes('browser-key')) {
  throw new Error(`转发用了浏览器里的 Key：${JSON.stringify(calls)}`);
}

console.log('gate ok');
