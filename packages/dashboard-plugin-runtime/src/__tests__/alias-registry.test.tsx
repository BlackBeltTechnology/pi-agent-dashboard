/**
 * Browser alias registry (change: extract-roles-from-core, P2 task 2.4).
 * Registry-level halves of test-plan A15 (2.14), C5 (2.25) and C8 (2.26):
 * list / resolve / subscribe, the `resolving` state before a provider's first
 * snapshot, one provider per prefix, and stable `useSyncExternalStore`
 * snapshots under repeated identical notifications. The ModelSelector /
 * DefaultModelPage / home-status consumer assertions land with their
 * migration (P4 task 4.5, P5).
 */
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetAliasRegistryForTests,
  type AliasEntry,
  aliasScope,
  aliasTabVisible,
  type BrowserAliasProvider,
  getAliasRegistryVersion,
  listAliases,
  markClientPluginsLoaded,
  type ProviderAliasAnswer,
  registerAliasProvider,
  resolveAlias,
  setAliasProviderEnabledSet,
  subscribeAliasRegistry,
  useAliasList,
  useAliasResolution,
  useAliasTabVisible,
} from "../alias-registry.js";
import { RoleRef } from "../RoleRef.js";
import { assertGolden } from "../test-support/assert-golden.js";
import { roleRefView } from "../test-support/role-ref-view.js";

/** A provider whose snapshot is delivered by the test (undefined = not loaded yet). */
function fakeProvider(prefix = "@") {
  let snapshot: AliasEntry[] | undefined;
  const subs = new Set<() => void>();
  const provider: BrowserAliasProvider = {
    prefix,
    list: () => snapshot,
    resolve(ref): ProviderAliasAnswer {
      if (!snapshot) return { state: "resolving" };
      const hit = snapshot.find((e) => `${prefix}${e.name}` === ref);
      return hit?.literal ? { state: "resolved", literal: hit.literal } : { state: "unresolved", reason: hit?.reason };
    },
    subscribe(cb) {
      subs.add(cb);
      return () => subs.delete(cb);
    },
  };
  return {
    provider,
    deliver(next: AliasEntry[]) {
      snapshot = next.map((e) => ({ ...e }));
      for (const s of subs) s();
    },
    notify() {
      for (const s of subs) s();
    },
  };
}

beforeEach(() => __resetAliasRegistryForTests());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A trigger-like consumer: the shared role display fed from the registry. */
function AliasTrigger({ value }: { value: string }) {
  const res = useAliasResolution(value);
  const visible = useAliasTabVisible();
  return (
    <div>
      {res?.state === "resolved" ? (
        <RoleRef role={value.split(":")[0]!} model={res.model} level={res.level} />
      ) : res?.state === "resolving" ? (
        <RoleRef role={value.split(":")[0]!} resolving testIds={{ unassigned: "role-unassigned" }} />
      ) : res?.state === "unresolved" ? (
        <RoleRef role={value.split(":")[0]!} testIds={{ unassigned: "role-unassigned" }} />
      ) : (
        <span data-testid="raw">{value}</span>
      )}
      {visible && <div data-testid="model-tab-roles" />}
    </div>
  );
}

describe("A15 (registry half): no provider / resolving / delivered", () => {
  it("(a) no provider once client plugins loaded: empty list, tab hidden", () => {
    markClientPluginsLoaded();
    expect(listAliases()).toEqual([]);
    expect(resolveAlias("@planning")).toEqual({ state: "no-provider" });
    expect(aliasTabVisible()).toBe(false);
    const { queryByTestId } = render(<AliasTrigger value="@planning" />);
    expect(queryByTestId("model-tab-roles")).toBeNull();
  });

  it("(b) provider registered, first snapshot pending: resolving, tab present, no unassigned notice", () => {
    const p = fakeProvider();
    registerAliasProvider("roles", p.provider);
    markClientPluginsLoaded();
    expect(resolveAlias("@planning").state).toBe("resolving");
    const { container, queryByTestId } = render(<AliasTrigger value="@planning" />);
    expect(queryByTestId("model-tab-roles")).not.toBeNull();
    expect(queryByTestId("role-unassigned")).toBeNull();
    expect(container.textContent).not.toContain("No model assigned");
  });

  it("(c) snapshot delivered: trigger shows the model; one subscriber call per snapshot", () => {
    const p = fakeProvider();
    registerAliasProvider("roles", p.provider);
    const calls = vi.fn();
    subscribeAliasRegistry(calls);
    const { container } = render(<AliasTrigger value="@planning" />);
    act(() => p.deliver([{ name: "planning", literal: "anthropic/claude-sonnet-5-5" }]));
    expect(container.textContent).toContain("anthropic/claude-sonnet-5-5");
    expect(calls).toHaveBeenCalledTimes(1);
    act(() => p.deliver([{ name: "planning", literal: "openai/gpt-5" }]));
    expect(calls).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("openai/gpt-5");
  });

  it("tab is visible while client plugins are still loading", () => {
    expect(aliasTabVisible()).toBe(true);
  });
});

