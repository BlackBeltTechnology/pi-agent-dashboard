// A context-mode-sourced tool registered between prompts refuses the kernel at the
// next epoch, before either the kernel or kb-extension acts (test-plan #E7), in
// both load orders.
// See change: context-manager-kernel (task 4.2).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { DOX_DELIMITER } from "../../../kb-extension/src/doctrine.js";
import kbExtension from "../../../kb-extension/src/extension.js";
import { createKernel } from "../extension.js";
import { getSessionState, resolveState } from "../state.js";
import { bothOrders, createFakePi, type FakeExtension, fromPiFactory } from "./helpers/fake-pi.js";

let home: string;
let cwd: string;
let loadDir: string;
let prevHome: string | undefined;
let prevEnv: string | undefined;
let warn: MockInstance<typeof console.warn>;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "cm-late-home-"));
  cwd = mkdtempSync(join(tmpdir(), "cm-late-cwd-"));
  loadDir = mkdtempSync(join(tmpdir(), "cm-late-load-"));
  prevHome = process.env.HOME;
  prevEnv = process.env.PI_CONTEXT_MANAGER;
  process.env.HOME = home;
  process.env.PI_CONTEXT_MANAGER = "1";
  delete process.env.KB_DOCTRINE_PATH;
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  if (prevHome === undefined) delete process.env.HOME;
  else process.env.HOME = prevHome;
  if (prevEnv === undefined) delete process.env.PI_CONTEXT_MANAGER;
  else process.env.PI_CONTEXT_MANAGER = prevEnv;
  for (const d of [home, cwd, loadDir]) rmSync(d, { recursive: true, force: true });
});

/** Registers a context-mode tool on demand; its `sourceInfo` path lies inside a package named context-mode. */
const contextMode = (): FakeExtension & { registerLate: () => void } => {
  mkdirSync(join(loadDir, "cm", "dist"), { recursive: true });
  writeFileSync(join(loadDir, "cm", "package.json"), JSON.stringify({ name: "context-mode" }));
  let api: { registerTool: (t: Record<string, unknown>) => void } | undefined;
  return {
    name: "context-mode",
    sourceInfo: { source: "local", path: join(loadDir, "cm", "dist", "index.js") },
    factory: (pi) => {
      api = pi as never;
    },
    registerLate: () => api?.registerTool({ name: "ctx_execute", description: "x", parameters: {} }),
  };
};

/** Stands in for kb-extension's future per-event `resolveState` call: it records what state it sees. */
const probe = (name: string, seen: string[]): FakeExtension => ({
  name,
  factory: (pi) => {
    (pi as unknown as { on: (e: string, fn: (ev: Record<string, unknown>, ctx: never) => unknown) => void }).on(
      "before_agent_start",
      (ev, ctx) => {
        seen.push(String(resolveState(ctx, ev.systemPromptOptions as object)));
      },
    );
  },
});

const kernel = (): FakeExtension => fromPiFactory("kernel", createKernel({ loadCwd: loadDir }));
const kb = (): FakeExtension => fromPiFactory("kb-extension", kbExtension);

async function baselineDoctrine(): Promise<string | undefined> {
  const fake = createFakePi({ cwd, extensions: [kb()] });
  await fake.start();
  await fake.beforeAgentStart({ messageType: "user", prompt: "one" });
  const t2 = await fake.beforeAgentStart({ messageType: "user", prompt: "two" });
  return t2.systemPromptOptions.sections.dox_doctrine;
}

describe("package loaded between prompts (E7)", () => {
  it.each(bothOrders("kernel", "kb-extension"))("refused at prompt 2's epoch before either handler acts (%s first, then %s)", async (first, second) => {
    const expectedDoctrine = await baselineDoctrine();
    expect(expectedDoctrine).toContain(DOX_DELIMITER); // the baseline is not empty

    const seen: string[] = [];
    const late = contextMode();
    const byName: Record<string, FakeExtension> = { kernel: kernel(), "kb-extension": kb() };
    // a probe sits ahead of the first and after the second: whichever handler reaches the epoch first checks.
    const fake = createFakePi({
      cwd,
      extensions: [late, probe("probe-before", seen), byName[first] as FakeExtension, byName[second] as FakeExtension, probe("probe-after", seen)],
    });
    await fake.start();

    await fake.beforeAgentStart({ messageType: "user", prompt: "one" });
    expect(getSessionState(fake.ctx.sessionManager)).toBe("active");
    expect(fake.getActiveTools()).toContain("context_search");
    expect(seen).toEqual(["active", "active"]);
    expect(warn.mock.calls.filter((c) => String(c[0]).startsWith("[context-manager]"))).toEqual([]);
    seen.length = 0;

    late.registerLate();
    const t2 = await fake.beforeAgentStart({ messageType: "user", prompt: "two" });

    expect(seen).toEqual(["refused", "refused"]); // both probes, ahead of and after both extensions
    expect(getSessionState(fake.ctx.sessionManager)).toBe("refused");
    expect(t2.systemPromptOptions.sections.dox_doctrine).toBe(expectedDoctrine);
    expect(fake.errors).toEqual([]);
    const transitions = warn.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith("[context-manager]"));
    expect(transitions).toHaveLength(1);
    expect(transitions[0]).toContain("context-mode");
    expect(fake.notifications).toHaveLength(1);
    for (const t of ["context_search", "context_get"]) expect(fake.getActiveTools()).not.toContain(t);
    expect(fake.getActiveTools()).toContain("ctx_execute"); // only the kernel's tools are removed

    // later epochs neither re-notify nor re-log
    await fake.beforeAgentStart({ messageType: "user", prompt: "three" });
    await fake.turnStart();
    expect(fake.notifications).toHaveLength(1);
    expect(warn.mock.calls.filter((c) => String(c[0]).startsWith("[context-manager]"))).toHaveLength(1);
  });
});
