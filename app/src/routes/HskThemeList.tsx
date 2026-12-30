import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { onPlaybackExit } from "@/lib/playbackLifecycle";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Play, Square, Repeat, PenLine } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { PageShell } from "@/components/PageShell";
import { FavStar } from "@/components/FavStar";
import { SpeakerButton } from "@/components/SpeakerButton";
import { WordListExample } from "@/components/WordListExample";
import { ThemeListNav } from "@/components/ThemeListNav";
import { splitPinyin } from "@/lib/pinyin";
import { speakSequenceWithKorean, speakAsync, cancelSpeak, unlock } from "@/lib/tts";
import {
  buildPlan,
  VOCAB_PASSES,
  type CaptionDisplay,
  type LearnMode,
  type LearnStep,
} from "@/lib/learningListening";
import { useReview } from "@/state/review";
import { useThemeDone } from "@/state/themeDone";
import { useStoreHydrated } from "@/lib/useHydrated";
import { Check } from "lucide-react";
import { useSettings, type DisplayMode } from "@/state/settings";
import {
  findHskThemeGroup,
  hskThemesByTier,
  type HskThemeVocabGroup,
  type HskThemeTier,
} from "@/lib/hsk-themes";
import type { VocabEntry } from "@/types";

const HANZI_RE = /\p{Script=Han}/u;

/**
 * HSK 테마별 단어 목록 — /vocab/theme/:groupId
 *
 * hsk-themes markdown 에서 빌드된 데이터(hsk-theme-vocab.json)를 표시.
 * 기존 SituationList 와 동일한 VocabEntrySection 형식.
 */
