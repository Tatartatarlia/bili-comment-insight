import type {
  AnalyzedComment,
  BiliReply,
  CommentAnalysis,
  CommentType,
  KeywordStat,
  Sentiment,
  TrendPoint,
} from '../types';
import {
  DEGREE_WORDS,
  EMOJI_NEGATIVE,
  EMOJI_POSITIVE,
  KEYWORD_STOPWORDS,
  MEANINGLESS_PATTERNS,
  NEGATION_WORDS,
  NEGATIVE_WORDS,
  POSITIVE_WORDS,
  STOP_CHARS,
} from './lexicon';
import { clamp, formatCount, pct, truncate } from './format';

export const SENTIMENT_LABELS: Record<Sentiment, string> = {
  pos: '好评',
  neu: '中立',
  neg: '差评',
};

export const TYPE_LABELS: Record<CommentType, string> = {
  meme: '玩梗',
  emotion: '情绪',
  opinion: '观点',
  question: '提问',
  offtopic: '打卡/催更',
  short: '短评',
  other: '其他',
};

const POS_MAP = new Map(POSITIVE_WORDS.map((item) => [item.word, item.weight]));
const NEG_MAP = new Map(NEGATIVE_WORDS.map((item) => [item.word, item.weight]));
const STOPWORD_LIST = [
  ...KEYWORD_STOPWORDS,
  ...['进来', '联系', '计划', '飘过', '知道', '看到', '听到', '想到', '发现', '希望', '出现', '存在', '需要', '应该', '可能', '这样', '那样', '一下', '直接', '表示', '属于', '成为', '作为', '大会员', '永流传', '放弃', '全体', '证实', '经典', '童年', '回忆', '永远', '打开', '来看', '同学', '下面', '推荐', '真的', '一个', '我们', '第一', '建议', '提醒', '链接', '消息', '网盘', '百多'],
].filter((word) => word.length >= 2);

const STOP_START_CHARS = new Set(
  '我你他她它咱您们个首些种位次条只张部期集届场份名句段篇页秒分天周年月日号点这那哪每各某本该其此啥咋谁不没别太很最更还挺蛮超巨贼好真就都也还又再才只光刚正先已曾将快常总老会能要想说看做用让给对从到为以于之被把和与及或而但却并因所如若虽即等大有是在多几两一二三小'.split(
    '',
  ),
);

const STOP_END_CHARS = new Set(
  '个首些种位次条只张部期集届场份名句段篇页秒分天周年月日号点的了吗呢吧啊呀哦嗯哈嘛啦嘞咯哇耶喔噢我你他她它们是在有会能要就都也还又再才只不没别很太更最好着过来去上下里外中时后前'.split(
    '',
  ),
);

function contextWeight(
  text: string,
  index: number,
  weight: number,
): number {
  const before = text.slice(Math.max(0, index - 5), index);
  let next = weight;
  if (NEGATION_WORDS.some((word) => before.includes(word))) {
    next *= -0.9;
  }
  if (DEGREE_WORDS.some((word) => before.endsWith(word))) {
    next *= 1.35;
  }
  return next;
}

export function scoreText(text: string): number {
  if (!text) return 0;
  const lower = text.toLowerCase();
  let raw = 0;

  for (const [word, weight] of POS_MAP) {
    let index = lower.indexOf(word);
    while (index !== -1) {
      raw += contextWeight(lower, index, weight);
      index = lower.indexOf(word, index + word.length);
    }
  }

  for (const [word, weight] of NEG_MAP) {
    let index = lower.indexOf(word);
    while (index !== -1) {
      raw -= contextWeight(lower, index, weight);
      index = lower.indexOf(word, index + word.length);
    }
  }

  const tokens = text.match(/\[[^\]]{1,12}\]/g) ?? [];
  for (const token of tokens) {
    if (EMOJI_POSITIVE.some((key) => token.includes(key))) raw += 0.7;
    if (EMOJI_NEGATIVE.some((key) => token.includes(key))) raw -= 0.7;
  }

  if (raw !== 0) {
    const exclaims = Math.min((text.match(/[!！]/g) ?? []).length, 3);
    raw += exclaims * 0.15 * Math.sign(raw);
    if ((text.match(/[?？]/g) ?? []).length >= 2) raw -= 0.15;
  }

  if (/哈{3,}/.test(text)) raw += 0.6;
  if (/^(6{3,}|草{2,}|啊{3,})$/.test(text.trim())) raw += 0.2;

  return Math.tanh(raw / 3);
}

