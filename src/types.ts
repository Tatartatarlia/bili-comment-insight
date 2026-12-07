export interface BiliVideo {
  bvid: string;
  aid: number;
  title: string;
  desc: string;
  pic: string;
  pubdate: number;
  duration: number;
  tname: string;
  owner: {
    mid: number;
    name: string;
    face: string;
  };
  stat: {
    view: number;
    danmaku: number;
    reply: number;
    like: number;
    coin: number;
    favorite: number;
    share: number;
  };
  tags: string[];
}

export interface BiliReply {
  rpid: number;
  mid: number;
  uname: string;
  face: string;
  level: number;
  ctime: number;
  like: number;
  rcount: number;
  message: string;
  location?: string;
  replies?: BiliReply[];
}

export type Sentiment = 'pos' | 'neu' | 'neg';

export type CommentType =
  | 'meme'
  | 'emotion'
  | 'opinion'
  | 'question'
  | 'offtopic'
  | 'short'
  | 'other';

export interface AnalyzedComment extends BiliReply {
  score: number;
  sentiment: Sentiment;
  type: CommentType;
}

export interface KeywordStat {
  word: string;
  count: number;
  sentiment: number;
  posHits: number;
  negHits: number;
}

export interface TrendPoint {
  label: string;
  count: number;
  score: number;
}

export interface CommentAnalysis {
  total: number;
  allCount: number;
  coverage: number;
  sentiment: { pos: number; neu: number; neg: number };
  avgScore: number;
  controversy: number;
  keywords: KeywordStat[];
  positiveKeywords: KeywordStat[];
  negativeKeywords: KeywordStat[];
  types: Record<CommentType, number>;
  trend: TrendPoint[];
  representatives: {
    pos?: AnalyzedComment;
    neg?: AnalyzedComment;
    hot?: AnalyzedComment;
  };
  verdict: string;
  vibe: string;
  summary: string;
  highlights: string[];
  analyzed: AnalyzedComment[];
}

export interface FetchProgress {
  page: number;
  pages: number;
  fetched: number;
}
