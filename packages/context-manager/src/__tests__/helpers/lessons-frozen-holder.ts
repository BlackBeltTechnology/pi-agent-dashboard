// A former holder of the lessons build claim, run as its OWN process (through tsx) by lessons-claim-fence-process.test.ts.
// argv: `<build|purge> <root> <barrier>`. Right after it took the claim — at its first listing of the store directory,
// the sweep of a build / the delete of a purge — the whole process freezes synchronously (timers and heartbeat stop too,
// like a SIGSTOPped or swapped-out process): it writes `<barrier>.paused`, then blocks until `<barrier>.go` exists. It
// then resumes the build/purge and prints its outcome as one JSON line. See change: context-manager-kernel (task 8.4c–8.4e).
import fs, { existsSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { dirname } from "node:path";
import { lessonsDb, purgeLessons, searchScope } from "../../scopes.js";

const [mode, root, barrier] = process.argv.slice(2);
const store = dirname(lessonsDb(root));
const real = fs.readdirSync;
let frozen = false;
(fs as { readdirSync: unknown }).readdirSync = (...args: unknown[]) => {
  if (!frozen && String(args[0]) === store) {
    frozen = true;
    writeFileSync(`${barrier}.paused`, String(process.pid));
    while (!existsSync(`${barrier}.go`)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
  return (real as (...a: unknown[]) => unknown)(...args);
};
syncBuiltinESMExports(); // the named `readdirSync` import of scopes.ts follows the patched function

const owner = {};
const out = mode === "purge" ? await purgeLessons(root) : await searchScope("lessons", { query: "fencequark" }, { cwd: root, owner });
process.stdout.write(`${JSON.stringify(out)}\n`);
process.exit(0);
