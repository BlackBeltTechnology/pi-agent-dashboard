/**
 * `pi-blender craft`: option parsing, exit codes per tool code, `--json`, the runtime gate and session teardown.
 *
 * See change: port-blender-craft-skills (test-plan E32, E33).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { type CliDeps, main, USAGE } from "../bin/blender.js";
import type { CraftOutcome, CraftRequest } from "../craft/runner.js";
import type { ToolErrorCode } from "../host/protocol.js";
import { cleanupAll, makeHarness, makeRoot } from "./helpers/fake-host-kit.js";
import { FakeSupervisor } from "./helpers/fake-supervisor.js";

afterEach(cleanupAll);

function cli(outcome: CraftOutcome, over: Partial<CliDeps> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const supervisor = new FakeSupervisor();
  const start = vi.fn((_req: CraftRequest) => ({ promise: Promise.resolve(outcome), cancel() {} }));
  const cwd = makeRoot();
  const deps: Partial<CliDeps> = { stdout: (t) => out.push(t), stderr: (t) => err.push(t), cwd: () => cwd, craftSupervisor: () => supervisor, startCraft: start, ...over };
  return { run: (...argv: string[]) => main(["craft", ...argv], deps), out, err, supervisor, start };
}

const base = { sessionReset: false, durationMs: 5 };
const good: CraftOutcome = { ...base, ok: true, report: { tris: 3 }, outputs: [{ path: "blender-out/a.blend", bytes: 9 }] };

const EXIT: Record<number, ToolErrorCode[]> = {
  1: ["invalid-arguments", "script-not-found", "path-outside-root", "input-not-found", "limit-exceeded", "spec-invalid", "backend-unsupported", "backend-mismatch", "reset-required"],
  69: ["jspi-unavailable", "provision-failed", "boot-failed", "backend-unavailable"],
  70: ["script-failed", "gate-failed", "python-error", "timeout", "session-crashed"],
};

describe("pi-blender craft", () => {
  it.each(Object.entries(EXIT).flatMap(([exit, codes]) => codes.map((c) => [c, Number(exit)] as const)))("E32: %s exits %i, with and without --json", async (code, exit) => {
    const outcome: CraftOutcome = { ...base, ok: false, code, message: "why", report: { a: 1 } };
    const plain = cli(outcome);
    expect(await plain.run("s", "x")).toBe(exit);
    expect(plain.out).toEqual([]);
    expect(plain.err.join("")).toContain(`${code}: why`);
    const json = cli(outcome);
    expect(await json.run("s", "x", "--json")).toBe(exit);
    expect(json.out).toHaveLength(1);
    expect(JSON.parse(json.out[0])).toEqual({ code, message: "why" });
    expect(json.supervisor.shutdownCalls).toBe(1);
  });

  it("E32: success exits 0; --json prints one object with result and outputs", async () => {
    const plain = cli(good);
    expect(await plain.run("s", "x")).toBe(0);
    expect(plain.out.join("")).toContain("wrote blender-out/a.blend (9 bytes)");
    const json = cli(good);
    expect(await json.run("s", "x", "--json")).toBe(0);
    expect(JSON.parse(json.out.join(""))).toMatchObject({ skill: "s", script: "x", backend: "wasm", result: { tris: 3 }, outputs: good.ok ? good.outputs : [] });
  });

  it("parses its own options before `--` and passes the rest to the script verbatim", async () => {
    const c = cli(good);
    expect(await c.run("s", "x", "--backend", "native", "--input", "a.png", "--input=b.png", "--out-dir", "o", "--reset", "--timeout", "7", "--", "--json", "--spec", "p.json")).toBe(0);
    expect(c.start.mock.calls[0][0]).toEqual({ skill: "s", script: "x", args: ["--json", "--spec", "p.json"], inputs: ["a.png", "b.png"], outputDir: "o", backend: "native", reset: true, timeoutSec: 7 });
    expect(c.out.join("")).not.toMatch(/^\{"/); // `--json` after `--` belongs to the script
  });

  it.each([[["s"]], [["s", "x", "y"]], [["s", "x", "--nope"]], [["s", "x", "--backend"]], [["s", "x", "--backend", "auto"]], [["s", "x", "--timeout", "0"]], [["s", "x", "--timeout", "abc"]]])(
    "%j is invalid-arguments, exit 1, nothing started",
    async (argv) => {
      const c = cli(good);
      expect(await c.run(...argv)).toBe(1);
      expect(c.err.join("")).toContain("invalid-arguments");
      expect(c.start).not.toHaveBeenCalled();
    },
  );

  it("--help prints the usage naming craft and exits 0", async () => {
    const c = cli(good);
    expect(await c.run("--help")).toBe(0);
    expect(c.err.join("")).toBe(USAGE);
    expect(USAGE).toMatch(/^ {2}craft <skill> <script>/m);
  });

  it("E33: Node 22 with the wasm backend exits 69 naming Node 24 or newer; an unknown script exits 1", async () => {
    const h = makeHarness({}, { probe: { mode: "unavailable", node: "v22.22.0" } });
    const real = { craftSupervisor: () => h.supervisor(), startCraft: undefined };
    const gate = cli(good, real);
    expect(await gate.run("blender-object-animation", "cycle_budget", "--backend", "wasm", "--json", "--", "--demo")).toBe(69);
    expect(JSON.parse(gate.out[0])).toMatchObject({ code: "jspi-unavailable", message: expect.stringContaining("Node 24 or newer") });
    const unknown = cli(good, real);
    expect(await unknown.run("blender-object-animation", "nope", "--json")).toBe(1);
    expect(JSON.parse(unknown.out[0]).code).toBe("script-not-found");
    expect(h.spies.provision).not.toHaveBeenCalled();
  });
});
