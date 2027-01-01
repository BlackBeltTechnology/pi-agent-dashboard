import type { Page } from "@playwright/test";
import { openDisclosure } from "../../helpers/settings-page.js";
import type { UiState } from "../../helpers/ui-capture.js";
import { all, chromeOf, patchConfig, patchRow, pluginPath } from "./plugin-page.js";

/**
 * Host chrome (`PluginSettingsPage`) states: the header and "Details" above every
 * plugin body, the "Not set up yet" card and the disabled notice. Each state patches one row of the real
 * `GET /api/plugins` answer. "Developer internals" is the per-browser
 * `pi-dashboard:show-plugin-internals` preference, so it runs LAST (the key
 * outlives the reload). See change: retro-ux-plugin-settings-wave-2.
 */

const ROWS = ["/api/plugins"];
const INTERNALS_KEY = "pi-dashboard:show-plugin-internals";

const visit = (id: string, waitFor: (page: Page) => ReturnType<Page["getByTestId"]>) => async (page: Page) => {
  // Always navigate: consecutive states share a path, and the patched
  // `/api/plugins` row is only read on load.
  await page.goto(pluginPath(id));
  await waitFor(page).waitFor({ state: "visible", timeout: 30_000 });
};

export const hostChromeStates: UiState[] = [
  {
    id: "full-enabled",
    label: "healthy plugin, enabled",
    stubs: ROWS,
    install: patchRow("flows", () => {}),
    open: visit("flows", chromeOf),
    root: chromeOf,
  },
  {
    id: "missing-requirement",
    label: "enabled, a required path is missing (apple-tools)",
    stubs: ROWS,
    install: patchRow("apple-tools", (row) => {
      row.status = {
        ...(row.status ?? {}),
        enabled: true,
        loaded: true,
        unsupportedPlatform: false,
        requirements: { piExtensions: [], binaries: [], services: [], paths: [{ name: "/Applications/iMCP.app/Contents/MacOS/imcp-server", satisfied: false }] },
        missingRequirements: ["/Applications/iMCP.app/Contents/MacOS/imcp-server"],
      };
    }),
    // The setup card stands in for the body; its one action reveals the missing requirement.
    open: async (page) => {
      await visit("apple-tools", (p) => p.getByTestId("needs-setup"))(page);
      await page.getByTestId("setup-btn").click();
      await page.getByTestId("plugin-page-missing-requirements").waitFor({ state: "visible" });
    },
    root: (page) => page.getByTestId("plugin-settings-page-apple-tools"),
  },
  {
    id: "disabled",
    label: "plugin switched off, disabled notice in place of the body",
    stubs: [...ROWS, "/api/config"],
    // The client seeds `enabled` from the persisted config (`usePluginList`),
    // which wins over the runtime row — patch both.
    install: all(
      patchRow("flows", (row) => {
        row.status = { ...(row.status ?? {}), enabled: false, loaded: false };
      }),
      patchConfig("flows", { enabled: false }),
    ),
    open: visit("flows", (page) => page.getByTestId("plugin-page-disabled-notice")),
    root: (page) => page.getByTestId("plugin-settings-page-flows"),
  },
  {
    id: "load-failed-internals",
    label: "failed to load, with Developer ▸ Show plugin internals on",
    stubs: ROWS,
    install: patchRow("goal", (row) => {
      row.status = { ...(row.status ?? {}), enabled: true, loaded: false, error: "Bridge path conflict: goal cannot load" };
    }),
    open: async (page) => {
      await page.evaluate((key) => localStorage.setItem(key, "true"), INTERNALS_KEY);
      await page.goto(pluginPath("goal"));
      // The slot claims are a row of the header's collapsed "Details" block.
      await chromeOf(page).waitFor({ state: "visible", timeout: 30_000 });
      await openDisclosure(page, "Details");
      await page.getByTestId("plugin-page-slots").waitFor({ state: "visible" });
    },
    root: chromeOf,
  },
];
