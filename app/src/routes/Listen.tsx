import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Play } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { PageShell } from "@/components/PageShell";
import { DeckFilterChips } from "@/components/DeckFilterChips";
import { buildListenQueue } from "@/lib/content";
import { useDeckFilter } from "@/lib/deck-filter";
import { buildScopeOptions } from "@/lib/scope-options";
import { ScopeSelect } from "@/components/ScopeSelect";
import { unlock } from "@/lib/tts";
import { useListen, type ListenContentMode } from "@/state/listen";

const CONTENT_OPTIONS: { value: ListenContentMode; label: string; description: string }[] = [
  { value: "word", label: "단어만 듣기", description: "단어를 듣고 다음 단어로 넘어가요." },
  { value: "word-example", label: "단어와 예문 듣기", description: "단어를 들은 뒤 그 단어가 쓰인 문장을 들어요." },
  { value: "example", label: "예문만 듣기", description: "단어는 건너뛰고 예문 문장만 들어요." },
];

export default function Listen() {
  const navigate = useNavigate();
  const {
    scope,
    deckFilter,
    contentMode,
    setScope,
    setArea,
    setDeckFilter,
    setContentMode,
  } = useListen();

  const scopeOptions = useMemo(() => buildScopeOptions(), []);
  const baseQueue = useMemo(
    () => buildListenQueue({ scope, area: { vocab: true, idiom: true } }),
    [scope],
  );
  // 이어듣기는 "모름" 미노출 → 혹시 영속된 unknown 은 전체로 취급.
  const effectiveFilter = deckFilter === "unknown" ? "all" : deckFilter;
  const filtered = useDeckFilter(baseQueue, effectiveFilter);
  const exampleCount = filtered.filter((e) => Boolean(e.example?.zh?.trim())).length;
  const count = contentMode === "example" ? exampleCount : filtered.length;
  const canStart = count > 0;
  const sample = contentMode === "word" ? filtered[0] :
    filtered.find((e) => Boolean(e.example?.zh?.trim())) ?? (contentMode === "word-example" ? filtered[0] : undefined);

  return (
    <PageShell>
      <TopBar title="이어듣기" />

      <p className="text-xs text-muted mt-1 mb-3 px-1">
        선택한 범위의 카드를 순서대로 읽어줍니다.
        표시·카드 간격·반복·재생 방식은 재생 화면에서 조절할 수 있습니다.
      </p>

      {/* 범위 */}
      <section className="card">
        <label htmlFor="listen-scope" className="block text-xs text-muted mb-1">
          범위
        </label>
        <ScopeSelect id="listen-scope" value={scope} options={scopeOptions} onChange={setScope} />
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

      <section className="card mt-3">
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">무엇을 들을까요?</legend>
          <div className="space-y-2">
            {CONTENT_OPTIONS.map((option) => {
              const selected = contentMode === option.value;
              const unavailable = option.value === "example" && exampleCount === 0;
              return (
                <label key={option.value} className={
                  "flex items-start gap-3 rounded-btn border px-3 py-2.5 " +
                  (selected ? "border-primary bg-primary-soft/40" : "border-divider bg-surface") +
                  (unavailable ? " opacity-50" : " cursor-pointer")
                }>
                  <input
                    type="radio" name="listen-content" value={option.value}
                    checked={selected} disabled={unavailable}
                    onChange={() => setContentMode(option.value)}
                    className="mt-1 h-4 w-4 shrink-0 accent-primary"
                  />
                  <span>
                    <span className={"block text-sm font-semibold " + (selected ? "text-primary" : "text-fg")}>{option.label}</span>
                    <span className="mt-0.5 block text-xs text-muted">{option.description}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
        {sample ? (
          <div className="mt-3 rounded-btn bg-divider/30 px-3 py-2 text-sm" aria-live="polite">
            <div className="mb-1 text-xs text-muted">재생 예시</div>
            <div lang="zh-Hans" className="hanzi-text break-words line-clamp-2">
              {contentMode === "word" ? sample.word : contentMode === "example" ? sample.example?.zh :
                sample.example?.zh?.trim() ? `${sample.word} → ${sample.example.zh}` : sample.word}
            </div>
          </div>
        ) : null}
        <p className="mt-2 text-xs text-muted">
          예문이 있는 카드 {exampleCount}개 / 전체 {filtered.length}개
          {contentMode === "word-example" ? " · 예문이 없으면 단어만 읽어요." : null}
          {contentMode === "example" ? " · 예문이 없는 카드는 건너뛰어요." : null}
        </p>
        {contentMode === "example" && exampleCount === 0 ? (
          <p className="mt-1 text-sm text-primary" role="status">
            이 범위에는 예문이 없어요. 범위나 학습 내용을 바꿔 주세요.
          </p>
        ) : null}
      </section>

      <div className="mt-4 flex items-center justify-between px-1">
        <div className="text-sm">
          재생 대상: <span className="font-semibold">{count}</span>개
        </div>
        <button
          type="button"
          onClick={() => {
            unlock();
            setArea({ vocab: true, idiom: true });
            navigate("/listen/play");
          }}
          disabled={!canStart}
          className="btn-primary inline-flex items-center gap-1 disabled:opacity-40"
        >
          <Play size={16} aria-hidden />
          <span>시작</span>
        </button>
      </div>
    </PageShell>
  );
}
