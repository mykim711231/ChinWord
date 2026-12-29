import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronDown, List } from "lucide-react";

type ThemeItem = {
  id: string;
  title: string;
  count: number;
  done: boolean;
};

export function ThemeListNav({
  items,
  currentId,
  label,
}: {
  items: ThemeItem[];
  currentId: string;
  label: string;
}) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (detailsRef.current) detailsRef.current.open = true;
  }, []);
  const current = items.find((item) => item.id === currentId);
  if (!current) return null;

  return (
    <nav aria-label={label} className="sticky top-14 z-20 border-b border-divider bg-bg/95 py-2 backdrop-blur">
      <details
        ref={detailsRef}
        onToggle={(event) => {
          if (!event.currentTarget.open || !listRef.current) return;
          const selected = listRef.current.querySelector<HTMLElement>('[aria-current="page"]');
          if (selected) listRef.current.scrollTop = selected.offsetTop;
        }}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-btn border border-divider bg-surface px-3 text-sm [&::-webkit-details-marker]:hidden">
          <List size={18} aria-hidden className="shrink-0 text-primary" />
          <span className="text-muted">테마 목록</span>
          <span className="min-w-0 flex-1 truncate font-semibold">{current.title}</span>
          <span className="shrink-0 text-xs text-muted">{items.length}개</span>
          <ChevronDown size={18} aria-hidden className="shrink-0" />
        </summary>
        <ul ref={listRef} className="relative mt-1 max-h-[45vh] overflow-y-auto rounded-btn border border-divider bg-surface">
          {items.map((item) => (
            <li key={item.id} className="border-b border-divider last:border-b-0">
              <Link
                to={`/vocab/theme/${item.id}`}
                aria-current={item.id === currentId ? "page" : undefined}
                onClick={() => { if (detailsRef.current) detailsRef.current.open = false; }}
                className={
                  "flex min-h-11 items-center gap-2 px-3 py-2 text-sm " +
                  (item.id === currentId ? "bg-primary-soft font-semibold text-primary" : "text-fg")
                }
              >
                <span className="min-w-0 flex-1">{item.title}</span>
                {item.done ? <Check size={15} aria-label="학습 완료" className="shrink-0 text-primary" /> : null}
                <span className="shrink-0 text-xs text-muted">{item.count}개</span>
              </Link>
            </li>
          ))}
        </ul>
      </details>
    </nav>
  );
}
