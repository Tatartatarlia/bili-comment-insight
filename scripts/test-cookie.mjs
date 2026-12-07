import crypto from 'node:crypto';

const BASE = 'http://localhost:4173';
const TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49,
  33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40,
  61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11,
  36, 20, 34, 44, 52,
];

const bvid = process.argv[2] || 'BV1GJ411x7h7';
const view = await (await fetch(`${BASE}/bili/x/web-interface/view?bvid=${bvid}`)).json();
const aid = view.data.aid;

const spi = await (await fetch(`${BASE}/bili/x/frontend/finger/spi`)).json();
const cookie = `buvid3=${spi.data.b_3}; buvid4=${spi.data.b_4}`;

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
  const res = await fetch(`${BASE}/bili/x/v2/reply/wbi/main?${query}&w_rid=${w_rid}`, {
    headers: { Cookie: cookie },
  });
  const json = await res.json();
  console.log('offset', JSON.stringify(offset), 'http', res.status, 'code', json.code, 'replies', json?.data?.replies?.length, 'top', json?.data?.top_replies?.length, 'is_end', json?.data?.cursor?.is_end, 'all', json?.data?.cursor?.all_count);
  return json;
}

const p1 = await page('');
const next = p1?.data?.cursor?.pagination_reply?.next_offset;
console.log('next', next);
if (next) {
  const p2 = await page(next);
  console.log('p2 first', p2?.data?.replies?.[0]?.content?.message?.slice(0, 40));
}
