// A holder of `<dir>/lessons.lock` as its own process (`child_process.fork`): argv `<dir> [--gate]`. It opens the lock file with
// `node:sqlite`, `PRAGMA busy_timeout=0`, `BEGIN IMMEDIATE` and reports ONE of `{ type: "held" }` or `{ type: "busy" }` (or
// `{ type: "error", message }`); it keeps the transaction open until the parent sends `release` (then `ROLLBACK`, `close`, reply
// `released`, exit). `--gate`: wait for the parent's `go` before the attempt, so two children can race. Never opens the file by
// any other means (POSIX: closing another descriptor of a locked file drops the lock). See change: context-manager-kernel (task 13.1).
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const [dir, ...flags] = process.argv.slice(2);
let db;

const attempt = () => {
  try {
    mkdirSync(dir, { recursive: true });
    db = new DatabaseSync(join(dir, "lessons.lock"));
    db.exec("PRAGMA busy_timeout=0");
    db.exec("BEGIN IMMEDIATE");
    process.send({ type: "held" });
  } catch (e) {
    try {
      db?.close();
    } catch {}
    db = undefined;
    const busy = e?.errcode === 5 || e?.errcode === 6 || /SQLITE_BUSY|database is locked/i.test(String(e?.message ?? ""));
    process.send(busy ? { type: "busy" } : { type: "error", message: String(e?.message ?? e) });
    setTimeout(() => process.exit(0), 20);
  }
};

process.on("message", (m) => {
  if (m === "go") attempt();
  else if (m === "release" && db) {
    try {
      db.exec("ROLLBACK");
    } finally {
      db.close();
      db = undefined;
      process.send({ type: "released" }, () => process.exit(0));
    }
  }
});
if (!flags.includes("--gate")) attempt();
