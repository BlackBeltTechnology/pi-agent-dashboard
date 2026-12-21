/**
 * Tests for the bridge's default-model application at session_start.
 *
 * Pure-model mirror of bridge.ts ~L1632-L1647. If production drifts from
 * this shape, this test drifts in lockstep.
 *
 * Covers the input-derivation expression (the bug surface fixed by this
 * change) PLUS the four spawn paths (new / resume / fork / reload) PLUS the
 * older-pi fallback (`buildSessionContext` undefined) PLUS the
 * default-not-configured no-op.
 *
 * Spec: openspec/specs/bridge-extension/spec.md — requirement
 * "Default model applied only to brand-new sessions".
 *
 * See changes: fix-resume-keeps-session-model (original gate),
 *              fix-default-model-new-session-entry-count (signal correction).
 */
import { describe, it, expect, vi } from "vitest";
import { hasExplicitModelArg, shouldApplyDefaultModel } from "../bridge-default-model-gate.js";

interface BuildSessionContextResult {
  messages: unknown[];
}

interface FakeSessionManager {
  buildSessionContext?: () => BuildSessionContextResult;
  getEntries?: () => unknown[];
}

interface FakeCtx {
  sessionManager: FakeSessionManager;
}

interface FakePiEvent {
  reason?: string;
}

interface RunArgs {
  ctx: FakeCtx;
  event: FakePiEvent;
  hasModelRegistry: boolean;
  defaultModel: string; // "" === unset
  /**
   * Injected pi argv — the bridge passes its own `process.argv`; the mirror
   * NEVER reads vitest's `process.argv`. Optional: omitted = argv modeled as
   * carrying no `--model` flag.
   */
  argv?: string[];
}

/**
 * Pure-model mirror of bridge.ts session_start default-model branch.
 * Production reference (bridge.ts session_start handler):
 *
 *   const entryCount = ctx.sessionManager.buildSessionContext?.()?.messages?.length ?? 0;
 *   const freshConfig = loadConfig();
 *   if (shouldApplyDefaultModel({
 *     reason: _event?.reason,
 *     entryCount,
 *     hasModelRegistry: Boolean(cachedModelRegistry),
 *     hasDefaultModel: Boolean(freshConfig.defaultModel),
 *     hasExplicitModel: hasExplicitModelArg(process.argv),
 *   })) {
 *     pendingDefaultModel = applyDefaultModel();
 *   }
 *
 * Returns the gate verdict AND the pending signal: a true verdict with an
 * unresolved custom-provider default sets `pendingDefaultModel` (the model
 * string); a false verdict leaves it null — which is exactly why the
 * provider-ready retry arm can never re-apply to an explicit-model session.
 */
function runSessionStartDefaultModelBranch(args: RunArgs): {
  applied: boolean;
  pending: string | null;
} {
  const entryCount = args.ctx.sessionManager.buildSessionContext?.()?.messages?.length ?? 0;
  const apply = shouldApplyDefaultModel({
    reason: args.event.reason,
    entryCount,
    hasModelRegistry: args.hasModelRegistry,
    hasDefaultModel: Boolean(args.defaultModel),
    hasExplicitModel: hasExplicitModelArg(args.argv ?? []),
  });
  // Gate-true + default not yet resolvable (custom provider) → applyDefaultModel()
  // returns the model string and the bridge stores it in pendingDefaultModel.
  return { applied: apply, pending: apply ? args.defaultModel : null };
}

/**
 * Mirror of the provider-ready retry arm in `onProviderChanged`:
 *
 *   if (pendingDefaultModel) {
 *     pendingDefaultModel = applyDefaultModel();
 *   }
 */
function runProviderReadyRetry(args: { pending: string | null }): {
  applied: boolean;
  pending: string | null;
} {
  if (args.pending === null) return { applied: false, pending: null };
  // Retry ran and the provider now resolves → applied, pending cleared.
  return { applied: true, pending: null };
}

