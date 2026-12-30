import { useEffect, useRef, useState } from "react";
import { Check, Play, Repeat, Square } from "lucide-react";
import { onPlaybackExit } from "@/lib/playbackLifecycle";
import { speakSequenceWithKorean, speakAsync, speakKoreanAsync, cancelSpeak, unlock } from "@/lib/tts";
import {
  buildPlan,
  VOCAB_PASSES,
  type LearnMode,
  type LearnStep,
} from "@/lib/learningListening";
import { useReview } from "@/state/review";
import { useThemeDone } from "@/state/themeDone";
import { useSettings } from "@/state/settings";
import type { ExampleSentence } from "@/types";

/** 전체 듣기·학습 듣기에 필요한 최소 항목 — 단어와 성어가 함께 쓴다. */
export type ListeningEntry = {
  id: string;
  word: string;
  pinyin: string;
  meaning: string;
  example?: ExampleSentence;
};

/** 단어 테마·성어 과의 재생 상태. entries 는 참조가 안정적이어야 한다(그룹 원본 배열). */
export function useGroupListening({
  groupId,
  entries,
  onStart,
}: {
  groupId: string | undefined;
  entries: readonly ListeningEntry[];
  /** 재생을 시작할 때 호출 (검색 필터 해제 등). */
  onStart: () => void;
}) {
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

  /** 5회 학습 듣기 — 회차마다 표시를 바꿔 가며 전체 단어를 중국어와 한국어 뜻으로 재생. */
  async function playLearning() {
    if (document.hidden || entries.length === 0) return;
    if (learn) {
      stopAll();
      return;
    }
    const saved = checkpoint.current;
    stopAll();
    unlock();
    onStart();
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
    const list = entries;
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
        const entry = list[st.index];
        const meaning = readKorean ? entry.meaning : "";
        const sayMeaning = () => speakKoreanAsync(meaning, { rate: koreanRate, signal: ac.signal });
        // 한글만 보는 회차는 뜻이 문제이므로 먼저 읽고, 떠올린 뒤 중국어로 확인한다.
        const meaningFirst = st.display.showKo && !st.display.showZh && !st.display.showPinyin;
        if (meaningFirst && meaning) {
          await sayMeaning();
          if (ac.signal.aborted) return;
        }
        if (st.leadMs) {
          await sleep(st.leadMs);
          if (ac.signal.aborted) return;
        }
        const text = entry.word || entry.pinyin;
        const rate = Math.max(0.5, ttsRate * (st.rateMul ?? 1));
        await speakAsync(text, { rate, signal: ac.signal });
        if (ac.signal.aborted) return;
        if (st.revealAfter) setRevealed(true);
        // 따라 말하기 공백: 음성 길이만큼(최소 1.5초) 더 기다림
        const shadowMs = st.shadow ? Math.max(1500, text.length * 600) : 0;
        await sleep(Math.max(gap, st.revealAfter ? 1200 : 0) + shadowMs);
        if (ac.signal.aborted) return;
        if (!meaningFirst && meaning) {
          await sayMeaning();
          if (ac.signal.aborted) return;
          await sleep(gap);
          if (ac.signal.aborted) return;
        }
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
    if (entries.length === 0) return;
    const idx = learn ? learn.index : playIndex;
    if (idx === null) return;
    const id = entries[idx]?.id;
    if (!id) return;
    // scrollIntoView 는 중첩 스크롤 컨테이너·고정 메뉴를 밀 수 있어 window 만 직접 스크롤
    const el = document.getElementById(id);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const top = window.scrollY + r.top - (window.innerHeight - r.height) / 2;
    window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }, [learn?.index, playIndex, entries]); // eslint-disable-line react-hooks/exhaustive-deps

  async function playAll() {
    if (document.hidden || entries.length === 0) return;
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
    onStart();
    // 순서: 중국어 단어 → 한국어 뜻 → (예문 선택 시) 중국어 예문 → 한국어 예문.
    const items = entries.slice(offset).flatMap((entry, i) => {
      const index = offset + i;
      const example = includeExamples ? entry.example?.zh.trim() : "";
      const word = { zh: entry.word || entry.pinyin, ko: entry.meaning, index, example: false };
      return example
        ? [word, { zh: example, ko: entry.example?.ko, index, example: true }]
        : [word];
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

  return {
    groupId, total: entries.length, playing, playIndex, examplePlayIndex,
    learn, revealed, learnDone, themeDone, toggleDone,
    learnMode, chooseLearnMode, includeExamples, setIncludeExamples, readKorean,
    playAll, playLearning, stopAll,
    activeId: entries[learn ? learn.index : playIndex ?? -1]?.id,
    examplePlayingId: examplePlayIndex === null ? undefined : entries[examplePlayIndex]?.id,
  };
}

export type GroupListening = ReturnType<typeof useGroupListening>;

export function DoneToggle({ listening }: { listening: GroupListening }) {
  const { groupId, themeDone, toggleDone } = listening;
  return (
    <button
      type="button"
      onClick={() => groupId && toggleDone(groupId)}
      aria-pressed={themeDone}
      className={
        "inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full border px-3 text-xs font-semibold " +
        (themeDone ? "bg-primary text-white border-primary" : "border-divider text-fg")
      }
    >
      <Check size={14} aria-hidden />
      {themeDone ? "학습 완료" : "완료 표시"}
    </button>
  );
}

export function GroupListeningPanels({
  listening,
  noun,
}: {
  listening: GroupListening;
  noun: "단어" | "성어";
}) {
  const {
    total, playing, playIndex, learn, learnDone,
    learnMode, chooseLearnMode, includeExamples, setIncludeExamples, readKorean,
    playAll, playLearning, stopAll,
  } = listening;
  const particle = "를"; // 단어·성어 모두 받침이 없다.
  const unit = noun;
  const modes = [
    { value: "custom", title: "맞춤 학습", description: "묶음별로 따라 말하고, 모르는 항목을 더 복습해요." },
    { value: "round", title: `전체 ${noun}${particle} 5바퀴`, description: `모든 ${noun}${particle} 한 번씩 듣고, 표시를 바꿔 다시 돌아요.` },
    { value: "word", title: `한 ${noun}씩 5번`, description: `5단계로 연습한 뒤 다음 ${noun}로 넘어가요.` },
  ] satisfies { value: LearnMode; title: string; description: string }[];
  const modeTitle = modes.find((mode) => mode.value === learnMode)?.title ?? "";
  const playButton =
    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-primary px-3 text-sm font-semibold text-primary disabled:opacity-40";

  return (
    <>
          <section className="mt-3" aria-label="듣기">
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={playAll} disabled={learn !== null} aria-pressed={playing} className={playButton}>
                {playing ? <Square size={14} aria-hidden /> : <Play size={14} aria-hidden />}
                {playing ? "멈추기" : `${noun} 전체 듣기`}
              </button>
              <button type="button" onClick={playLearning} disabled={playing} aria-pressed={learn !== null} className={playButton}>
                {learn ? <Square size={14} aria-hidden /> : <Repeat size={14} aria-hidden />}
                {learn ? "학습 듣기 멈추기" : `${noun} 학습 듣기`}
              </button>
            </div>
            <details className="mt-2 rounded-btn border border-divider bg-surface px-3">
              <summary className="cursor-pointer py-3 text-sm">
                <span className="font-medium">듣기 설정</span>
                <span className="text-xs text-muted"> · {includeExamples ? "예문 포함" : "예문 제외"} · {modeTitle}</span>
              </summary>
              <div className="pb-3">
                <label className="inline-flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={includeExamples}
                    disabled={playing || learn !== null}
                    onChange={(event) => setIncludeExamples(event.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  전체 듣기에 예문도 포함
                </label>
                <p className="mb-3 text-xs text-muted">
                  {includeExamples
                    ? `${noun} → 뜻 → 예문 → 예문 뜻 → 다음 ${noun} · 예문이 없으면 ${noun}만 읽어요.`
                    : `${noun} → 뜻 → 다음 ${noun}`}
                </p>
            <fieldset disabled={learn !== null}>
              <legend className="px-1 text-sm font-semibold">어떻게 연습할까요?</legend>
              <div className="space-y-2">
                {modes.map((mode) => (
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
            <details className="text-sm">
              <summary className="cursor-pointer py-3 font-medium text-primary">선택한 방식의 재생 순서 보기</summary>
              {learnMode === "custom" ? (
                <p className="mt-2 text-xs text-muted">묶음 듣기 → 뜻·소리 떠올리기 → 모르는 항목 추가 복습. 여러 묶음이면 마지막에 전체를 복습해요.</p>
              ) : (
                <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-muted">
                  {VOCAB_PASSES.map((pass) => <li key={pass.label}>{pass.label}</li>)}
                </ol>
              )}
              {learnMode !== "custom" ? (
                <p className="mt-2 text-xs text-muted">
                  {learnMode === "round"
                    ? `각 단계마다 전체 ${noun}${particle} 순서대로 들어요.`
                    : `각 ${noun}에서 위 5단계를 마친 뒤 다음 ${noun}로 넘어가요.`}
                </p>
              ) : null}
            </details>
                <p className="text-xs text-muted">학습 듣기는 예문 없이 {readKorean ? `${noun}와 한국어 뜻을 읽어요. 한글만 보는 회차는 뜻을 먼저 읽어요.` : `${noun} 음성만 재생해요.`}</p>
              </div>
            </details>
          </section>
          {learnDone ? (
            <p role="status" className="mt-2 text-sm text-primary">
              학습 듣기를 마쳤어요. 학습 완료로 표시했어요.
            </p>
          ) : null}
          {playing || learn ? (
            <div className="fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom,0px))] z-40 border-t border-divider bg-surface shadow-lg">
              <div className="mx-auto flex max-w-screen-sm items-center justify-between gap-3 px-4 py-2">
                <span className="text-sm font-medium" role="status">
                  {learn ? `학습 듣기 · ${learn.progress} · ${learn.label}` : "전체 듣기"} · {(learn?.index ?? playIndex ?? 0) + 1}/{total}{unit}
                </span>
                <button type="button" onClick={stopAll} className="btn-primary inline-flex shrink-0 items-center gap-2 whitespace-nowrap">
                  <Square size={16} aria-hidden /> 멈추기
                </button>
              </div>
            </div>
          ) : null}
    </>
  );
}
