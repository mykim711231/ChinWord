/**
 * Web Speech API + 사전녹음 mp3 wrapper for Mandarin TTS.
 *
 * 두 가지 경로를 우선순위에 따라 시도한다:
 *
 *  1. 사전녹음 mp3 (zh-tts-manifest.json hit) — `<audio>` 재생
 *     - 빌드 시 msedge-tts 가 zh-CN-XiaoxiaoNeural(또는 지정 음성)으로 합성한 파일.
 *     - 기기 음성팩 유무, 브라우저, OS 와 무관하게 동일한 신경망 음질을 보장.
 *     - PWA 정적 자산(public/tts/*.mp3)이라 service worker 캐시에 들어가
 *       오프라인에서도 재생된다.
 *
 *  2. Web Speech API — manifest miss 또는 mp3 재생 실패 시
 *     - 사용자가 검색·UI 상의 비정형 텍스트(부분 문장 등)를 발화 시도하는 경우 대비.
 *     - Chrome/Edge 의 voiceschanged 비동기 로드, iOS 제스처, voice 캐시 등 기존 quirks
 *       처리 그대로 유지.
 *
 * Quirks handled (기존):
 *  - voices may load asynchronously (Chrome fires `voiceschanged` later) —
 *    awaitVoices() 로 첫 speak 에서 재시도.
 *  - cachedZhVoice 는 voiceschanged 시 무효화돼 새로 설치된 음성팩 즉시 반영.
 *  - cancel() 은 무엇이 큐에 있을 때만 호출 (iOS race 회피).
 *  - zh 음성이 없으면 `u.lang = "zh-CN"` 만 힌트로 두고 OS 라우팅에 위임.
 */
import ttsManifest from "@/data/zh-tts-manifest.json";
import { cleanVoices, findVoice, pickVoice } from "./voiceList";

export const ZH_LANGS = ["zh-CN", "zh-Hans-CN", "zh", "cmn-Hans-CN"];

/** Recognises mainland-Mandarin-compatible voices (zh-CN / zh-SG / zh-Hans). */
export const ZH_CN_LIKE_RE = /^zh(-|_)?(cn|sg|hans)/i;

const TTS_MANIFEST = ttsManifest as Record<string, string>;
const TTS_BASE_URL = `${import.meta.env.BASE_URL}tts/`;

let cachedZhVoice: SpeechSynthesisVoice | null = null;
let currentAudio: HTMLAudioElement | null = null;
let unlocked = false;

// ────────────────────────────────────────────────────────────────────────────
// 재생 방식(VoiceMode)
//   - 'recorded' : 사전녹음 mp3 우선, miss/실패 시 Web Speech 폴백.
//   - 'device'   : 기기 음성(Web Speech)만 사용 — mp3 매니페스트 lookup 우회.
//                  데이터·저장 공간을 아끼거나 기기 음성팩 음색을 선호할 때.
//
// settings 스토어가 setVoiceModeProvider() 로 현재 사용자 설정을 늦은 바인딩한다.
// 호출자가 opts.voiceMode 를 넘기지 않아도 speak()/speakAsync() 가 provider 값으로
// 정책을 강제한다. provider 미등록/null 이면 기기 음성으로 동작한다.
// ────────────────────────────────────────────────────────────────────────────
export type VoiceMode = "device" | "recorded";

let voiceModeProvider: (() => VoiceMode | null) | null = null;
let voiceUriProvider: (() => string | null) | null = null;
let volumeProvider: (() => number | null) | null = null;
let koreanVoiceUriProvider: (() => string | null) | null = null;
export function setVoiceUriProvider(fn: (() => string | null) | null): void { voiceUriProvider = fn; }
export function setVolumeProvider(fn: (() => number | null) | null): void { volumeProvider = fn; }
export function setKoreanVoiceUriProvider(fn: (() => string | null) | null): void { koreanVoiceUriProvider = fn; }
function preferredVoiceUri(): string | null { try { return voiceUriProvider?.() ?? null; } catch { return null; } }
function preferredVolume(): number { try { const v = volumeProvider?.(); return typeof v === 'number' ? Math.max(0, Math.min(1, v)) : 1; } catch { return 1; } }
function preferredKoreanVoiceUri(): string | null { try { return koreanVoiceUriProvider?.() ?? null; } catch { return null; } }

