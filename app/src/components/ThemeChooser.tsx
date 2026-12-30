import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import type { HskThemeVocabGroup } from "@/lib/hsk-themes";
import { useThemeDone } from "@/state/themeDone";
import { useStoreHydrated } from "@/lib/useHydrated";

export function ThemeChooser({ themes }: { themes: HskThemeVocabGroup[] }) {
  const [query, setQuery] = useState("");
  const done = useThemeDone((s) => s.doneIds);
  const ready = useStoreHydrated(useThemeDone);
  const q = query.trim().toLowerCase();
  const visible = q ? themes.filter((t) =>
    t.title.toLowerCase().includes(q) || t.titleZh.toLowerCase().includes(q)
  ) : themes;
  return (
    <section className="mt-4">
      <h2 className="text-base font-semibold">테마 선택</h2>
      <label className="mt-2 block text-xs text-muted" htmlFor="theme-search">테마 이름 검색</label>
      <input id="theme-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)}
        placeholder="예: 인사, 经济"
        className="mt-1 w-full rounded-btn border border-divider bg-surface px-3 py-2 text-sm" />
      {visible.length ? (
        <ul className="mt-2 space-y-2">
          {visible.map((t) => (
            <li key={t.id}>
              <Link to={`/vocab/theme/${t.id}`} className="card flex items-center gap-3 py-3 hover:shadow-lg">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{t.title}</span>
                  {t.titleZh ? <span lang="zh-Hans" className="block text-xs text-muted">{t.titleZh}</span> : null}
                  <span className="mt-0.5 block text-xs text-muted">{t.entries.length}개 단어{ready && done[t.id] ? " · 학습 완료" : ""}</span>
                </span>
                <ChevronRight size={18} aria-hidden className="shrink-0 text-primary" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status" className="mt-4 text-sm text-muted">일치하는 테마가 없어요. 다른 이름으로 검색해 보세요.</p>
      )}
    </section>
  );
}
