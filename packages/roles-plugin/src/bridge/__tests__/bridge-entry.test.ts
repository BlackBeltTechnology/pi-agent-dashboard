/**
 * roles-plugin bridge entry: publishes role guidance on the generic delegation-guidance
 * channel and names no tool (test-plan #E34; former #E23, #E24, #X7).
 * See change: add-plugin-bridge-contributions (D12), externalize-flows-and-subagents (C7).
 */
import fs from "node:fs";
import path from "node:path";
import {
  DELEGATION_GUIDANCE_CHANNEL,
  type DelegationGuidanceProbe,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/bridge-seams.js";
import { describe, expect, it, vi } from "vitest";
import activate, { buildRoleGuideline, ROLES_GET_ALL_CHANNEL } from "../index.js";

// Each file gets a private HOME for `os.homedir()`: the `roles:*` handler tests
// write the agent's role config under `~/.pi/agent/` and must not clobber (or be
// clobbered by) the parallel fs-watcher tests sharing the run's HOME. (Under the
// threads pool `process.env.HOME` does not reach `os.homedir()`, so mock it.)
vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:os")>();
  const { mkdtempSync } = await import("node:fs");
  const { join } = await import("node:path");
  const home = mkdtempSync(join(actual.tmpdir(), "roles-bridge-home-"));
  return { ...actual, default: { ...actual, homedir: () => home }, homedir: () => home };
});

function fakePi(roles: Record<string, unknown> | "throw" | "none") {
  const handlers = new Map<string, Array<(d: unknown) => void>>();
  const bus = {
    on: (channel: string, h: (d: unknown) => void) => {
      handlers.set(channel, [...(handlers.get(channel) ?? []), h]);
    },
    emit: (channel: string, data: unknown) => {
      for (const h of handlers.get(channel) ?? []) h(data);
    },
  };
  return {
    on: () => undefined,
    events: bus,
    /**
     * A test resolver answering the `roles:get-all` probe. Registered AFTER
     * `activate` so it runs after (and overrides) the plugin's own disk-backed
     * handler, pinning the roles map the guidance sees.
     */
    answer() {
      bus.on(ROLES_GET_ALL_CHANNEL, (data) => {
        if (roles === "none") return;
        if (roles === "throw") throw new Error("listener boom");
        (data as Record<string, unknown>).roles = roles;
      });
    },
    /** What the delegation-tool bridge does before a run. */
    probe(): string[] {
      const p: DelegationGuidanceProbe = { guidelines: [] };
      bus.emit(DELEGATION_GUIDANCE_CHANNEL, p);
      return p.guidelines ?? [];
    },
  };
}

describe("roles-plugin bridge entry (delegation guidance)", () => {
  it("answers the probe with one pointer bullet to list_roles, listing no roles (E34)", () => {
    const pi = fakePi({ review: "openai-codex/gpt-6-sol", fast: "anthropic/claude-haiku-4-5" });
    activate(pi);
    pi.answer();
    const out = pi.probe();
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('model: "@<role>"');
    expect(out[0]).toContain("list_roles");
    expect(out[0]).not.toMatch(/@fast|@review|anthropic\/|openai-codex\//);
  });

  it("never truncates: 14 roles yield the same pointer text as 1", () => {
    const roles = Object.fromEntries(
      Array.from({ length: 14 }, (_, i) => [`r${String(i).padStart(2, "0")}`, `p/m${i}`]),
    );
    expect(buildRoleGuideline(roles)).toBe(buildRoleGuideline({ fast: "p/m" }));
  });

  it("adds nothing for empty-valued built-ins or no roles", () => {
    for (const roles of [{}, { fast: "", default: "", naming: "  " }, { bad: "not-a-ref" }]) {
      const pi = fakePi(roles);
      activate(pi);
      pi.answer();
      expect(pi.probe()).toEqual([]);
    }
  });

  it("accepts a :level suffix ref", () => {
    const pi = fakePi({ deep: "anthropic/claude-opus-5-5:high" });
    activate(pi);
    pi.answer();
    expect(pi.probe()[0]).toContain("list_roles");
  });

  it("adds nothing without a roles listener", () => {
    const pi = fakePi("none");
    activate(pi);
    pi.answer();
    expect(pi.probe()).toEqual([]);
  });

  it("swallows a throwing roles listener", () => {
    const pi = fakePi("throw");
    activate(pi);
    pi.answer();
    expect(() => pi.probe()).not.toThrow();
    expect(pi.probe()).toEqual([]);
  });

  /** @structural-pin the roles bridge must not name the delegation tool (D10 C7); only its source text can prove it. */
  it("E34 roles source names no delegation tool literal", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../index.ts"), "utf8");
    expect(src).not.toMatch(/["'`]Agent["'`]/);
    expect(src).not.toContain("AGENT_TOOL");
    expect(src).not.toMatch(/calling Agent/);
  });
});
