/**
 * One artificial load process of scripts/stress-tests.mjs: `cpu` keeps a core busy, `disk <file>` writes and
 * syncs. It ends when its stdin closes, so it cannot outlive the check, not even after SIGKILL.
 */
import fs from "node:fs";

const SLICE_MS = 20;
const BLOCK = Buffer.alloc(1024 * 1024);
const BLOCKS = 16;

const [kind, file] = process.argv.slice(2);
process.stdin.resume();
process.stdin.on("end", () => process.exit(0));
process.stdin.on("error", () => process.exit(0));

function burn() {
  const end = Date.now() + SLICE_MS;
  while (Date.now() < end);
}

function write() {
  const fd = fs.openSync(file, "w");
  for (let i = 0; i < BLOCKS; i++) {
    fs.writeSync(fd, BLOCK);
    fs.fsyncSync(fd);
  }
  fs.closeSync(fd);
}

const work = kind === "disk" ? write : burn;
(function loop() {
  try {
    work();
  } catch {
    process.exit(1); // For example a full disk: the check sees that this load has ended.
  }
  setImmediate(loop);
})();
