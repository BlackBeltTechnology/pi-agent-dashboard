/**
 * `AppBarStatusSlot` — order, empty output, registry-only claims, plugin
 * context, error isolation (test-plan #E3, #E4, #X1).
 * See change: add-app-bar-status-slot.
 */
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { intentStore } from "../intent-store.js";
import { PluginContextProvider, useCurrentPluginId } from "../plugin-context.js";
import { AppBarStatusSlot } from "../slot-consumers.js";
import { createSlotRegistry } from "../slot-registry.js";

afterEach(() => {
  cleanup();
  intentStore.__resetForTests();
});

const Chip = (id: string) => () => <i data-testid={id} />;
const Nothing = () => null;

function mount(claims: Array<[pluginId: string, priority: number, Component: ComponentType<any>]>) {
  const registry = createSlotRegistry();
  for (const [pluginId, priority, Component] of claims) {
    registry.addClaim({ pluginId, priority, slot: "app-bar-status", Component });
  }
  render(
    <PluginContextProvider registry={registry}>
      <div data-testid="root">
        <AppBarStatusSlot />
      </div>
    </PluginContextProvider>,
  );
  return screen.getByTestId("root");
}

describe("AppBarStatusSlot", () => {
  it("orders by priority, then plugin id, with no wrapper element (#E3)", () => {
    const root = mount([["b", 20, Chip("b")], ["c", 10, Chip("c")], ["a", 10, Chip("a")]]);
    expect(Array.from(root.children).map((c) => c.getAttribute("data-testid"))).toEqual(["a", "c", "b"]);
  });

  it("leaves nothing in the DOM when every claim renders null (#E3)", () => {
    expect(mount([["a", 10, Nothing], ["b", 20, Nothing]]).childNodes).toHaveLength(0);
  });

  it("renders registry claims only, without a session, in their own plugin context (#E4)", () => {
    intentStore.set({ pluginId: "intent", sessionId: null, slot: "app-bar-status" }, { primitive: "text", props: { text: "from intent" } } as never);
    const seen: Array<{ props: Record<string, unknown>; pluginId: string | null }> = [];
    const Probe = (props: Record<string, unknown>) => {
      seen.push({ props, pluginId: useCurrentPluginId() });
      return <i data-testid="probe" />;
    };
    const root = mount([["obs", 10, Probe]]);
    expect(root.children).toHaveLength(1);
    expect(root).not.toHaveProperty("textContent", "from intent");
    expect(seen[0].props).not.toHaveProperty("session");
    expect(seen[0].pluginId).toBe("obs");
  });

  it("isolates a throwing claim (#X1)", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const root = mount([
      ["bad", 10, () => {
        throw new Error("boom");
      }],
      ["ok", 20, Chip("ok")],
    ]);
    expect(root.querySelector('[data-testid="ok"]')).not.toBeNull();
    err.mockRestore();
  });
});
