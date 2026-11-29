// Worker-thread entry for one SIM observation run (design D7). Plain JS bootstrap:
// a worker starts a fresh module graph without the server's TS loader, so it
// registers the shared per-thread `module.registerHooks` pair before importing
// `run.ts` (pattern of kb-plugin reindex-worker.mjs).
// Protocol: posts `ready` | `load-failed`, then `progress`, then exactly one of
// `result` | `error` | `cancelled`. `{kind:"cancel"}` aborts at the next file.
// See change: add-self-improvement-memory.
import nodeModule from "node:module";
import { parentPort, workerData } from "node:worker_threads";

const post = (m) => parentPort.postMessage(m);
const controller = new AbortController();
parentPort.on("message", (m) => {
  if (m?.kind === "cancel") controller.abort();
});

let core;
try {
  if (typeof nodeModule.registerHooks === "function" && !process.env.PI_SIM_WORKER_NO_HOOKS) {
    const { resolveSync, loadSync } = await import("@blackbelt-technology/pi-dashboard-shared/platform/native-ts-hooks.mjs");
    nodeModule.registerHooks({ resolve: resolveSync, load: loadSync });
  }
  core = await import("./run.ts");
} catch (err) {
  post({ kind: "load-failed", message: String(err?.message ?? err).split("\n")[0] });
  parentPort.close();
}

if (core) {
  post({ kind: "ready" });
  let last = 0;
  try {
    const result = await core.runObservation({
      ...workerData,
      signal: controller.signal,
      onProgress: (p) => {
        const now = Date.now();
        if (now - last >= 250) {
          last = now;
          post({ kind: "progress", progress: p });
        }
      },
    });
    post({ kind: "result", result });
  } catch (err) {
    if (controller.signal.aborted) post({ kind: "cancelled" });
    else post({ kind: "error", message: String(err?.message ?? err) });
  }
  parentPort.close();
}