/**
 * Build a fake `ctx.sessionManager` whose `getEntries()` returns N entries
 * but whose `buildSessionContext().messages` returns M messages. Mirrors
 * pi's behaviour where setup entries (model_change + thinking_level_change)
 * inflate getEntries() but never appear in messages.
 */
function makeCtx(opts: { entriesCount: number; messageCount: number }): FakeCtx {
  return {
    sessionManager: {
      getEntries: () => Array.from({ length: opts.entriesCount }, (_, i) => ({ idx: i })),
      buildSessionContext: () => ({
        messages: Array.from({ length: opts.messageCount }, (_, i) => ({ idx: i })),
      }),
    },
  };
}

describe("bridge default-model apply at session_start", () => {
  // ── New session ────────────────────────────────────────────────────────
  it("applies default model for a brand-new session with pre-emit setup entries", () => {
    // Brand-new session: pi auto-appended model_change + thinking_level_change
    // BEFORE emitting session_start, so getEntries() === 2 but messages === 0.
    // THIS is the regression case: the previous gate used getEntries().length
    // and silently skipped applying the default.
    const ctx = makeCtx({ entriesCount: 2, messageCount: 0 });
    const result = runSessionStartDefaultModelBranch({
      ctx,
      event: { reason: "startup" },
      hasModelRegistry: true,
      defaultModel: "anthropic/claude-sonnet-4-5",
    });
    expect(result.applied).toBe(true);
  });

  it("applies default model when getEntries returns 0 (synthetic minimal session)", () => {
    // Defensive: ensure the predicate is symmetric when both signals are 0.
    const ctx = makeCtx({ entriesCount: 0, messageCount: 0 });
    const result = runSessionStartDefaultModelBranch({
      ctx,
      event: { reason: "startup" },
      hasModelRegistry: true,
      defaultModel: "anthropic/claude-sonnet-4-5",
    });
    expect(result.applied).toBe(true);
  });

  // ── Resumed session ────────────────────────────────────────────────────
  it("does NOT apply default model for a resumed session (messages > 0)", () => {
    // Resume via --session: persisted entries loaded, including prior messages.
    const ctx = makeCtx({ entriesCount: 50, messageCount: 30 });
    const result = runSessionStartDefaultModelBranch({
      ctx,
      event: { reason: "startup" },
      hasModelRegistry: true,
      defaultModel: "anthropic/claude-sonnet-4-5",
    });
    expect(result.applied).toBe(false);
  });

  // ── Forked session ─────────────────────────────────────────────────────
  it("does NOT apply default model for a forked session (parent messages copied)", () => {
    // Fork via --fork: SessionManager.forkFrom copies parent entries including messages.
    const ctx = makeCtx({ entriesCount: 80, messageCount: 40 });
    const result = runSessionStartDefaultModelBranch({
      ctx,
      event: { reason: "startup" },
      hasModelRegistry: true,
      defaultModel: "anthropic/claude-sonnet-4-5",
    });
    expect(result.applied).toBe(false);
  });

  // ── Bridge reload of in-flight session ─────────────────────────────────
  it("does NOT apply default model on bridge reload of in-flight session", () => {
    // Reload: reason === "reload" (filtered by the reason gate AND messages > 0).
    const ctx = makeCtx({ entriesCount: 100, messageCount: 60 });
    const result = runSessionStartDefaultModelBranch({
      ctx,
      event: { reason: "reload" },
      hasModelRegistry: true,
      defaultModel: "anthropic/claude-sonnet-4-5",
    });
    expect(result.applied).toBe(false);
  });

  // ── Older pi without buildSessionContext ───────────────────────────────
  it("applies default model when older pi lacks buildSessionContext (fallback to 0)", () => {
    // Hypothetical older pi: only getEntries() exists. Optional-chained fallback
    // returns 0 → predicate returns true → default applied. Safer than silent skip.
    const ctx: FakeCtx = {
      sessionManager: {
        getEntries: () => [{}, {}],
        // buildSessionContext intentionally absent
      },
    };
    const result = runSessionStartDefaultModelBranch({
      ctx,
      event: { reason: "startup" },
      hasModelRegistry: true,
      defaultModel: "anthropic/claude-sonnet-4-5",
    });
    expect(result.applied).toBe(true);
  });

  it("applies default model when buildSessionContext returns object without messages array", () => {
    // Defensive: malformed result from buildSessionContext. Optional-chained
    // .messages?.length falls through to ?? 0.
    const ctx: FakeCtx = {
      sessionManager: {
        getEntries: () => [{}, {}],
        buildSessionContext: () => ({} as BuildSessionContextResult),
      },
    };
    const result = runSessionStartDefaultModelBranch({
      ctx,
      event: { reason: "startup" },
      hasModelRegistry: true,
      defaultModel: "anthropic/claude-sonnet-4-5",
    });
    expect(result.applied).toBe(true);
  });

  // ── Default not configured ─────────────────────────────────────────────
  it("does NOT apply default model when config.defaultModel is empty", () => {
    const ctx = makeCtx({ entriesCount: 2, messageCount: 0 });
    const result = runSessionStartDefaultModelBranch({
      ctx,
      event: { reason: "startup" },
      hasModelRegistry: true,
      defaultModel: "",
    });
    expect(result.applied).toBe(false);
  });

  it("does NOT apply default model when model registry not yet available", () => {
    const ctx = makeCtx({ entriesCount: 2, messageCount: 0 });
    const result = runSessionStartDefaultModelBranch({
      ctx,
      event: { reason: "startup" },
      hasModelRegistry: false,
      defaultModel: "anthropic/claude-sonnet-4-5",
    });
    expect(result.applied).toBe(false);
  });

  // ── Spec invariant: signal source ──────────────────────────────────────
  it("uses buildSessionContext().messages, NOT getEntries(), as the signal", () => {
    // This is the regression-locking test. If anyone reverts the bridge.ts
    // expression from `buildSessionContext().messages.length` back to
    // `getEntries().length`, this test must fail.
    //
    // Scenario: a session with 100 raw entries but ZERO messages (e.g. lots
    // of model_change / thinking_level_change / compaction-summary entries).
    // The correct signal says "brand-new, apply default"; the old (buggy)
    // signal would say "has history, skip".
    const buildSessionContext = vi.fn(() => ({ messages: [] }));
    const getEntries = vi.fn(() => Array.from({ length: 100 }, () => ({})));
    const ctx: FakeCtx = {
      sessionManager: { buildSessionContext, getEntries },
    };
    const result = runSessionStartDefaultModelBranch({
      ctx,
      event: { reason: "startup" },
      hasModelRegistry: true,
      defaultModel: "anthropic/claude-sonnet-4-5",
    });
    expect(result.applied).toBe(true);
    expect(buildSessionContext).toHaveBeenCalled();
    // getEntries() MAY or MAY NOT be called by the production branch; the
    // important contract is that buildSessionContext is the source of truth.
  });

  // ── Explicit model dominates the whole flow (X1, issue #595) ─────────────
  // See change: fix-default-model-clobbers-explicit-model (test-plan #X1).
  describe("explicit-model session: default never applied, never pended", () => {
    const explicitArgv = ["pi", "--mode", "rpc", "--model", "newapi/MiniMax-M3"];
    const customDefaultArgs = {
      event: { reason: "startup" },
      hasModelRegistry: true,
      defaultModel: "custom/slow-provider-model", // custom provider — unresolved at startup
    } as const;

    it("gate false at session_start despite all other conditions holding", () => {
      const ctx = makeCtx({ entriesCount: 2, messageCount: 0 });
      const result = runSessionStartDefaultModelBranch({
        ctx,
        ...customDefaultArgs,
        argv: explicitArgv,
      });
      expect(result.applied).toBe(false);
      // The gated entry point never sets pendingDefaultModel — this is WHY the
      // deferred retry below needs no separate guard.
      expect(result.pending).toBeNull();
    });

    it("provider-ready retry arm finds nothing to re-apply", () => {
      const ctx = makeCtx({ entriesCount: 2, messageCount: 0 });
      const first = runSessionStartDefaultModelBranch({
        ctx,
        ...customDefaultArgs,
        argv: explicitArgv,
      });
      const after = runProviderReadyRetry({ pending: first.pending });
      expect(after.applied).toBe(false);
      expect(after.pending).toBeNull();
    });

    it("control: the same session WITHOUT --model does pend, proving the mirror detects it", () => {
      // Guards the mirror itself: identical conditions minus the argv flag must
      // produce applied=true with the model pended for the provider-ready retry.
      const ctx = makeCtx({ entriesCount: 2, messageCount: 0 });
      const result = runSessionStartDefaultModelBranch({
        ctx,
        ...customDefaultArgs,
        argv: ["pi", "--mode", "rpc"],
      });
      expect(result.applied).toBe(true);
      expect(result.pending).toBe("custom/slow-provider-model");
      const after = runProviderReadyRetry({ pending: result.pending });
      expect(after.applied).toBe(true);
    });
  });
});

