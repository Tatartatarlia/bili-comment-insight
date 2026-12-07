/* 用 CDP 驱动 headless Edge 做交互验收：AI 弹窗、关键词筛选、CSV 按钮存在性 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const EDGE_CANDIDATES = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];
const edge = EDGE_CANDIDATES.find((p) => existsSync(p));

const port = 9333;
const profile = mkdtempSync(join(tmpdir(), 'edge-cdp-'));
const url = process.argv[2] ?? 'http://localhost:4173/?v=BV1GJ411x7h7';

const proc = spawn(
  edge,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--window-size=1440,1300',
    url,
  ],
  { stdio: 'ignore' },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getTarget() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch {
      /* retry */
    }
    await sleep(300);
  }
  throw new Error('CDP target not found');
}

const target = await getTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});

let nextId = 1;
const pending = new Map();
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(JSON.stringify(msg.error)));
    else resolve(msg.result);
  }
};

function send(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text ?? 'evaluate failed');
  }
  return result.result.value;
}

async function shot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(name, Buffer.from(data, 'base64'));
}

await send('Page.enable');
await send('Runtime.enable');

for (let i = 0; i < 80; i += 1) {
  const ready = await evaluate(
    `!!document.querySelector('.verdict-card') && !!document.querySelector('.comment-list, .comments__list, .comment')`,
  );
  if (ready) break;
  await sleep(500);
}

const initial = await evaluate(`(() => {
  const count = document.querySelector('.comments__count, .comments__head')?.innerText ?? '';
  return { title: document.title, count };
})()`);
console.log('loaded:', initial.title, '|', initial.count.replace(/\s+/g, ' '));

// 1) 打开 AI 配置弹窗
const opened = await evaluate(`(() => {
  const btn = [...document.querySelectorAll('button')].find((b) => b.innerText.includes('配置并生成'));
  if (!btn) return false;
  btn.click();
  return true;
})()`);
await sleep(600);
const dialog = await evaluate(`(() => {
  const el = document.querySelector('.dialog, .modal, [role="dialog"]');
  if (!el) return null;
  return { text: el.innerText.slice(0, 120).replace(/\\s+/g, ' '), inputs: el.querySelectorAll('input').length };
})()`);
console.log('ai dialog:', opened, JSON.stringify(dialog));
await shot('shot-ai-dialog.png');

// 关闭弹窗
await evaluate(`(() => {
  const el = document.querySelector('.dialog, .modal, [role="dialog"]');
  const close = el && [...el.querySelectorAll('button')].find((b) => b.innerText.includes('取消') || b.getAttribute('aria-label') === '关闭');
  if (close) close.click();
  return !!close;
})()`);
await sleep(400);

// 2) 点击关键词筛选
const filterResult = await evaluate(`(() => {
  const chip = document.querySelector('.keyword');
  if (!chip) return { ok: false };
  const word = chip.innerText.replace(/\\d+$/, '').trim();
  chip.click();
  return { ok: true, word };
})()`);
await sleep(700);
const afterFilter = await evaluate(`(() => {
  const input = document.querySelector('.comments__tools input, .comments input[type="search"], .comments input');
  const count = document.querySelector('.comments__count, .comments__head')?.innerText ?? '';
  return { input: input ? input.value : null, count: count.replace(/\\s+/g, ' ') };
})()`);
console.log('keyword filter:', JSON.stringify(filterResult), '→', JSON.stringify(afterFilter));

// 3) CSV 按钮
const csv = await evaluate(`(() => {
  const btn = [...document.querySelectorAll('button')].find((b) => b.innerText.includes('导出 CSV'));
  return { exists: !!btn, disabled: btn ? btn.disabled : null };
})()`);
console.log('csv button:', JSON.stringify(csv));

// 4) 页面横向溢出检查
const overflow = await evaluate(`(() => ({
  scrollWidth: document.documentElement.scrollWidth,
  clientWidth: document.documentElement.clientWidth,
}))()`);
console.log('overflow:', JSON.stringify(overflow));

ws.close();
proc.kill();