function toSentiment(score: number): Sentiment {
  if (score >= 0.18) return 'pos';
  if (score <= -0.18) return 'neg';
  return 'neu';
}

function detectType(text: string): CommentType {
  const value = text.trim();
  if (!value) return 'other';
  if (MEANINGLESS_PATTERNS.some((re) => re.test(value))) return 'offtopic';
  if (/催更|等更新|什么时候更新|下一期|下期|蹲一个|蹲后续/.test(value)) {
    return 'offtopic';
  }
  if (
    /[?？]/.test(value) ||
    /(吗|呢|为什么|为啥|怎么|如何|有没有|求|谁知道|请问|能不能|是不是)/.test(
      value,
    )
  ) {
    return 'question';
  }
  if (
    /哈哈|笑死|233|绷不住|好家伙|名场面|玩梗|梗|6{3,}|awsl|yyds|绝绝子|太典|典中典|急了|赢麻|麻了|草{2,}/.test(
      value,
    )
  ) {
    return 'meme';
  }
  if (
    /泪目|破防|感动|哭|爱了|喜欢|讨厌|生气|气死|心痛|难受|开心|快乐|激动|害怕|恐怖|吓|心疼|心碎/.test(
      value,
    ) ||
    /好听|好看|好笑|震撼|惊艳|离谱|无语|可惜|遗憾|失望|优秀|厉害|太强|真香|治愈|上头|洗脑|魔性|难听|难看|无聊|尴尬|恶心|拉胯|翻车|劝退|避雷|经典|泪目|牛逼|神作|封神|绝了/.test(
      value,
    )
  ) {
    return 'emotion';
  }
  if (
    /觉得|认为|其实|但是|不过|感觉|应该|建议|说实话|客观|理性|总结|分析|因为|所以|有一说一|个人觉得/.test(
      value,
    ) ||
    value.length >= 28
  ) {
    return 'opinion';
  }
  return value.length <= 16 ? 'short' : 'other';
}

function cleanForNgram(text: string): string {
  return text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/@[\w\u4e00-\u9fa5-]+/g, '')
    .replace(/\[[^\]]{1,12}\]/g, '')
    .replace(/[^\u4e00-\u9fa5]/g, '');
}

function isValidGram(gram: string): boolean {
  if (gram.length < 2 || gram.length > 4) return false;
  if (STOP_START_CHARS.has(gram[0])) return false;
  if (STOP_END_CHARS.has(gram[gram.length - 1])) return false;
  for (const char of gram) {
    if (STOP_CHARS.has(char)) return false;
  }
  if (KEYWORD_STOPWORDS.has(gram)) return false;
  for (const word of STOPWORD_LIST) {
    if (gram.includes(word)) return false;
  }
  return true;
}

interface RawKeyword {
  word: string;
  count: number;
  sentiment: number;
  posHits: number;
  negHits: number;
}

function sharedRun(a: string, b: string): number {
  let best = 0;
  for (let i = 0; i < a.length; i += 1) {
    for (let j = 0; j < b.length; j += 1) {
      let len = 0;
      while (i + len < a.length && j + len < b.length && a[i + len] === b[j + len]) {
        len += 1;
      }
      if (len > best) best = len;
    }
  }
  return best;
}

