import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createServer } from "vite";

test("a failing example or Korean utterance does not stop the next word", { timeout: 90_000 }, async () => {
  const attempts: string[] = [];
  const voice = { lang: "zh-CN", name: "Chinese", voiceURI: "zh", localService: true };
  const synth = {
    speaking: false, pending: false,
    getVoices: () => [voice],
    addEventListener: () => {}, removeEventListener: () => {}, cancel: () => {},
    speak: (u: { text: string; onend?: () => void }) => {
      attempts.push(u.text);
      if (u.text === "你好，很高兴认识你。" || u.text === "안녕하세요") throw new Error("engine failure");
      queueMicrotask(() => u.onend?.());
    },
  };
  class Utterance { constructor(public text: string) {} }
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    speechSynthesis: synth, setTimeout, clearTimeout,
  } });
  Object.defineProperty(globalThis, "SpeechSynthesisUtterance", { configurable: true, value: Utterance });
  const server = await createServer({
    configFile: false, appType: "custom", server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: { "@": path.resolve("src") } },
  });
  try {
    const tts = await server.ssrLoadModule("/src/lib/tts.ts") as typeof import("../src/lib/tts");
    tts.setVoiceModeProvider(() => "device");
    const indices: number[] = [];
    await tts.speakSequenceWithKorean([
      { zh: "你好" }, { zh: "你好，很高兴认识你。", ko: "안녕하세요" }, { zh: "再见" },
    ], { gapMs: 0, betweenMs: 0, onItem: (i) => indices.push(i) });
    assert.deepEqual(indices, [0, 1, 2]);
    assert.ok(attempts.includes("再见"));
    assert.ok(attempts.includes("안녕하세요"));
  } finally {
    await server.close();
  }
});
