import type { BiliVideo, CommentAnalysis } from '../types';
import { apiUrl } from './endpoint';

export interface AiProfile {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  extraHeaders: string;
}

export interface AiStore {
  profiles: AiProfile[];
  activeId: string | null;
}

const STORAGE_KEY = 'bili-comment-insight.ai';

export function createProfile(partial?: Partial<AiProfile>): AiProfile {
  return {
    id: partial?.id || crypto.randomUUID(),
    name: partial?.name ?? '',
    baseUrl: partial?.baseUrl ?? 'https://api.deepseek.com/v1',
    apiKey: partial?.apiKey ?? '',
    model: partial?.model ?? 'deepseek-chat',
    extraHeaders: partial?.extraHeaders ?? '',
  };
}

function normalizeProfile(raw: Partial<AiProfile>, fallbackId?: string): AiProfile | null {
  if (!raw?.baseUrl || !raw?.model) return null;
  return {
    id: raw.id || fallbackId || crypto.randomUUID(),
    name: raw.name || raw.model,
    baseUrl: raw.baseUrl,
    apiKey: raw.apiKey || '',
    model: raw.model,
    extraHeaders: raw.extraHeaders || '',
  };
}

export function loadAiStore(): AiStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { profiles: [], activeId: null };
    const parsed = JSON.parse(raw) as Partial<AiStore> & Partial<AiProfile>;
    if (Array.isArray(parsed.profiles)) {
      const profiles = parsed.profiles
        .map((item, index) => normalizeProfile(item, `profile-${index}`))
        .filter((item): item is AiProfile => Boolean(item));
      const activeId =
        (parsed.activeId && profiles.some((item) => item.id === parsed.activeId)
          ? parsed.activeId
          : profiles[0]?.id) ?? null;
      return { profiles, activeId };
    }
    const migrated = normalizeProfile(parsed, 'migrated');
    if (!migrated) return { profiles: [], activeId: null };
    return { profiles: [migrated], activeId: migrated.id };
  } catch {
    return { profiles: [], activeId: null };
  }
}

export function saveAiStore(store: AiStore): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
}

export function getActiveProfile(store: AiStore): AiProfile | null {
  return (
    store.profiles.find((item) => item.id === store.activeId) ??
    store.profiles[0] ??
    null
  );
}

function buildPrompt(video: BiliVideo, analysis: CommentAnalysis): string {
  const samples = [...analysis.analyzed]
    .sort((a, b) => b.like - a.like)
    .slice(0, 40)
    .map((comment, index) => {
      const text = comment.message.replace(/\s+/g, ' ').slice(0, 120);
      return `${index + 1}. [赞 ${comment.like}] ${text}`;
    })
    .join('\n');

  return [
    '请基于以下 B 站视频信息和评论样本，总结评论区的真实风向。',
    '',
    `视频标题：${video.title}`,
    `UP 主：${video.owner.name}`,
    `分区：${video.tname}`,
    `标签：${video.tags.join('、') || '无'}`,
    `简介：${video.desc.slice(0, 300) || '无'}`,
    `统计：播放 ${video.stat.view}，点赞 ${video.stat.like}，评论 ${video.stat.reply}`,
    `规则模型结果：好评 ${analysis.sentiment.pos} 条，中立 ${analysis.sentiment.neu} 条，差评 ${analysis.sentiment.neg} 条，争议指数 ${analysis.controversy}/100`,
    '',
    '评论样本（按点赞排序）：',
    samples || '（无评论）',
    '',
    '输出要求：',
    '1. 先用一句话给出整体结论；',
    '2. 再分点说明主要好评点、主要批评点，以及玩梗/情绪/争议特征；',
    '3. 总共 200-300 字，中文，不要用 markdown 标题；',
    '4. 只基于给定样本，不要编造视频内容或数据；',
    '5. 如果样本量不足以判断，要明确说明。',
  ].join('\n');
}

const SYSTEM_PROMPT =
  '你是中文视频社区（B站）的舆情分析师，擅长从评论样本里读出真实风向。只基于给定材料，不编造。';

async function readAiResponse(response: Response): Promise<string> {
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(json?.error || `AI 接口请求失败（HTTP ${response.status}）`);
  }
  if (!json?.text) {
    throw new Error('AI 接口没有返回内容');
  }
  return String(json.text).trim();
}

export async function fetchServerProfiles(token: string): Promise<AiProfile[]> {
  const response = await fetch(apiUrl('/api/llm/profiles'), {
    headers: { 'X-Access-Token': token },
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(json?.error || '读取模型列表失败');
  }
  const list = Array.isArray(json?.profiles) ? json.profiles : [];
  return list.map((item: { id: string; name?: string; model: string }) => ({
    id: item.id,
    name: item.name || item.model,
    model: item.model,
    baseUrl: '',
    apiKey: '',
    extraHeaders: '',
  }));
}

export async function generateAiSummary(
  profile: AiProfile,
  video: BiliVideo,
  analysis: CommentAnalysis,
): Promise<string> {
  const response = await fetch(apiUrl('/api/llm'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      baseUrl: profile.baseUrl,
      apiKey: profile.apiKey,
      model: profile.model,
      extraHeaders: profile.extraHeaders,
      system: SYSTEM_PROMPT,
      prompt: buildPrompt(video, analysis),
    }),
  });
  return readAiResponse(response);
}

export async function generateServerSummary(
  profileId: string,
  token: string,
  video: BiliVideo,
  analysis: CommentAnalysis,
): Promise<string> {
  const response = await fetch(apiUrl('/api/llm'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Access-Token': token,
    },
    body: JSON.stringify({
      profileId,
      system: SYSTEM_PROMPT,
      prompt: buildPrompt(video, analysis),
    }),
  });
  return readAiResponse(response);
}
