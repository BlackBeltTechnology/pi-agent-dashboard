// Fake native Blender for the craft tests: argv = <step.json> <log.jsonl> <blender argv...>. Logs its start, then
// follows the step: write files below the output area, write the result envelope, sleep, exit.
// See change: port-blender-craft-skills.
import * as fs from "node:fs";
import * as path from "node:path";

const [stepPath, logPath, ...argv] = process.argv.slice(2);
const step = JSON.parse(fs.readFileSync(stepPath, "utf8"));
const config = JSON.parse(fs.readFileSync(argv[argv.length - 1], "utf8"));
fs.appendFileSync(logPath, `${JSON.stringify({ pid: process.pid, argv, cwd: process.cwd(), env: process.env, config })}\n`);

const write = (rel, data) => {
  const file = path.join(config.out, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
};
for (const [rel, text] of Object.entries(step.files ?? {})) write(rel, text);
for (const [rel, n] of Object.entries(step.bytes ?? {})) write(rel, Buffer.alloc(n));
if (step.stderr) process.stderr.write(`${step.stderr}\n`);
if (step.delayMs) await new Promise((r) => setTimeout(r, step.delayMs));
if (step.envelope !== null) fs.writeFileSync(config.result, step.envelope);
process.exit(step.exit ?? 0);
