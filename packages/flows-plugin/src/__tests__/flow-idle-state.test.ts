/**
 * Idle (not-started) flow state for the attach-before-run panel.
 *
 * The idle state is built by replaying a fake `flow_started` shaped exactly like
 * pi-flows 0.5.0 `onFlowStarted` through the real reducer, so the not-started
 * graph + cards equal what a real start shows. Also pins slot resolution and the
 * attachment-consumption boundary. See change: attach-flow-before-run (D1, D3, D4).
 */

import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import type { FlowState } from "../types.js";
import { describe, expect, it } from "vitest";
import { deriveFlowEdges } from "../client/flow-edges.js";
import {
  buildIdleFlowState,
  type IdleLoad,
  isAttachmentConsumed,
  resolveFlowSlot,
} from "../client/flow-idle-state.js";
import { reduceFlowEvent } from "../reducer.js";
import { deriveChipFlow } from "../client/FlowsContextGroup.js";
import { reduceFlowsSessionState } from "../client/FlowsSessionStateContext.js";

function ev(type: string, data: Record<string, unknown>): DashboardEvent {
  return { seq: 1, timestamp: 0, sessionId: "s1", eventType: type, data } as unknown as DashboardEvent;
}

function ready(content: string, name = "test:kinds", source = "/p/.pi/flows/flows/test/kinds/flow.yaml"): FlowState {
  const r = buildIdleFlowState(content, { name, source });
  if (r.kind !== "ready") throw new Error(`expected ready, got ${r.message}`);
  return r.flowState;
}

function edgesOf(s: FlowState) {
  return deriveFlowEdges(
    (s.dagSteps ?? []).map((d) => ({
      id: d.id,
      type: d.stepType,
      blockedBy: d.blockedBy,
      branches: d.branches,
      onComplete: d.onComplete,
      onError: d.onError,
    })),
  );
}

// Every kind declares every routing key; the 0.5.0 parser keeps only its subset.
const KINDS_YAML = `
name: kinds
description: all node kinds
steps:
  - id: a
    type: agent
    agent: alpha
    blockedBy: []
    branches: { x: b }
    on_error: fix
  - id: fk
    type: fork
    question: Which?
    options: [one, two]
    blockedBy: [a]
    on_error: fix
    branches: { one: c, two: cd }
  - id: c
    type: code
    blockedBy: [fk]
    branches: { y: a }
    on_error: fix
  - id: cd
    type: code-decision
    blockedBy: [c]
    on_error: fix
    branches: { again: a, done: ad }
  - id: ad
    type: agent-decision
    agent: judge
    task: decide
    blockedBy: [cd]
    on_error: fix
    branches: { ok: fix }
  - id: fix
    type: agent
    agent: fixer
`;

// What pi-flows 0.5.0 onFlowStarted would emit for KINDS_YAML (flow-tui.ts):
// `blockedBy: step.blockedBy || []`, `branches: step.branches`, `onError: step.on_error`
// over the per-kind parsed step. pi-flows 0.10.0 parses `on_error` for EVERY
// kind (flow-parser-yaml.ts), so decisions/forks carry it too.
// See change: fix-flow-graph-engine-order (D4).
const KINDS_STARTED_PAYLOAD = {
  flowName: "test:kinds",
  task: "",
  source: "/p/.pi/flows/flows/test/kinds/flow.yaml",
  steps: [
    { id: "a", stepType: "agent", agent: "alpha", blockedBy: [], onError: "fix" },
    { id: "fk", stepType: "fork", blockedBy: [], branches: { one: "c", two: "cd" }, onError: "fix" },
    { id: "c", stepType: "code", blockedBy: ["fk"], onError: "fix" },
    { id: "cd", stepType: "code-decision", blockedBy: ["c"], branches: { again: "a", done: "ad" }, onError: "fix" },
    { id: "ad", stepType: "agent-decision", agent: "judge", blockedBy: [], branches: { ok: "fix" }, onError: "fix" },
    { id: "fix", stepType: "agent", agent: "fixer", blockedBy: [] },
  ],
};

