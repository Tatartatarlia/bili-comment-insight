import crypto from 'node:crypto';

const BASE = 'http://localhost:4173';
const TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49,
  33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40,
  61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11,
  36, 20, 34, 44, 52,
];

const bvid = process.argv[2] || 'BV1GJ411x7h7';
const pages = Number(process.argv[3] || 8);

const view = await (await fetch(`${BASE}/bili/x/web-interface/view?bvid=${bvid}`)).json();
const aid = view.data.aid;

const nav = await (await fetch(`${BASE}/bili/x/web-interface/nav`)).json();
const img = nav.data.wbi_img.img_url.split('/').pop().split('.')[0];
const sub = nav.data.wbi_img.sub_url.split('/').pop().split('.')[0];
const mixin = TAB.map((i) => (img + sub)[i]).join('').slice(0, 32);

async function page(offset) {
  const params = {
    oid: aid,
    type: 1,
    mode: 3,
    pagination_str: JSON.stringify({ offset }),
    plat: 1,
    web_location: 1315875,
    wts: Math.floor(Date.now() / 1000),
  };
  const query = Object.keys(params)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]).replace(/[!'()*]/g, ''))}`)
    .join('&');
  const w_rid = crypto.createHash('md5').update(query + mixin).digest('hex');
  const res = await fetch(`${BASE}/bili/x/v2/reply/wbi/main?${query}&w_rid=${w_rid}`);
  if (res.status !== 200) {
    console.log('http', res.status);
    return null;
  }
  return res.json();
}

let offset = '';
let total = 0;
const ids = new Set();
for (let i = 1; i <= pages; i += 1) {
  const json = await page(offset);
  if (!json || json.code !== 0) {
    console.log('page', i, 'failed', json?.code, json?.message);
    break;
  }
  const replies = json.data.replies || [];
  for (const r of replies) {
    if (!ids.has(r.rpid)) {
      ids.add(r.rpid);
      total += 1;
    }
  }
  console.log(`page ${i}: got ${replies.length}, total ${total}, is_end ${json.data.cursor?.is_end}`);
  const next = json.data.cursor?.pagination_reply?.next_offset;
  if (json.data.cursor?.is_end || !next) break;
  offset = next;
  await new Promise((r) => setTimeout(r, 500));
}
console.log('final', total, 'all_count', view.data.stat.reply);
