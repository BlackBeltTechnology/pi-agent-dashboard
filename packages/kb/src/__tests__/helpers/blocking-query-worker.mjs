// The REAL kb query worker (`../../query-worker.mjs`) with a blocking test seam
// (change: context-manager-kernel, tasks 8.0b/8.0c, test-plan #X7/#X8). A request
// blocks in a synchronous child-process wait (like a native SQLite statement:
// `terminate()` cannot interrupt it) until a release file exists, then runs the
// real op. Blocking is selected by
//   - the message: `blockUntilFile: <path>`, or
//   - `workerData.block = { op, dbPath?, releaseFile, first? }`: the first `first`
//     (default: every) matching requests across THIS worker's lifetime block.
//   - `workerData.closeError = "<message>"`: every `SqliteFtsStore.close()` of this worker throws that message (a handle that cannot be
//     closed; review r1 B3), so a `close` op reports the failure while the worker stays live.
//   - `workerData.closeErrorWhileFile = "<path>"` (with `closeError`): the fault is active only while that file exists; once it is removed
//     `close()` runs the REAL close again (a handle that can close after all; review r2 B2).
//   - `workerData.closeErrorInstances = [n, …]` (with `closeError`): only the handles whose FIRST close attempt was the n-th (1-based, in
//     time) fail; every other handle closes for real. `workerData.closeLogFile = "<path>"`: one line `<n>:<fail|ok>` appended per close
//     attempt, so a test can assert which handle was closed how often (review r3 non-blocking).
// The blocking child process writes `<releaseFile>.entered`, so tests wait on the file, not on a sleep. The CHILD writes it: once the
// file exists the worker is inside the synchronous wait and `terminate()` cannot interrupt it. A file written by the worker itself
// would leave a gap in which an aborted worker still exits early.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync } from "node:fs";
import { parentPort, workerData } from "node:worker_threads";

const block = workerData?.block;
let seen = 0;
const waitFor = (file) =>
  execFileSync(process.execPath, ["-e", `const fs=require("fs");const f=${JSON.stringify(file)};fs.writeFileSync(f+".entered","");const t=setInterval(()=>{if(fs.existsSync(f))clearInterval(t)},10)`]);
const fileFor = (m) => {
  if (m.blockUntilFile) return m.blockUntilFile;
  if (!block || m.op !== block.op || (block.dbPath && m.dbPath !== block.dbPath)) return null;
  return ++seen <= (block.first ?? Number.POSITIVE_INFINITY) ? block.releaseFile : null;
};
const on = parentPort.on.bind(parentPort);
parentPort.on = (ev, fn) =>
  ev === "message"
    ? on(ev, (m) => {
        const f = fileFor(m);
        if (f) waitFor(f);
        fn(m);
      })
    : on(ev, fn);

await import("../../query-worker.mjs");

if (workerData?.closeError) {
  // the entry module and the store class are the instances the worker above loaded (same file URLs, hooks already registered)
  const { SqliteFtsStore } = await import("../../sqlite-store.ts");
  const realClose = SqliteFtsStore.prototype.close;
  const ordinals = new WeakMap();
  let nextOrdinal = 0;
  SqliteFtsStore.prototype.close = function close(...args) {
    if (!ordinals.has(this)) ordinals.set(this, ++nextOrdinal);
    const n = ordinals.get(this);
    const faulty = (!workerData.closeErrorWhileFile || existsSync(workerData.closeErrorWhileFile)) && (!workerData.closeErrorInstances || workerData.closeErrorInstances.includes(n));
    if (workerData.closeLogFile) appendFileSync(workerData.closeLogFile, `${n}:${faulty ? "fail" : "ok"}\n`);
    if (faulty) throw new Error(workerData.closeError);
    return realClose.apply(this, args);
  };
}
