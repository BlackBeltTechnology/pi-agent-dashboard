/**
 * Rendered drift guard: mounts `SettingsPanel` on every built-in rail page with the drift fixture,
 * expands its collapsed blocks, collects the `data-field-row` rows and fails listing every way the
 * static search index disagrees with them. Harness glue from
 * `settings/__tests__/settings-page-composition.test.tsx`.
 * See change: settings-search-coverage (tasks 4.6–4.8, test-plan #E25, #F3, #X1).
 */
import { act, cleanup, render, waitFor } from "@testing-library/react";
import type { GroupByPrefs } from "@blackbelt-technology/pi-dashboard-shared/session-group-by.js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { detectInitialLanguage } from "../../../../lib/i18n/i18n.js";
import { SETTINGS_PAGES } from "../../pages/registry.js";
import { SettingsPanel } from "../../SettingsPanel.js";
import { SEARCH_ENTRIES } from "../settings-index-data.js";
import { collectPage, driftFetch, EXPAND_CAP, expandAll } from "./drift-fixture.js";
import { checkIndexDrift, type DriftLists, type PageRows } from "./index-drift-check.js";

vi.mock("../../../../lib/git/git-api.js", async () => {
  const actual = await vi.importActual<typeof import("../../../../lib/git/git-api.js")>("../../../../lib/git/git-api.js");
  return { ...actual, fetchAutoInitWorktreePref: vi.fn().mockResolvedValue(false), setAutoInitWorktreePref: vi.fn().mockResolvedValue(true) };
});
vi.mock("../../../../lib/api/model-proxy-api.js", () => ({
  listApiKeys: vi.fn().mockResolvedValue({ keys: [], revoked: [] }),
  createApiKey: vi.fn(),
  revokeApiKey: vi.fn().mockResolvedValue(undefined),
  deleteApiKey: vi.fn().mockResolvedValue(undefined),
  refreshRegistry: vi.fn().mockResolvedValue(undefined),
}));

/** Exception lists (id → reason). Each entry is checked: RENDERED_ONLY_WHEN ids must NOT render here. */
const DRIFT_LISTS: DriftLists = {
  RENDERED_ONLY_WHEN: {
    "git-path": "the server reports a Windows git source (gitSourceReadout)",
    "sessions-bash-src": "the server reports a Windows git source (gitSourceReadout)",
    push: "push is enabled on the server and the page is a secure context",
  },
  NO_STATIC_ROW: {
    "anthropic-key": "one provider row per connected provider (data-driven)",
    "openai-key": "one provider row per connected provider (data-driven)",
    "add-provider": "the add-provider picker opens from the Providers page header",
  },
  DYNAMIC_OPTIONS: {
    "pi-settings-row-theme": "terminal themes come from pi's installed theme list",
  },
  PAGES_WITHOUT_FIELD_ROWS: {
    providers: "one data-driven row per provider",
    "add-ons": "data-driven add-on list",
    library: "data-driven skills / agents / prompts / themes lists",
    services: "data-driven service list",
    "agent-instructions": "an instruction-file editor, no setting rows",
  },
};

const GROUP_BY: GroupByPrefs = { defaultGroupBy: "none", folderGroupBy: {}, collapsedLanes: [] };
/** Commit pending React work (a toggle click is a discrete event: it renders before the click returns). */
const flush = () => act(async () => {});

/** Wait until the page DOM stops changing (lazy sections, fetches): 5 quiet 50 ms polls, at most 5 s. */
async function settle(root: HTMLElement): Promise<void> {
  let last = "";
  let quiet = 0;
  await waitFor(() => {
    const now = root.innerHTML;
    quiet = now === last ? quiet + 1 : 0;
    last = now;
    if (quiet < 5) throw new Error("page still changing");
  }, { timeout: 5000, interval: 50 }).catch(() => undefined);
}

async function renderPage(page: string): Promise<PageRows> {
  window.history.replaceState({}, "", `/settings/${page}`);
  // Group-by prefs + setter: the app passes them, so the Sessions "Group sessions by" row renders.
  const { container, unmount } = render(<SettingsPanel groupByPrefs={GROUP_BY} onSetDefaultGroupBy={() => {}} />);
  await waitFor(() => expect(container.querySelector("[data-field-row]")).toBeTruthy(), { timeout: 3000 }).catch(() => undefined);
  await settle(container);
  const expandError = await expandAll(container, flush);
  await settle(container);
  const rows = collectPage(container, page, expandError);
  unmount();
  return rows;
}

describe("settings index drift guard", () => {
  // Warm the lazy page parts (`pages/lazy-parts.tsx`) so a loaded machine cannot outrun `settle`.
  beforeAll(async () => {
    await Promise.all([import("../../vault/VaultSection.js"), import("../../services/ServicesPages.js"), import("../../../packages/RuntimeUpdatesSection.js")]);
  });
  beforeEach(() => {
    global.fetch = driftFetch() as unknown as typeof fetch;
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => cleanup());

  it("E25 every rendered built-in field row is indexed, and every entry points at something", async () => {
    expect(detectInitialLanguage()).toBe("en");
    const pages: PageRows[] = [];
    for (const p of SETTINGS_PAGES) pages.push(await renderPage(p.id));
    const offenders = checkIndexDrift(pages, SEARCH_ENTRIES, DRIFT_LISTS);
    expect(offenders.map((o) => `[${o.page}] ${o.rule}: ${o.detail}`)).toEqual([]);
  }, 120_000);

  it("F3 the expand helper stops at the cap when a toggle never opens, and the page is reported", async () => {
    const onClick = vi.fn();
    const { container } = render(
      <section data-testid="settings-advanced" data-block-title="Stuck">
        <button type="button" aria-expanded="false" onClick={onClick}>Stuck</button>
      </section>,
    );
    const error = await expandAll(container, flush);
    expect(onClick).toHaveBeenCalledTimes(EXPAND_CAP);
    expect(error).toMatch(/did not converge/);
    const offenders = checkIndexDrift([collectPage(container, "server", error)], [], DRIFT_LISTS);
    expect(offenders).toContainEqual(expect.objectContaining({ page: "server", rule: "expand" }));
  });

  it("X1 a page whose data fails to load is reported as rendering no field row", async () => {
    global.fetch = driftFetch(["/api/known-servers"]) as unknown as typeof fetch;
    const offenders = checkIndexDrift([await renderPage("other-dashboards")], SEARCH_ENTRIES, DRIFT_LISTS);
    expect(offenders).toContainEqual(expect.objectContaining({ page: "other-dashboards", rule: "empty-page" }));
  }, 15_000);
});
