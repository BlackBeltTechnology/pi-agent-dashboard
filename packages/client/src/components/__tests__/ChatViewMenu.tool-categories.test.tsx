/**
 * The ⚙ View popover renders one tool-call toggle per category a loaded plugin
 * declares (manifest `toolCallCategories`), resolved through the declared default,
 * and none without the plugin; a stored `toolCalls.agent` keeps working.
 * See change: externalize-flows-and-subagents (D10 C3; test-plan E29, E30).
 */
import { createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { DISPLAY_PRESETS, type DisplayPrefs } from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DisplayPrefsProvider } from "../../lib/state/DisplayPrefsContext.js";
import { ChatViewMenu } from "../chat/ChatViewMenu.js";

beforeEach(() => {
  global.fetch = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ groups: [] }) }) as never;
});
afterEach(cleanup);

function openMenu(opts: { declared: boolean; global?: DisplayPrefs }) {
  const send = vi.fn();
  const registry = createSlotRegistry();
  if (opts.declared) {
    registry.registerPlugin({ id: "subagents", displayName: "Subagents", toolCallCategories: [{ id: "agent", label: "Agent", default: true }] });
  } else {
    registry.registerPlugin({ id: "subagents", displayName: "Subagents" });
  }
  render(
    <PluginContextProvider registry={registry}>
      <DisplayPrefsProvider value={{ global: opts.global ?? DISPLAY_PRESETS.standard, getSessionOverride: () => undefined }}>
        <ChatViewMenu sessionId="s1" send={send} currentOverride={undefined} />
      </DisplayPrefsProvider>
    </PluginContextProvider>,
  );
  fireEvent.click(screen.getByText("View"));
  return { send };
}

describe("ChatViewMenu — plugin tool-call categories", () => {
  it("renders an Agent toggle only when the plugin declares it, defaulting on", () => {
    openMenu({ declared: true });
    const agent = screen.getByRole("checkbox", { name: "Agent" }) as HTMLInputElement;
    expect(agent.checked).toBe(true);
  });

  it("renders no Agent toggle without the declaration", () => {
    openMenu({ declared: false });
    expect(screen.queryByRole("checkbox", { name: "Agent" })).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Read" })).toBeTruthy();
  });

  it("a stored toolCalls.agent:false is honoured by the toggle", () => {
    openMenu({ declared: true, global: { ...DISPLAY_PRESETS.standard, toolCalls: { ...DISPLAY_PRESETS.standard.toolCalls, agent: false } } });
    expect((screen.getByRole("checkbox", { name: "Agent" }) as HTMLInputElement).checked).toBe(false);
  });

  it("toggling sends only the declared category in the override", () => {
    const { send } = openMenu({ declared: true });
    fireEvent.click(screen.getByRole("checkbox", { name: "Agent" }));
    const msg = send.mock.calls[0][0] as { override: { toolCalls?: Record<string, boolean> } };
    expect(msg.override.toolCalls).toEqual({ agent: false });
  });
});