export function setVoiceModeProvider(
  fn: (() => VoiceMode | null) | null,
): void {
  voiceModeProvider = fn;
}

function resolveVoiceMode(explicit: VoiceMode | undefined): VoiceMode {
  if (explicit === "device" || explicit === "recorded") return explicit;
  const v = voiceModeProvider?.();
  if (v === "device" || v === "recorded") return v;
  return "device";
}

/**
 * iOS Safari / PWA 의 audio gesture 정책 — 첫 SpeechSynthesisUtterance 는 사용자
 * 제스처(click/touchend)와 동일 동기 호출 스택 안에서 시작되어야 한다. 이후엔
 * setTimeout/async 호출도 허용. `unlock()` 은 무음 utterance 1회로 이 제약을
 * 해제한다. play 버튼 onClick 같은 진입점에서 즉시(await 없이) 호출해야 효과.
 * 매니페스트 hit 으로 mp3 만 재생되는 경로엔 영향이 없지만 miss → Web Speech
 * 폴백 시 첫 카드 묵음을 방지한다.
 */
export function unlock(): void {
  if (unlocked) return;
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    const u = new SpeechSynthesisUtterance("");
    u.volume = 0;
    window.speechSynthesis.speak(u);
    unlocked = true;
  } catch {
    /* ignore — 일부 브라우저는 빈 utterance 거부, 다음 실제 utterance 시 재시도 */
  }
}

// Cancellation epoch — speak()/cancelSpeak() 시 매번 증가.
// 비동기 분기(awaitVoices, audio.onerror 재시도 등)에서 자신이 시작된 epoch 와
// 현재 epoch 를 비교, cancel/새 speak 이후라면 emit/fallback 을 건너뛴다.
let speakEpoch = 0;
const pendingSpeech = new Set<() => void>();

// Chrome/Edge voice list warmup — 일부 Chromium 엔진은 `voiceschanged` 리스너가
// 한 번이라도 붙어 있어야 이벤트가 발화된다.
if (typeof window !== "undefined" && "speechSynthesis" in window) {
  try {
    window.speechSynthesis.getVoices();
    window.speechSynthesis.addEventListener("voiceschanged", () => {
      // Invalidate cache so a newly installed voice is picked up immediately.
      cachedZhVoice = null;
    });
  } catch {
    /* ignore */
  }
}

export function isTtsAvailable(): boolean {
  // mp3 매니페스트가 비어있지 않으면 Web Speech 미지원 환경에서도 동작 가능.
  if (typeof window === "undefined") return false;
  if ("speechSynthesis" in window) return true;
  return Object.keys(TTS_MANIFEST).length > 0;
}

export function getVoices(): SpeechSynthesisVoice[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window))
    return [];
  return window.speechSynthesis.getVoices();
}

export function pickMandarinVoice(preferredURI?: string | null): SpeechSynthesisVoice | null {
  const voices = cleanVoices(getVoices(), "zh-CN").filter((v) => typeof navigator === "undefined" || navigator.onLine || v.localService !== false);
  if (preferredURI) { const picked = findVoice(voices, preferredURI); if (picked) return picked; }
  return voices[0] ?? null;
}

/** Wait for voices to be available (Chrome async load). */
export function awaitVoices(timeoutMs = 1500): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window))
      return resolve([]);
    const synth = window.speechSynthesis;
    const existing = synth.getVoices();
    if (existing.length > 0) return resolve(existing);
    let done = false;
    const onChange = (): void => {
      if (done) return;
      done = true;
      synth.removeEventListener("voiceschanged", onChange);
      resolve(synth.getVoices());
    };
    synth.addEventListener("voiceschanged", onChange);
    setTimeout(() => {
      if (done) return;
      done = true;
      synth.removeEventListener("voiceschanged", onChange);
      resolve(synth.getVoices());
    }, timeoutMs);
  });
}

function ensureVoice(): SpeechSynthesisVoice | null {
  const preferred = preferredVoiceUri();
  if (cachedZhVoice && (!preferred || cachedZhVoice.voiceURI === preferred)) return cachedZhVoice;
  cachedZhVoice = pickMandarinVoice(preferred);
  return cachedZhVoice;
}

export function hasChineseVoice(): boolean {
  return ensureVoice() !== null;
}

