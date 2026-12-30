import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Search as SearchIcon, X, ChevronRight } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { PageShell } from "@/components/PageShell";
import { search, type SearchHit } from "@/lib/search";

type Filter = "all" | "vocab" | "idiom" | "meaning";

const FILTER_LABEL: Record<Filter, string> = {
  all: "전체",
  vocab: "단어",
  idiom: "고사성어",
  meaning: "한국어 뜻",
};

export default function Search() {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [debounced, setDebounced] = useState(q);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 200);
    return () => clearTimeout(t);
  }, [q]);

  const results: SearchHit[] = useMemo(
    () => (debounced ? search(debounced, filter) : []),
    [debounced, filter],
  );
  const searching = q !== debounced;
  const hasQuery = Boolean(q.trim());

  return (
    <PageShell>
      <TopBar title="검색" />

      <label htmlFor="word-search" className="mt-3 mb-1 block text-sm font-semibold">
        한자, 병음, 한국어 뜻 검색
      </label>
      <div className="flex items-center gap-2 rounded-btn border border-divider bg-surface px-3 focus-within:border-primary">
        <SearchIcon size={19} aria-hidden className="shrink-0 text-muted" />
        <input
          ref={inputRef}
          id="word-search"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="예: 你好, nǐ hǎo, 안녕하세요"
          className="min-w-0 flex-1 bg-transparent py-3 text-base outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        {q ? (
          <button type="button" onClick={() => { setQ(""); inputRef.current?.focus(); }} aria-label="검색어 지우기"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-primary-soft">
            <X size={18} aria-hidden />
          </button>
        ) : null}
      </div>

      <div role="group" aria-label="검색 범위" className="mt-3 flex flex-wrap gap-2">
        {(Object.keys(FILTER_LABEL) as Filter[]).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={
              "min-h-11 rounded-chip px-3 py-2 text-sm border whitespace-nowrap " +
              (filter === f
                ? "bg-primary text-white border-primary"
                : "bg-surface text-fg border-divider")
            }
          >
            {FILTER_LABEL[f]}
          </button>
        ))}
      </div>

      {!hasQuery ? (
        <section className="card mt-4">
          <h2 className="text-sm font-semibold">검색 예시</h2>
          <p className="mt-1 text-xs text-muted">한자, 병음 또는 한국어 뜻을 입력하세요.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {["你好", "nǐ hǎo", "안녕하세요"].map((sample) => (
              <button key={sample} type="button" onClick={() => { setFilter("all"); setQ(sample); }}
                className="min-h-11 rounded-chip border border-divider px-3 py-2 text-sm text-primary">
                {sample}
              </button>
            ))}
          </div>
        </section>
      ) : null}
      {hasQuery && searching ? <p className="mt-4 text-sm text-muted" role="status">검색 중…</p> : null}
      {hasQuery && !searching && results.length > 0 ? (
        <p className="mt-3 text-sm text-muted" role="status">
          검색 결과 {results.length}개 표시{results.length === 40 ? " · 최대 40개까지 표시해요" : ""}
        </p>
      ) : null}

      {hasQuery && !searching && results.length === 0 ? (
        <div className="text-center text-muted text-sm mt-8">
          <p>“{q.trim()}” 검색 결과가 없어요.</p>
          <p className="mt-1">검색 범위를 ‘전체’로 바꾸거나 짧은 단어로 검색해 보세요.</p>
          {filter !== "all" ? (
            <button type="button" onClick={() => setFilter("all")}
              className="mt-2 min-h-11 rounded-chip border border-divider px-4 text-primary">
              전체에서 검색
            </button>
          ) : null}
        </div>
      ) : null}

      {hasQuery && !searching && results.length > 0 ? (
      <ul className="mt-4 divide-y divide-divider/60 rounded-card border border-divider/60 bg-surface">
        {results.map((r) => (
          <li key={r.id}>
            <Link
              to={r.kind === "vocab" ? `/vocab/${r.id}` : `/idiom/${r.id}`}
              className="flex items-center gap-3 px-3 py-3 hover:bg-primary-soft/40"
            >
              <span
                className={
                  "rounded-chip px-2 py-0.5 text-[10px] " +
                  (r.kind === "vocab"
                    ? "bg-primary-soft text-primary"
                    : "bg-accent/20 text-accent")
                }
              >
                {r.kind === "vocab" ? "단어" : "성어"}
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2">
                  <span lang="zh-Hans" className="hanzi-text text-xl">{r.word}</span>
                  <span lang="zh-Latn-pinyin" className="pinyin-text text-sm break-words">{r.pinyin}</span>
                </div>
                <div className="text-sm text-fg">{r.meaning}</div>
                <div className="text-xs text-muted">{r.groupTitle}</div>
              </div>
              <ChevronRight size={17} aria-hidden className="shrink-0 text-muted" />
            </Link>
          </li>
        ))}
      </ul>
      ) : null}
    </PageShell>
  );
}