describe("buildIdleFlowState — topology matches a real 0.5.0 start (E1)", () => {
  it("dagSteps, agents order and derived edges equal the live start", () => {
    const idle = ready(KINDS_YAML);
    const live = reduceFlowEvent(null, ev("flow_started", KINDS_STARTED_PAYLOAD))!;
    expect(idle.dagSteps).toEqual(live.dagSteps);
    expect(Array.from(idle.agents.keys())).toEqual(Array.from(live.agents.keys()));
    expect(Array.from(idle.agents.values())).toEqual(Array.from(live.agents.values()));
    expect(edgesOf(idle)).toEqual(edgesOf(live));
  });

  it("drops the per-kind fields the 0.5.0 parser drops", () => {
    const d = new Map(ready(KINDS_YAML).dagSteps!.map((s) => [s.id, s]));
    expect(d.get("a")?.branches).toBeUndefined();
    expect(d.get("c")?.branches).toBeUndefined();
    expect(d.get("fk")?.blockedBy).toEqual([]);
    expect(d.get("ad")?.blockedBy).toEqual([]);
  });

  it("E24: carries on_error for code-decision, fork and agent-decision", () => {
    const d = new Map(ready(KINDS_YAML).dagSteps!.map((s) => [s.id, s]));
    expect(d.get("cd")?.onError).toBe("fix");
    expect(d.get("fk")?.onError).toBe("fix");
    expect(d.get("ad")?.onError).toBe("fix");
  });
});

describe("buildIdleFlowState — parser coercions (E2)", () => {
  it("wraps scalar blockedBy, stringifies branch targets, defaults blockedBy to []", () => {
    const s = ready(`
name: co
description: d
steps:
  - id: alpha
    type: agent
    agent: a
  - id: "2"
    type: agent
    agent: b
    blockedBy: alpha
  - id: dec
    type: code-decision
    branches: { go: 2 }
`);
    const d = new Map(s.dagSteps!.map((x) => [x.id, x]));
    expect(d.get("2")?.blockedBy).toEqual(["alpha"]);
    expect(d.get("dec")?.branches).toEqual({ go: "2" });
    expect(d.get("alpha")?.blockedBy).toEqual([]);
  });
});

describe("buildIdleFlowState — routing keys the engine does not emit (E3)", () => {
  it("never sets onComplete and draws no on_complete route edge", () => {
    const s = ready(`
name: oc
description: d
steps:
  - id: alpha
    type: agent
    agent: a
    on_complete: beta
  - id: beta
    type: agent
    agent: b
`);
    for (const step of s.dagSteps!) expect(step.onComplete).toBeUndefined();
    const routes = edgesOf(s).filter((e) => e.kind === "route" || e.label === "on_complete");
    expect(routes).toEqual([]);
  });
});

describe("buildIdleFlowState — definition cannot be loaded (E4)", () => {
  const head = "name: f\ndescription: d\nsteps:\n";
  const cases: Array<[string, string]> = [
    ["missing type", `${head}  - id: a\n    agent: x\n`],
    ["unknown type", `${head}  - id: a\n    type: shell\n`],
    ["missing id", `${head}  - type: agent\n    agent: x\n`],
    ["agent without agent", `${head}  - id: a\n    type: agent\n`],
    ["agent-decision without task", `${head}  - id: a\n    type: agent-decision\n    agent: j\n`],
    ["fork without question", `${head}  - id: a\n    type: fork\n    options: [x]\n`],
    ["fork without options", `${head}  - id: a\n    type: fork\n    question: q\n`],
    ["missing flow name", "description: d\nsteps:\n  - id: a\n    type: agent\n    agent: x\n"],
    ["steps not an array", "name: f\ndescription: d\nsteps: nope\n"],
    ["non-integer max_concurrent", `name: f\ndescription: d\nmax_concurrent: many\nsteps:\n  - id: a\n    type: agent\n    agent: x\n`],
    ["non-integer step timeout", `${head}  - id: a\n    type: code\n    timeout: soon\n`],
    ["input without a valid type", `name: f\ndescription: d\ninputs:\n  q: { type: date }\nsteps:\n  - id: a\n    type: agent\n    agent: x\n`],
  ];
  for (const [label, yaml] of cases) {
    it(`${label} → error`, () => {
      const r = buildIdleFlowState(yaml, { name: "f", source: "/x/flow.yaml" });
      expect(r.kind).toBe("error");
      if (r.kind === "error") expect(r.message.length).toBeGreaterThan(0);
      expect((r as { flowState?: unknown }).flowState).toBeUndefined();
    });
  }

  it("invalid YAML → error", () => {
    expect(buildIdleFlowState("a: [", { name: "f", source: "/x" }).kind).toBe("error");
  });
});

