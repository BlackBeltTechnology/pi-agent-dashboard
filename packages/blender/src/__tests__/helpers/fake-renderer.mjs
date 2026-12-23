// Scripted fake renderer, usable as `JOLTEON_BIN` (Jolteon argv: `render <glb> ... --res WxH ... --out <png>`)
// or `BLENDER_BIN` (native argv: `... -- <JSON {glb,out,width,height,...}>`), through a `#!/bin/sh` wrapper
// (`fake-renderer-kit.ts`). Behaviour comes from the JSON file named by FAKE_RENDERER_CONFIG:
//   { "log": "<path>",            // JSONL: {type:"start"|"end", pid, t, argv, env, grandchild?}
//     "steps": [ {                // indexed by start number (0-based); missing → write a PNG, exit 0
//       "delayMs": 0,             // sleep before acting
//       "never": true,            // stall forever (after writing `partialBytes`, if any)
//       "grandchild": true,       // spawn a stalled grandchild (same process group) first; pid logged
//       "lines": 0, "lastLine": "",   // print N numbered stderr lines, then `lastLine`
//       "partialBytes": 0,        // write this many bytes to the out path before stalling / exiting
//       "bytes": 0,               // pad the written PNG to exactly this size
//       "exit": 0 } ] }           // exit code (non-zero: no PNG unless partialBytes)
// The config is read via an env var whose name passes the native env scrub (no BLENDER_/PYTHON prefix).
import { spawn } from "node:child_process";
import * as fs from "node:fs";

const cfgPath = process.env.FAKE_RENDERER_CONFIG;
const cfg = cfgPath ? JSON.parse(fs.readFileSync(cfgPath, "utf8")) : {};
const argv = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function count() {
  if (!cfg.log || !fs.existsSync(cfg.log)) return 0;
  return fs
    .readFileSync(cfg.log, "utf8")
    .split("\n")
    .filter((l) => l && JSON.parse(l).type === "start").length;
}
function record(entry) {
  if (cfg.log) fs.appendFileSync(cfg.log, `${JSON.stringify({ ...entry, pid: process.pid, t: Date.now() })}\n`);
}

let out;
let width = 960;
let height = 640;
const dd = argv.indexOf("--");
if (dd >= 0) {
  const p = JSON.parse(argv[dd + 1]);
  out = p.out;
  width = p.width;
  height = p.height;
} else {
  out = argv[argv.indexOf("--out") + 1];
  const res = argv[argv.indexOf("--res") + 1];
  if (res) [width, height] = res.split("x").map(Number);
}

function png(w, h, size) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write("IHDR", 4, "ascii");
  ihdr.writeUInt32BE(w, 8);
  ihdr.writeUInt32BE(h, 12);
  ihdr[16] = 8;
  ihdr[17] = 6;
  const base = Buffer.concat([sig, ihdr]);
  return size && size > base.length ? Buffer.concat([base, Buffer.alloc(size - base.length)]) : base;
}

const n = count();
const step = (cfg.steps ?? [])[n] ?? {};
let grandchild;
if (step.grandchild) {
  grandchild = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }).pid;
}
record({ type: "start", n, argv, cwd: process.cwd(), env: Object.keys(process.env), grandchild });

if (step.delayMs) await sleep(step.delayMs);
for (let i = 0; i < (step.lines ?? 0); i++) process.stderr.write(`line ${i}\n`);
if (step.lastLine) process.stderr.write(`${step.lastLine}\n`);
if (step.partialBytes) fs.writeFileSync(out, Buffer.alloc(step.partialBytes, 1));
if (step.never) {
  setInterval(() => {}, 1000);
} else {
  const code = step.exit ?? 0;
  if (code === 0 && !step.partialBytes) fs.writeFileSync(out, png(width, height, step.bytes));
  record({ type: "end", n });
  // stderr is a pipe, so writes are async on POSIX: exiting before they are flushed drops the last lines.
  process.stderr.write("", () => process.exit(code));
}
