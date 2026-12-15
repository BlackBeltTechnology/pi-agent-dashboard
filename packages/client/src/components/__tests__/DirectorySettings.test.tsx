/**
 * Directory Settings page tests — Part 1 of
 * change: directory-settings-page-and-scoped-md-editing.
 *
 * Covers: nav rail rendering, page-prop → content switching, nav-click →
 * URL update, and the legacy /pi-resources → /settings/add-ons redirect
 * (verified at the wouter routing-primitive level — App.tsx mounts this same
 * <Redirect> branch).
 */

import { createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Redirect, Route, Router, Switch, useLocation } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { buildFolderSettingsUrl } from "../../lib/nav/route-builders.js";
import { decodeFolderPath, encodeFolderPath } from "../../lib/util/folder-encoding.js";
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
  const permissive = {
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
  } as any;
  // The Session cards live preview renders a session with an attached change, whose card reads
  // the per-folder OpenSpec config: answer that with a 404 so it keeps DEFAULT_OPENSPEC_CONFIG.
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
    String(input).includes("/api/openspec/config") ? ({ ok: false, status: 404, json: async () => ({}) } as any) : permissive,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

function renderAt(page: string | undefined, sub?: string | null, path = buildFolderSettingsUrl(CWD, page, sub ?? undefined), cwd = CWD, folderActions?: React.ComponentProps<typeof DirectorySettings>["folderActions"]) {
  const { hook, history } = memoryLocation({ path, record: true });
  const utils = render(
    <Router hook={hook}>
      <ThemeProvider>
        <PluginContextProvider registry={createSlotRegistry()}>
          <DirectorySettings cwd={cwd} page={page} sub={sub} onBack={vi.fn()} folderActions={folderActions} />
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

  // settings-fixes-r2 D12 (E40): themed thin scrollbars on the Folder rail and content scroller.
  it("E40: the Folder rail and content scroller carry settings-scroll", () => {
    renderAt("add-ons");
    expect(screen.getByTestId("directory-settings-nav").parentElement?.className).toContain("settings-scroll");
    expect(screen.getByTestId("directory-settings-content").className).toContain("settings-scroll");
  });

  // fix-session-cards-layout-width E6
  it("E6: core pages share the 1120px column; Agent instructions stays full-bleed", () => {
    const { unmount } = renderAt("session-cards");
    const col = screen.getByTestId("directory-settings-content").firstElementChild as HTMLElement;
    expect(col.className).toContain("max-w-[1120px]");
    expect(col.className).toContain("p-4 md:p-6");
    unmount();
    renderAt("agent-instructions");
    expect((screen.getByTestId("directory-settings-content").firstElementChild as HTMLElement).className).not.toContain("max-w-[1120px]");
  });

  it("B1: the unavailable add-on page keeps its padding", () => {
    renderAt("addon", "nope");
    expect(screen.getByTestId("folder-addon-unavailable").className).toContain("p-4 md:p-6");
  });

  // The permanent YOLO bar is retired: Stop asking lives on Folder access with the folder fixed
  // (19.94). See change: redesign-settings-ux-and-onboarding (task 13.4).
  it("AE94: no Stop asking bar on any folder page", () => {
    renderAt("library", "skills");
    expect(screen.queryByTestId("directory-yolo-toggle")).toBeNull();
    expect(screen.queryByTestId("directory-yolo")).toBeNull();
  });

  // Task 16.3 (option A): the moved folder actions are one "Folder" section at the top of the FIRST page.
  it("AE57: the Folder section renders on the first page only, above the page content", async () => {
    const actions = { pinned: true, liveSessions: [], send: vi.fn(), onUnpin: vi.fn() };
    const { unmount } = renderAt("add-ons", null, undefined, CWD, actions);
    const section = screen.getByTestId("folder-actions-section");
    expect(section.textContent).toContain("Remove from sidebar");
    expect(section.textContent).toContain("Refresh folder");
    expect(await screen.findByTestId("directory-settings-packages")).toBeTruthy();
    unmount();
    renderAt("library", "skills", undefined, CWD, actions);
    expect(screen.queryByTestId("folder-actions-section")).toBeNull();
  });

  it("AE125: Folder settings › Library has no Skill Atlas button", async () => {
    renderAt("library", "skills");
    await screen.findByTestId("resource-card-grid");
    expect(screen.queryByRole("button", { name: /Skill Atlas/ })).toBeNull();
    expect(screen.queryByText(/Open atlas/)).toBeNull();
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

  // See change: redesign-settings-ux-and-onboarding (folder page header carries the mock's help tip).
  it("AE57: the Session cards header has a help tip explaining folder overrides", () => {
    renderAt("session-cards");
    const help = screen.getByRole("button", { name: "About Folder card settings" });
    fireEvent.click(help);
    expect(screen.getByTestId("settings-help-tip").textContent).toContain("Rows left on Global follow the global page.");
  });

  it("AE57: a folder page without help copy has no header help tip", () => {
    renderAt("library", "skills");
    expect(screen.queryByRole("button", { name: "About Folder card settings" })).toBeNull();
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
