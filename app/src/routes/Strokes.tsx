import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { PenLine } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { PageShell } from "@/components/PageShell";
import { DeckFilterChips } from "@/components/DeckFilterChips";
import { buildListenQueue } from "@/lib/content";
import { useDeckFilter } from "@/lib/deck-filter";
import { buildScopeOptions } from "@/lib/scope-options";
import { ScopeSelect } from "@/components/ScopeSelect";
import { useListen } from "@/state/listen";

const HANZI_RE = /\p{Script=Han}/u;

function hasHanzi(s: string): boolean {
  return Array.from(s).some((c) => HANZI_RE.test(c));
}

export default function Strokes(): JSX.Element {
  const navigate = useNavigate();
  const {
    strokeScope: scope,
    strokeDeckFilter: deckFilter,
    setStrokeScope: setScope,
    setStrokeDeckFilter: setDeckFilter,
  } = useListen();

  const scopeOptions = useMemo(() => buildScopeOptions(), []);
  const baseQueue = useMemo(
    () =>
      buildListenQueue({ scope, area: { vocab: true, idiom: true } }).filter(
        (e) => hasHanzi(e.word),
      ),
    [scope],
  );
  // 필순은 "모름" 미노출 → 혹시 영속된 unknown 은 전체로 취급.
  const effectiveFilter = deckFilter === "unknown" ? "all" : deckFilter;
  const queue = useDeckFilter(baseQueue, effectiveFilter);
  const count = queue.length;
  const canStart = count > 0;

  return (
    <PageShell>
      <TopBar title="한자 필순 연습" />

      <p className="text-xs text-muted mt-1 mb-3 px-1">
        한자를 획순대로 그리는 모습을 보고 발음을 들어요.
        연습할 범위를 고른 뒤 시작하세요.
      </p>

      {/* 범위 */}
      <section className="card">
        <label htmlFor="strokes-scope" className="block text-sm font-semibold mb-1">
          연습 범위
        </label>
        <ScopeSelect id="strokes-scope" value={scope} options={scopeOptions} onChange={setScope} />
      </section>

      {/* 학습 대상 필터 (전체 / 즐겨찾기 / 모름) */}
      <div className="mt-3">
        <DeckFilterChips
          base={baseQueue}
          value={effectiveFilter}
          onChange={setDeckFilter}
          showUnknown={false}
        />
      </div>

      <div className="mt-4 flex items-center justify-between px-1">
        <div className="text-sm">
          연습할 단어 <span className="font-semibold">{count.toLocaleString()}</span>개
        </div>
        <button
          type="button"
          onClick={() => navigate("/strokes/play")}
          disabled={!canStart}
          className="btn-primary inline-flex items-center gap-1 disabled:opacity-40"
        >
          <PenLine size={16} aria-hidden />
          <span>필순 연습 시작</span>
        </button>
      </div>
      {!canStart ? (
        <div className="mt-2 text-sm text-muted">
          <p role="status">선택한 범위에 연습할 항목이 없어요.</p>
          <button type="button" className="btn-ghost mt-1 text-primary"
            onClick={() => { setScope({ kind: "all" }); setDeckFilter("all"); }}>
            전체 범위에서 연습하기
          </button>
        </div>
      ) : null}
    </PageShell>
  );
}
