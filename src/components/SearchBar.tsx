import { IconSearch } from './Icons';

interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  loading: boolean;
  pages: number;
  onPagesChange: (pages: number) => void;
  compact?: boolean;
}

export function SearchBar({
  value,
  onChange,
  onSubmit,
  loading,
  pages,
  onPagesChange,
  compact = false,
}: SearchBarProps) {
  return (
    <form
      className={`search-bar${compact ? ' search-bar--compact' : ''}`}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <span className="search-bar__icon">
        <IconSearch size={compact ? 18 : 20} />
      </span>
      <input
        className="search-bar__input"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="粘贴 B 站视频链接，或输入 BV 号"
        spellCheck={false}
        aria-label="B 站视频链接或 BV 号"
      />
      <label className="search-bar__pages" title="抓取评论页数，每页约 20 条">
        <select
          value={pages}
          onChange={(event) => onPagesChange(Number(event.target.value))}
          aria-label="抓取页数"
        >
          {[4, 8, 12, 16, 20].map((item) => (
            <option key={item} value={item}>
              {item} 页
            </option>
          ))}
        </select>
      </label>
      <button className="search-bar__submit" type="submit" disabled={loading}>
        {loading ? '分析中…' : '开始分析'}
      </button>
    </form>
  );
}
