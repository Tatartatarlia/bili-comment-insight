export interface ParsedInput {
  bvid?: string;
  aid?: number;
  shortUrl?: string;
}

const BV_RE = /BV([0-9A-Za-z]{10})/;
const AV_RE = /av(\d+)/i;
const SHORT_RE = /https?:\/\/b23\.tv\/[A-Za-z0-9]+/i;

export function parseVideoInput(raw: string): ParsedInput | null {
  const text = raw.trim();
  if (!text) return null;

  const short = text.match(SHORT_RE);
  if (short) return { shortUrl: short[0] };

  const bv = text.match(BV_RE);
  if (bv) return { bvid: `BV${bv[1]}` };

  const av = text.match(AV_RE);
  if (av) return { aid: Number(av[1]) };

  return null;
}

export function describeInputError(raw: string): string {
  const text = raw.trim();
  if (!text) return '请输入视频链接或 BV 号';
  if (text.includes('bilibili.com')) {
    return '没能从链接里找到 BV 号，请确认是视频播放页链接';
  }
  return '格式不对，支持 BV 号、av 号或 B 站视频链接';
}