export function currentVoiceName(): string | null {
  // 녹음 모드 + mp3 매니페스트가 채워져 있으면 "녹음 음성"으로 알린다 — 진단 UI 가
  // 기기 음성 대신 사전녹음을 쓴다는 사실을 명시. device 모드면 실제 기기 음성명.
  if (
    resolveVoiceMode(undefined) === "recorded" &&
    Object.keys(TTS_MANIFEST).length > 0
  ) {
    return "사전녹음 음성 (Microsoft Edge Neural)";
  }
  return ensureVoice()?.name ?? null;
}

/** Returns all available voices for diagnostic UI. */
export function listVoices(): {
  name: string;
  lang: string;
  default: boolean;
  voiceURI: string;
  localService: boolean;
}[] {
  return getVoices().map((v) => ({
    name: v.name,
    lang: v.lang,
    default: v.default,
    voiceURI: v.voiceURI,
    localService: v.localService !== false,
  }));
}

/**
 * 매니페스트 키 정규화.
 *
 * 매니페스트는 build-tts 가 원문 그대로 키로 저장하지만 화면에 표시되는 텍스트는
 * lessons JSON/검색 입력/사용자 편집 경로를 거치면서 다음 비가시 문자가 섞일 수 있다.
 *  - NBSP(U+00A0) → 일반 공백
 *  - Zero-width(U+200B~200F, U+FEFF) → 제거
 *  - 전각 공백(U+3000) → 일반 공백
 *  - smart quotes / em-dash → ASCII 동치
 *  - 양끝 공백 trim
 *
 * 정규화하지 않으면 사람 눈에 똑같은 문자열이 miss 로 빠져 Web Speech 폴백(음질 저하)
 * 으로 떨어진다 — silent quality fail.
 */
function normalizeManifestKey(text: string): string {
  return text
    .replace(/[​-‏﻿]/g, "") // zero-width / BOM
    .replace(/[ 　]/g, " ")        // NBSP, ideographic space
    .replace(/[‘’]/g, "'")        // smart single quotes
    .replace(/[“”]/g, '"')        // smart double quotes
    .replace(/[–—]/g, "-")        // en/em dash
    .trim();
}

function lookupPrerecorded(text: string): string | null {
  if (!text) return null;
  const normalized = normalizeManifestKey(text);
  if (!normalized) return null;
  const direct = TTS_MANIFEST[normalized];
  if (direct) return `${TTS_BASE_URL}${direct}`;
  // 레거시 호환 — 매니페스트가 unicode 변종을 그대로 저장한 경우 대비.
  const raw = text.trim();
  if (raw !== normalized) {
    const legacy = TTS_MANIFEST[raw];
    if (legacy) return `${TTS_BASE_URL}${legacy}`;
  }
  return null;
}

function stopAudio(): void {
  if (!currentAudio) return;
  try {
    currentAudio.pause();
    currentAudio.src = "";
  } catch {
    /* ignore */
  }
  currentAudio = null;
}

/**
 * 사전녹음 mp3 재생. 실패 시 fallback() 호출 (보통 Web Speech).
 *
 * 첫 클릭 안정화: cold network/디코드 지연으로 1차 play() 가 실패할 때
 * 1회만 짧게 재시도 (audio.load() + play 재호출). 두 번째 클릭은 캐시/디코드가
 * 끝나 있어 항상 1차에 성공. 재시도까지 실패하면 fallback.
 */
function playPrerecorded(
  url: string,
  rate: number,
  epoch: number,
  onEnd: () => void,
  fallback: () => void,
): void {
  stopAudio();
  const a = new Audio();
  a.preload = "auto";
  a.src = url;
  a.playbackRate = rate;
  a.volume = preferredVolume();
  a.onended = (): void => {
    if (currentAudio === a) currentAudio = null;
    if (epoch !== speakEpoch) return;
    onEnd();
  };
  let retried = false;
  const giveUp = (): void => {
    if (currentAudio === a) currentAudio = null;
    if (epoch !== speakEpoch) return; // cancel/새 speak 이후 폴백 차단
    fallback();
  };
  const retry = (): void => {
    if (retried) {
      giveUp();
      return;
    }
    retried = true;
    setTimeout(() => {
      if (epoch !== speakEpoch) return;
      try {
        a.load();
        const p2 = a.play();
        if (p2 && typeof p2.catch === "function") p2.catch(giveUp);
      } catch {
        giveUp();
      }
    }, 80);
  };
  // 파일 누락(404)·디코드 실패는 audio.onerror — 1회 retry 후 폴백.
  a.onerror = retry;
  currentAudio = a;
  const p = a.play();
  if (p && typeof p.catch === "function") {
    p.catch(retry);
  }
}

