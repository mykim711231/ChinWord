import { create } from "zustand";
import { persist } from "zustand/middleware";
import { createIdbStorage } from "@/lib/persist";
import type { DeckFilter } from "@/lib/deck-filter";

/**
 * 이어듣기 (Marathon Listen) — SMCB-style continuous playback settings.
 * Persisted so users land back on their last setup.
 */

export type ListenScope =
  | { kind: "all" }
  | { kind: "tier"; tier: "basic" | "mid" | "adv" | "idiom" }
  | { kind: "theme"; groupId: string }
  // legacy (backward compat with persisted state)
  | { kind: "vol"; vol: 1 | 2 | 3 }
  | { kind: "lesson"; groupId: string };

export type ListenArea = { vocab: boolean; idiom: boolean };
export type ListenDisplay = {
  hanzi: boolean;
  pinyin: boolean;
  korean: boolean;
};
export type ListenContentMode = "word" | "word-example" | "example";

type State = {
  scope: ListenScope;
  strokeScope: ListenScope;
  strokeDeckFilter: DeckFilter;
  area: ListenArea;
  display: ListenDisplay;
  contentMode: ListenContentMode;
  /** 예문 번역을 중국어 예문 뒤에 읽기. */
  readExampleKorean: boolean;
  /** 예문 뒤 따라 말하기 시간(초). */
  examplePauseSec: number;
  /** seconds between cards (이어듣기), 0.3 ~ 5.0 */
  intervalSec: number;
  /** repeat the whole queue (이어듣기), 1 ~ 10 */
  repeats: number;
  /** repeat each card N times before moving on (필순), 1 ~ 10 */
  strokeRepeats: number;
  /** 범위 끝에서 처음으로 돌아가 반복 재생 */
  loop: boolean;
  /** 무작위 순서로 재생 */
  shuffle: boolean;
  /** 덱 필터 — 전체 / 즐겨찾기만 / 모름만 (이어듣기·필순 공유, lib/deck-filter). */
  deckFilter: DeckFilter;
};

type Actions = {
  setScope: (v: ListenScope) => void;
  setStrokeScope: (v: ListenScope) => void;
  setStrokeDeckFilter: (v: DeckFilter) => void;
  setArea: (v: Partial<ListenArea>) => void;
  setDisplay: (v: Partial<ListenDisplay>) => void;
  setContentMode: (v: ListenContentMode) => void;
  setReadExampleKorean: (v: boolean) => void;
  setExamplePauseSec: (v: number) => void;
  setIntervalSec: (v: number) => void;
  setRepeats: (v: number) => void;
  setStrokeRepeats: (v: number) => void;
  setLoop: (v: boolean) => void;
  setShuffle: (v: boolean) => void;
  setDeckFilter: (v: DeckFilter) => void;
};

export const useListen = create<State & Actions>()(
  persist(
    (set) => ({
      scope: { kind: "all" },
      strokeScope: { kind: "all" },
      strokeDeckFilter: "all",
      area: { vocab: true, idiom: true },
      display: { hanzi: true, pinyin: true, korean: true },
      contentMode: "word",
      readExampleKorean: false,
      examplePauseSec: 0,
      intervalSec: 1.2,
      repeats: 1,
      strokeRepeats: 1,
      loop: false,
      shuffle: false,
      deckFilter: "all",
      setScope: (v) => set({ scope: v }),
      setStrokeScope: (v) => set({ strokeScope: v }),
      setStrokeDeckFilter: (v) => set({ strokeDeckFilter: v }),
      setArea: (v) => set((s) => ({ area: { ...s.area, ...v } })),
      setDisplay: (v) => set((s) => ({ display: { ...s.display, ...v } })),
      setContentMode: (v) => set({ contentMode: v }),
      setReadExampleKorean: (v) => set({ readExampleKorean: v }),
      setExamplePauseSec: (v) => set({ examplePauseSec: Math.max(0, Math.min(5, Number.isFinite(v) ? v : 0)) }),
      setIntervalSec: (v) =>
        set({ intervalSec: Math.max(0.3, Math.min(5, v)) }),
      setRepeats: (v) =>
        set({ repeats: Math.max(1, Math.min(10, Math.round(v))) }),
      setStrokeRepeats: (v) =>
        set({ strokeRepeats: Math.max(1, Math.min(10, Math.round(v))) }),
      setLoop: (v) => set({ loop: v }),
      setShuffle: (v) => set({ shuffle: v }),
      setDeckFilter: (v) => set({ deckFilter: v }),
    }),
    {
      name: "chinword/listen",
      storage: createIdbStorage(),
      version: 5,
      migrate: (state) => {
        const s = (state ?? {}) as Partial<State>;
        return {
          ...s,
          strokeScope: s.strokeScope ?? s.scope ?? { kind: "all" },
          strokeDeckFilter: s.strokeDeckFilter ?? s.deckFilter ?? "all",
          strokeRepeats:
            typeof s.strokeRepeats === "number" ? s.strokeRepeats : 1,
          loop: typeof s.loop === "boolean" ? s.loop : false,
          shuffle: typeof s.shuffle === "boolean" ? s.shuffle : false,
          contentMode: s.contentMode === "word-example" || s.contentMode === "example" ? s.contentMode : "word",
          readExampleKorean: typeof s.readExampleKorean === "boolean" ? s.readExampleKorean : false,
          examplePauseSec: typeof s.examplePauseSec === "number" && Number.isFinite(s.examplePauseSec)
            ? Math.max(0, Math.min(5, s.examplePauseSec)) : 0,
        } as State;
      },
    },
  ),
);
