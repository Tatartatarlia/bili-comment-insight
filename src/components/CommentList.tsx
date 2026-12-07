import { useEffect, useMemo, useState } from 'react';
import type { AnalyzedComment, CommentAnalysis, Sentiment } from '../types';
import { SENTIMENT_LABELS, TYPE_LABELS } from '../lib/analyze';
import { downloadFile, formatCount, formatRelative, truncate } from '../lib/format';
import { IconComment, IconDownload, IconSearch, IconThumbUp } from './Icons';

interface CommentListProps {
  analysis: CommentAnalysis;
  bvid: string;
  query: string;
  onQueryChange: (query: string) => void;
}

const SENTIMENT_CLASS: Record<Sentiment, string> = {
  pos: 'is-pos',
  neu: 'is-neu',
  neg: 'is-neg',
};

function Avatar({ comment }: { comment: AnalyzedComment }) {
  const [failed, setFailed] = useState(false);
  if (!comment.face || failed) {
    return (
      <span className="avatar avatar--fallback">
        {comment.uname.slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return (
    <img
      className="avatar"
      src={comment.face}
      alt=""
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

function CommentItem({ comment }: { comment: AnalyzedComment }) {
  const [expanded, setExpanded] = useState(false);
  const long = comment.message.length > 180;
  const text =
    long && !expanded ? `${comment.message.slice(0, 180)}…` : comment.message;

  return (
    <li className="comment">
      <Avatar comment={comment} />
      <div className="comment__body">
        <div className="comment__head">
          <span className="comment__name">{comment.uname}</span>
          <span className={`level level--${Math.min(6, comment.level)}`}>
            LV{comment.level}
          </span>
          <span className="comment__time" title={new Date(comment.ctime * 1000).toLocaleString()}>
            {formatRelative(comment.ctime)}
          </span>
          {comment.location && (
            <span className="comment__location">{comment.location}</span>
          )}
        </div>

        <p className="comment__text">{text}</p>
        {long && (
          <button
            type="button"
            className="link-button"
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? '收起' : '展开'}
          </button>
        )}

        {comment.replies && comment.replies.length > 0 && (
          <ul className="comment__replies">
            {comment.replies.map((reply) => (
              <li key={reply.rpid}>
                <b>{reply.uname}</b>：{truncate(reply.message, 90)}
              </li>
            ))}
          </ul>
        )}

        <div className="comment__foot">
          <span className="comment__stat">
            <IconThumbUp size={14} /> {formatCount(comment.like)}
          </span>
          <span className="comment__stat">
            <IconComment size={14} /> {formatCount(comment.rcount)}
          </span>
          <span className={`pill ${SENTIMENT_CLASS[comment.sentiment]}`}>
            {SENTIMENT_LABELS[comment.sentiment]}
          </span>
          <span className="pill pill--type">{TYPE_LABELS[comment.type]}</span>
        </div>
      </div>
    </li>
  );
}

export function CommentList({
  analysis,
  bvid,
  query,
  onQueryChange,
}: CommentListProps) {
  const [filter, setFilter] = useState<'all' | Sentiment>('all');
  const [sort, setSort] = useState<'hot' | 'new'>('hot');
  const [visible, setVisible] = useState(40);

  useEffect(() => {
    setVisible(40);
  }, [filter, query, sort]);

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    let list = analysis.analyzed;
    if (filter !== 'all') {
      list = list.filter((comment) => comment.sentiment === filter);
    }
    if (keyword) {
      list = list.filter(
        (comment) =>
          comment.message.toLowerCase().includes(keyword) ||
          comment.uname.toLowerCase().includes(keyword),
      );
    }
    return [...list].sort((a, b) =>
      sort === 'hot' ? b.like - a.like : b.ctime - a.ctime,
    );
  }, [analysis, filter, query, sort]);

  const exportCsv = () => {
    const header = ['用户', 'UID', '时间', '点赞', '回复数', '情绪', '类型', 'IP属地', '内容'];
    const rows = filtered.map((comment) => [
      comment.uname,
      comment.mid,
      new Date(comment.ctime * 1000).toLocaleString('zh-CN'),
      comment.like,
      comment.rcount,
      SENTIMENT_LABELS[comment.sentiment],
      TYPE_LABELS[comment.type],
      comment.location ?? '',
      comment.message.replace(/\r?\n/g, ' '),
    ]);
    const csv = [header, ...rows]
      .map((row) =>
        row
          .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
          .join(','),
      )
      .join('\n');
    downloadFile(`bili-comments-${bvid}.csv`, `\uFEFF${csv}`, 'text/csv;charset=utf-8');
  };

  const tabs: { key: 'all' | Sentiment; label: string; count: number }[] = [
    { key: 'all', label: '全部', count: analysis.total },
    { key: 'pos', label: '好评', count: analysis.sentiment.pos },
    { key: 'neu', label: '中立', count: analysis.sentiment.neu },
    { key: 'neg', label: '差评', count: analysis.sentiment.neg },
  ];

  return (
    <section className="comments">
      <div className="comments__head">
        <div>
          <h2>评论区</h2>
          <p>
            共 {analysis.total} 条样本
            {query.trim() && `，匹配「${query.trim()}」${filtered.length} 条`}
          </p>
        </div>
        <div className="comments__tools">
          <label className="input-inline">
            <IconSearch size={15} />
            <input
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="搜索评论或用户"
            />
          </label>
          <select
            className="select"
            value={sort}
            onChange={(event) => setSort(event.target.value as 'hot' | 'new')}
            aria-label="排序方式"
          >
            <option value="hot">按热度</option>
            <option value="new">按时间</option>
          </select>
          <button type="button" className="button button--ghost" onClick={exportCsv}>
            <IconDownload size={15} /> 导出 CSV
          </button>
        </div>
      </div>

      <div className="filter-tabs">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={`filter-tab${filter === tab.key ? ' is-active' : ''}`}
            onClick={() => setFilter(tab.key)}
          >
            {tab.label}
            <span>{tab.count}</span>
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="empty">
          <p>没有匹配的评论。</p>
          <button
            type="button"
            className="button button--ghost"
            onClick={() => {
              setFilter('all');
              onQueryChange('');
            }}
          >
            清除筛选
          </button>
        </div>
      ) : (
        <>
          <ul className="comment-list">
            {filtered.slice(0, visible).map((comment) => (
              <CommentItem key={comment.rpid} comment={comment} />
            ))}
          </ul>
          {visible < filtered.length && (
            <button
              type="button"
              className="load-more"
              onClick={() => setVisible((value) => value + 40)}
            >
              加载更多（剩余 {filtered.length - visible} 条）
            </button>
          )}
        </>
      )}
    </section>
  );
}