/**
 * Configure an utterance for Mandarin speech. Sets `u.voice` if we have a
 * Chinese voice; otherwise leaves voice unset and only hints `u.lang = "zh-CN"`
 * so the OS engine can still route to a Chinese voice.
 */
function configureUtterance(
  u: SpeechSynthesisUtterance,
  voice: SpeechSynthesisVoice | null,
  opts: { rate?: number; lang?: string },
): void {
  if (voice) {
    u.voice = voice;
    u.lang = voice.lang;
  } else {
    u.lang = opts.lang || "zh-CN";
  }
  u.rate = opts.rate ?? 1;
  u.volume = preferredVolume();
}

/** Cancel only when something is queued — avoids iOS race. */
function safeCancelSynth(): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const synth = window.speechSynthesis;
  if (synth.speaking || synth.pending) {
    try {
      synth.cancel();
    } catch {
      /* ignore */
    }
  }
}

export function cancelSpeak(): void {
  // epoch 증가로 모든 in-flight 비동기 분기 무효화.
  speakEpoch++;
  stopAudio();
  safeCancelSynth();
  for (const finish of [...pendingSpeech]) finish();
}

/** Settle every queued caller even if the browser omits an end event. */
function trackSpeech(
  epoch: number, text: string, rate: number | undefined,
  signal: AbortSignal | undefined, resolve: () => void,
): () => void {
  let done = false;
  let timer: number | undefined;
  const finish = (): void => {
    if (done) return;
    done = true;
    if (timer !== undefined) window.clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
    pendingSpeech.delete(finish);
    resolve();
  };
  const onAbort = (): void => {
    if (epoch === speakEpoch) cancelSpeak();
    finish();
  };
  pendingSpeech.add(finish);
  signal?.addEventListener("abort", onAbort, { once: true });
  const deadline = Math.min(180_000, Math.max(15_000, text.length * 1200 / Math.max(0.5, rate ?? 1) + 5000));
  timer = window.setTimeout(() => {
    if (epoch === speakEpoch) cancelSpeak();
    finish();
  }, deadline);
  return finish;
}

/**
 * Web Speech 로 합성 — 매니페스트 miss / mp3 재생 실패 시의 폴백 경로.
 *
 * Watchdog: iOS Safari (17.4 이하 + 26.x 회귀) 와 일부 Chromium 모바일에서
 * `synth.speak()` 가 onstart/onend/onerror 어느 것도 발화하지 않고 silent fail
 * 하는 경우가 있다. 4초 안에 onstart 가 안 들어오면 강제로 cancel + onEnd 를
 * 호출해 호출자(ListenPlay/StrokesPlay 큐 등)의 await 가 영원히 hang 하는 것을
 * 막는다. 정상 발화 시작 시 watchdog 은 자동 해제.
 */
const SPEAK_WATCHDOG_MS = 4000;

function speakSynth(
  text: string,
  opts: { rate?: number; lang?: string },
  epoch: number,
  onEnd?: () => void,
): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    onEnd?.();
    return;
  }
  safeCancelSynth();
  const voice = ensureVoice();
  const u = new SpeechSynthesisUtterance(text);
  configureUtterance(u, voice, opts);

  let finished = false;
  let watchdog: number | null = null;
  const clearWatchdog = (): void => {
    if (watchdog != null) {
      window.clearTimeout(watchdog);
      watchdog = null;
    }
  };
  const finish = (): void => {
    if (finished) return;
    finished = true;
    clearWatchdog();
    if (epoch !== speakEpoch) return;
    onEnd?.();
  };
  u.onstart = (): void => {
    // 정상 발화 시작 → watchdog 해제. onend/onerror 가 최종 finish 책임.
    clearWatchdog();
  };
  u.onend = finish;
  u.onerror = finish;
  const armWatchdog = (): void => {
    watchdog = window.setTimeout(() => {
      if (epoch !== speakEpoch) return;
      // onstart 없이 4초 경과 — silent fail 로 간주, 강제 종료.
      // safeCancelSynth() 호출 시 onerror 가 발화될 수 있으므로 finish 를
      // 먼저 호출해 idempotent 하게 처리.
      finish();
      safeCancelSynth();
    }, SPEAK_WATCHDOG_MS);
  };

  // voices 가 아직 안 들어왔으면 한 번 더 기다린 뒤 재선택해 발화.
  if (!voice) {
    void awaitVoices().then(() => {
      if (epoch !== speakEpoch) {
        finish();
        return;
      }
      const retry = pickMandarinVoice(preferredVoiceUri());
      if (retry) {
        cachedZhVoice = retry;
        u.voice = retry;
        u.lang = retry.lang;
      }
      armWatchdog();
      try { window.speechSynthesis.speak(u); } catch { finish(); }
    });
    return;
  }
  armWatchdog();
  try { window.speechSynthesis.speak(u); } catch { finish(); }
}

