/**
 * CLI for the on-demand LoRA dataset export. Invoked ONLY by an operator (via
 * the `build-lora-dataset` skill); never wired to a lifecycle trigger.
 * Every choice is an explicit flag: the skill asks the operator first.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { type ExportOptions, exportDataset } from "./export.js";
import { TEMPLATES } from "./template.js";

const REQUIRED = ["out", "context-tokens", "min-score"] as const;

function num(v: string | undefined): number | undefined {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`not a number: ${v}`);
  return n;
}

export async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: {
      out: { type: "string" },
      "sessions-root": { type: "string" },
      project: { type: "string", multiple: true },
      model: { type: "string", multiple: true },
      since: { type: "string" },
      until: { type: "string" },
      "min-score": { type: "string" },
      "context-tokens": { type: "string" },
      "cap-task-type": { type: "string" },
      "cap-tool": { type: "string" },
      template: { type: "string", default: "chatml" },
      "system-prompt-file": { type: "string" },
      val: { type: "string" },
      test: { type: "string" },
      seed: { type: "string" },
      golden: { type: "string" },
      "embed-module": { type: "string" },
    },
  });
  const missing = REQUIRED.filter((k) => values[k] === undefined);
  if (missing.length) {
    console.error(`missing required flags: ${missing.map((k) => `--${k}`).join(", ")} (ask the operator; there are no silent defaults)`);
    return 2;
  }
  const template = TEMPLATES[values.template ?? "chatml"];
  if (!template) {
    console.error(`unknown template: ${values.template} (known: ${Object.keys(TEMPLATES).join(", ")})`);
    return 2;
  }
  const embedMod = values["embed-module"]
    ? ((await import(pathToFileURL(resolve(values["embed-module"])).href)) as { default: (t: string) => Promise<number[]> })
    : undefined;

  const opts: ExportOptions = {
    outDir: resolve(values.out as string),
    sessionsRoot: values["sessions-root"] ? resolve(values["sessions-root"]) : join(homedir(), ".pi", "agent", "sessions"),
    scope: { projects: values.project, models: values.model, since: values.since, until: values.until },
    minScore: num(values["min-score"]),
    contextTokens: num(values["context-tokens"]),
    mixture: { perTaskType: num(values["cap-task-type"]), perTool: num(values["cap-tool"]) },
    template,
    systemPrompt: values["system-prompt-file"] ? readFileSync(values["system-prompt-file"], "utf-8").trim() : undefined,
    split: { val: num(values.val), test: num(values.test), seed: values.seed },
    goldenSize: num(values.golden),
    dedup: embedMod ? { embed: embedMod.default } : undefined,
  };
  const result = await exportDataset(opts);
  console.log(JSON.stringify({ outDir: result.outDir, files: result.files, examples: result.stats.examples, dedup: result.stats.dedup }, null, 2));
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    },
  );
}
