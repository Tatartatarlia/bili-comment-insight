import { useEffect, useState } from 'react';
import type { AiProfile, AiStore } from '../lib/ai';
import { createProfile } from '../lib/ai';
import { IconClose, IconPlus, IconSparkles, IconTrash } from './Icons';

interface AiDialogProps {
  open: boolean;
  initial: AiStore;
  onClose: () => void;
  onSave: (store: AiStore) => void;
  onSaveAndGenerate: (store: AiStore) => void;
  serverMode?: boolean;
  accessToken?: string;
  onServerCommit?: (
    token: string,
    profileId: string | null,
    generate: boolean,
  ) => Promise<void>;
}

function profileLabel(profile: AiProfile, index: number) {
  return profile.name.trim() || profile.model.trim() || `接口 ${index + 1}`;
}

export function AiDialog({
  open,
  initial,
  onClose,
  onSave,
  onSaveAndGenerate,
  serverMode = false,
  accessToken = '',
  onServerCommit,
}: AiDialogProps) {
  const [profiles, setProfiles] = useState<AiProfile[]>(initial.profiles);
  const [activeId, setActiveId] = useState<string | null>(initial.activeId);
  const [token, setToken] = useState(accessToken);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const next = serverMode
      ? initial.profiles
      : initial.profiles.length > 0
        ? initial.profiles
        : [createProfile()];
    setProfiles(next);
    setActiveId(initial.activeId ?? next[0]?.id ?? null);
    setToken(accessToken);
    setError('');
    setBusy(false);
  }, [open, initial, serverMode, accessToken]);

  if (!open) return null;

  const active =
    profiles.find((item) => item.id === activeId) ?? profiles[0] ?? null;

  const patchActive = (patch: Partial<AiProfile>) => {
    if (!active) return;
    setProfiles((current) =>
      current.map((item) => (item.id === active.id ? { ...item, ...patch } : item)),
    );
  };

  const addProfile = () => {
    const next = createProfile({
      name: `接口 ${profiles.length + 1}`,
      baseUrl: '',
      model: '',
      apiKey: '',
    });
    setProfiles((current) => [...current, next]);
    setActiveId(next.id);
    setError('');
  };

  const removeActive = () => {
    if (!active) return;
    const next = profiles.filter((item) => item.id !== active.id);
    setProfiles(next);
    setActiveId(next[0]?.id ?? null);
  };

  const validate = (): AiStore | null => {
    if (profiles.length === 0) {
      return { profiles: [], activeId: null };
    }
    for (const [index, profile] of profiles.entries()) {
      if (!profile.baseUrl.trim() || !profile.model.trim()) {
        setError(`「${profileLabel(profile, index)}」需要填写接口地址和模型名`);
        setActiveId(profile.id);
        return null;
      }
      if (!/^https?:\/\//i.test(profile.baseUrl.trim())) {
        setError(`「${profileLabel(profile, index)}」的地址必须以 http(s):// 开头`);
        setActiveId(profile.id);
        return null;
      }
    }
    const cleaned = profiles.map((profile, index) => ({
      ...profile,
      name: profile.name.trim() || profile.model.trim() || `接口 ${index + 1}`,
      baseUrl: profile.baseUrl.trim().replace(/\/+$/, ''),
      model: profile.model.trim(),
      apiKey: profile.apiKey.trim(),
      extraHeaders: profile.extraHeaders.trim(),
    }));
    return {
      profiles: cleaned,
      activeId:
        (activeId && cleaned.some((item) => item.id === activeId)
          ? activeId
          : cleaned[0]?.id) ?? null,
    };
  };

  const commitServer = async (generate: boolean) => {
    if (!token.trim()) {
      setError('请填写访问口令');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onServerCommit?.(token.trim(), activeId, generate);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '口令校验失败');
      setBusy(false);
    }
  };

  const save = (generate: boolean) => {
    const store = validate();
    if (!store) return;
    if (generate) {
      if (store.profiles.length === 0) {
        setError('请先添加至少一个接口');
        return;
      }
      onSaveAndGenerate(store);
      return;
    }
    onSave(store);
  };

  return (
    <div className="modal-mask" role="dialog" aria-modal="true">
      <div className="modal modal--wide">
        <header className="modal__head">
          <div>
            <h3>{serverMode ? 'AI 访问口令' : 'AI 接口配置'}</h3>
            <p>
              {serverMode
                ? '模型 Key 只放在服务端。这里填写访问口令，用来选择已经配好的模型'
                : '可添加任意数量的 OpenAI 兼容接口，生成时选用其中一个'}
            </p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="关闭">
            <IconClose size={18} />
          </button>
        </header>

        <div className="modal__body">
          <div className="profile-list">
            {profiles.map((profile, index) => (
              <button
                key={profile.id}
                type="button"
                className={`profile-chip${profile.id === active?.id ? ' is-active' : ''}`}
                onClick={() => setActiveId(profile.id)}
              >
                {profileLabel(profile, index)}
              </button>
            ))}
            {!serverMode && (
              <button type="button" className="profile-chip profile-chip--add" onClick={addProfile}>
                <IconPlus size={14} />
                添加接口
              </button>
            )}
          </div>

          {serverMode && (
            <label className="field">
              <span>访问口令</span>
              <input
                type="password"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                placeholder="部署时设置的 ACCESS_TOKEN"
                autoComplete="current-password"
                spellCheck={false}
              />
            </label>
          )}

          {!serverMode && active ? (
            <>
              <label className="field">
                <span>显示名称</span>
                <input
                  value={active.name}
                  onChange={(event) => patchActive({ name: event.target.value })}
                  placeholder="例如 DeepSeek / 家里的 Ollama"
                  spellCheck={false}
                />
              </label>
              <label className="field">
                <span>接口地址</span>
                <input
                  value={active.baseUrl}
                  onChange={(event) => patchActive({ baseUrl: event.target.value })}
                  placeholder="https://api.deepseek.com/v1"
                  spellCheck={false}
                />
              </label>
              <label className="field">
                <span>模型名</span>
                <input
                  value={active.model}
                  onChange={(event) => patchActive({ model: event.target.value })}
                  placeholder="deepseek-chat / gpt-4o-mini / llama3"
                  spellCheck={false}
                />
              </label>
              <label className="field">
                <span>API Key（本地接口可留空）</span>
                <input
                  type="password"
                  value={active.apiKey}
                  onChange={(event) => patchActive({ apiKey: event.target.value })}
                  placeholder="sk-... 或不填"
                  spellCheck={false}
                />
              </label>
              <label className="field">
                <span>额外请求头（可选，每行一条 Key: Value）</span>
                <textarea
                  className="field__textarea"
                  value={active.extraHeaders}
                  onChange={(event) => patchActive({ extraHeaders: event.target.value })}
                  placeholder={'HTTP-Referer: http://localhost:5173\nX-Title: bili-comment-insight'}
                  spellCheck={false}
                  rows={3}
                />
              </label>
            </>
          ) : serverMode && profiles.length === 0 ? (
            <p className="modal__note">填写口令后点「载入模型」。列表里只有名称，没有 Key。</p>
          ) : null}

          <p className="modal__note">
            {serverMode
              ? '口令只留在这次浏览器会话里，不会写进网页源码。模型 Key 不会下发到浏览器。'
              : '配置只保存在当前浏览器。请求经本地 /api/llm 转发到你填的地址。开发环境用 npm run dev，自建服务用 npm start。'}
          </p>
          {error && <p className="error-inline">{error}</p>}
        </div>

        <footer className="modal__foot">
          {!serverMode && active && profiles.length > 0 && (
            <button type="button" className="button button--ghost" onClick={removeActive}>
              <IconTrash size={14} />
              删除当前
            </button>
          )}
          <span className="modal__foot-spacer" />
          <button type="button" className="button button--ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button
            type="button"
            className="button button--ghost"
            onClick={() => (serverMode ? void commitServer(false) : save(false))}
            disabled={busy}
          >
            {serverMode ? '载入模型' : '仅保存'}
          </button>
          <button
            type="button"
            className="button button--primary"
            onClick={() => (serverMode ? void commitServer(true) : save(true))}
            disabled={busy}
          >
            <IconSparkles size={15} />
            {serverMode ? '载入并生成' : '保存并生成'}
          </button>
        </footer>
      </div>
    </div>
  );
}