export default function HskThemeList() {
  const { groupId } = useParams<{ groupId?: string }>();
  const loc = useLocation();
  const navigate = useNavigate();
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
  const [playing, setPlaying] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const checkpoint = useRef<{ type: "all"; index: number } | { type: "learning"; index: number; plan: LearnStep[]; mode: typeof learnMode } | null>(null);
  const ttsRate = useSettings((s) => s.ttsRate);
  const gap = useSettings((s) => s.ttsGapMs);
  const readKorean = useSettings((s) => s.readKorean);
  const koreanRate = useSettings((s) => s.koreanRate);
  const includeExamples = useSettings((s) => s.themeIncludeExamples);
  const setIncludeExamples = useSettings((s) => s.setThemeIncludeExamples);

  // 5회 학습 듣기 상태 (index: 현재 단어, pass: 현재 회차)
  const [learn, setLearn] = useState<LearnStep | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [learnDone, setLearnDone] = useState(false);
  const doneIds = useThemeDone((s) => s.doneIds);
  const setLastTheme = useThemeDone((s) => s.setLastTheme);
  const themeStateReady = useStoreHydrated(useThemeDone);
  useEffect(() => {
    if (themeStateReady && group?.id) setLastTheme(group.id);
  }, [themeStateReady, group?.id, setLastTheme]);
  const markDone = useThemeDone((s) => s.markDone);
  const toggleDone = useThemeDone((s) => s.toggleDone);
  const themeDone = groupId ? Boolean(doneIds[groupId]) : false;
  // 학습 듣기 방식: round = 전체 단어를 5바퀴(분산 학습), word = 단어 하나씩 5회
  const learnMode = useSettings((s) => s.learnMode);
  const chooseLearnMode = useSettings((s) => s.setLearnMode);
  const chunkSize = useSettings((s) => s.chunkSize);
  const shadowGap = useSettings((s) => s.shadowGap);
  const slowStart = useSettings((s) => s.slowStart);
  // 단어 전체 듣기 중 현재 단어 인덱스 (자동 스크롤·강조용)
  const [playIndex, setPlayIndex] = useState<number | null>(null);
  const [examplePlayIndex, setExamplePlayIndex] = useState<number | null>(null);

  useEffect(() => () => { abortRef.current?.abort(); cancelSpeak(); }, []);
  useEffect(() => onPlaybackExit(() => {
    if (!abortRef.current) return;
    abortRef.current.abort();
    abortRef.current = null;
    cancelSpeak();
    setPlaying(false);
    setPlayIndex(null);
    setExamplePlayIndex(null);
    setLearn(null);
  }), []);

  // 테마가 바뀌면 재생 중단
  useEffect(() => {
    checkpoint.current = null;
    abortRef.current?.abort();
    cancelSpeak();
    setPlaying(false);
    setPlayIndex(null);
    setExamplePlayIndex(null);
    setLearn(null);
    setLearnDone(false);
  }, [groupId]);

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

  function stopAll() {
    checkpoint.current = null;
    abortRef.current?.abort();
    abortRef.current = null;
    cancelSpeak();
    setPlaying(false);
    setPlayIndex(null);
    setExamplePlayIndex(null);
    setLearn(null);
  }

  /** 5회 학습 듣기 — 회차마다 표시를 바꿔 가며 전체 단어를 중국어로 재생. */
  async function playLearning() {
    if (document.hidden || !group) return;
    if (learn) {
      stopAll();
      return;
    }
    const saved = checkpoint.current;
    stopAll();
    unlock();
    setFilter("");
    setLearnDone(false);
    const ac = new AbortController();
    abortRef.current = ac;
    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        const t = window.setTimeout(resolve, ms);
        ac.signal.addEventListener(
          "abort",
          () => {
            window.clearTimeout(t);
            resolve();
          },
          { once: true },
        );
      });
    const list = group.entries;
    const unknownMap = useReview.getState().unknownIds;
    const previous = saved?.type === "learning" && saved.mode === learnMode ? saved : null;
    const plan = previous?.plan ?? buildPlan(learnMode, {
      count: list.length,
      unknown: list.map((e) => Boolean(unknownMap[e.id])),
      chunkSize,
      shadow: shadowGap,
      slowStart,
    });
    try {
      for (let index = previous?.index ?? 0; index < plan.length; index++) {
        if (ac.signal.aborted) return;
        checkpoint.current = { type: "learning", index, plan, mode: learnMode };
        const st = plan[index];
        setLearn(st);
        setRevealed(false);
        if (st.leadMs) {
          await sleep(st.leadMs);
          if (ac.signal.aborted) return;
        }
        const text = list[st.index].word || list[st.index].pinyin;
        const rate = Math.max(0.5, ttsRate * (st.rateMul ?? 1));
        await speakAsync(text, { rate, signal: ac.signal });
        if (ac.signal.aborted) return;
        if (st.revealAfter) setRevealed(true);
        // 따라 말하기 공백: 음성 길이만큼(최소 1.5초) 더 기다림
        const shadowMs = st.shadow ? Math.max(1500, text.length * 600) : 0;
        await sleep(Math.max(gap, st.revealAfter ? 1200 : 0) + shadowMs);
        if (ac.signal.aborted) return;
      }
      if (!ac.signal.aborted) {
        setLearnDone(true);
        if (groupId) markDone(groupId);
      }
    } finally {
      if (abortRef.current === ac) {
        abortRef.current = null;
        checkpoint.current = null;
        setLearn(null);
      }
    }
  }

  // 재생 중 단어를 화면 가운데로 따라가기
  useEffect(() => {
    if (!group) return;
    const idx = learn ? learn.index : playIndex;
    if (idx === null) return;
    const id = group.entries[idx]?.id;
    if (!id) return;
    // scrollIntoView 는 중첩 스크롤 컨테이너·고정 메뉴를 밀 수 있어 window 만 직접 스크롤
    const el = document.getElementById(id);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const top = window.scrollY + r.top - (window.innerHeight - r.height) / 2;
    window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }, [learn?.index, playIndex, group]); // eslint-disable-line react-hooks/exhaustive-deps

  async function playAll() {
    if (document.hidden || !group) return;
    if (playing || learn) {
      stopAll();
      return;
    }
    setLearnDone(false);
    unlock();
    const ac = new AbortController();
    abortRef.current = ac;
    setPlaying(true);
    const offset = checkpoint.current?.type === "all" ? checkpoint.current.index : 0;
    checkpoint.current = null;
    setFilter("");
    // 예문을 선택하면 단어와 예문을 순서대로 읽고, 한국어 뜻은 단어 기준으로 읽는다.
    const items = group.entries.slice(offset).flatMap((entry, i) => {
      const index = offset + i;
      const example = includeExamples ? entry.example?.zh.trim() : "";
      return example
        ? [
            { zh: entry.word || entry.pinyin, ko: undefined, index, example: false },
            { zh: example, ko: entry.meaning, index, example: true },
          ]
        : [{ zh: entry.word || entry.pinyin, ko: entry.meaning, index, example: false }];
    });
    try {
      await speakSequenceWithKorean(
      items,
      {
        rate: ttsRate,
        koRate: koreanRate,
        korean: readKorean,
        gapMs: gap,
        signal: ac.signal,
        onItem: (i) => {
          const item = items[i];
          checkpoint.current = { type: "all", index: item.index };
          setPlayIndex(item.index);
          setExamplePlayIndex(item.example ? item.index : null);
        },
      },
      );
    } catch (error) {
      console.error("[ChinWord] 듣기 재생 오류", error);
    } finally {
      if (abortRef.current === ac) {
        abortRef.current = null;
        checkpoint.current = null;
        setPlaying(false);
        setPlayIndex(null);
        setExamplePlayIndex(null);
      }
    }
  }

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
          <div className="mt-2 text-xs text-muted px-1">
            {group.entries.length}개 단어 · {tierLabel} 테마
          </div>
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => groupId && toggleDone(groupId)}
              aria-pressed={themeDone}
              className={
                "inline-flex items-center gap-1.5 rounded-full border text-sm font-semibold px-3 py-1.5 " +
                (themeDone ? "bg-primary text-white border-primary" : "border-divider text-fg")
              }
            >
              <Check size={14} aria-hidden />
              {themeDone ? "학습 완료 (눌러서 미완료)" : "학습 완료로 표시"}
            </button>
          </div>

          <section className="mt-3 rounded-btn border border-divider bg-surface p-3" aria-label="전체 듣기">
            <h2 className="text-sm font-semibold">전체 듣기</h2>
            <p className="mt-1 text-xs text-muted">이 테마의 단어를 처음부터 차례대로 들어요.</p>
            <label className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={includeExamples}
                disabled={playing || learn !== null}
                onChange={(event) => setIncludeExamples(event.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              단어 뒤에 예문도 듣기
            </label>
            <p className="text-xs text-muted">
              {includeExamples ? "단어 → 예문 → 다음 단어" : "단어 → 다음 단어"}
              {includeExamples ? " · 예문이 없으면 단어만 읽어요." : null}
            </p>
            <button
              type="button"
              onClick={playAll}
              disabled={learn !== null}
              aria-pressed={playing}
              className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-full border border-primary text-primary text-sm font-semibold px-4 py-2 disabled:opacity-40"
            >
              {playing ? (
                <Square size={14} aria-hidden />
              ) : (
                <Play size={14} aria-hidden />
              )}
              {playing ? "멈추기" : "단어 전체 듣기"}
            </button>
          </section>
          <div className="mt-3 rounded-btn border border-divider bg-surface p-3">
            <fieldset disabled={learn !== null}>
              <legend className="px-1 text-sm font-semibold">어떻게 연습할까요?</legend>
              <div className="space-y-2">
                {([
                  { value: "custom", title: "맞춤 학습", description: "묶음별로 따라 말하고, 모르는 단어를 더 복습해요." },
                  { value: "round", title: "전체 단어를 5바퀴", description: "모든 단어를 한 번씩 듣고, 표시를 바꿔 다시 돌아요." },
                  { value: "word", title: "한 단어씩 5번", description: "한 단어를 5단계로 연습한 뒤 다음 단어로 넘어가요." },
                ] satisfies { value: LearnMode; title: string; description: string }[]).map((mode) => (
                  <label key={mode.value} className={
                    "flex items-start gap-3 rounded-btn border px-3 py-2.5 " +
                    (learnMode === mode.value ? "border-primary bg-primary-soft/40" : "border-divider")
                  }>
                    <input type="radio" name="theme-learn-mode" value={mode.value}
                      checked={learnMode === mode.value} onChange={() => chooseLearnMode(mode.value)}
                      className="mt-1 h-4 w-4 shrink-0 accent-primary" />
                    <span>
                      <span className="block text-sm font-semibold">{mode.title}</span>
                      <span className="mt-0.5 block text-xs text-muted">{mode.description}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-medium text-primary">선택한 방식의 재생 순서 보기</summary>
              {learnMode === "custom" ? (
                <p className="mt-2 text-xs text-muted">묶음 듣기 → 뜻·소리 떠올리기 → 모르는 단어 추가 복습. 여러 묶음이면 마지막에 전체를 복습해요.</p>
              ) : (
                <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-muted">
                  {VOCAB_PASSES.map((pass) => <li key={pass.label}>{pass.label}</li>)}
                </ol>
              )}
              {learnMode !== "custom" ? (
                <p className="mt-2 text-xs text-muted">
                  {learnMode === "round"
                    ? "각 단계마다 전체 단어를 순서대로 들어요."
                    : "각 단어에서 위 5단계를 마친 뒤 다음 단어로 넘어가요."}
                </p>
              ) : null}
            </details>
            <p className="mt-2 text-xs text-muted">학습 듣기는 단어 음성만 재생해요. 예문은 위의 ‘단어 전체 듣기’에서 포함할 수 있어요.</p>
            {learn ? (
              <p role="status" className="mt-2 text-sm text-primary">
                {learn.progress} · {learn.label} · {learn.index + 1}/{group.entries.length}단어
              </p>
            ) : null}
            <button
              type="button"
              onClick={playLearning}
              disabled={playing}
              aria-pressed={learn !== null}
              className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-full border border-primary px-4 py-2 text-sm font-semibold text-primary disabled:opacity-40"
            >
              {learn ? <Square size={14} aria-hidden /> : <Repeat size={14} aria-hidden />}
              {learn ? "학습 듣기 멈추기" : "단어 학습 듣기"}
            </button>
          </div>
          {learnDone ? (
            <p role="status" className="mt-2 text-sm text-primary">
              학습 듣기를 마쳤어요. 학습 완료로 표시했어요.
            </p>
          ) : null}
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
                  active={
                    group.entries[learn ? learn.index : playIndex ?? -1]?.id === e.id
                  }
                  examplePlaying={examplePlayIndex !== null && group.entries[examplePlayIndex]?.id === e.id}
                  studyActive={learn !== null}
                />
              </li>
            ))}
            {entries.length === 0 ? (
              <li className="text-center text-muted py-6 text-sm">검색 결과 없음</li>
            ) : null}
          </ol>
          {playing || learn ? (
            <div className="fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom,0px))] z-40 border-t border-divider bg-surface shadow-lg">
              <div className="mx-auto flex max-w-screen-sm items-center justify-between gap-3 px-4 py-2">
                <span className="text-sm font-medium" role="status">
                  {learn ? `학습 듣기 · ${learn.progress} · ${learn.label}` : "전체 듣기"} · {(learn?.index ?? playIndex ?? 0) + 1}/{group.entries.length}단어
                </span>
                <button type="button" onClick={stopAll} className="btn-primary inline-flex items-center gap-2">
                  <Square size={16} aria-hidden /> 멈추기
                </button>
              </div>
            </div>
          ) : null}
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
          <summary className="cursor-pointer font-semibold text-primary">한자 풀이 · 필순</summary>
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
                className="btn-ghost text-sm inline-flex items-center gap-1 shrink-0"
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
