import { useCallback, useEffect, useRef, useState } from 'react';
import type { BiliVideo, CommentAnalysis, FetchProgress } from './types';
import { analyzeComments } from './lib/analyze';
import { fetchComments, fetchVideo, resolveShortUrl } from './lib/bili';
import { describeInputError, parseVideoInput } from './lib/parse';
import {
  fetchServerProfiles,
  generateAiSummary,
  generateServerSummary,
  getActiveProfile,
  loadAiStore,
  saveAiStore,
} from './lib/ai';
import type { AiProfile, AiStore } from './lib/ai';
import { serverAiMode } from './lib/endpoint';
import { SearchBar } from './components/SearchBar';
import { VideoCard } from './components/VideoCard';
import { InsightPanel } from './components/InsightPanel';
import { CommentList } from './components/CommentList';
import { AiDialog } from './components/AiDialog';
import { IconAlert, IconHome, IconPlay, IconSparkles, IconThumbUp } from './components/Icons';

const EXAMPLES = ['BV1GJ411x7h7'];

export default function App() {
  const [input, setInput] = useState('');
  const [pages, setPages] = useState(8);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready'>('idle');
  const [error, setError] = useState('');
  const [video, setVideo] = useState<BiliVideo | null>(null);
  const [analysis, setAnalysis] = useState<CommentAnalysis | null>(null);
  const [progress, setProgress] = useState<FetchProgress | null>(null);
  const [query, setQuery] = useState('');

  const [aiStore, setAiStore] = useState<AiStore>(() =>
    serverAiMode ? { profiles: [], activeId: null } : loadAiStore(),
  );
  const [accessToken, setAccessToken] = useState(() => {
    if (!serverAiMode) return '';
    try {
      return sessionStorage.getItem('bili-comment-insight.access') || '';
    } catch {
      return '';
    }
  });
  const [aiOpen, setAiOpen] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSummary, setAiSummary] = useState('');
  const [aiError, setAiError] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const [lastInput, setLastInput] = useState('');

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (!serverAiMode || !accessToken) return;
    let cancelled = false;
    fetchServerProfiles(accessToken)
      .then((profiles) => {
        if (cancelled) return;
        setAiStore((current) => ({
          profiles,
          activeId:
            current.activeId && profiles.some((item) => item.id === current.activeId)
              ? current.activeId
              : (profiles[0]?.id ?? null),
        }));
      })
      .catch(() => {
        /* 口令失效时留到弹窗里提示 */
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  const run = useCallback(
    async (raw: string) => {
      const parsed = parseVideoInput(raw);
      if (!parsed) {
        setError(describeInputError(raw));
        setStatus(video ? 'ready' : 'idle');
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLastInput(raw);
      setStatus('loading');
      setError('');
      setVideo(null);
      setAnalysis(null);
      setProgress({ page: 0, pages, fetched: 0 });
      setQuery('');
      setAiSummary('');
      setAiError('');

      try {
        let bvid = parsed.bvid;
        const aid = parsed.aid;

        if (parsed.shortUrl) {
          bvid = await resolveShortUrl(parsed.shortUrl);
        }

        const detail = await fetchVideo({ bvid, aid }, controller.signal);
        setVideo(detail);

        const result = await fetchComments(detail.aid, {
          pages,
          signal: controller.signal,
          onProgress: setProgress,
        });

        const insight = analyzeComments(
          result.comments,
          result.allCount,
          result.isEnd,
        );
        setAnalysis(insight);
        setStatus('ready');
        const shareUrl = new URL(window.location.href);
        shareUrl.searchParams.set('v', detail.bvid);
        window.history.replaceState(null, '', shareUrl);
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === 'AbortError') {
          return;
        }
        setError(caught instanceof Error ? caught.message : '加载失败，请稍后再试');
        setStatus('idle');
      }
    },
    [pages, video],
  );

  useEffect(() => {
    const initial = new URLSearchParams(window.location.search).get('v');
    if (!initial) return;
    setInput(initial);
    void run(initial);
    // 只在首次挂载时按 URL 参数自动分析
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = () => {
    void run(input);
  };

  const persistAi = (store: AiStore) => {
    saveAiStore(store);
    setAiStore(store);
  };

  const goHome = () => {
    abortRef.current?.abort();
    setStatus('idle');
    setError('');
    setVideo(null);
    setAnalysis(null);
    setProgress(null);
    setQuery('');
    setAiSummary('');
    setAiError('');
    setAiOpen(false);
    setInput('');
    setLastInput('');
    const url = new URL(window.location.href);
    url.searchParams.delete('v');
    const next = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(null, '', next);
  };

  const rememberToken = (token: string) => {
    setAccessToken(token);
    try {
      sessionStorage.setItem('bili-comment-insight.access', token);
    } catch {
      /* 隐私模式可能拒绝写入 */
    }
  };

  const runServerAi = async (profileId: string, token: string) => {
    if (!video || !analysis) return;
    setAiOpen(false);
    setAiLoading(true);
    setAiError('');
    setAiSummary('');
    try {
      const text = await generateServerSummary(profileId, token, video, analysis);
      setAiSummary(text);
    } catch (caught) {
      setAiError(caught instanceof Error ? caught.message : 'AI 解读失败');
    } finally {
      setAiLoading(false);
    }
  };

  const handleAiClick = () => {
    if (serverAiMode) {
      const profile = getActiveProfile(aiStore);
      if (!accessToken || !profile) {
        setAiOpen(true);
        return;
      }
      void runServerAi(profile.id, accessToken);
      return;
    }
    const profile = getActiveProfile(aiStore);
    if (!profile) {
      setAiOpen(true);
      return;
    }
    void runAi(profile);
  };

  const handleServerCommit = async (
    token: string,
    profileId: string | null,
    generate: boolean,
  ) => {
    const profiles = await fetchServerProfiles(token);
    if (profiles.length === 0) {
      throw new Error('服务端没有配置模型');
    }
    const activeId =
      profileId && profiles.some((item) => item.id === profileId)
        ? profileId
        : profiles[0].id;
    rememberToken(token);
    setAiStore({ profiles, activeId });
    setAiOpen(false);
    if (generate) await runServerAi(activeId, token);
  };

  const runAi = async (profile: AiProfile) => {
    if (!video || !analysis) return;
    setAiOpen(false);
    setAiLoading(true);
    setAiError('');
    setAiSummary('');
    try {
      const text = await generateAiSummary(profile, video, analysis);
      setAiSummary(text);
    } catch (caught) {
      setAiError(caught instanceof Error ? caught.message : 'AI 解读失败');
    } finally {
      setAiLoading(false);
    }
  };

  const handleAiSave = (store: AiStore) => {
    persistAi(store);
    setAiOpen(false);
  };

  const handleAiSaveAndGenerate = (store: AiStore) => {
    persistAi(store);
    const profile = getActiveProfile(store);
    if (profile) void runAi(profile);
    else setAiOpen(false);
  };

  const handleSelectProfile = (id: string) => {
    const next = { ...aiStore, activeId: id };
    if (serverAiMode) setAiStore(next);
    else persistAi(next);
  };

  const isLoading = status === 'loading';
  const showHero = !video && !isLoading;

  return (
    <div className="app">
      <div className="bg-glow bg-glow--pink" />
      <div className="bg-glow bg-glow--blue" />

      <header className="site-header">
        <button type="button" className="brand" onClick={goHome} title="回到首页">
          <span className="brand__mark">
            <IconPlay size={15} />
          </span>
          <div className="brand__text">
            <strong>评论风向仪</strong>
            <span>BILIBILI COMMENT INSIGHT</span>
          </div>
        </button>
        <div className="site-header__right">
          <span className="live-dot" />
          数据来自 B 站公开接口
        </div>
      </header>

      <main className="container">
        {showHero ? (
          <section className="hero">
            <div className="hero__content">
            <span className="hero__eyebrow">B 站评论区分析工具</span>
            <h1 className="hero__title">
              一条视频的口碑
              <br />
              <span>藏在评论里</span>
            </h1>
            <p className="hero__subtitle">
              粘贴视频链接或 BV 号，自动读取作者、简介、标签和评论区，
              算出情绪分布、讨论焦点与争议指数。
            </p>

            <SearchBar
              value={input}
              onChange={setInput}
              onSubmit={handleSubmit}
              loading={isLoading}
              pages={pages}
              onPagesChange={setPages}
            />

            <div className="hero__meta">
              <div className="hero__examples">
                试试：
                {EXAMPLES.map((example) => (
                  <button
                    key={example}
                    type="button"
                    onClick={() => {
                      setInput(example);
                      void run(example);
                    }}
                  >
                    {example}
                  </button>
                ))}
              </div>
              <span className="hero__hint">
                约 {pages * 20} 条样本 · 只读公开数据 · 不需要登录
              </span>
            </div>

            <div className="feature-row">
              <div className="feature">
                <IconSparkles size={18} />
                <div>
                  <strong>情绪与争议</strong>
                  <span>好评 / 中立 / 差评三段式，加争议指数</span>
                </div>
              </div>
              <div className="feature">
                <IconThumbUp size={18} />
                <div>
                  <strong>讨论焦点</strong>
                  <span>自动抽高频词，按情绪着色</span>
                </div>
              </div>
              <div className="feature">
                <IconAlert size={18} />
                <div>
                  <strong>样本透明</strong>
                  <span>明确标注覆盖率，不假装是全量</span>
                </div>
              </div>
            </div>
            </div>

            <div className="hero__visual" aria-hidden="true">
              <div className="mock-card">
                <div className="mock-card__head">
                  <span className="mock-card__dot" />
                  评论区风向
                  <span className="mock-card__badge">示例</span>
                </div>
                <div className="mock-card__verdict">口碑向好，玩梗为主</div>
                <div className="mock-bar">
                  <span className="mock-bar__pos" style={{ width: '62%' }} />
                  <span className="mock-bar__neu" style={{ width: '26%' }} />
                  <span className="mock-bar__neg" style={{ width: '12%' }} />
                </div>
                <div className="mock-stats">
                  <div>
                    <strong>62%</strong>
                    <span>好评</span>
                  </div>
                  <div>
                    <strong>26%</strong>
                    <span>中立</span>
                  </div>
                  <div>
                    <strong>12%</strong>
                    <span>差评</span>
                  </div>
                </div>
                <div className="mock-tags">
                  <span>剧情</span>
                  <span>作画</span>
                  <span>节奏</span>
                  <span>配乐</span>
                </div>
                <div className="mock-comments">
                  <div className="mock-comment">
                    <span className="mock-avatar mock-avatar--pink" />
                    <div>
                      <strong>高赞评论</strong>
                      <p>看到最后直接破防了，镜头语言太顶……</p>
                    </div>
                  </div>
                  <div className="mock-comment">
                    <span className="mock-avatar mock-avatar--blue" />
                    <div>
                      <strong>争议评论</strong>
                      <p>节奏确实有点拖，但瑕不掩瑜。</p>
                    </div>
                  </div>
                </div>
              </div>
              <div className="mock-float mock-float--one">争议指数 34</div>
              <div className="mock-float mock-float--two">160 条样本</div>
            </div>
          </section>
        ) : (
          <div className="search-strip">
            <button type="button" className="home-btn" onClick={goHome}>
              <IconHome size={15} />
              首页
            </button>
            <SearchBar
              value={input}
              onChange={setInput}
              onSubmit={handleSubmit}
              loading={status === 'loading'}
              pages={pages}
              onPagesChange={setPages}
              compact
            />
          </div>
        )}

        {error && (
          <div className="error-card">
            <IconAlert size={20} />
            <div>
              <strong>这次没跑通</strong>
              <p>{error}</p>
            </div>
            {lastInput && (
              <button
                type="button"
                className="button button--ghost"
                onClick={() => void run(lastInput)}
              >
                重试
              </button>
            )}
          </div>
        )}

        {status === 'loading' && (
          <div className="loading-card">
            <div className="loading-card__spinner" />
            <div className="loading-card__text">
              <strong>{video ? '正在抓取评论区…' : '正在获取视频信息…'}</strong>
              <span>
                {video
                  ? progress
                    ? `第 ${progress.page}/${progress.pages} 页 · 已拿到 ${progress.fetched} 条评论`
                    : '正在请求评论接口…'
                  : '正在解析链接并请求 B 站接口'}
              </span>
            </div>
            <div className="loading-card__bar">
              <div
                style={{
                  width: progress
                    ? `${Math.max(8, (progress.page / Math.max(1, progress.pages)) * 100)}%`
                    : '8%',
                }}
              />
            </div>
          </div>
        )}

        {video && <VideoCard video={video} />}

        <div>
          {analysis && (
            <InsightPanel
              analysis={analysis}
              onKeywordClick={(word) => setQuery(word)}
              onOpenAi={handleAiClick}
              onConfigure={() => setAiOpen(true)}
              aiSummary={aiSummary}
              aiLoading={aiLoading}
              aiError={aiError}
              aiProfiles={aiStore.profiles}
              aiActiveId={aiStore.activeId}
              onSelectProfile={handleSelectProfile}
              aiServerMode={serverAiMode}
            />
          )}
        </div>

        {analysis && (
          <CommentList
            analysis={analysis}
            bvid={video?.bvid ?? ''}
            query={query}
            onQueryChange={setQuery}
          />
        )}

        {!video && status !== 'loading' && (
          <p className="footnote">
            说明：评论样本按「热门」排序抓取，覆盖比例会明确标注；结论代表热门评论区的风向，
            不等同于全量评论。接口由 B 站公开 web 接口提供，若触发风控稍后重试即可。
          </p>
        )}
      </main>

      <footer className="site-footer">
        <span>BILIBILI COMMENT INSIGHT</span>
        <span>本地运行 · 不存储你的数据</span>
      </footer>

      <AiDialog
        open={aiOpen}
        initial={aiStore}
        onClose={() => setAiOpen(false)}
        onSave={handleAiSave}
        onSaveAndGenerate={handleAiSaveAndGenerate}
        serverMode={serverAiMode}
        accessToken={accessToken}
        onServerCommit={handleServerCommit}
      />
    </div>
  );
}
