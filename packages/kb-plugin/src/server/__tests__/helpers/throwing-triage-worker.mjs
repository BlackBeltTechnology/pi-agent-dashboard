// A real worker thread speaking the triage-worker protocol whose count throws (test-plan #X10).
import { parentPort } from "node:worker_threads";

parentPort.postMessage({ kind: "ready" });
try {
  throw new Error("buildWorkItems exploded");
} catch (err) {
  parentPort.postMessage({ kind: "error", message: String(err.message) });
}
parentPort.close();
