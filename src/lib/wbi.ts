import { md5 } from 'js-md5';
import { apiUrl, fetchCredentials } from './endpoint';

export interface WbiKeys {
  imgKey: string;
  subKey: string;
}

const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49,
  33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40,
  61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11,
  36, 20, 34, 44, 52,
];

let cache: { keys: WbiKeys; at: number } | null = null;

function extractKey(url: string): string {
  return url.split('/').pop()?.split('.')[0] ?? '';
}

export async function getWbiKeys(force = false): Promise<WbiKeys> {
  if (!force && cache && Date.now() - cache.at < 10 * 60 * 1000) {
    return cache.keys;
  }

  const res = await fetch(apiUrl('/bili/x/web-interface/nav'), {
    credentials: fetchCredentials,
  });
  if (!res.ok) {
    throw new Error('获取 B 站签名密钥失败，请稍后重试');
  }

  const json = await res.json();
  const imgUrl: string | undefined = json?.data?.wbi_img?.img_url;
  const subUrl: string | undefined = json?.data?.wbi_img?.sub_url;
  if (!imgUrl || !subUrl) {
    throw new Error('B 站签名密钥缺失，接口可能已调整');
  }

  const keys: WbiKeys = {
    imgKey: extractKey(imgUrl),
    subKey: extractKey(subUrl),
  };
  cache = { keys, at: Date.now() };
  return keys;
}

function mixinKey(keys: WbiKeys): string {
  const raw = keys.imgKey + keys.subKey;
  return MIXIN_KEY_ENC_TAB.map((index) => raw[index]).join('').slice(0, 32);
}

export function signWbi(
  params: Record<string, string | number>,
  keys: WbiKeys,
): string {
  const wts = Math.floor(Date.now() / 1000);
  const all: Record<string, string | number> = { ...params, wts };

  const query = Object.keys(all)
    .sort()
    .map((key) => {
      const value = String(all[key]).replace(/[!'()*]/g, '');
      return `${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
    })
    .join('&');

  const wRid = md5(query + mixinKey(keys));
  return `${query}&w_rid=${wRid}`;
}
