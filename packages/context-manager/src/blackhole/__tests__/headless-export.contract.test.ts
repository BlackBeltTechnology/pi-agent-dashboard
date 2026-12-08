// Part of the pi-blackhole fork; not upstream code.
/**
 * @structural-pin headless export contract reads the fork and upstream source/dist text to locate the entries the real pi binary loads
 *
 * Headless export (test-plan E34, tasks 5.7 and 5.10): the real pi binary of the repo (1.8.0) runs
 *   pi --context-export "days:7 mode:timeline out:<f>" --no-session -p
 * with the fork (kernel flag on) and the same export through upstream `pi-blackhole@0.5.20`
 * (`--blackhole-export`) over the same three sessions in a temp project. Both exit 0 and the output
 * files are byte-equal. This is also the 5.10 check of the host assumptions the headless path relies
 * on (`session_start` awaited before exit, `ctx.shutdown()` a no-op in print mode, stdout taken over:
 * summary on stderr): the process ends by itself with the file written.
 * A refused session (upstream installed too) runs no fork export.
 * See change: context-manager-blackhole-fork (tasks 5.7, 5.10).
 */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeScopeDir } from "../project-recall/corpus.js";
import { type Env, makeEnv, upstreamExtension } from "./fork-rig.js";

vi.setConfig({ testTimeout: 240_000 });

const here = path.dirname(fileURLToPath(import.meta.url));
const forkEntry = path.resolve(here, "..", "..", "extension.ts");
/** The repo's pi binary: `node_modules/@earendil-works/pi-coding-agent/dist/cli.js`, found walking up (the package exports only its `import` entry). */
function findPiCli(): string {
  for (let dir = here; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, "node_modules", "@earendil-works", "pi-coding-agent", "dist", "cli.js");
    if (existsSync(candidate)) return candidate;
    if (path.dirname(dir) === dir) throw new Error("pi-coding-agent is not installed");
  }
}
const piCli = findPiCli();

let env: Env;
afterEach(() => env?.cleanup());

/**
 * The export prints its window (`now - days → now`), so two runs only agree byte for byte on a shared
 * clock: both processes preload a module freezing `Date` at NOW, and the sessions are dated relative to it.
 */
const NOW = Date.parse("2026-12-08T12:00:00.000Z");
const daysAgo = (n: number): string => new Date(NOW - n * 86_400_000).toISOString();
const FROZEN_CLOCK = `const NOW = ${NOW};
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(NOW);
    else super(...args);
  }
  static now() {
    return NOW;
  }
};
`;

/** One session JSONL (v3) with a user message and one observation, inside the temp project's scope dir. */
function seedSession(env: Env, cwd: string, index: number): void {
  const dir = path.join(env.agentDir, "sessions", encodeScopeDir(cwd));
  mkdirSync(dir, { recursive: true });
  const lines = [
    { type: "session", version: 3, id: `ses-headless-${index}`, timestamp: daysAgo(3 - index * 0.5), cwd },
    { type: "message", id: `m${index}`, timestamp: daysAgo(2 - index * 0.5), message: { role: "user", content: `hello from session ${index}` } },
    {
      type: "custom",
      id: `c${index}`,
      timestamp: daysAgo(2 - index * 0.5),
      customType: "om.observations.recorded",
      data: {
        observations: [
          { id: `aaaa0000000${index}`, content: `Headless probe fact ${index}`, relevance: index === 1 ? "critical" : "high", timestamp: daysAgo(2 - index * 0.5), sourceEntryIds: [`m${index}`], tokenCount: 5 },
        ],
        coversUpToId: `m${index}`,
      },
    },
  ];
  writeFileSync(path.join(dir, `seed-${index}.jsonl`), `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
}

interface Run {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** `pi <args>` in the project dir with the temp agent dir; no network, a dummy credential so print mode finds a model. */
function pi(cwd: string, env: Env, args: string[], extraEnv: Record<string, string> = {}): Promise<Run> {
  const clock = path.join(env.root, "frozen-clock.mjs");
  writeFileSync(clock, FROZEN_CLOCK);
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      [piCli, "--offline", "-ne", ...args],
      {
        cwd,
        timeout: 200_000,
        maxBuffer: 10_000_000,
        env: {
          ...process.env,
          PI_CODING_AGENT_DIR: env.agentDir,
          HOME: path.join(env.root, "home"),
          PI_OFFLINE: "1",
          NODE_OPTIONS: `--import ${pathToFileURL(clock).href}`,
          ANTHROPIC_API_KEY: "sk-ant-headless-export-test",
          ...extraEnv,
        },
      },
      (error, stdout, stderr) => resolve({ code: error ? ((error as { code?: number }).code ?? 1) : 0, stdout, stderr }),
    );
    child.stdin?.end();
  });
}

describe("headless --context-export (E34, 5.10)", () => {
  it("exits 0 and writes a file byte-equal to upstream's --blackhole-export on the same sessions", async () => {
    env = makeEnv({ flag: true });
    const cwd = path.join(env.root, "work");
    mkdirSync(cwd, { recursive: true });
    for (const i of [1, 2, 3]) seedSession(env, cwd, i);

    const fork = await pi(cwd, env, ["-e", forkEntry, "--context-export", "days:7 mode:timeline out:fork-export.md", "--no-session", "-p"], { PI_CONTEXT_MANAGER: "1" });
    expect(fork.stderr + fork.stdout).toContain("fork-export.md"); // the summary reaches stdio (stdout is taken over: it lands on stderr)
    expect(fork.code).toBe(0);

    const upstream = await pi(cwd, env, ["-e", upstreamExtension(), "--blackhole-export", "days:7 mode:timeline out:upstream-export.md", "--no-session", "-p"]);
    expect(upstream.code).toBe(0);

    const forkFile = readFileSync(path.join(cwd, "fork-export.md"), "utf8");
    expect(forkFile).toContain("# Project memory timeline");
    for (const i of [1, 2, 3]) expect(forkFile).toContain(`Headless probe fact ${i}`);
    expect(Buffer.from(forkFile).equals(readFileSync(path.join(cwd, "upstream-export.md")))).toBe(true);
  });

  it("a refused session (upstream installed too) runs no fork export", async () => {
    env = makeEnv({ flag: true });
    const cwd = path.join(env.root, "work");
    mkdirSync(cwd, { recursive: true });
    seedSession(env, cwd, 1);

    const run = await pi(cwd, env, ["-e", forkEntry, "-e", upstreamExtension(), "--context-export", "days:7 mode:timeline out:refused.md", "--no-session", "-p"], { PI_CONTEXT_MANAGER: "1" });
    expect(run.code).toBe(0);
    expect(existsSync(path.join(cwd, "refused.md"))).toBe(false);
  });
});
