import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { PenLine } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { PageShell } from "@/components/PageShell";
import { FavStar } from "@/components/FavStar";
import { SpeakerButton } from "@/components/SpeakerButton";
import { WordListExample } from "@/components/WordListExample";
import { ThemeListNav } from "@/components/ThemeListNav";
import { DoneToggle, GroupListeningPanels, useGroupListening } from "@/components/GroupListening";
import { splitPinyin } from "@/lib/pinyin";
import type { CaptionDisplay } from "@/lib/learningListening";
import { useThemeDone } from "@/state/themeDone";
import { useStoreHydrated } from "@/lib/useHydrated";
import { useSettings, type DisplayMode } from "@/state/settings";
import {
  findHskThemeGroup,
  hskThemesByTier,
  type HskThemeVocabGroup,
  type HskThemeTier,
} from "@/lib/hsk-themes";
import type { VocabEntry } from "@/types";

const HANZI_RE = /\p{Script=Han}/u;
const NO_ENTRIES: VocabEntry[] = [];

/**
 * HSK 테마별 단어 목록 — /vocab/theme/:groupId
 *
 * hsk-themes markdown 에서 빌드된 데이터(hsk-theme-vocab.json)를 표시.
 * 기존 SituationList 와 동일한 VocabEntrySection 형식.
 */
export default function HskThemeList() {
  const { groupId } = useParams<{ groupId?: string }>();
  const loc = useLocation();
  const group = useMemo(
    () => (groupId ? findHskThemeGroup(groupId) : undefined),
    [groupId],
  );

  // 같은 tier 의 테마 목록 (chip nav 용)
  const siblings = useMemo(
    () => (group ? hskThemesByTier(group.tier) : []),
    [group],
  );

  const [filter, setFilter] = useState("");
  const doneIds = useThemeDone((s) => s.doneIds);
  const setLastTheme = useThemeDone((s) => s.setLastTheme);
  const themeStateReady = useStoreHydrated(useThemeDone);
  useEffect(() => {
    if (themeStateReady && group?.id) setLastTheme(group.id);
  }, [themeStateReady, group?.id, setLastTheme]);
  const listening = useGroupListening({
    groupId,
    entries: group?.entries ?? NO_ENTRIES,
    onStart: () => setFilter(""),
  });
  const { learn, revealed, activeId, examplePlayingId } = listening;

  // Scroll to hashed entry
  useLayoutEffect(() => {
    if (!loc.hash) return;
    const id = decodeURIComponent(loc.hash.slice(1));
    const t = window.setTimeout(() => {
      const el = document.getElementById(id);
      if (el) el.scrollIntoView({ behavior: "auto", block: "start" });
    }, 0);
    return () => window.clearTimeout(t);
  }, [loc.hash, groupId]);

  const entries = useMemo(() => {
    if (!group) return [];
    const q = filter.trim().toLowerCase();
    if (!q) return group.entries;
    return group.entries.filter(
      (e) =>
        e.word.includes(q) ||
        e.pinyin.toLowerCase().includes(q) ||
        e.meaning.toLowerCase().includes(q),
    );
  }, [group, filter]);

  const tierLabel =
    group?.tier === "basic" ? "기초" : group?.tier === "mid" ? "중급" : "고급";
  const backTo =
    group?.tier === "basic"
      ? "/vocab/basic"
      : group?.tier === "mid"
      ? "/vocab/mid"
      : "/vocab/adv";

  return (
    <PageShell>
      <TopBar
        title={group ? group.title : "테마 단어"}
        subtitle={group?.titleZh}
      />

      {group ? (
        <ThemeListNav
          currentId={group.id}
          label={`${tierLabel} 테마 목록`}
          items={siblings.map((g) => ({
            id: g.id,
            title: g.title,
            count: g.entries.length,
            done: Boolean(doneIds[g.id]),
          }))}
        />
      ) : null}

      {!group ? (
        <div className="text-center text-muted mt-12">
          <div>테마를 찾을 수 없습니다.</div>
          <Link to={backTo} className="text-primary text-sm mt-2 inline-block">
            ← {tierLabel}으로
          </Link>
        </div>
      ) : (
        <>
          <div className="mt-2 flex items-center justify-between gap-2 px-1">
            <span className="text-xs text-muted">{group.entries.length}개 단어 · {tierLabel} 테마</span>
            <DoneToggle listening={listening} />
          </div>
          <GroupListeningPanels listening={listening} noun="단어" />
          <div className="mt-3">
            <input
              type="search"
              aria-label="테마 내 검색"
              placeholder="테마 내 검색 (한자·병음·뜻)"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="w-full rounded-btn border border-divider bg-surface px-3 py-2 text-sm"
            />
          </div>

          <ol className="mt-3 list-none divide-y divide-divider">
            {entries.map((e, i) => (
              <li key={e.id} id={e.id} className="scroll-mt-32">
                <VocabEntrySection
                  entry={e}
                  ordinal={i + 1}
                  display={
                    learn
                      ? learn.revealAfter && revealed
                        ? undefined
                        : learn.display
                      : undefined
                  }
                  active={activeId === e.id}
                  examplePlaying={examplePlayingId === e.id}
                  studyActive={learn !== null}
                />
              </li>
            ))}
            {entries.length === 0 ? (
              <li className="text-center text-muted py-6 text-sm">검색 결과 없음</li>
            ) : null}
          </ol>
        </>
      )}
    </PageShell>
  );
}

// ────────────────────────────────────────────────────────────────────
// VocabEntrySection — SituationList 와 동일 형식, 독립 컴포넌트
// ────────────────────────────────────────────────────────────────────

