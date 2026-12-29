import { useMemo } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { Play, Layers } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { PageShell } from "@/components/PageShell";
import { DeckFilterChips } from "@/components/DeckFilterChips";
import { buildListenQueue } from "@/lib/content";
import { useDeckFilter } from "@/lib/deck-filter";
import {
  buildScopeOptions,
  buildIdiomScopeOptions,
  scopeKey,
} from "@/lib/scope-options";
import { useFlashcards } from "@/state/flashcards";

type AreaKind = "vocab" | "idiom";

export default function Flashcards(): JSX.Element {
  const { area } = useParams<{ area?: string }>();
  if (area !== "vocab" && area !== "idiom") {
    return <Navigate to="/flashcards/vocab" replace />;
  }
  return <FlashcardSetup area={area} />;
}

function FlashcardSetup({ area }: { area: AreaKind }): JSX.Element {
  const navigate = useNavigate();
  const {
    vocabScope,
    idiomScope,
    direction,
    deckFilter,
    autoplay,
    showExample,
    autoExample,
    setVocabScope,
    setIdiomScope,
    setDirection,
    setDeckFilter,
    setAutoplay,
    setShowExample,
    setAutoExample,
  } = useFlashcards();

  const scope = area === "vocab" ? vocabScope : idiomScope;
  const setScope = area === "vocab" ? setVocabScope : setIdiomScope;

  const scopeOptions = useMemo(
    () =>
      area === "vocab"
        ? buildScopeOptions({
            allLabel: "전체 (기초+중급+고급)",
            includeIdiom: false,
          })
        : buildIdiomScopeOptions(),
    [area],
  );

  const baseQueue = useMemo(
    () =>
      buildListenQueue({
        scope,
        area: { vocab: area === "vocab", idiom: area === "idiom" },
      }),
    [scope, area],
  );
  const queue = useDeckFilter(baseQueue, deckFilter);

  const total = queue.length;
  const playable = total > 0;
  const title = area === "vocab" ? "단어 플래시카드" : "성어 플래시카드";

  return (
    <PageShell>
      <TopBar title={title} />

      <p className="text-xs text-muted mt-1 mb-3 px-1">
        범위와 방향을 정한 뒤 시작하세요. 답을 확인하고 알아요/몰라요를 선택하면 다음 카드로 넘어갑니다.
      </p>

      {/* area 전환 (단어 ↔ 성어) */}
      <div className="grid grid-cols-2 gap-2 mb-3">
        <Link
          to="/flashcards/vocab"
          className={
            "card text-center text-sm py-2 " +
            (area === "vocab"
              ? "border-primary text-primary font-semibold"
              : "border-divider text-muted")
          }
        >
          단어
        </Link>
        <Link
          to="/flashcards/idiom"
          className={
            "card text-center text-sm py-2 " +
            (area === "idiom"
              ? "border-primary text-primary font-semibold"
              : "border-divider text-muted")
          }
        >
          성어
        </Link>
      </div>

      {/* 범위 */}
      <section className="card">
        <label htmlFor="fc-scope" className="block text-xs text-muted mb-1">
          범위
        </label>
        <select
          id="fc-scope"
          value={scopeKey(scope)}
          onChange={(e) => {
            const opt = scopeOptions.find((o) => o.value === e.target.value);
            if (opt) setScope(opt.scope);
          }}
          className="w-full rounded-btn border border-divider bg-surface px-3 py-2 text-sm"
        >
          {scopeOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </section>

      {/* 방향 */}
      <section className="card mt-3">
        <span className="block text-xs text-muted mb-1">출제 방향</span>
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setDirection("hanzi-first")}
            aria-pressed={direction === "hanzi-first"}
            className={
              "card text-left p-3 " +
              (direction === "hanzi-first"
                ? "border-primary text-primary"
                : "border-divider")
            }
          >
            <div className="font-semibold text-sm">한자 → 뜻</div>
            <div className="text-xs text-muted mt-0.5">한자를 보고 뜻을 떠올려요</div>
          </button>
          <button
            type="button"
            onClick={() => setDirection("meaning-first")}
            aria-pressed={direction === "meaning-first"}
            className={
              "card text-left p-3 " +
              (direction === "meaning-first"
                ? "border-primary text-primary"
                : "border-divider")
            }
          >
            <div className="font-semibold text-sm">뜻 → 한자</div>
            <div className="text-xs text-muted mt-0.5">뜻을 보고 한자를 떠올려요</div>
          </button>
          <button
            type="button"
            onClick={() => setDirection("mixed")}
            aria-pressed={direction === "mixed"}
            className={
              "card text-left p-3 " +
              (direction === "mixed"
                ? "border-primary text-primary"
                : "border-divider")
            }
          >
            <div className="font-semibold text-sm">혼합</div>
            <div className="text-xs text-muted mt-0.5">두 방향을 섞어서 출제해요</div>
          </button>
        </div>
      </section>

      <section className="card mt-3">
        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <span>
            <span className="block font-semibold text-sm">정답 뒤 예문 표시</span>
            <span className="block text-xs text-muted mt-0.5">
              답을 본 뒤 예문과 번역을 확인하고 예문을 들을 수 있어요.
            </span>
          </span>
          <input
            type="checkbox"
            checked={showExample}
            onChange={(e) => setShowExample(e.target.checked)}
            className="w-5 h-5 accent-primary flex-none"
          />
        </label>
        <label className="mt-3 pt-3 border-t border-divider flex items-center justify-between gap-3 cursor-pointer">
          <span>
            <span className="block font-semibold text-sm">정답 뒤 예문 자동 듣기</span>
            <span className="block text-xs text-muted mt-0.5">예문 표시가 켜져 있을 때 정답 공개 후 읽어요.</span>
          </span>
          <input
            type="checkbox"
            checked={autoExample && showExample}
            disabled={!showExample}
            onChange={(e) => setAutoExample(e.target.checked)}
            className="w-5 h-5 accent-primary flex-none disabled:opacity-40"
          />
        </label>
      </section>

      {/* 자동 음성 재생 */}
      <section className="card mt-3">
        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <span>
            <span className="block font-semibold text-sm">자동 음성 재생</span>
            <span className="block text-xs text-muted mt-0.5">
              카드가 바뀌면 중국어 음성이 한 번 재생돼요
            </span>
          </span>
          <input
            type="checkbox"
            checked={autoplay}
            onChange={(e) => setAutoplay(e.target.checked)}
            className="w-5 h-5 accent-primary flex-none"
          />
        </label>
      </section>

      {/* 학습 대상 필터 (전체 / 즐겨찾기 / 모름) */}
      <div className="mt-3">
        <DeckFilterChips
          base={baseQueue}
          value={deckFilter}
          onChange={setDeckFilter}
        />
      </div>

      {/* 통계 + 시작 */}
      <div className="mt-4 flex items-center justify-between px-1">
        <div className="text-sm">
          <span className="font-semibold">{total}</span>
          <span className="text-muted text-xs">개 카드</span>
        </div>
        <button
          type="button"
          onClick={() => navigate(`/flashcards/${area}/play`)}
          disabled={!playable}
          className="btn-primary inline-flex items-center gap-1 disabled:opacity-40"
        >
          <Play size={16} aria-hidden />
          <span>시작</span>
        </button>
      </div>

      {!playable ? (
        <div className="mt-3 text-center">
          <div className="text-xs text-muted">
            {deckFilter === "favorite"
              ? "이 범위에 즐겨찾기한 카드가 없습니다."
              : deckFilter === "unknown"
                ? "이 범위에 '모름'으로 표시한 카드가 없습니다."
                : "이 범위에 카드가 없습니다."}
          </div>
        </div>
      ) : null}
    </PageShell>
  );
}