const SYNTHETIC_YAML = `
name: synthetic
description: Synthetic 2-agent e2e flow
task_required: false
max_concurrent: 2
steps:
  - id: alpha
    type: agent
    agent: e2e-alpha
    task: "alpha"
  - id: beta
    type: agent
    agent: e2e-beta
    blockedBy: [alpha]
    task: "beta"
`;

describe("buildIdleFlowState — nominal (E5)", () => {
  it("builds pending cards named by the catalog entry name + source", () => {
    const source = "/x/.pi/flows/flows/e2e/synthetic/flow.yaml";
    const s = ready(SYNTHETIC_YAML, "e2e:synthetic", source);
    expect(Array.from(s.agents.keys())).toEqual(["alpha", "beta"]);
    for (const a of s.agents.values()) expect(a.status).toBe("pending");
    expect(s.agents.get("beta")?.blockedBy).toEqual(["alpha"]);
    expect(s.flowName).toBe("e2e:synthetic");
    expect(s.flowSource).toBe(source);
  });
});

describe("resolveFlowSlot — decision table (E6)", () => {
  const idleState = ready(SYNTHETIC_YAML, "A", "/a");
  const completed: FlowState = { ...ready(SYNTHETIC_YAML, "B", "/b"), status: "success" };
  const running: FlowState = ready(SYNTHETIC_YAML, "R", "/r");
  const att = { id: "t1", name: "A", source: "/a", baselineStartedAt: 100 };
  const readyLoad: IdleLoad = { kind: "ready", flowState: idleState };
  const base = {
    live: null as FlowState | null,
    liveStates: new Map<string, FlowState>() as ReadonlyMap<string, FlowState>,
    attachment: att as typeof att | null,
    idle: readyLoad,
    lastFlowStartedAt: 50 as number | undefined,
    flows: [{ name: "A" }] as Array<{ name: string }>,
  };

  it("running wins over an attachment and consumes it", () => {
    const r = resolveFlowSlot({ ...base, live: running, liveStates: new Map([["R", running]]) });
    expect(r.mode).toBe("live");
    expect(r.flowState).toBe(running);
    expect(r.attachmentConsumed).toBe(true);
  });

  // flowStates iterates in rank order: a running run ranked after the slot run
  // wins; one ranked before it is a phantom and never shown.
  // See change: fix-flow-reattach-per-run-state (D2).
  it("running in flowStates ranked after the slot run still wins; ranked before it never does", () => {
    const r = resolveFlowSlot({ ...base, live: completed, liveStates: new Map([["B", completed], ["R", running]]) });
    expect(r.mode).toBe("live");
    expect(r.flowState).toBe(running);
    const phantom = resolveFlowSlot({ ...base, attachment: null, live: completed, liveStates: new Map([["R", running], ["B", completed]]) });
    expect(phantom.flowState).toBe(completed);
  });

  it("attached + unconsumed + ready → idle (over a completed summary)", () => {
    const r = resolveFlowSlot({ ...base, live: completed, liveStates: new Map([["B", completed]]) });
    expect(r.mode).toBe("idle");
    expect(r.flowState).toBe(idleState);
    expect(r.attachmentConsumed).toBe(false);
  });

  it("loading → loading, error → error", () => {
    expect(resolveFlowSlot({ ...base, idle: { kind: "loading" } }).mode).toBe("loading");
    const e = resolveFlowSlot({ ...base, idle: { kind: "error", message: "boom" } });
    expect(e.mode).toBe("error");
    expect(e.error).toEqual({ kind: "load", message: "boom" });
  });

  it("non-empty catalog lacking the name → unavailable error", () => {
    const r = resolveFlowSlot({ ...base, flows: [{ name: "B" }] });
    expect(r.mode).toBe("error");
    expect(r.error).toEqual({ kind: "unavailable" });
  });

  it("empty catalog → still idle", () => {
    expect(resolveFlowSlot({ ...base, flows: [] }).mode).toBe("idle");
  });

  it("consumed + completed → live summary", () => {
    const r = resolveFlowSlot({
      ...base,
      live: completed,
      liveStates: new Map([["B", completed]]),
      lastFlowStartedAt: 100 + 5_001,
    });
    expect(r.mode).toBe("live");
    expect(r.flowState).toBe(completed);
    expect(r.attachmentConsumed).toBe(true);
  });

  it("nothing → none", () => {
    expect(resolveFlowSlot({ ...base, attachment: null }).mode).toBe("none");
  });
});