function VocabEntrySection({
  entry,
  ordinal,
  display,
  active,
  examplePlaying,
  studyActive = false,
}: {
  entry: VocabEntry;
  ordinal: number;
  /** 5회 학습 듣기 중 회차별 표시 설정 (없으면 모두 표시). */
  display?: CaptionDisplay;
  active?: boolean;
  examplePlaying?: boolean;
  studyActive?: boolean;
}) {
  const listMode = useSettings((s) => s.displayMode);
  const [revealedMode, setRevealedMode] = useState<DisplayMode | null>(null);
  const practice = !studyActive && !examplePlaying && listMode !== "all";
  const answerVisible = !practice || revealedMode === listMode;
  const showZh = display?.showZh ?? true;
  const showPinyin = display?.showPinyin ?? (answerVisible || listMode !== "hanzi-only");
  const showKo = display?.showKo ?? answerVisible;
  const full = !display ? answerVisible : (showZh && showPinyin && showKo);
  const hanziChars = useMemo(
    () => Array.from(entry.word).filter((c) => HANZI_RE.test(c)),
    [entry.word],
  );
  const hasHanzi = hanziChars.length > 0;
  const perCharPinyin = useMemo(
    () =>
      hanziChars.length > 0
        ? splitPinyin(entry.pinyin, hanziChars.length) ?? undefined
        : undefined,
    [entry.pinyin, hanziChars.length],
  );

  return (
    <section
      className={
        "py-5 transition-colors " +
        (active ? "bg-primary-soft/60 ring-2 ring-primary rounded-lg -mx-2 px-2" : "")
      }
    >
      {/* 헤더 — 번호 · 스피커 · 간체(병음) [품사] · 즐겨찾기 */}
      <div className="flex items-start gap-2">
        <span className="text-muted tabular-nums font-bold text-base mt-0.5">
          {ordinal}.
        </span>
        <SpeakerButton text={entry.word} pinyin={entry.pinyin} />
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline flex-wrap gap-x-2 gap-y-1">
            <span lang="zh-Hans" className={"hanzi-text text-xl leading-tight" + (showZh ? "" : " invisible")}>{entry.word}</span>
            <span lang="zh-Latn-pinyin" className={"pinyin-text text-sm" + (showPinyin ? "" : display ? " invisible" : " hidden")}>({entry.pinyin})</span>
            {entry.pos ? (
              <span className="text-xs text-muted">[{entry.pos}]</span>
            ) : null}
          </div>
          <div className={"mt-1 text-base" + (showKo ? "" : display ? " invisible" : " hidden")}>{entry.meaning}</div>
        </div>
        <FavStar id={entry.id} />
      </div>

      {practice && !answerVisible ? (
        <button type="button" onClick={() => setRevealedMode(listMode)}
          className="btn-ghost mt-2 min-h-11 border border-divider text-sm text-primary">
          {listMode === "hanzi-only" ? "병음·뜻 확인" : "뜻 확인"}
        </button>
      ) : null}

      {full && entry.example ? <WordListExample example={entry.example} word={entry.word} playing={examplePlaying} /> : null}

      {/* 한자 풀이 + HSK 등급 + 필순 자세히
          인라인 필순(InlineStrokes)은 전용 페이지(/strokes/:id)와 중복이라 제거,
          헤더 우측의 "필순 자세히" 링크로만 진입한다. */}
      {full && (entry.hanjaBreakdown.length > 0 || entry.hskLevel > 0 || entry.hsk2025Level || entry.hskUnverified || hasHanzi) ? (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer py-3 font-semibold text-primary">한자 풀이 · 필순</summary>
          <div className="mb-1 flex items-baseline justify-between gap-x-2">
            <div className="flex items-baseline flex-wrap gap-x-2">
              {entry.hanjaBreakdown.length > 0 || entry.hskLevel > 0 || entry.hsk2025Level || entry.hskUnverified ? (
                <>
                  {entry.hskUnverified ? (
                    <span className="text-xs text-[var(--text-muted)]">HSK 2021·2025 등급 미확인</span>
                  ) : null}
                  {entry.hsk2025Level ? (
                    <span className="text-xs text-[var(--text-muted)]">
                      HSK 2025 등급: {entry.hsk2025Level}급
                    </span>
                  ) : null}
                  {entry.hskLevel > 0 ? (
                    <>
                      <span className="text-muted">/</span>
                      <span className="text-xs text-muted">
                        {entry.hsk2021Reviewed ? "HSK 2021 등급" : "HSK 등급"}: {entry.hskLevel === 7 ? "7~9급" : `${entry.hskLevel}급`}
                      </span>
                    </>
                  ) : null}
                </>
              ) : null}
            </div>
            {hasHanzi ? (
              <Link
                to={`/strokes/${entry.id}`}
                className="btn-ghost min-h-11 text-sm inline-flex items-center gap-1 shrink-0"
                aria-label="필순 자세히"
              >
                <PenLine size={14} aria-hidden />
                <span>필순 자세히</span>
              </Link>
            ) : null}
          </div>
          {entry.hanjaBreakdown.length > 0 ? (
            <ul className="ml-5 list-disc list-outside marker:text-muted space-y-1">
              {entry.hanjaBreakdown.map((h, i) => (
                <li key={i}>
                  <span className="font-medium">{h.char}({perCharPinyin?.[i] ?? ""})</span>
                  <span className="text-muted">:</span>{" "}
                  <span>{h.detail}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </details>
      ) : null}
    </section>
  );
}
