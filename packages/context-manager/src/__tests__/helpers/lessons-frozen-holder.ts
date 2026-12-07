// A former holder of the lessons build claim, run as its OWN process (through tsx) by lessons-claim-fence-process.test.ts.
// argv: `<build|purge> <root> <barrier>`. Right after it took the claim — at its first listing of the store directory,
// the sweep of a build / the delete of a purge — the whole process freezes synchronously (timers and heartbeat stop too,
// like a SIGSTOPped or swapped-out process): it writes `<barrier>.paused`, then blocks until `<barrier>.go` exists. It
// then resumes the build/purge and prints its outcome as one JSON line. `FREEZE_AT=destroy|publish` freezes it after
// the ownership check instead, right before the destructive call (review round 4, B1). `atomic` freezes a build after
// its fence, at the index run's own listing of the store (right before it checks `lessons.db`); `sweep` freezes a build
// right before it moves a foreign temp aside (round 5, B1). `FREEZE_AT` is a comma list: a second point (`restore`: a
// purge about to rename its tombstone back; `sweeprestore`: a sweep about to link a moved temp back, round 6 B1) freezes
// a second time on `<barrier>.paused2` / `<barrier>.go2`. `SEARCH_AGAIN=1` (a build): after the first answer the same session
// searches once more when `<barrier>.again` exists (round 7, B3); `reindex` freezes a warm pass after its walk listed the lessons, at its first file stat (round 8, B3); `begin` freezes a warm pass right before its first write transaction (round 9, B3); `LINK_FAIL=1` makes the put-back link of a swept temp fail with EPERM (round 7, B1). See change: context-manager-kernel (task 8.4c–8.4e).
import fs, { existsSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { dirname, sep } from "node:path";
import { SqliteFtsStore } from "@blackbelt-technology/pi-dashboard-kb";
import { lessonsDb, purgeLessons, searchScope } from "../../scopes.js";

const [mode, root, barrier] = process.argv.slice(2);
const db = lessonsDb(root);
const store = dirname(db);
const frozen = new Set<number>();
/** Freeze point `n` (1 = `<barrier>.paused`/`.go`, 2 = `.paused2`/`.go2`), once. */
const freeze = (n: number): void => {
  if (frozen.has(n)) return;
  frozen.add(n);
  const sfx = n === 1 ? "" : String(n);
  writeFileSync(`${barrier}.paused${sfx}`, String(process.pid));
  while (!existsSync(`${barrier}.go${sfx}`)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
};
const patch = (name: "readdirSync" | "renameSync" | "linkSync" | "rmSync" | "statSync", when: (args: unknown[]) => boolean, n = 1): void => {
  const real = (fs as unknown as Record<string, (...a: unknown[]) => unknown>)[name];
  (fs as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
    if (!frozen.has(n) && when(args)) freeze(n);
    return real(...args);
  };
};
// FREEZE_AT picks the freeze point: unset = the first listing of the store directory (before the ownership check);
// `destroy` = a purge's first destructive call (the rename of the store to its tombstone, or a removal inside it) and
// `publish` = a build's link of the finished index into place, both reached only AFTER the ownership check passed.
const ats = (process.env.FREEZE_AT ?? "").split(",").filter(Boolean);
if (ats.length === 0) patch("readdirSync", (a) => String(a[0]) === store);
for (const at of ats) {
  if (at === "destroy") {
    patch("renameSync", (a) => String(a[0]) === store);
    patch("rmSync", (a) => String(a[0]).startsWith(`${store}${sep}`));
  } else if (at === "publish") patch("linkSync", (a) => String(a[1]) === db);
  else if (at === "atomic") {
    let listings = 0; // 1st: the holder's temp sweep; 2nd: `runIndexAtomic`'s own start, after the holder's fence
    patch("readdirSync", (a) => String(a[0]) === store && ++listings === 2);
  } else if (at === "sweep") patch("renameSync", (a) => String(a[1]).includes(".swept-"));
  else if (at === "restore") patch("renameSync", (a) => String(a[1]) === store, 2); // the tombstone going back to the store directory
  else if (at === "reindex") patch("statSync", (a) => String(a[0]).endsWith("seed.md")); // a warm pass after its enumeration, at the first file it reads (round 8, B3)
  else if (at === "begin") {
    // a warm pass right before its first write transaction (after the walk, whatever it listed): the seam of round 9, B3
    const realBegin = SqliteFtsStore.prototype.begin;
    SqliteFtsStore.prototype.begin = function begin(this: SqliteFtsStore) {
      freeze(1);
      return realBegin.call(this);
    };
  } else if (at === "sweeprestore") patch("linkSync", (a) => String(a[0]).includes(".swept-"), 2); // a moved temp going back to its name
}
if (process.env.LINK_FAIL) {
  // `LINK_FAIL=1`: putting a moved-aside temp back by `link` fails with `EPERM` (not `EEXIST`): round 7, B1
  const realLink = fs.linkSync;
  fs.linkSync = ((...a: Parameters<typeof realLink>) => {
    if (String(a[0]).includes(".swept-")) throw Object.assign(new Error("EPERM: operation not permitted, link"), { code: "EPERM" });
    return realLink(...a);
  }) as typeof realLink;
}
syncBuiltinESMExports(); // the named imports of scopes.ts follow the patched functions

setInterval(() => {}, 1000); // a search may sleep on unref'd timers (a foreign-claim wait): keep this process alive until it answers
const owner = {};
const out = mode === "purge" ? await purgeLessons(root) : await searchScope("lessons", { query: "fencequark" }, { cwd: root, owner });
process.stdout.write(`${JSON.stringify(out)}\n`);
if (process.env.SEARCH_AGAIN && mode === "build") {
  // the same session searches again once `<barrier>.again` exists (it announces the first answer on `<barrier>.first`)
  writeFileSync(`${barrier}.first`, "");
  while (!existsSync(`${barrier}.again`)) await new Promise((r) => setTimeout(r, 20));
  process.stdout.write(`${JSON.stringify(await searchScope("lessons", { query: "fencequark" }, { cwd: root, owner }))}\n`);
}
process.exit(0);
