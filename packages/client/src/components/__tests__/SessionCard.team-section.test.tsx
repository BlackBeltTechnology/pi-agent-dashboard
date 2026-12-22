/**
 * The agent-teams TEAM section on the REAL session card: the plugin's own manifest
 * (`cardSections`, `session-card-team` claim) as generated into the client registry, and
 * its own predicate. See change: agent-teams-docked-panel (task 5.1).
 */
import { createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PLUGIN_REGISTRY } from "../../generated/plugin-registry.js";
import { SessionCard } from "../session/SessionCard.js";

vi.mock("../../hooks/useMobile.js", () => ({ useMobile: vi.fn(() => false) }));
afterEach(cleanup);

const plugin = PLUGIN_REGISTRY.find((p) => p.manifest.id === "agent-teams");
const claim = plugin?.claims.find((c) => c.slot === "session-card-team");

function renderCard(refs: Record<string, unknown>) {
  const registry = createSlotRegistry();
  registry.registerPlugin({ id: "agent-teams", displayName: "Agent Teams", cardSections: (plugin?.manifest as { cardSections?: never[] } | undefined)?.cardSections });
  registry.addClaim({ pluginId: "agent-teams", priority: 100, slot: "session-card-team", predicate: claim?.predicate, Component: () => <span data-testid="team-claim" /> });
  const session = { id: "s1", cwd: "/repo", source: "tui", status: "active", startedAt: 1, tokensIn: 0, tokensOut: 0, cost: 0, ...refs } as unknown as DashboardSession;
  render(
    <PluginContextProvider registry={registry}>
      <SessionCard {...({ session, now: 1, onSelect: () => undefined } as unknown as ComponentProps<typeof SessionCard>)} />
    </PluginContextProvider>,
  );
}

describe("TEAM subcard", () => {
  it("renders for a lead and for a teammate, titled TEAM", () => {
    for (const refs of [{ "agent-teams-lead": { teamId: "t1" } }, { "agent-teams": { teamId: "t1", member: "alice" } }]) {
      renderCard(refs);
      expect(screen.getByTestId("team-claim")).toBeTruthy();
      expect(document.body.textContent).toContain("TEAM");
      cleanup();
    }
  });

  it("no subcard and no empty title for a plain session or a cleared stamp", () => {
    for (const refs of [{}, { "agent-teams-lead": { teamId: null } }]) {
      renderCard(refs);
      expect(screen.queryByTestId("team-claim")).toBeNull();
      expect(document.body.textContent).not.toContain("TEAM");
      cleanup();
    }
  });
});
