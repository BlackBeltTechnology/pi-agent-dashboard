/**
 * Bridge `default-model-apply` over the generic alias seam (test-plan A17–A21,
 * tasks 5.5–5.9): the `@alias` default is expanded by emitting
 * `model:expand-alias` DIRECTLY on pi's real bus at `session_start` and on the
 * pending retry — no cache, own `provider/id` parsing, `registry.find`, retry.
 * A map provider double stands in for the roles plugin.
 * See change: extract-roles-from-core (D4).
 */
import * as piAgent from "@earendil-works/pi-coding-agent";
import { describe, expect, it, vi } from "vitest";
import { mapAliasExpansion } from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { applyDefaultModel } from "../default-model-apply.js";
import type { PiEventBus } from "./helpers/alias-seam-harness.js";

const { createEventBus } = piAgent as unknown as { createEventBus: () => PiEventBus };
const flush = () => new Promise((r) => setTimeout(r, 0));

interface Probe {
  ref: string;
  literal?: string;
  error?: string;
}

/** One session's bridge: a bus (optionally with a map `@` provider), a registry and spies. */
function session(opts: {
  defaultModel: string;
  defaultThinkingLevel?: string;
  roles?: () => Record<string, string>;
  known: () => Set<string>;
}) {
  const events = createEventBus();
  const probes: string[] = [];
  if (opts.roles) {
    const roles = opts.roles;
    events.on("model:expand-alias", (data) => {
      const probe = data as Probe;
      if (probe.literal !== undefined || probe.error !== undefined) return;
      probes.push(probe.ref);
      Object.assign(probe, mapAliasExpansion(probe.ref, roles()));
    });
  }
  const setModel = vi.fn(async (_m: unknown) => {});
  const setThinkingLevel = vi.fn();
  const log = vi.fn();
  const apply = () =>
    applyDefaultModel({
      loadConfig: () => ({ defaultModel: opts.defaultModel, defaultThinkingLevel: opts.defaultThinkingLevel ?? "" }),
      events,
      registry: { find: (p: string, id: string) => (opts.known().has(`${p}/${id}`) ? { provider: p, id } : undefined) },
      setModel,
      setThinkingLevel,
      log,
    });
  return { events, probes, setModel, setThinkingLevel, log, apply };
}

describe("A17 level precedence through model:expand-alias", () => {
  const rows: Array<[string, string, string, string | undefined]> = [];
  for (const ref of ["@planning", "@planning:medium"])
    for (const literal of ["anthropic/claude-sonnet-5-5", "anthropic/claude-sonnet-5-5:high"])
      for (const explicit of ["low", ""]) {
        const expected = explicit || (ref.endsWith(":medium") ? "medium" : literal.endsWith(":high") ? "high" : undefined);
        rows.push([ref, literal, explicit, expected]);
      }

  it.each(rows)("%s → %s, explicit %j → setThinkingLevel %s", async (ref, literal, explicit, expected) => {
    const s = session({
      defaultModel: ref,
      defaultThinkingLevel: explicit,
      roles: () => ({ planning: literal }),
      known: () => new Set(["anthropic/claude-sonnet-5-5"]),
    });
    expect(s.apply()).toBeNull();
    await flush();
    expect(s.probes).toEqual(["@planning"]);
    expect(s.setModel).toHaveBeenCalledTimes(1);
    expect(s.setModel).toHaveBeenCalledWith({ provider: "anthropic", id: "claude-sonnet-5-5" });
    if (expected) expect(s.setThinkingLevel).toHaveBeenCalledWith(expected);
    else expect(s.setThinkingLevel).not.toHaveBeenCalled();
  });
});

describe("pending retry re-expands (no cache)", () => {
  it("A18 mapping moved before the retry → the retry applies the new literal", async () => {
    const state = { roles: { planning: "local/ocg/longcat-2.5-preview-free:high" }, known: new Set<string>() };
    const s = session({ defaultModel: "@planning", roles: () => state.roles, known: () => state.known });
    expect(s.apply()).toBe("@planning");
    expect(s.setModel).toHaveBeenCalledTimes(0);
    state.roles = { planning: "local/ocg/other-model" };
    state.known = new Set(["local/ocg/longcat-2.5-preview-free", "local/ocg/other-model"]);
    expect(s.apply()).toBeNull();
    await flush();
    expect(s.probes).toHaveLength(2);
    expect(s.setModel).toHaveBeenCalledTimes(1);
    expect(s.setModel).toHaveBeenCalledWith({ provider: "local", id: "ocg/other-model" });
    expect(s.setThinkingLevel).not.toHaveBeenCalled();
  });

  it("A19 alias unassigned before the retry → null, nothing applied, one log line", async () => {
    const state = { roles: { planning: "local/ocg/longcat-2.5-preview-free:high" } as Record<string, string>, known: new Set<string>() };
    const s = session({ defaultModel: "@planning", roles: () => state.roles, known: () => state.known });
    expect(s.apply()).toBe("@planning");
    state.roles = {};
    state.known = new Set(["local/ocg/longcat-2.5-preview-free"]);
    expect(s.apply()).toBeNull();
    await flush();
    expect(s.setModel).toHaveBeenCalledTimes(0);
    expect(s.setThinkingLevel).toHaveBeenCalledTimes(0);
    expect(s.log).toHaveBeenCalledTimes(1);
    expect(s.log.mock.calls[0][0]).toContain("@planning");
  });
});

describe("A20 no provider / bare-id literal → nothing applied", () => {
  it.each([
    ["(a) no model:expand-alias listener", "@planning", "high", undefined],
    ["(b) provider answers a bare id", "@coding", "low", () => ({ coding: "claude-haiku-5-5:high" })],
  ] as const)("%s", async (_label, ref, level, roles) => {
    const s = session({
      defaultModel: ref,
      defaultThinkingLevel: level,
      roles,
      known: () => new Set(["claude-haiku-5-5", "anthropic/claude-haiku-5-5"]),
    });
    expect(s.apply()).toBeNull();
    await flush();
    expect(s.setModel).toHaveBeenCalledTimes(0);
    expect(s.setThinkingLevel).toHaveBeenCalledTimes(0);
    expect(s.log).toHaveBeenCalledTimes(1);
    expect(s.log.mock.calls[0][0]).toContain(ref);
  });
});

describe("A21 each brand-new session expands afresh", () => {
  it("S2 picks up the moved mapping; S1 is not re-applied", async () => {
    const state = { roles: { planning: "anthropic/claude-sonnet-5-5" } };
    const known = () => new Set(["anthropic/claude-sonnet-5-5", "proxy/cc/claude-sonnet-5-5"]);
    const s1 = session({ defaultModel: "@planning", roles: () => state.roles, known });
    expect(s1.apply()).toBeNull();
    state.roles = { planning: "proxy/cc/claude-sonnet-5-5" };
    // S2 is a separate session; the provider answers on S2's own bus.
    const s2 = session({ defaultModel: "@planning", roles: () => state.roles, known });
    expect(s2.apply()).toBeNull();
    await flush();
    expect(s2.setModel).toHaveBeenCalledWith({ provider: "proxy", id: "cc/claude-sonnet-5-5" });
    expect(s1.probes.length + s2.probes.length).toBe(2); // once per session start
    expect(s1.setModel).toHaveBeenCalledTimes(1);
    expect(s1.setModel).toHaveBeenCalledWith({ provider: "anthropic", id: "claude-sonnet-5-5" });
  });
});
