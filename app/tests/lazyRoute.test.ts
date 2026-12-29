import test from "node:test";
import assert from "node:assert/strict";
import { isChunkLoadError, recoverRouteChunk } from "../src/lib/lazyRoute";

test("recognizes browser chunk failures without treating render errors as updates", () => {
  assert.equal(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: /assets/Search-old.js")), true);
  assert.equal(isChunkLoadError(new TypeError("Importing a module script failed.")), true);
  assert.equal(isChunkLoadError(new Error("Cannot read properties of undefined")), false);
});

test("automatic recovery reloads at most once per retry window and stays offline", async () => {
  const values = new Map<string, string>();
  let reloads = 0;
  const nav = { onLine: true };
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: nav });
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  } });
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    location: { reload: () => { reloads++; } },
  } });
  await recoverRouteChunk();
  await recoverRouteChunk();
  assert.equal(reloads, 1);
  values.clear();
  nav.onLine = false;
  await recoverRouteChunk();
  assert.equal(reloads, 1);
  await recoverRouteChunk(true);
  assert.equal(reloads, 2);
});