export function speak(
  text: string,
  opts: { rate?: number; lang?: string; voiceMode?: VoiceMode } = {},
): void {
  if (!isTtsAvailable() || !text) return;
  cancelSpeak();
  const epoch = speakEpoch;
  // device 모드 — 매니페스트 우회, 기기 음성만 사용.
  if (resolveVoiceMode(opts.voiceMode) === "device") {
    speakSynth(text, opts, epoch);
    return;
  }
  const url = lookupPrerecorded(text);
  if (url) {
    playPrerecorded(
      url,
      opts.rate ?? 1,
      epoch,
      () => {
        /* onEnd: nothing to do for fire-and-forget speak */
      },
      () => speakSynth(text, opts, epoch),
    );
    return;
  }
  speakSynth(text, opts, epoch);
}

/**
 * Speak one text and resolve when speech ends (or is cancelled/aborted).
 * Used by stroke-order sync and the listen loop.
 */
export function speakAsync(
  text: string,
  opts: {
    rate?: number;
    lang?: string;
    voiceMode?: VoiceMode;
    signal?: AbortSignal;
  } = {},
): Promise<void> {
  if (!isTtsAvailable() || !text) return Promise.resolve();
  if (opts.signal?.aborted) return Promise.resolve();

  return new Promise<void>((resolve) => {
    cancelSpeak();
    const epoch = speakEpoch;
    const finish = trackSpeech(epoch, text, opts.rate, opts.signal, resolve);

    try {
    // device 모드 — 매니페스트 우회, 기기 음성만 사용.
    if (resolveVoiceMode(opts.voiceMode) === "device") {
      speakSynth(text, opts, epoch, finish);
      return;
    }
    const url = lookupPrerecorded(text);
    if (url) {
      playPrerecorded(
        url,
        opts.rate ?? 1,
        epoch,
        finish,
        () => speakSynth(text, opts, epoch, finish),
      );
      return;
    }
    speakSynth(text, opts, epoch, finish);
    } catch {
      finish();
    }
  });
}

/**
 * Abort-aware sleep — resolves either after `ms` ms or immediately when the
 * signal aborts. Without this, a `setTimeout` based gap would block the loop
 * for up to `gapMs` after abort (≤1s by default), making 정지/이전/다음 sluggish.
 */
function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(t);
      resolve();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * 한국어 TTS — Web Speech API 전용 (모든 기기에 ko-KR 음성 내장).
 * 사전녹음 mp3 불필요.
 */
/**
 * 한국어 의미 텍스트 정리 — TTS 엔진이 기호를 그대로 읽는 것을 방지.
 *
 * - `~` → 빈 문자열 (TTS가 "물결표"로 읽음, 의미 없는 placeholder)
 * - `…` → 빈 문자열 (TTS가 "말줄임표"로 읽음)
 * - 연속 공백 정리, 양끝 trim
 */
