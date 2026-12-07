import type { BiliReply, BiliVideo, FetchProgress } from '../types';
import { apiUrl, fetchCredentials } from './endpoint';
import { getWbiKeys, signWbi } from './wbi';

const API = '/bili';

export class BiliError extends Error {
  code: number;

  constructor(message: string, code: number) {
    super(message);
    this.name = 'BiliError';
    this.code = code;
  }
}

function mapError(code: number, message?: string): string {
  switch (code) {
    case -404:
      return '视频不存在，或者已经被删除';
    case -403:
      return '这个视频没有访问权限（可能是充电专属或私密视频）';
    case -352:
      return '被 B 站风控拦截了，等一会儿再试';
    case -412:
      return '请求过于频繁，被 B 站限流了，请稍后再试';
    case 62002:
      return '视频不可见，可能正在审核或已被下架';
    case 62004:
      return '视频还在审核中，暂时看不到评论区';
    case 12002:
      return '这个视频的评论区已关闭';
    default:
      return message || `B 站接口返回错误（${code}）`;
  }
}

async function request<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiUrl(`${API}${path}`), { credentials: fetchCredentials, signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new BiliError('网络请求失败，请检查网络连接', -1);
  }

  if (res.status === 412) {
    throw new BiliError('请求被 B 站风控拦截，请稍后再试', 412);
  }
  if (!res.ok) {
    throw new BiliError(`B 站接口返回 HTTP ${res.status}`, res.status);
  }

  const json = await res.json();
  if (json.code !== 0) {
    throw new BiliError(mapError(json.code, json.message), json.code);
  }
  return json.data as T;
}

interface RawOwner {
  mid: number;
  name: string;
  face: string;
}

interface RawStat {
  view: number;
  danmaku: number;
  reply: number;
  like: number;
  coin: number;
  favorite: number;
  share: number;
}

interface RawView {
  bvid: string;
  aid: number;
  title: string;
  desc: string;
  pic: string;
  pubdate: number;
  duration: number;
  tname: string;
  owner: RawOwner;
  stat: RawStat;
}

interface RawTag {
  tag_name: string;
}

interface RawDetail {
  View: RawView;
  Tags?: RawTag[];
}

function toVideo(view: RawView, tags: string[]): BiliVideo {
  return {
    bvid: view.bvid,
    aid: view.aid,
    title: view.title,
    desc: view.desc,
    pic: view.pic,
    pubdate: view.pubdate,
    duration: view.duration,
    tname: view.tname,
    owner: view.owner,
    stat: view.stat,
    tags,
  };
}

export async function fetchVideo(
  parsed: { bvid?: string; aid?: number },
  signal?: AbortSignal,
): Promise<BiliVideo> {
  const query = parsed.bvid ? `bvid=${parsed.bvid}` : `aid=${parsed.aid}`;

  let detail: RawDetail | null = null;
  try {
    detail = await request<RawDetail>(
      `/x/web-interface/view/detail?${query}`,
      signal,
    );
  } catch (error) {
    if (signal?.aborted) throw error;
    if (
      error instanceof BiliError &&
      (error.code === -404 || error.code === -403 || error.code === 62002)
    ) {
      throw error;
    }
  }

  if (detail?.View) {
    const tags = (detail.Tags ?? [])
      .map((tag) => tag.tag_name)
      .filter((name) => !name.startsWith('发现《'));
    return toVideo(detail.View, tags);
  }

  const view = await request<RawView>(`/x/web-interface/view?${query}`, signal);
  let tags: string[] = [];
  try {
    const tagQuery = parsed.bvid
      ? `bvid=${parsed.bvid}`
      : `aid=${parsed.aid}`;
    const list = await request<RawTag[]>(
      `/x/tag/archive/tags?${tagQuery}`,
      signal,
    );
    tags = list.map((tag) => tag.tag_name);
  } catch {
    tags = [];
  }
  return toVideo(view, tags);
}

interface RawMember {
  uname: string;
  face: string;
  level_info?: { current_level?: number };
}

interface RawReply {
  rpid: number;
  mid: number;
  ctime: number;
  like: number;
  rcount: number;
  member?: RawMember;
  content?: { message?: string };
  replies?: RawReply[] | null;
  reply_control?: { location?: string };
}

interface RawCommentPage {
  top_replies?: RawReply[] | null;
  replies?: RawReply[] | null;
  cursor?: {
    all_count?: number;
    is_end?: boolean;
    pagination_reply?: { next_offset?: string } | null;
  } | null;
}

function toReply(raw: RawReply): BiliReply {
  return {
    rpid: raw.rpid,
    mid: raw.mid,
    uname: raw.member?.uname ?? '匿名用户',
    face: raw.member?.face ?? '',
    level: raw.member?.level_info?.current_level ?? 0,
    ctime: raw.ctime,
    like: raw.like ?? 0,
    rcount: raw.rcount ?? 0,
    message: raw.content?.message ?? '',
    location: (raw.reply_control?.location ?? '').replace(
      /^IP属地[:：]\s*/,
      '',
    ),
    replies: raw.replies?.map(toReply),
  };
}

export interface CommentsResult {
  comments: BiliReply[];
  allCount: number;
  isEnd: boolean;
}

interface FetchCommentsOptions {
  pages: number;
  mode?: 2 | 3;
  signal?: AbortSignal;
  onProgress?: (progress: FetchProgress) => void;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      resolve();
    }, ms);

    const onAbort = () => {
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };

    const cleanup = () => {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function fetchComments(
  aid: number,
  options: FetchCommentsOptions,
): Promise<CommentsResult> {
  const { pages, mode = 3, signal, onProgress } = options;

  const keys = await getWbiKeys();
  const collected: BiliReply[] = [];
  const seen = new Set<number>();
  let offset = '';
  let allCount = 0;
  let isEnd = false;

  for (let page = 1; page <= pages; page += 1) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    const query = signWbi(
      {
        oid: aid,
        type: 1,
        mode,
        pagination_str: JSON.stringify({ offset }),
        plat: 1,
        web_location: 1315875,
      },
      keys,
    );

    const data = await request<RawCommentPage>(
      `/x/v2/reply/wbi/main?${query}`,
      signal,
    ).catch((error: unknown): RawCommentPage => {
      if (error instanceof BiliError && error.code === 12002) {
        return { replies: [], top_replies: [], cursor: { is_end: true } };
      }
      throw error;
    });

    if (typeof data.cursor?.all_count === 'number') {
      allCount = data.cursor.all_count;
    }

    const batch: RawReply[] = [];
    if (page === 1 && data.top_replies) batch.push(...data.top_replies);
    if (data.replies) batch.push(...data.replies);

    let added = 0;
    for (const raw of batch) {
      if (seen.has(raw.rpid)) continue;
      seen.add(raw.rpid);
      collected.push(toReply(raw));
      added += 1;
    }

    isEnd = Boolean(data.cursor?.is_end);
    onProgress?.({ page, pages, fetched: collected.length });

    const nextOffset = data.cursor?.pagination_reply?.next_offset;
    if (isEnd || !nextOffset || added === 0) break;

    offset = nextOffset;
    await sleep(420 + Math.random() * 280, signal);
  }

  return { comments: collected, allCount, isEnd };
}

export async function resolveShortUrl(shortUrl: string): Promise<string> {
  const res = await fetch(
    apiUrl(`/api/resolve?url=${encodeURIComponent(shortUrl)}`),
  );
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.bvid) {
    throw new BiliError(json.error ?? '短链解析失败，请展开后粘贴完整链接', -1);
  }
  return json.bvid as string;
}