describe("resolveFlowSlot — view-only attachments (add-flow-open-tool E18, F4, X12)", () => {
  const idleState = ready(SYNTHETIC_YAML, "flows/a/flow.yaml", "/w/flows/a/flow.yaml");
  const readyLoad: IdleLoad = { kind: "ready", flowState: idleState };
  const view = { id: "v", name: "flows/a/flow.yaml", source: "/w/flows/a/flow.yaml", baselineStartedAt: 1000, viewOnly: true as const };
  const cat = { id: "c", name: "A", source: "/a", baselineStartedAt: 1000 };
  const slot = (attachment: typeof view | typeof cat, flows: Array<{ name: string }>, extra: Partial<Parameters<typeof resolveFlowSlot>[0]> = {}) =>
    resolveFlowSlot({ live: null, liveStates: new Map(), attachment, idle: readyLoad, lastFlowStartedAt: 500, flows, ...extra });

  it("E18: view-only ignores catalog membership; catalog attachments unchanged", () => {
    expect(slot(view, [{ name: "B" }]).mode).toBe("idle");
    expect(slot(view, []).mode).toBe("idle");
    expect(slot(cat, [{ name: "B" }]).error).toEqual({ kind: "unavailable" });
    expect(slot(cat, [{ name: "A" }]).mode).toBe("idle");
    expect(slot(cat, []).mode).toBe("idle");
  });

  it("F4: a flow started after the server-stamped baseline goes live and consumes the pin", () => {
    const running: FlowState = ready(SYNTHETIC_YAML, "B", "/b");
    const r = slot(view, [], { live: running, liveStates: new Map([["B", running]]), lastFlowStartedAt: 2000 });
    expect(r.mode).toBe("live");
    expect(r.attachmentConsumed).toBe(true);
  });

  it("X12: a view-only definition that no longer loads is a load error (not unavailable)", () => {
    const r = slot(view, [{ name: "B" }], { idle: { kind: "error", message: "HTTP 403" } });
    expect(r).toMatchObject({ mode: "error", error: { kind: "load", message: "HTTP 403" } });
  });
});

describe("isAttachmentConsumed — boundary (E7)", () => {
  it("null baseline never consumes", () => {
    expect(isAttachmentConsumed(null, 5000)).toBe(false);
  });
  // Strict > against the baseline plus the 5 s clock slack.
  // See change: fix-flow-reattach-per-run-state (D2).
  it("strict > against the baseline plus the clock slack", () => {
    expect(isAttachmentConsumed(1000, 5999)).toBe(false);
    expect(isAttachmentConsumed(1000, 6000)).toBe(false);
    expect(isAttachmentConsumed(1000, 6001)).toBe(true);
  });
  it("coerces ISO timestamps; NaN counts as 0", () => {
    expect(isAttachmentConsumed(1000, "1970-01-01T00:00:06.001Z")).toBe(true);
    expect(isAttachmentConsumed(1000, Number.NaN)).toBe(false);
  });
});

describe("buildIdleFlowState — object-form branches (unify-flow-rendering E6, E7)", () => {
  it("E6: maps { to, means } and { to, for_each } to their target and draws the edge", () => {
    const s = ready(`
name: ob
description: d
steps:
  - id: gate
    type: code-decision
    branches:
      fix: { to: fix, means: "bug" }
      many: { to: done, for_each: items }
  - id: fix
    type: agent
    agent: a
  - id: done
    type: code
`);
    const gate = s.dagSteps!.find((d) => d.id === "gate")!;
    expect(gate.branches).toEqual({ fix: "fix", many: "done" });
    const pairs = edgesOf(s).map((e) => `${e.from}->${e.to}`);
    expect(pairs).toContain("gate->fix");
  });

  it("E7: skips empty `to`, arrays and `to`-less objects; no [object Object] targets", () => {
    const s = ready(`
name: ob
description: d
steps:
  - id: gate
    type: code-decision
    branches:
      a: { to: "" }
      b: [x]
      c: { means: "m" }
      d: done
  - id: done
    type: code
`);
    const gate = s.dagSteps!.find((d) => d.id === "gate")!;
    expect(gate.branches).toEqual({ d: "done" });
    for (const e of edgesOf(s)) {
      expect(e.to).not.toBe("[object Object]");
      expect(e.to).not.toBe("");
    }
  });
});