function cleanKoreanForTts(text: string): string {
  return text
    .replace(/[~…]/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function speakKoreanAsync(
  text: string,
  opts: { rate?: number; signal?: AbortSignal } = {},
): Promise<void> {
  const cleaned = cleanKoreanForTts(text);
  if (!cleaned) return Promise.resolve();
  if (typeof window === "undefined" || !("speechSynthesis" in window))
    return Promise.resolve();
  if (opts.signal?.aborted) return Promise.resolve();

  return new Promise<void>((resolve) => {
    cancelSpeak();
    const epoch = speakEpoch;
    const finish = trackSpeech(epoch, cleaned, opts.rate, opts.signal, resolve);

    try {
    safeCancelSynth();
    const u = new SpeechSynthesisUtterance(cleaned);
    u.lang = "ko-KR";
    // 한국어 음성 선택 — ko-KR, ko 등
    const koVoice = pickVoice(getVoices(), "ko-KR", preferredKoreanVoiceUri());
    if (koVoice) {
      u.voice = koVoice;
      u.lang = koVoice.lang;
    }
    u.rate = opts.rate ?? 1.0;
    u.volume = preferredVolume();

    let finished = false;
    let watchdog: number | null = null;
    const clearWd = (): void => {
      if (watchdog != null) { window.clearTimeout(watchdog); watchdog = null; }
    };
    const end = (): void => {
      if (finished) return;
      finished = true;
      clearWd();
      if (epoch !== speakEpoch) { finish(); return; }
      finish();
    };
    u.onstart = clearWd;
    u.onend = end;
    u.onerror = end;
    watchdog = window.setTimeout(() => {
      if (epoch !== speakEpoch) { end(); return; }
      end();
      safeCancelSynth();
    }, SPEAK_WATCHDOG_MS);
    try { window.speechSynthesis.speak(u); } catch { end(); }
    } catch {
      finish();
    }
  });
}

/** Play a list of texts sequentially with a gap. */
export async function speakSequence(
  texts: string[],
  opts: { rate?: number; gapMs?: number; signal?: AbortSignal } = {},
): Promise<void> {
  if (!isTtsAvailable()) return;
  // Pre-warm voice list so the first utterance doesn't race.
  if (!ensureVoice()) await awaitVoices();
  const gap = opts.gapMs ?? 1000;
  for (const text of texts) {
    if (opts.signal?.aborted) return;
    await speakAsync(text, { rate: opts.rate, signal: opts.signal });
    if (opts.signal?.aborted) return;
    await abortableSleep(gap, opts.signal);
    if (opts.signal?.aborted) return;
  }
}

/**
 * (중국어, 한국어 뜻) 쌍을 순차 재생.
 *   중국어 발화 → (betweenMs 짧은 멈춤) → 한국어 뜻 발화 → (gapMs) → 다음.
 * `korean=false` 면 한국어를 건너뛰어 speakSequence 와 동일하게 동작.
 * 단어 목록의 "듣기" 처럼 뜻까지 들려주는 학습 흐름에 사용.
 */
export async function speakSequenceWithKorean(
  items: { zh: string; ko?: string }[],
  opts: {
    rate?: number;
    koRate?: number;
    gapMs?: number;
    betweenMs?: number;
    korean?: boolean;
    signal?: AbortSignal;
    /** 각 항목 재생 시작 시 호출 (현재 인덱스) — 자동 스크롤 등에 사용. */
    onItem?: (index: number) => void;
  } = {},
): Promise<void> {
  if (!isTtsAvailable()) return;
  if (!ensureVoice()) await awaitVoices();
  const gap = opts.gapMs ?? 1000;
  const between = opts.betweenMs ?? 300;
  const withKo = opts.korean ?? true;
  for (const [idx, item] of items.entries()) {
    if (opts.signal?.aborted) return;
    opts.onItem?.(idx);
    try {
      await speakAsync(item.zh, { rate: opts.rate, signal: opts.signal });
    } catch {
      // A failed utterance must not stop the remaining queue.
    }
    if (opts.signal?.aborted) return;
    if (withKo && item.ko) {
      await abortableSleep(between, opts.signal);
      if (opts.signal?.aborted) return;
      try {
        await speakKoreanAsync(item.ko, {
          rate: opts.koRate ?? 1.0,
          signal: opts.signal,
        });
      } catch {
        // Some engines throw instead of delivering an error event.
      }
      if (opts.signal?.aborted) return;
    }
    await abortableSleep(gap, opts.signal);
    if (opts.signal?.aborted) return;
  }
}

if (typeof document !== 'undefined') {
  const stopOnHide = () => {
    if (document.visibilityState === 'hidden') cancelSpeak();
  };
  document.addEventListener('visibilitychange', stopOnHide);
  window.addEventListener('pagehide', cancelSpeak);
}
