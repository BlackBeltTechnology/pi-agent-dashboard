#!/usr/bin/env node
/**
 * `openspec-pipeline <subcommand>` dispatcher (the package `bin`, `dist/cli.js`).
 *
 * Each subcommand module exports `main(argv): number | Promise<number>` returning
 * the exit code; this file maps a name to a lazy `import()` so a subcommand only
 * loads its own dependencies. `--help` / `-h` right after the subcommand is answered
 * here (exit 0, stdout names the subcommand) so every module — including ones not
 * yet implemented — responds the same way.
 */

type Main = (argv: string[]) => number | Promise<number>;

interface Subcommand {
  summary: string;
  load: () => Promise<{ main: Main }>;
}

export const SUBCOMMANDS: Record<string, Subcommand> = {
  config: { summary: "resolve .pi/openspec-pipeline.json (config --json)", load: () => import("./config.ts") },
  "deps-gate": { summary: "ship-it step 1.5 dependency gate (--change <name>)", load: () => import("./openspec-deps-gate.ts") },
  "review-prompt": {
    summary: "generate the step-4.5 reviewer prompt; --state / --new-run / --validate-ledger",
    load: () => import("./review-prompt.ts"),
  },
  "stale-dirs": { summary: "drop archived change dirs the branch re-adds (--change <c> [--fix])", load: () => import("./stale-change-dirs.ts") },
  manifest: { summary: "parse test-plan.md / decide the leftover-task defer rule", load: () => import("./manifest.ts") },
  ledger: { summary: "validate a review fix ledger", load: () => import("./ledger.ts") },
  exec: { summary: "run a trusted config command by key (exec <configKey>)", load: () => import("./exec.ts") },
  trust: { summary: "check, grant (terminal) or request (dashboard approval) trust for the project's executable config: --check | --grant | --request", load: () => import("./trust.ts") },
  isolate: { summary: "isolation-mode steps: enter / finish", load: () => import("./isolate.ts") },
  review: { summary: "isolated local review (--subprocess)", load: () => import("./review.ts") },
  detect: { summary: "read-only project detection for the setup wizard (--json)", load: () => import("./setup/detect.ts") },
  "spec-collateral": { summary: "advisory spec-collateral scan (--change <name>)", load: () => import("./spec-collateral.ts") },
};

const NAMES = Object.keys(SUBCOMMANDS);

function usage(): string {
  const width = Math.max(...NAMES.map((n) => n.length));
  return [
    "usage: openspec-pipeline <subcommand> [args…]",
    "",
    "subcommands:",
    ...NAMES.map((n) => `  ${n.padEnd(width)}  ${(SUBCOMMANDS[n] as Subcommand).summary}`),
    "",
    "Run `openspec-pipeline <subcommand> --help` for one subcommand.",
    "",
  ].join("\n");
}

/** Run the CLI; returns the exit code. */
export async function run(argv: string[]): Promise<number> {
  const [name, ...rest] = argv;
  if (name === undefined) {
    process.stderr.write(usage());
    return 2;
  }
  if (name === "--help" || name === "-h") {
    process.stdout.write(usage());
    return 0;
  }
  const sub = Object.hasOwn(SUBCOMMANDS, name) ? SUBCOMMANDS[name] : undefined;
  if (!sub) {
    process.stderr.write(`openspec-pipeline: unknown subcommand '${name}'\nvalid subcommands: ${NAMES.join(", ")}\n`);
    return 2;
  }
  if (rest[0] === "--help" || rest[0] === "-h") {
    process.stdout.write(`usage: openspec-pipeline ${name} [args…]\n${sub.summary}\n`);
    return 0;
  }
  return (await sub.load()).main(rest);
}

run(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    process.stderr.write(`openspec-pipeline: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  },
);
