import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createServer } from "vite";

test("speech cancellation and missing end events settle playback", async () => {
  const timers = new Map<number, () => void>();
  let timerId = 0;
  const voice = { lang: "zh-CN", name: "Chinese", voiceURI: "zh", localService: true };
  const synth = {
    speaking: false, pending: false,
    getVoices: () => [voice],
    addEventListener: () => {}, removeEventListener: () => {},
    speak: (u: { onstart?: () => void }) => { synth.speaking = true; u.onstart?.(); },
    cancel: () => { synth.speaking = false; },
  };
  class Utterance { constructor(public text: string) {} }
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    speechSynthesis: synth,
    setTimeout: (fn: () => void) => { const id = ++timerId; timers.set(id, fn); return id; },
    clearTimeout: (id: number) => { timers.delete(id); },
  } });
  Object.defineProperty(globalThis, "SpeechSynthesisUtterance", { configurable: true, value: Utterance });
  const server = await createServer({
    configFile: false, appType: "custom", server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: { "@": path.resolve("src") } },
  });
  try {
    const tts = await server.ssrLoadModule("/src/lib/tts.ts") as typeof import("../src/lib/tts");
    const first = tts.speakAsync("吃", { voiceMode: "device" });
    const second = tts.speakAsync("我想吃米饭。", { voiceMode: "device" });
    await first;
    assert.equal(timers.size, 1);
    // Simulate a browser that fires onstart but never fires onend.
    for (const callback of [...timers.values()]) callback();
    await second;
    assert.equal(timers.size, 0);
    const controller = new AbortController();
    const old = tts.speakAsync("吃", { voiceMode: "device", signal: controller.signal });
    const next = tts.speakKoreanAsync("먹다");
    await old;
    controller.abort();
    assert.equal(timers.size, 1, "aborting an old request must not cancel the new one");
    tts.cancelSpeak();
    await next;
    assert.equal(timers.size, 0);
  } finally {
    await server.close();
  }
});