function collectKeywords(
  comments: AnalyzedComment[],
  minCount: number,
  limit: number,
): KeywordStat[] {
  const counts = new Map<string, number>();
  const sentiment = new Map<string, number>();
  const posHits = new Map<string, number>();
  const negHits = new Map<string, number>();
  const leftEdge = new Map<string, Map<string, number>>();
  const rightEdge = new Map<string, Map<string, number>>();

  const bump = (store: Map<string, Map<string, number>>, key: string, ch: string) => {
    const bucket = store.get(key) ?? new Map<string, number>();
    bucket.set(ch, (bucket.get(ch) ?? 0) + 1);
    store.set(key, bucket);
  };

  for (const comment of comments) {
    const cleaned = cleanForNgram(comment.message);
    if (cleaned.length < 2) continue;
    const seen = new Set<string>();
    for (let len = 2; len <= 4; len += 1) {
      for (let i = 0; i + len <= cleaned.length; i += 1) {
        const gram = cleaned.slice(i, i + len);
        if (seen.has(gram)) continue;
        if (!isValidGram(gram)) continue;
        seen.add(gram);
        counts.set(gram, (counts.get(gram) ?? 0) + 1);
        sentiment.set(gram, (sentiment.get(gram) ?? 0) + comment.score);
        if (comment.sentiment === 'pos') {
          posHits.set(gram, (posHits.get(gram) ?? 0) + 1);
        } else if (comment.sentiment === 'neg') {
          negHits.set(gram, (negHits.get(gram) ?? 0) + 1);
        }
        bump(leftEdge, gram, i > 0 ? cleaned[i - 1] : '^');
        bump(
          rightEdge,
          gram,
          i + len < cleaned.length ? cleaned[i + len] : '$',
        );
      }
    }
  }

  const dominant = (map: Map<string, number> | undefined) => {
    if (!map) return { ch: '', n: 0 };
    let ch = '';
    let n = 0;
    for (const [key, value] of map) {
      if (value > n) {
        n = value;
        ch = key;
      }
    }
    return { ch, n };
  };

  // 片段过滤：若某个 n-gram 的左侧（或右侧）邻字高度固定，说明它只是更长词组的一截。
  const isFragment = (word: string, count: number): boolean => {
    if (count < 2) return false;
    for (const map of [leftEdge.get(word), rightEdge.get(word)]) {
      const top = dominant(map);
      if (!top.ch || top.ch === '^' || top.ch === '$') continue;
      if (top.n / count >= 0.72) return true;
    }
    return false;
  };

  const candidates: RawKeyword[] = [];
  for (const [word, count] of counts) {
    if (count < minCount) continue;
    if (isFragment(word, count)) continue;
    candidates.push({
      word,
      count,
      sentiment: (sentiment.get(word) ?? 0) / count,
      posHits: posHits.get(word) ?? 0,
      negHits: negHits.get(word) ?? 0,
    });
  }

  candidates.sort((a, b) => {
    const scoreA = a.count * (1 + (a.word.length - 2) * 0.22);
    const scoreB = b.count * (1 + (b.word.length - 2) * 0.22);
    return scoreB - scoreA;
  });

  const chosen: RawKeyword[] = [];
  for (const item of candidates) {
    const overlaps = chosen.some(
      (other) =>
        other.word.includes(item.word) ||
        item.word.includes(other.word) ||
        sharedRun(item.word, other.word) >= 3,
    );
    if (!overlaps) chosen.push(item);
    if (chosen.length >= limit) break;
  }

  return chosen.map((item) => ({
    word: item.word,
    count: item.count,
    sentiment: item.sentiment,
    posHits: item.posHits,
    negHits: item.negHits,
  }));
}

function buildTrend(comments: AnalyzedComment[]): TrendPoint[] {
  if (!comments.length) return [];
  const times = comments.map((comment) => comment.ctime * 1000);
  const min = Math.min(...times);
  const max = Math.max(...times);
  const spanDays = (max - min) / 86400000;
  const hourly = spanDays <= 2;
  const monthly = spanDays > 90;

  const buckets = new Map<number, { count: number; sum: number }>();
  for (const comment of comments) {
    const date = new Date(comment.ctime * 1000);
    if (hourly) {
      date.setMinutes(0, 0, 0);
    } else if (monthly) {
      date.setDate(1);
      date.setHours(0, 0, 0, 0);
    } else {
      date.setHours(0, 0, 0, 0);
    }
    const key = date.getTime();
    const bucket = buckets.get(key) ?? { count: 0, sum: 0 };
    bucket.count += 1;
    bucket.sum += comment.score;
    buckets.set(key, bucket);
  }

  return [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([ts, bucket]) => {
      const date = new Date(ts);
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      const hour = String(date.getHours()).padStart(2, '0');
      return {
        label: hourly
          ? `${month}-${day} ${hour}:00`
          : monthly
            ? `${date.getFullYear()}-${month}`
            : `${month}-${day}`,
        count: bucket.count,
        score: bucket.sum / bucket.count,
      };
    });
}

