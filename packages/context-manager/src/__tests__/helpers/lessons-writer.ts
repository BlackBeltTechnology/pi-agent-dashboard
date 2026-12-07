// A lesson WRITER, run as its own process (through tsx) by lessons-write-generation.test.ts. argv: `<root> <file> <barrier>`.
// It runs the write hook for `<file>`; the hook finds no `lessons.db`, and the process freezes synchronously right before it
// appends its write marker (`<barrier>.paused`, then blocks until `<barrier>.go`). It then appends, and exits at once
// (`process.exit`): the debounced reindex the hook schedules never fires (round 7, B3). See change: context-manager-kernel (task 8.5).
import fs, { existsSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { lessonsOnToolResult } from "../../scopes.js";

const [root, file, barrier] = process.argv.slice(2);
const real = fs.appendFileSync;
fs.appendFileSync = ((...args: Parameters<typeof real>) => {
  if (String(args[0]).endsWith("lessons.writes")) {
    writeFileSync(`${barrier}.paused`, String(process.pid));
    while (!existsSync(`${barrier}.go`)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
  return real(...args);
}) as typeof real;
syncBuiltinESMExports(); // the named import of scopes.ts follows the patched function

await lessonsOnToolResult({ toolName: "write", input: { path: file }, isError: false }, { cwd: root, sessionManager: {} } as never);
process.exit(0);
