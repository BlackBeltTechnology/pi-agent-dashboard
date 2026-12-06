/**
 * Directory Settings page tests — Part 1 of
 * change: directory-settings-page-and-scoped-md-editing.
 *
 * Covers: nav rail rendering, page-prop → content switching, nav-click →
 * URL update, and the legacy /pi-resources → /settings/add-ons redirect
 * (verified at the wouter routing-primitive level — App.tsx mounts this same
 * <Redirect> branch).
 */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Redirect, Route, Router, Switch, useLocation } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { buildFolderSettingsUrl } from "../../lib/nav/route-builders.js";
import { decodeFolderPath, encodeFolderPath } from "../../lib/util/folder-encoding.js";
import { createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { DirectorySettings } from "../DirectorySettings/DirectorySettings.js";
import { ThemeProvider } from "../settings/ThemeProvider.js";

const CWD = "/path/to/project";
const ENC = encodeFolderPath(CWD);

function LocationDisplay() {
  const [loc] = useLocation();
  return <div data-testid="loc">{loc}</div>;
}

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  });
  // Permissive fetch so the packages/resources pages' hooks resolve without
  // throwing. Shape covers usePiResources + useInstalledPackages + search.
  vi.spyOn(globalThis, "fetch").mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({
      success: true,
      data: {
        local: {
          extensions: [],
          skills: [{ name: "local-skill", description: "A local skill.", filePath: "/path/to/project/.pi/skills/local-skill.md", type: "skill", enabled: true }],
          prompts: [],
          agents: [{ name: "react-expert", description: "React.", filePath: "/path/to/project/.pi/agents/react-expert.md", type: "agent", enabled: true, model: "sonnet", tools: "edit,read" }],
        },
        global: { extensions: [], skills: [], prompts: [], agents: [] },
        packages: [],
      },
    }),
  } as any);
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

function renderAt(page: string | undefined, sub?: string | null, path = buildFolderSettingsUrl(CWD, page, sub ?? undefined), cwd = CWD) {
  const { hook, history } = memoryLocation({ path, record: true });
  const utils = render(
    <Router hook={hook}>
      <ThemeProvider>
        <PluginContextProvider registry={createSlotRegistry()}>
          <DirectorySettings cwd={cwd} page={page} sub={sub} onBack={vi.fn()} />
        </PluginContextProvider>
      </ThemeProvider>
    </Router>,
  );
  return { ...utils, history };
}