function pickRepresentative(
  comments: AnalyzedComment[],
  sentiment: Sentiment,
): AnalyzedComment | undefined {
  const pool = comments.filter((comment) => comment.sentiment === sentiment);
  if (!pool.length) return undefined;
  return pool.reduce((best, current) =>
    current.like > best.like ? current : best,
  );
}

function buildVerdict(
  posRatio: number,
  negRatio: number,
  neuRatio: number,
  controversy: number,
): string {
  if (controversy >= 55) return '观点两极分化';
  if (posRatio >= 0.6) return '口碑明显向好';
  if (posRatio >= 0.45) return '整体偏正面';
  if (negRatio >= 0.5) return '负面情绪占上风';
  if (negRatio >= 0.3) return '存在明显争议';
  if (neuRatio >= 0.6) return '评价整体中性';
  if (posRatio > negRatio * 1.5) return '整体略偏正面';
  return '评价中性偏稳';
}

function buildVibe(types: Record<CommentType, number>, total: number): string {
  if (!total) return '样本不足';
  const meme = types.meme / total;
  const emotion = types.emotion / total;
  const opinion = types.opinion / total;
  if (meme >= 0.3) return '玩梗氛围浓';
  if (emotion >= 0.25) return '情绪浓度高';
  if (opinion >= 0.25) return '理性讨论多';
  return '讨论气氛平稳';
}

