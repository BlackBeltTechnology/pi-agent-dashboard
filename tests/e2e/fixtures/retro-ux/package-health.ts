import type { Page, Route } from "@playwright/test";
import type { UiState } from "../../helpers/ui-capture.js";
import { all } from "./plugin-page.js";
import { ok, stubApi } from "./stubs.js";

/**
 * Add-ons ▸ Issues tab (`PackageHealthPanel` inside it) in its stale / missing /
 * duplicate / clean states, reached by answering `GET /api/packages/health`.
 * See change: addons-hub-folder-view (test-plan #F17).
 */

const HEALTH = "/api/packages/health";
const URL_ = "/settings/add-ons?tab=issues";

const report = (entries: Array<Record<string, unknown>>) => ({
  entries,
  summary: {
    ok: entries.filter((e) => e.status === "ok").length,
    staleNpm: entries.filter((e) => e.status === "stale-npm").length,
    missingPath: entries.filter((e) => e.status === "missing-path").length,
    duplicateGroups: [],
  },
});

const health = (entries: Array<Record<string, unknown>>) => (page: Page) =>
  stubApi(page, HEALTH, (route: Route) => ok(route, report(entries)), "GET");

/** Open the tab and wait for the state's OWN content: the tab renders (as empty) before its two reads answer. */
const open = (ready: string) => async (page: Page) => {
  await page.goto(URL_);
  await page.getByTestId(ready).first().waitFor({ state: "visible", timeout: 30_000 });
};

const base = { stubs: [HEALTH], root: (page: Page) => page.getByTestId("addons-issues-tab") };

/** Every add-on healthy, so the tab has nothing to list (the harness installs none of the optional extensions). */
const noPluginIssues = (page: Page) =>
  stubApi(
    page,
    "/api/plugins",
    async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { plugins?: Array<{ status?: Record<string, unknown> | null }> };
      for (const row of body.plugins ?? []) {
        if (row.status) row.status = { ...row.status, missingRequirements: [], error: undefined };
      }
      await route.fulfill({ response: res, json: body });
    },
    "GET",
  );

const OK = { source: "npm:fine", status: "ok" };

export const packageHealthStates: UiState[] = [
  {
    id: "stale",
    label: "stale npm entries",
    ...base,
    open: open("pkg-health-row-npm-gone-1"),
    install: health([{ source: "npm:gone-1", status: "stale-npm", reason: "not installed" }, { source: "npm:gone-2", status: "stale-npm", reason: "not installed" }, OK]),
  },
  {
    id: "missing",
    label: "missing local path",
    ...base,
    open: open("pkg-health-row--Users-dev-dead-checkout"),
    install: health([{ source: "/Users/dev/dead-checkout", status: "missing-path", reason: "directory does not exist" }, OK]),
  },
  {
    id: "duplicate",
    label: "four-member duplicate group",
    ...base,
    open: open("pkg-health-duplicates"),
    install: health(
      ["/a/pkg", "/b/pkg", "/c/pkg", "npm:pkg"].map((source, i) => ({
        source,
        status: i === 0 ? "missing-path" : "duplicate",
        duplicateGroupId: "dup:pkg",
        packageName: "pkg",
        reason: "same package name as 3 other entries",
      })),
    ),
  },
  {
    id: "clean",
    label: "no issues",
    ...base,
    stubs: [HEALTH, "/api/plugins"],
    install: all(health([OK]), noPluginIssues),
    open: async (page) => {
      await open("addons-issues-empty")(page);
      // Settled, not merely not loaded yet: both reads answered and the tab still lists nothing.
      await page.waitForLoadState("networkidle");
      await page.getByTestId("addons-issues-empty").waitFor({ state: "visible" });
    },
  },
];