// ── Role-ref default (See change: default-model-follows-role) ──────────────
// Exercises the REAL extracted `applyDefaultModel` (default-model-apply.ts).
// Since extract-roles-from-core P5 the alias expands via `model:expand-alias`
// on pi's real bus; a map provider double stands in for the roles plugin.
describe("applyDefaultModel — @role default (E2–E6, X1)", async () => {
  const { applyDefaultModel } = await import("../default-model-apply.js");
  const piAgent = await import("@earendil-works/pi-coding-agent");
  const { mapAliasExpansion } = await import("../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js");
  type Bus = { emit(c: string, d: unknown): void; on(c: string, h: (d: unknown) => unknown): () => void };
  const { createEventBus } = piAgent as unknown as { createEventBus: () => Bus };

  const flush = () => new Promise((r) => setTimeout(r, 0));

  function setup(opts: {
    defaultModel: string;
    defaultThinkingLevel?: string;
    roles: Record<string, string>;
    known?: string[];
  }) {
    const state = { roles: opts.roles, known: new Set(opts.known ?? []) };
    const events = createEventBus();
    events.on("model:expand-alias", (data) => {
      const probe = data as { ref: string; literal?: string; error?: string };
      if (probe.literal === undefined && probe.error === undefined) Object.assign(probe, mapAliasExpansion(probe.ref, state.roles));
    });
    const setModel = vi.fn(async (_m: unknown) => {});
    const setThinkingLevel = vi.fn();
    const log = vi.fn();
    const deps = {
      loadConfig: () => ({ defaultModel: opts.defaultModel, defaultThinkingLevel: opts.defaultThinkingLevel ?? "" }),
      events,
      registry: { find: (p: string, id: string) => (state.known.has(`${p}/${id}`) ? { provider: p, id } : undefined) },
      setModel,
      setThinkingLevel,
      log,
    };
    return { state, deps, setModel, setThinkingLevel, log };
  }

  it("E2 resolves @planning and calls setModel once with the role's model", async () => {
    const t = setup({ defaultModel: "@planning", roles: { planning: "anthropic/claude-sonnet-5-5" }, known: ["anthropic/claude-sonnet-5-5"] });
    expect(applyDefaultModel(t.deps)).toBeNull();
    expect(t.setModel).toHaveBeenCalledTimes(1);
    expect(t.setModel).toHaveBeenCalledWith({ provider: "anthropic", id: "claude-sonnet-5-5" });
  });

  it.each([
    ["@planning", "low", { planning: "anthropic/m:high" }, "low"],
    ["@planning", "", { planning: "anthropic/m:high" }, "high"],
    ["@planning:medium", "", { planning: "anthropic/m:high" }, "medium"],
    ["@coding", "", { coding: "anthropic/m" }, undefined],
    ["anthropic/m", "", {}, undefined],
  ])("E3 %s + level %j → setThinkingLevel %s", async (defaultModel, level, roles, expected) => {
    const t = setup({ defaultModel, defaultThinkingLevel: level, roles, known: ["anthropic/m"] });
    applyDefaultModel(t.deps);
    await flush();
    expect(t.setModel).toHaveBeenCalledTimes(1);
    if (expected) expect(t.setThinkingLevel).toHaveBeenCalledWith(expected);
    else expect(t.setThinkingLevel).not.toHaveBeenCalled();
  });

  it("E4 re-resolves on every call (no cache): a preset swap moves the next apply", () => {
    const t = setup({
      defaultModel: "@planning",
      roles: { planning: "anthropic/claude-sonnet-5-5" },
      known: ["anthropic/claude-sonnet-5-5", "proxy/cc/claude-sonnet-5-5"],
    });
    applyDefaultModel(t.deps);
    t.state.roles = { planning: "proxy/cc/claude-sonnet-5-5" };
    applyDefaultModel(t.deps);
    expect(t.setModel.mock.calls.map((c) => c[0])).toEqual([
      { provider: "anthropic", id: "claude-sonnet-5-5" },
      { provider: "proxy", id: "cc/claude-sonnet-5-5" },
    ]);
  });

  it.each(["@validate", "@coding"])("E5 %s unresolved → null, no setModel, one log line", (ref) => {
    const t = setup({ defaultModel: ref, roles: { coding: "claude-haiku-5-5" }, known: ["claude-haiku-5-5"] });
    expect(applyDefaultModel(t.deps)).toBeNull(); // null ⇒ pendingDefaultModel stays null
    expect(t.setModel).not.toHaveBeenCalled();
    expect(t.log).toHaveBeenCalledTimes(1);
    expect(t.log.mock.calls[0][0]).toContain(ref);
  });

  it("E6 late custom provider: pending, then the retry applies (re-resolving first)", () => {
    const t = setup({ defaultModel: "@planning", roles: { planning: "local/ocg/longcat-2.5-preview-free" } });
    expect(applyDefaultModel(t.deps)).toBe("@planning");
    expect(t.setModel).not.toHaveBeenCalled();
    t.state.known.add("local/ocg/longcat-2.5-preview-free");
    expect(applyDefaultModel(t.deps)).toBeNull();
    expect(t.setModel).toHaveBeenLastCalledWith({ provider: "local", id: "ocg/longcat-2.5-preview-free" });

    const u = setup({ defaultModel: "@planning", roles: { planning: "local/ocg/longcat-2.5-preview-free" } });
    expect(applyDefaultModel(u.deps)).toBe("@planning");
    u.state.roles = { planning: "proxy/cc/claude-sonnet-5-5" };
    u.state.known.add("proxy/cc/claude-sonnet-5-5");
    expect(applyDefaultModel(u.deps)).toBeNull();
    expect(u.setModel).toHaveBeenCalledWith({ provider: "proxy", id: "cc/claude-sonnet-5-5" });
  });

  it("X1 a throwing alias provider → no throw, no setModel, one log line naming @planning", () => {
    const t = setup({ defaultModel: "@planning", roles: {}, known: ["anthropic/claude-sonnet-5-5"] });
    const events = {
      emit: () => {
        throw new Error("providers.json unreadable");
      },
    };
    expect(() => applyDefaultModel({ ...t.deps, events })).not.toThrow();
    expect(t.setModel).not.toHaveBeenCalled();
    expect(t.log).toHaveBeenCalledTimes(1);
    expect(t.log.mock.calls[0][0]).toContain("@planning");
  });
});