export function analyzeComments(
  comments: BiliReply[],
  allCount: number,
  isEnd: boolean,
): CommentAnalysis {
  const analyzed: AnalyzedComment[] = comments.map((comment) => {
    const score = scoreText(comment.message);
    return {
      ...comment,
      score,
      sentiment: toSentiment(score),
      type: detectType(comment.message),
    };
  });

  const total = analyzed.length;
  const counts: Record<Sentiment, number> = { pos: 0, neu: 0, neg: 0 };
  const types: Record<CommentType, number> = {
    meme: 0,
    emotion: 0,
    opinion: 0,
    question: 0,
    offtopic: 0,
    short: 0,
    other: 0,
  };
  let scoreSum = 0;

  for (const comment of analyzed) {
    counts[comment.sentiment] += 1;
    types[comment.type] += 1;
    scoreSum += comment.score;
  }

  const avgScore = total ? scoreSum / total : 0;
  const nonNeutral = counts.pos + counts.neg;
  const balance = nonNeutral
    ? 1 - Math.abs(counts.pos - counts.neg) / nonNeutral
    : 0;
  const engagement = total ? clamp(nonNeutral / total, 0, 1) : 0;
  const controversy = Math.round(balance * engagement * 100);

  const effectiveAll = allCount || total;
  const coverage = effectiveAll
    ? Math.min(100, Math.round((total / effectiveAll) * 1000) / 10)
    : 0;
  const coverageValue = isEnd && !allCount ? 100 : coverage;

  const minCount = total >= 120 ? 3 : 2;
  const keywordPool = collectKeywords(analyzed, minCount, 40);
  const keywords = keywordPool.slice(0, 16);

  const byPolarity = (polarity: 1 | -1) =>
    keywordPool
      .filter((item) => {
        const hits = polarity === 1 ? item.posHits : item.negHits;
        const other = polarity === 1 ? item.negHits : item.posHits;
        return (
          hits >= 3 &&
          hits / (hits + other) >= 0.7 &&
          polarity * item.sentiment >= 0.3
        );
      })
      .sort(
        (a, b) =>
          polarity === 1
            ? b.posHits - a.posHits
            : b.negHits - a.negHits,
      )
      .slice(0, 5);

  const positiveKeywords = byPolarity(1);
  const negativeKeywords = byPolarity(-1);

  const trend = buildTrend(analyzed);
  const representatives = {
    pos: pickRepresentative(analyzed, 'pos'),
    neg: pickRepresentative(analyzed, 'neg'),
    hot: analyzed.reduce<AnalyzedComment | undefined>(
      (best, current) => (!best || current.like > best.like ? current : best),
      undefined,
    ),
  };

  const posPct = pct(counts.pos, total);
  const neuPct = pct(counts.neu, total);
  const negPct = pct(counts.neg, total);
  const posRatio = total ? counts.pos / total : 0;
  const negRatio = total ? counts.neg / total : 0;
  const neuRatio = total ? counts.neu / total : 0;
  const verdict = buildVerdict(posRatio, negRatio, neuRatio, controversy);
  const vibe = buildVibe(types, total);

  const focus = keywords
    .slice(0, 4)
    .map((item) => `「${item.word}」`)
    .join('、');

  const highlights: string[] = [];
  if (representatives.hot) {
    highlights.push(
      `最高赞评论 ${formatCount(representatives.hot.like)} 赞：「${truncate(
        representatives.hot.message.replace(/\s+/g, ' '),
        42,
      )}」`,
    );
  }
  if (positiveKeywords.length) {
    highlights.push(
      `好评高频词：${positiveKeywords
        .slice(0, 3)
        .map((item) => item.word)
        .join('、')}`,
    );
  }
  if (negativeKeywords.length) {
    highlights.push(
      `差评高频词：${negativeKeywords
        .slice(0, 3)
        .map((item) => item.word)
        .join('、')}`,
    );
  }
  const peak = trend.reduce<TrendPoint | null>(
    (best, point) => (!best || point.count > best.count ? point : best),
    null,
  );
  if (peak) {
    highlights.push(`讨论高峰：${peak.label}，${peak.count} 条`);
  }
  if (total) {
    highlights.push(
      `样本覆盖 ${coverageValue}%${
        isEnd ? '（已抓到评论区末尾）' : '（热门排序取样）'
      }`,
    );
  }

  let summary: string;
  if (!total) {
    summary = '没有抓到可分析的评论，可能是评论区为空、已关闭，或者接口被限流。';
  } else {
    const parts: string[] = [];
    parts.push(
      `本次共分析 ${total} 条主楼评论${
        allCount ? `（全站约 ${formatCount(allCount)} 条，覆盖 ${coverageValue}%）` : ''
      }。`,
    );
    parts.push(
      `${verdict}：好评 ${posPct}%、中立 ${neuPct}%、差评 ${negPct}%，争议指数 ${controversy}/100。`,
    );
    if (focus) parts.push(`讨论焦点集中在 ${focus}。`);
    if (positiveKeywords.length) {
      parts.push(
        `好评主要围绕${positiveKeywords
          .slice(0, 2)
          .map((item) => `「${item.word}」`)
          .join('')}。`,
      );
    }
    if (negativeKeywords.length) {
      parts.push(
        `负面声音则指向${negativeKeywords
          .slice(0, 2)
          .map((item) => `「${item.word}」`)
          .join('')}。`,
      );
    } else if (counts.neg === 0) {
      parts.push('样本中几乎没有明显负面表达。');
    }
    parts.push(
      `评论区${vibe}，${TYPE_LABELS[
        (Object.keys(types) as CommentType[]).reduce((a, b) =>
          types[a] >= types[b] ? a : b,
        )
      ]}类表达占比最高。`,
    );
    summary = parts.join('');
  }

  return {
    total,
    allCount,
    coverage: coverageValue,
    sentiment: counts,
    avgScore,
    controversy,
    keywords,
    positiveKeywords,
    negativeKeywords,
    types,
    trend,
    representatives,
    verdict,
    vibe,
    summary,
    highlights,
    analyzed,
  };
}