// Folder settings (redesign-settings-ux-and-onboarding 16.1; spec directory-settings-page).
describe("DirectorySettings", () => {
  it("AE47: shows only the five folder pages, titled with the folder name and its parent", () => {
    const deep = "/Users/me/Work/clients/kestrel-logistics/kestrel-logistics-customer-portal-frontend-2026-migration";
    renderAt("add-ons", null, undefined, deep);
    const nav = screen.getByTestId("directory-settings-nav");
    expect(Array.from(nav.querySelectorAll("button")).map((b) => b.textContent)).toEqual(["Add-ons", "Library", "Session cards", "Agent instructions", "Folder access"]);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Folder settings");
    const name = screen.getByTestId("folder-settings-name");
    expect(name.textContent).toBe("kestrel-logistics-customer-portal-frontend-2026-migration");
    expect(name.getAttribute("title")).toBe(deep);
    expect(screen.getByTestId("folder-settings-parent").textContent).toBe("in ~/Work/clients/kestrel-logistics");
    expect(screen.queryByText(/Get started/)).toBeNull();
    expect(screen.queryByText(/Add-on settings/)).toBeNull();
    expect(screen.queryByText("Directory Settings")).toBeNull();
  });

  // See change: add-access-grant-dialog (8b.7a) - pre-scoped YOLO entry point.
  it("carries the pre-scoped YOLO action on every page", () => {
    renderAt("library", "skills");
    expect(screen.getByTestId("directory-yolo-toggle").textContent).toMatch(/this folder/);
  });

  it("mounts the Agent instructions editing surface on the agent-instructions page", () => {
    renderAt("agent-instructions");
    expect(screen.getByTestId("instructions-page")).toBeTruthy();
    expect(screen.queryByTestId("directory-settings-packages")).toBeNull();
    expect(screen.queryByTestId("resource-grid-panel")).toBeNull();
  });

  // See change: configurable-session-card-sections.
  it("renders the Session cards page on session-cards, with a nav item", () => {
    renderAt("session-cards");
    expect(screen.getByTestId("cards-page")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Session cards/ }).getAttribute("aria-current")).toBe("page");
  });

  it("renders the Add-ons surface on the add-ons page", async () => {
    renderAt("add-ons");
    // The folder Add-ons page is a lazy chunk.
    expect(await screen.findByTestId("directory-settings-packages")).toBeTruthy();
  });

  it("renders only skill cards on Library › Skills", async () => {
    renderAt("library", "skills");
    const grid = await screen.findByTestId("resource-card-grid");
    expect(grid.getAttribute("data-type")).toBe("skill");
    const cards = await screen.findAllByTestId("resource-card");
    expect(cards.length).toBe(1);
    expect(cards[0].textContent).toContain("local-skill");
    expect(screen.getByTestId("resource-scope-filter")).toBeTruthy();
  });

  it("renders agent cards with model/tools badges and no toggle on Library › Agents", async () => {
    renderAt("library", "agents");
    const grid = await screen.findByTestId("resource-card-grid");
    expect(grid.getAttribute("data-type")).toBe("agent");
    expect((await screen.findByTestId("badge-model")).textContent).toContain("sonnet");
    expect(screen.queryByTestId("resource-activation-toggle")).toBeNull();
  });

  it("marks the active nav item with aria-current", () => {
    renderAt("library", "skills");
    expect(screen.getByRole("button", { name: /Library/ }).getAttribute("aria-current")).toBe("page");
  });

  it("navigates to /folder/<enc>/settings/<page> when a nav item is clicked", () => {
    const { history } = renderAt("agent-instructions");
    fireEvent.click(screen.getByRole("button", { name: /Library/ }));
    expect(history[history.length - 1]).toBe(`/folder/${ENC}/settings/library`);

    fireEvent.click(screen.getByRole("button", { name: /Add-ons/ }));
    expect(history[history.length - 1]).toBe(`/folder/${ENC}/settings/add-ons`);
  });

  it("AE48: a retired id replaces itself with its new home (no extra history entry)", async () => {
    const { history } = renderAt("cards", null, `/folder/${ENC}/settings/cards`);
    await waitFor(() => expect(history[history.length - 1]).toBe(`/folder/${ENC}/settings/session-cards`));
    expect(history.length).toBe(1);
  });

  it("AX22: a bad folder path opens without crashing", () => {
    expect(() => renderAt("session-cards", null, undefined, "???")).not.toThrow();
    expect(screen.getByTestId("folder-settings-name").textContent).toBe("???");
    cleanup();
    expect(() => renderAt(undefined, null, undefined, "/")).not.toThrow();
    expect(screen.getByTestId("directory-settings")).toBeTruthy();
  });
});

describe("legacy /pi-resources redirect", () => {
  it("redirects /folder/:cwd/pi-resources → /folder/:cwd/settings/add-ons", () => {
    const { hook } = memoryLocation({ path: `/folder/${ENC}/pi-resources` });
    render(
      <Router hook={hook}>
        <Switch>
          <Route path="/folder/:encodedCwd/pi-resources">
            {(params) => {
              const cwd = decodeFolderPath(params.encodedCwd ?? "") ?? "";
              return <Redirect to={buildFolderSettingsUrl(cwd, "add-ons")} replace />;
            }}
          </Route>
          <Route>
            <LocationDisplay />
          </Route>
        </Switch>
      </Router>,
    );
    expect(screen.getByTestId("loc").textContent).toBe(`/folder/${ENC}/settings/add-ons`);
  });
});
