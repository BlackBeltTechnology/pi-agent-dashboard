// The blocking query worker of kb's test seam (`blocking-query-worker.mjs`) that also appends one JSON line
// `{op, dbPath, threadId}` per request to `workerData.logFile` the moment the request ARRIVES at the worker
// (before any block), so a test can prove which requests reached it and from which worker thread.
// See change: context-manager-kernel (task 9.9b, test-plan #X5).
import { appendFileSync } from "node:fs";
import { parentPort, threadId, workerData } from "node:worker_threads";

const on = parentPort.on.bind(parentPort);
// Installed before the blocking seam wraps `on` again, so this wrapper is the outermost: it sees a message first.
parentPort.on = (ev, fn) =>
  ev === "message"
    ? on(ev, (m) => {
        if (workerData?.logFile && m?.op) appendFileSync(workerData.logFile, `${JSON.stringify({ op: m.op, dbPath: m.dbPath, threadId })}\n`);
        fn(m);
      })
    : on(ev, fn);

await import("../../../../kb/src/__tests__/helpers/blocking-query-worker.mjs");