describe("buildIdleFlowState — lenient option (unify-flow-rendering E8, D4)", () => {
  const noDescription = `
name: t
steps:
  - id: a
    type: agent
    agent: x
`;
  it("E8: strict default rejects a missing description; lenient accepts it", () => {
    const strict = buildIdleFlowState(noDescription, { name: "t" });
    expect(strict.kind).toBe("error");
    if (strict.kind === "error") expect(strict.message).toMatch(/description/);
    expect(buildIdleFlowState(noDescription, { name: "t" }, { lenient: true }).kind).toBe("ready");
  });

  it("lenient: untyped/unknown type → agent, invalid steps skipped, required fields not checked", () => {
    const r = buildIdleFlowState(
      `
steps:
  - id: a
  - type: code
  - "scalar"
  - id: b
    type: mystery
    blockedBy: a
  - id: c
    type: agent-decision
    branches: { go: a }
`,
      { name: "t" },
      { lenient: true },
    );
    expect(r.kind).toBe("ready");
    if (r.kind !== "ready") return;
    const d = new Map(r.flowState.dagSteps!.map((x) => [x.id, x]));
    expect([...d.keys()]).toEqual(["a", "b", "c"]);
    expect(d.get("a")?.stepType).toBe("agent");
    expect(d.get("b")?.stepType).toBe("agent");
    expect(d.get("b")?.blockedBy).toEqual(["a"]);
    expect(d.get("b")?.branches).toBeUndefined();
    expect(d.get("c")?.branches).toEqual({ go: "a" });
  });

  it("lenient: no valid step, empty steps, or non-mapping → error", () => {
    for (const y of ["name: t\nsteps: []", "steps:\n  - type: code", "::: not yaml [", "name: t"]) {
      expect(buildIdleFlowState(y, { name: "t" }, { lenient: true }).kind).toBe("error");
    }
  });
});

// ── fix-flow-reattach-per-run-state (D2) ───────────────────────────
describe("phantom running run never wins the slot (E9)", () => {
  const at = (eventType: string, timestamp: number, data: Record<string, unknown>) =>
    ({ seq: 1, timestamp, eventType, data }) as unknown as DashboardEvent;
  const steps = [{ id: "s1", stepType: "agent", agent: "a", blockedBy: [] }];

  it("slot, panel slot and chip resolve to the newer finished run Q, never P", () => {
    const s = reduceFlowsSessionState([
      at("flow_started", 1000, { flowName: "p", runId: "P", task: "", steps }),
      at("flow_started", 2000, { flowName: "q", runId: "Q", task: "", steps }),
      at("flow_complete", 3000, { flowName: "q", runId: "Q", status: "success" }),
    ]);
    expect(s.flowState?.runId).toBe("Q");
    const slot = resolveFlowSlot({
      live: s.flowState,
      liveStates: s.flowStates,
      attachment: null,
      idle: { kind: "loading" },
      lastFlowStartedAt: s.lastFlowStartedAt,
      flows: [],
    });
    expect(slot.mode).toBe("live");
    expect(slot.flowState?.runId).toBe("Q");
    const chip = deriveChipFlow({ flowState: s.flowState, flowStates: s.flowStates, attachment: null });
    expect(chip).toEqual({ name: "q", status: { kind: "done" } });
  });
});

describe("attach baseline clock slack (F4)", () => {
  it("a replayed start within 5 s of the baseline does not consume; beyond it does", () => {
    const T = Date.parse("2026-12-01T10:00:00Z");
    expect(isAttachmentConsumed(T, new Date(T + 4_000).toISOString())).toBe(false);
    expect(isAttachmentConsumed(T, new Date(T + 6_000).toISOString())).toBe(true);
  });
});
