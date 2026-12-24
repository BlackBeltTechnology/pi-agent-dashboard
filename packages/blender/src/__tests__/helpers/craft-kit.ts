/**
 * Fixture craft skill for the runner tests: a temporary skills directory with one skill `demo` whose manifest the
 * test provides, an envelope builder and a fake native Blender (`fake-blender.mjs` behind a `#!/bin/sh` wrapper).
 *
 * See change: port-blender-craft-skills (design "Seams under test").
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type { ScriptEntry } from "../../craft/manifest.js";
import { type CraftDeps, type CraftOutcome, type CraftRequest, startCraft } from "../../craft/runner.js";
import { type Limits, resolveLimits } from "../../mcp/workspace.js";
import { defaultRenderDeps, type RenderDeps } from "../../render/render.js";
import { makeRoot, tmpDir } from "./fake-host-kit.js";
import { FakeSupervisor, okOutcome } from "./fake-supervisor.js";

const REAL_SKILLS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../.pi/skills");
/** Entry of the E40 child process (spawned via tsx, never read as text). */
export const CRAFT_NATIVE_CHILD = fileURLToPath(new URL("./craft-native-child.ts", import.meta.url));
const FAKE_BLENDER = fileURLToPath(new URL("./fake-blender.mjs", import.meta.url));

export const entry = (over: Partial<ScriptEntry> = {}): ScriptEntry => ({
  summary: "fixture",
  backends: ["wasm", "native"],
  needs: [],
  wipesScene: false,
  args: {},
  closure: [],
  ...over,
});

/** A skills directory holding skill `demo`; each script is `[entry, python source]`. The shared helpers are the shipped ones. */
export function skillsWith(scripts: Record<string, [ScriptEntry, string?]>): string {
  const dir = tmpDir("craft-skills-");
  fs.cpSync(path.join(REAL_SKILLS, "blender/scripts"), path.join(dir, "blender/scripts"), { recursive: true, filter: (f) => !f.includes("__pycache__") });
  fs.mkdirSync(path.join(dir, "demo/scripts"), { recursive: true });
  const shared = ["_craft_boot.py", "bx/__init__.py", "bx/checks.py", "bx/compat.py", "bx/io.py", "bx/render.py", "bx/scene.py"].map((f) => `blender/scripts/${f}`);
  for (const [name, [, source]] of Object.entries(scripts)) fs.writeFileSync(path.join(dir, "demo/scripts", `${name}.py`), source ?? "pass\n");
  fs.writeFileSync(
    path.join(dir, "demo/manifest.json"),
    JSON.stringify({ version: 1, shared, scripts: Object.fromEntries(Object.entries(scripts).map(([n, [e]]) => [n, e])) }),
  );
  return dir;
}

export const request = (over: Partial<CraftRequest> = {}): CraftRequest => ({
  skill: "demo",
  script: "run",
  args: [],
  inputs: [],
  outputDir: "blender-out",
  backend: "wasm",
  reset: false,
  timeoutSec: 30,
  ...over,
});

export const okEnvelope = (result: Record<string, unknown> = {}): string => JSON.stringify({ status: "ok", result: { ok: true, ...result } });
export const failedEnvelope = (code: string | undefined, message = "boom"): string => JSON.stringify({ status: "failed", ...(code === undefined ? {} : { code }), message, result: { ok: false } });

export function write(root: string, rel: string, data: string | Uint8Array = "x"): void {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), data);
}

export interface Kit {
  root: string;
  supervisor: FakeSupervisor;
  deps: CraftDeps;
  run(over?: Partial<CraftRequest>): Promise<CraftOutcome>;
}

/** A runner over a fake supervisor that answers with `answer` (default: success, no files). */
export function craftKit(skillsDir: string, opts: { answer?: Partial<ReturnType<typeof okOutcome>>; limits?: Limits; render?: RenderDeps } = {}): Kit {
  const root = makeRoot();
  const supervisor = new FakeSupervisor(() => okOutcome({ craftResult: okEnvelope(), ...opts.answer }));
  const deps: CraftDeps = { root, limits: opts.limits ?? resolveLimits({}), supervisor, skillsDir, render: opts.render };
  return {
    root,
    supervisor,
    deps,
    run: async (over) => {
      const o = await startCraft(request(over), deps).promise;
      if ("cancelled" in o) throw new Error("cancelled");
      return o;
    },
  };
}

/** The craft arguments and staged files of the only request a fake supervisor saw. */
export async function staged(s: FakeSupervisor): Promise<{ argv: string[]; dirs: string[]; files: Record<string, string>; guardScene: boolean; reset: boolean }> {
  const req = s.requests[s.requests.length - 1];
  const files = (await req.stage?.())?.files ?? {};
  return {
    ...(req.args as unknown as { argv: string[]; dirs: string[]; guardScene: boolean; reset: boolean }),
    files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, Buffer.from(v).toString("utf8")])),
  };
}

export interface FakeBlenderStep {
  /** Files written below the output area. */
  files?: Record<string, string>;
  bytes?: Record<string, number>;
  envelope?: string;
  stderr?: string;
  delayMs?: number;
  exit?: number;
}

export function fakeBlender(step: FakeBlenderStep = {}, env: NodeJS.ProcessEnv = {}) {
  const dir = tmpDir("fake-blender-");
  const cfg = path.join(dir, "step.json");
  const log = path.join(dir, "log.jsonl");
  const bin = path.join(dir, "blender");
  const pidFile = path.join(dir, "pid");
  const setStep = (s: FakeBlenderStep): void => fs.writeFileSync(cfg, JSON.stringify({ envelope: okEnvelope(), ...s }));
  setStep(step);
  // Paths are baked into the wrapper: the child's environment is allowlisted.
  fs.writeFileSync(bin, `#!/bin/sh\necho $$ > "${pidFile}"\nexec "${process.execPath}" "${FAKE_BLENDER}" "${cfg}" "${log}" "$@"\n`, { mode: 0o755 });
  const render = defaultRenderDeps({ PATH: process.env.PATH, HOME: dir, BLENDER_BIN: bin, ...env });
  return {
    bin,
    render,
    setStep,
    /** Pid of the last child, known before the fake itself has booted (`exec` keeps it). */
    pid: (): number => Number(fs.readFileSync(pidFile, "utf8")),
    log: (): { pid: number; argv: string[]; cwd: string; env: Record<string, string>; config: Record<string, unknown> }[] =>
      fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [],
  };
}
