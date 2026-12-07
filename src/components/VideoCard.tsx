import { useState } from 'react';
import type { BiliVideo } from '../types';
import { formatCount, formatDate, formatDuration } from '../lib/format';
import {
  IconCoin,
  IconComment,
  IconEye,
  IconExternal,
  IconStar,
  IconThumbUp,
} from './Icons';

interface VideoCardProps {
  video: BiliVideo;
}

export function VideoCard({ video }: VideoCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);
  const url = `https://www.bilibili.com/video/${video.bvid}`;
  const desc = video.desc?.trim() || '';
  const hasDesc = desc.replace(/[-—–_=~·.。\s]/g, '').length > 0;
  const longDesc = desc.length > 120;

  return (
    <article className="video-card">
      <a
        className="video-card__cover"
        href={url}
        target="_blank"
        rel="noreferrer"
        aria-label={`在 B 站打开：${video.title}`}
      >
        {coverFailed ? (
          <div className="video-card__cover-fallback">封面加载失败</div>
        ) : (
          <img
            src={video.pic}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setCoverFailed(true)}
          />
        )}
        <span className="video-card__duration">{formatDuration(video.duration)}</span>
        <span className="video-card__cover-hover">
          <IconExternal size={16} /> 去 B 站看
        </span>
      </a>

      <div className="video-card__body">
        <div className="video-card__topline">
          {video.tname ? (
            <span className="chip chip--pink">{video.tname}</span>
          ) : null}
          <span className="video-card__date">{formatDate(video.pubdate)} 发布</span>
        </div>

        <h1 className="video-card__title">
          <a href={url} target="_blank" rel="noreferrer">
            {video.title}
          </a>
        </h1>

        <div className="video-card__author">
          <img
            className="avatar avatar--sm"
            src={video.owner.face}
            alt=""
            referrerPolicy="no-referrer"
            onError={(event) => {
              event.currentTarget.style.visibility = 'hidden';
            }}
          />
          <span className="video-card__author-name">{video.owner.name}</span>
          <span className="video-card__mid">UID {video.owner.mid}</span>
        </div>

        <div className="video-card__stats">
          <span>
            <IconEye size={15} /> {formatCount(video.stat.view)}
          </span>
          <span>
            <IconComment size={15} /> {formatCount(video.stat.reply)}
          </span>
          <span>
            <IconThumbUp size={15} /> {formatCount(video.stat.like)}
          </span>
          <span>
            <IconCoin size={15} /> {formatCount(video.stat.coin)}
          </span>
          <span>
            <IconStar size={15} /> {formatCount(video.stat.favorite)}
          </span>
        </div>

        {hasDesc && (
          <p className={`video-card__desc${expanded ? ' is-expanded' : ''}`}>
            {desc}
          </p>
        )}
        {hasDesc && longDesc && (
          <button
            className="link-button"
            type="button"
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? '收起简介' : '展开完整简介'}
          </button>
        )}

        {video.tags.length > 0 && (
          <div className="video-card__tags">
            {video.tags.map((tag) => (
              <span className="tag" key={tag}>
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}
