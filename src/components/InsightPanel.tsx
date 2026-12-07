import type { CommentAnalysis, CommentType, TrendPoint } from '../types';
import type { AiProfile } from '../lib/ai';
import { TYPE_LABELS } from '../lib/analyze';
import { formatCount, pct } from '../lib/format';
import { IconSettings, IconSparkles } from './Icons';

interface InsightPanelProps {
  analysis: CommentAnalysis;
  onKeywordClick: (word: string) => void;
  onOpenAi: () => void;
  onConfigure: () => void;
  aiSummary: string;
  aiLoading: boolean;
  aiError: string;
  aiProfiles: AiProfile[];
  aiActiveId: string | null;
  onSelectProfile: (id: string) => void;
  aiServerMode?: boolean;
}

function Gauge({ value }: { value: number }) {
  const radius = 48;
  const circumference = 2 * Math.PI * radius;
  const arc = (Math.min(100, Math.max(0, value)) / 100) * circumference;

  return (
    <div className="gauge">
      <svg viewBox="0 0 120 120" className="gauge__svg">
        <defs>
          <linearGradient id="gaugeGradient" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#4cc9f0" />
            <stop offset="55%" stopColor="#fb7299" />
            <stop offset="100%" stopColor="#ff9f6e" />
          </linearGradient>
        </defs>
        <circle
          cx="60"
          cy="60"
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.07)"
          strokeWidth="9"
        />
        {arc > 1 && (
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke="url(#gaugeGradient)"
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={`${arc} ${circumference}`}
            transform="rotate(-90 60 60)"
          />
        )}
      </svg>
      <div className="gauge__value">
        {value}
        <span>/100</span>
      </div>
    </div>
  );
}

function trendUnit(points: TrendPoint[]): { unit: string; grain: string } {
  const label = points[0]?.label ?? '';
  if (label.includes(':')) return { unit: '个小时段', grain: '按小时聚合' };
  if (/^\d{4}-\d{2}$/.test(label)) return { unit: '个月', grain: '按月聚合' };
  return { unit: '天', grain: '按天聚合' };
}

function TrendChart({ points }: { points: TrendPoint[] }) {
  if (!points.length) {
    return <p className="muted">没有可用的时间数据。</p>;
  }

  if (points.length === 1) {
    return (
      <div className="trend-single">
        <strong>{points[0].count}</strong>
        <span>条评论集中在 {points[0].label}</span>
      </div>
    );
  }

  const max = Math.max(...points.map((point) => point.count));
  const first = points[0].label;
  const last = points[points.length - 1].label;
  const peak = points.reduce((best, point) =>
    point.count > best.count ? point : best,
  );

  return (
    <div className={`trend${points.length <= 12 ? ' trend--sparse' : ''}`}>
      <div className="trend__bars">
        {points.map((point) => {
          const height = Math.max(8, Math.round((point.count / max) * 100));
          const tone =
            point.score > 0.15 ? 'is-pos' : point.score < -0.15 ? 'is-neg' : 'is-neu';
          return (
            <div
              className="trend__col"
              key={point.label}
              title={`${point.label} · ${point.count} 条 · 情绪 ${point.score.toFixed(2)}`}
            >
              <div
                className={`trend__bar ${tone}`}
                style={{ height: `${height}%` }}
              />
            </div>
          );
        })}
      </div>
      {points.length <= 12 ? (
        <div className="trend__axis trend__axis--each">
          {points.map((point) => (
            <span className="trend__tick" key={point.label}>
              {point.label}
            </span>
          ))}
        </div>
      ) : (
        <div className="trend__axis">
          <span>{first}</span>
          <span className="trend__peak">峰值 {peak.label} · {peak.count} 条</span>
          <span>{last}</span>
        </div>
      )}
    </div>
  );
}

