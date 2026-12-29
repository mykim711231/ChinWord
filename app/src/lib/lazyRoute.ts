import { lazy, type ComponentType } from "react";

const RECOVERY_KEY = "chinword:chunk-recovery";
const RETRY_WINDOW_MS = 120_000;

export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|loading (?:css )?chunk .+ failed|unable to preload (?:css|module)/i.test(message);
}

function bounded<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(undefined), ms);
    void promise.then(
      (value) => { window.clearTimeout(timer); resolve(value); },
      () => { window.clearTimeout(timer); resolve(undefined); },
    );
  });
}

function waitForInstall(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (worker.state === "installed" || worker.state === "activated" || worker.state === "redundant") {
        worker.removeEventListener("statechange", check);
        resolve();
      }
    };
    worker.addEventListener("statechange", check);
    check();
  });
}

/** Refresh the app shell once after a stale route chunk fails to load. */
export async function recoverRouteChunk(force = false): Promise<void> {
  if (!force) {
    if (!navigator.onLine) return;
    try {
      const last = Number(sessionStorage.getItem(RECOVERY_KEY) || 0);
      if (Date.now() - last < RETRY_WINDOW_MS) return;
      sessionStorage.setItem(RECOVERY_KEY, String(Date.now()));
    } catch {
      // Without a durable guard an automatic reload could loop.
      return;
    }
  }
  if (navigator.onLine && "serviceWorker" in navigator) {
    const reg = await bounded(navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL), 3000);
    if (reg) {
      await bounded(reg.update(), 6000);
      if (reg.installing) await bounded(waitForInstall(reg.installing), 12000);
      if (reg.waiting) {
        const changed = new Promise<void>((resolve) => {
          navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true });
        });
        reg.waiting.postMessage({ type: "SKIP_WAITING" });
        await bounded(changed, 5000);
      }
    }
  }
  window.location.reload();
}

export function lazyWithRecovery<T extends ComponentType<unknown>>(
  load: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    try {
      return await load();
    } catch (error) {
      if (isChunkLoadError(error)) await recoverRouteChunk();
      throw error;
    }
  });
}
