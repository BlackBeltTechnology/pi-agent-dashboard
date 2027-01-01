// Child process of `blocking-query-worker.mjs`: writes `<file>.entered`, then runs until `<file>` exists.
// It also ends when its folder is gone (the test cleaned up before the next poll saw the file) or its parent
// died (a killed run): otherwise it would poll for good.
import { existsSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const file = process.argv[2];
const parent = process.ppid;
writeFileSync(`${file}.entered`, "");
const timer = setInterval(() => {
  if (existsSync(file) || !existsSync(dirname(file)) || process.ppid !== parent) clearInterval(timer);
}, 10);