export function InsightPanel({
  analysis,
  onKeywordClick,
  onOpenAi,
  onConfigure,
  aiSummary,
  aiLoading,
  aiError,
  aiProfiles,
  aiActiveId,
  onSelectProfile,
  aiServerMode = false,
}: InsightPanelProps) {
  const {
    total,
    allCount,
    coverage,
    sentiment,
    avgScore,
    controversy,
    keywords,
    types,
    trend,
    verdict,
    vibe,
    summary,
    highlights,
  } = analysis;

  const posPct = pct(sentiment.pos, total);
  const neuPct = pct(sentiment.neu, total);
  const negPct = pct(sentiment.neg, total);
  const avgDisplay =
    Math.abs(avgScore) < 0.005
      ? '0.00'
      : `${avgScore > 0 ? '+' : ''}${avgScore.toFixed(2)}`;

  const typeEntries = (Object.keys(types) as CommentType[])
    .map((key) => ({ key, value: types[key] }))
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value);

  const topType = typeEntries[0]?.key ?? 'other';
  const maxType = typeEntries[0]?.value ?? 1;

  const maxKeyword = Math.max(...keywords.map((item) => item.count), 1);
  const minKeyword = Math.min(...keywords.map((item) => item.count), maxKeyword);

  return (
    <section className="insight">
      <div className="verdict-card">
        <div className="verdict-card__main">
          <span className="section-eyebrow">评论区风向</span>
          <h2>{verdict}</h2>
          <p className="verdict-card__vibe">
            {vibe}
            <span className="dot" />
            {formatCount(total)} 条样本
            {allCount > 0 && (
              <>
                <span className="dot" />
                覆盖全站 {coverage}%
              </>
            )}
          </p>
        </div>
        <div className="verdict-card__gauge">
          <Gauge value={controversy} />
          <span className="verdict-card__gauge-label">争议指数</span>
        </div>
      </div>

      <div className="sentiment-card">
        <div className="sentiment-card__head">
          <span>情绪分布</span>
          <span className="sentiment-card__avg">
            平均情绪 {avgDisplay}
          </span>
        </div>
        <div className="sentiment-bar">
          <div
            className="sentiment-bar__seg sentiment-bar__seg--pos"
            style={{ width: `${posPct}%` }}
            title={`好评 ${sentiment.pos} 条`}
          />
          <div
            className="sentiment-bar__seg sentiment-bar__seg--neu"
            style={{ width: `${neuPct}%` }}
            title={`中立 ${sentiment.neu} 条`}
          />
          <div
            className="sentiment-bar__seg sentiment-bar__seg--neg"
            style={{ width: `${negPct}%` }}
            title={`差评 ${sentiment.neg} 条`}
          />
        </div>
        <div className="sentiment-legend">
          <span>
            <i className="legend-dot legend-dot--pos" />
            好评 <b>{posPct}%</b> · {sentiment.pos} 条
          </span>
          <span>
            <i className="legend-dot legend-dot--neu" />
            中立 <b>{neuPct}%</b> · {sentiment.neu} 条
          </span>
          <span>
            <i className="legend-dot legend-dot--neg" />
            差评 <b>{negPct}%</b> · {sentiment.neg} 条
          </span>
        </div>
      </div>

      <div className="stat-grid">
        <div className="stat-card">
          <span className="stat-card__label">样本评论</span>
          <strong className="stat-card__value">{formatCount(total)}</strong>
          <span className="stat-card__sub">
            {allCount ? `全站约 ${formatCount(allCount)} 条` : '已抓到末尾'}
          </span>
        </div>
        <div className="stat-card">
          <span className="stat-card__label">样本覆盖</span>
          <strong className="stat-card__value">{coverage}%</strong>
          <span className="stat-card__sub">热门排序取样</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__label">主导表达</span>
          <strong className="stat-card__value stat-card__value--text">
            {TYPE_LABELS[topType]}
          </strong>
          <span className="stat-card__sub">
            占 {pct(types[topType], total)}%
          </span>
        </div>
        <div className="stat-card">
          <span className="stat-card__label">讨论时段</span>
          <strong className="stat-card__value stat-card__value--text">
            {trend.length > 1
              ? `${trend.length} ${trendUnit(trend).unit}`
              : trend[0]?.label ?? '—'}
          </strong>
          <span className="stat-card__sub">
            {trend.length > 1 ? trendUnit(trend).grain : '集中在同一时段'}
          </span>
        </div>
      </div>

      <div className="insight-grid">
        <article className="panel panel--keywords">
          <header className="panel__head">
            <h3>讨论焦点</h3>
            <span className="panel__hint">点击词条筛选评论</span>
          </header>
          {keywords.length ? (
            <div className="keyword-cloud">
              {keywords.map((item) => {
                const size =
                  13 + ((item.count - minKeyword) / Math.max(1, maxKeyword - minKeyword)) * 9;
                const tone =
                  item.sentiment > 0.15
                    ? 'is-pos'
                    : item.sentiment < -0.15
                      ? 'is-neg'
                      : 'is-neu';
                return (
                  <button
                    type="button"
                    key={item.word}
                    className={`keyword ${tone}`}
                    style={{ fontSize: `${Math.round(size)}px` }}
                    onClick={() => onKeywordClick(item.word)}
                    title={`出现 ${item.count} 次，情绪 ${item.sentiment.toFixed(2)}`}
                  >
                    {item.word}
                    <sup>{item.count}</sup>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="muted">样本里还没有形成明显的高频词。</p>
          )}
        </article>

        <article className="panel">
          <header className="panel__head">
            <h3>表达类型</h3>
            <span className="panel__hint">按评论语义粗分</span>
          </header>
          <div className="type-bars">
            {typeEntries.map((item) => (
              <div className="type-bar" key={item.key}>
                <span className="type-bar__label">{TYPE_LABELS[item.key]}</span>
                <div className="type-bar__track">
                  <div
                    className="type-bar__fill"
                    style={{ width: `${(item.value / maxType) * 100}%` }}
                  />
                </div>
                <span className="type-bar__value">
                  {pct(item.value, total)}%
                </span>
              </div>
            ))}
          </div>
        </article>

        <article className="panel panel--trend">
          <header className="panel__head">
            <h3>讨论热度</h3>
            <span className="panel__hint">柱高 = 评论量，颜色 = 情绪</span>
          </header>
          <TrendChart points={trend} />
        </article>
      </div>

      <article className="panel panel--summary">
        <header className="panel__head">
          <h3>风向解读</h3>
          <span className="badge-soft">规则模型 · 本地计算</span>
        </header>
        <p className="summary-text">{summary}</p>
        {highlights.length > 0 && (
          <ul className="highlights">
            {highlights.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}

        <div className="ai-block">
          <div className="ai-block__head">
            <div>
              <strong>AI 深度解读</strong>
              <p>
                {aiServerMode
                  ? '使用服务端已配置的模型。页面只保存访问口令，不接触模型 Key。'
                  : '把视频信息和评论样本交给大模型，生成更自然的风向总结。可配置任意数量的 OpenAI 兼容接口。'}
              </p>
            </div>
            <div className="ai-block__actions">
              {aiProfiles.length > 0 && (
                <label className="ai-model-select">
                  <span className="sr-only">选择模型</span>
                  <select
                    value={aiActiveId ?? aiProfiles[0]?.id ?? ''}
                    onChange={(event) => onSelectProfile(event.target.value)}
                    disabled={aiLoading}
                    aria-label="选择 AI 接口"
                  >
                    {aiProfiles.map((profile) => (
                      <option key={profile.id} value={profile.id}>
                        {profile.name || profile.model}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                type="button"
                className="button button--ghost"
                onClick={onConfigure}
                title="配置接口"
              >
                <IconSettings size={15} />
              </button>
              <button
                type="button"
                className="button button--primary"
                onClick={onOpenAi}
                disabled={aiLoading}
              >
                <IconSparkles size={15} />
                {aiLoading
                  ? '生成中…'
                  : aiProfiles.length > 0
                    ? '生成 AI 解读'
                    : '配置并生成'}
              </button>
            </div>
          </div>
          {aiError && <p className="error-inline">{aiError}</p>}
          {aiSummary && <div className="ai-summary">{aiSummary}</div>}
        </div>
      </article>
    </section>
  );
}
