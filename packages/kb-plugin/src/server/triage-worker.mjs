// Plain-JS bootstrap + body of the stale-row triage worker thread (change: redesign-kb-folder-page-and-stale-resolver,
// design D5). Same pattern as `reindex-worker.mjs`: a worker starts a fresh module graph without the server's native
// TS loader, so this file registers the shared per-thread `module.registerHooks` pair BEFORE importing `triage-core.ts`.
// Protocol (host: triage-runner.ts): posts `ready` (or `error` when the core cannot load), then exactly one of
// `result {value}` | `error {message}`, then closes. Never touches the filesystem beyond reads.
import nodeModule from "node:module";
import { parentPort, workerData } from "node:worker_threads";

// Worker stderr is piped into the server's: silence exactly the expected ExperimentalWarning from sqlite.
const originalEmitWarning = process.emitWarning;
process.emitWarning = function emitWarning(warning, ...rest) {
  const msg = typeof warning === "string" ? warning : warning?.message;
  if (typeof msg === "string" && msg.startsWith("SQLite is an experimental feature")) return;
  return originalEmitWarning.call(process, warning, ...rest);
};

const post = (m) => parentPort.postMessage(m);

let core;
try {
  if (typeof nodeModule.registerHooks !== "function") throw new Error(`node ${process.version} lacks module.registerHooks`);
  const { resolveSync, loadSync } = await import("@blackbelt-technology/pi-dashboard-shared/platform/native-ts-hooks.mjs");
  nodeModule.registerHooks({ resolve: resolveSync, load: loadSync });
  core = await import("./triage-core.ts");
} catch (err) {
  post({ kind: "error", message: `triage worker failed to load: ${String(err?.message ?? err).split("\n")[0]}` });
  parentPort.close();
}

if (core) {
  post({ kind: "ready" });
  try {
    post({ kind: "result", value: core.computeTriageCounts(workerData.cwd) });
  } catch (err) {
    post({ kind: "error", message: String(err?.message ?? err) });
  }
  parentPort.close();
}