describe("resolve: ref level beats literal level", () => {
  it("splits canonical levels only", () => {
    const p = fakeProvider();
    registerAliasProvider("roles", p.provider);
    p.deliver([{ name: "fast", literal: "anthropic/claude-haiku-4-5:low" }]);
    expect(resolveAlias("@fast")).toEqual({
      state: "resolved",
      literal: "anthropic/claude-haiku-4-5:low",
      model: "anthropic/claude-haiku-4-5",
      level: "low",
    });
    expect(resolveAlias("@fast:high")).toMatchObject({ model: "anthropic/claude-haiku-4-5", level: "high" });
    // Non-canonical suffix stays in the name → the provider does not know it.
    expect(resolveAlias("@fast:weird")).toEqual({ state: "unresolved", reason: undefined });
  });
});

describe("one provider per prefix", () => {
  it("refuses a second plugin with one log line naming both; same-plugin reload replaces", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const a = fakeProvider();
    const b = fakeProvider();
    a.deliver([{ name: "fast", literal: "a/x" }]);
    b.deliver([{ name: "fast", literal: "b/y" }]);
    expect(registerAliasProvider("roles", a.provider)).toBe(true);
    expect(registerAliasProvider("rogue", b.provider)).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain("roles");
    expect(String(warn.mock.calls[0]?.[0])).toContain("rogue");
    expect(resolveAlias("@fast")).toMatchObject({ literal: "a/x" });
    const a2 = fakeProvider();
    a2.deliver([{ name: "fast", literal: "a/z" }]);
    expect(registerAliasProvider("roles", a2.provider)).toBe(true);
    expect(resolveAlias("@fast")).toMatchObject({ literal: "a/z" });
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("C5 (registry half): RoleRef resolving → resolved", () => {
  it("first render shows today's resolving state; the snapshot renders the 1.11 golden", () => {
    const p = fakeProvider();
    registerAliasProvider("roles", p.provider);
    const { container, queryByTestId } = render(<AliasTrigger value="@fast" />);
    expect(queryByTestId("role-unassigned")).toBeNull();
    expect(container.textContent).not.toContain("No model assigned");
    expect(roleRefView(container)?.token).toBe("@fast");
    act(() => p.deliver([{ name: "fast", literal: "anthropic/claude-haiku-4-5:low" }]));
    assertGolden("role-ui/role-ref|model-selector-trigger|@fast", roleRefView(container));
  });
});

describe("C8 (registry half): 50 identical notifications", () => {
  it("no React snapshot warnings; ≤ 1 render per notification per consumer", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const p = fakeProvider();
    registerAliasProvider("roles", p.provider);
    p.deliver([{ name: "planning", literal: "anthropic/claude-sonnet-5-5" }]);
    const renders = { list: 0, resolve: 0, tab: 0 };
    function ListConsumer() {
      renders.list++;
      return <span>{useAliasList().length}</span>;
    }
    function ResolveConsumer() {
      renders.resolve++;
      return <span>{useAliasResolution("@planning")?.state}</span>;
    }
    function TabConsumer() {
      renders.tab++;
      return <span>{String(useAliasTabVisible())}</span>;
    }
    render(
      <>
        <ListConsumer />
        <ResolveConsumer />
        <TabConsumer />
      </>,
    );
    const base = { ...renders };
    for (let i = 0; i < 50; i++) act(() => p.notify());
    for (const k of Object.keys(renders) as Array<keyof typeof renders>) {
      expect(renders[k] - base[k]).toBeLessThanOrEqual(50);
    }
    const messages = errors.mock.calls.map((c) => String(c[0]));
    expect(messages.some((m) => m.includes("getSnapshot should be cached"))).toBe(false);
    expect(messages.some((m) => m.includes("Maximum update depth"))).toBe(false);
  });
});

describe("scope: the provider's alias-set name (extract-roles-from-core P5)", () => {
  it("is null without a provider / scope, follows the provider and bumps on a scope-only change", () => {
    expect(aliasScope()).toBeNull();
    const f = fakeProvider();
    let scope: string | null = null;
    registerAliasProvider("roles", { ...f.provider, scope: () => scope });
    f.deliver([{ name: "validate" }]);
    expect(aliasScope()).toBeNull();
    const v0 = getAliasRegistryVersion();
    scope = "Free";
    f.notify(); // identical list, new scope → bump
    expect(aliasScope()).toBe("Free");
    expect(getAliasRegistryVersion()).toBe(v0 + 1);
    f.notify(); // nothing changed → no bump
    expect(getAliasRegistryVersion()).toBe(v0 + 1);
    setAliasProviderEnabledSet(new Set<string>()); // plugin disabled → invisible
    expect(aliasScope()).toBeNull();
  });
});
