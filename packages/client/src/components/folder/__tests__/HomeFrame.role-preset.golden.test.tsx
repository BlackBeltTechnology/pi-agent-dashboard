/**
 * Task 1.12 (home-frame half): `applyRolePreset` goldens through the
 * `HomeFrame` postMessage bridge — the parked prefill, the navigation, any
 * reply / notice / refusal log line, and that nothing is fetched (written); for first-party and
 * `other`-tier frames (refused) and several payload shapes.
 * Seam: `HomeFrame` postMessage. See change: extract-roles-from-core.
 *
 * P7 deleted core's `applyRolePreset` branch: the verb now reaches only a
 * registered home-verb handler, so this core seam golden registers the test
 * double of the plugin handler (`./helpers/role-preset-double.ts`; core cannot
 * import the plugin). The REAL plugin handler is pinned to the same goldens by
 * `roles-plugin/src/__tests__/home-verb.golden.test.tsx`.
 */
import type { HomeStatusSnapshot } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import type { HomeMarker } from "@blackbelt-technology/pi-dashboard-shared/home-marker.js";
import { registerHomeVerbHandler } from "@blackbelt-technology/dashboard-plugin-runtime";
import { __resetHomeVerbHandlersForTests } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, it, vi } from "vitest";
import { assertGolden } from "../../../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { resetHomeBridgeLog } from "../../../lib/home/home-bridge.js";
import { I18nProvider } from "../../../lib/i18n/i18n.js";
import { HomeFrame } from "../HomeFrame.js";
import { roleHandler, takeRolesPrefill } from "./helpers/role-preset-double.js";

const navigate = vi.fn();
vi.mock("../../../lib/nav/useTrackedNavigate.js", () => ({ useTrackedNavigate: () => navigate }));
const STATUS: HomeStatusSnapshot = {
  providersConnected: 1,
  pinnedCount: 0,
  sessionCount: 0,
  plugins: {},
  tunnel: { status: "inactive", provider: "none" },
  pairedDevices: 0,
  authConfigured: false,
  trustedHasLoopback: false,
  features: { remoteAccessSafe: true },
  models: [],
  roles: {},
};
vi.mock("../../../hooks/useHomeStatus.js", () => ({ useHomeStatus: () => STATUS }));

const MARKER: HomeMarker = { v: 1, entry: "{lang}/index.html", fallback: "en", showPrompt: false };
const fetchMock = vi.fn();
let warn: ReturnType<typeof vi.spyOn>;
const PAYLOADS: Array<[string, unknown]> = [
  ["two-roles", { roles: { coding: "anthropic/claude-sonnet-4:high", fast: "openai/gpt-5-mini" } }],
  ["role-ref-value", { roles: { fast: "@planning" } }],
  ["empty-roles", { roles: {} }],
  ["non-string-value", { roles: { fast: 3 } }],
  ["roles-not-object", { roles: "fast" }],
  ["no-payload", undefined],
];

beforeEach(() => {
  navigate.mockReset();
  resetHomeBridgeLog();
  localStorage.removeItem("pi-dashboard-language");
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response(new TextEncoder().encode("<html></html>"), { status: 200, headers: { "content-type": "text/html" } }));
  vi.stubGlobal("fetch", fetchMock);
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  takeRolesPrefill();
  __resetHomeVerbHandlersForTests();
  registerHomeVerbHandler("roles", roleHandler());
});
afterEach(() => {
  cleanup();
  __resetHomeVerbHandlersForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("HomeFrame applyRolePreset goldens", () => {
  for (const firstParty of [true, false]) {
    for (const [name, payload] of PAYLOADS) {
      const id = `home-frame/${firstParty ? "first-party" : "other"}|${name}`;
      it(id, async () => {
        render(
          <I18nProvider>
            <HomeFrame cwd="/home/u/welcome" dirId="d1" marker={MARKER} firstParty={firstParty} onSpawnSession={vi.fn()} onLoadFailed={vi.fn()} />
          </I18nProvider>,
        );
        const iframe = (await screen.findByTestId("home-frame-iframe")) as HTMLIFrameElement;
        const win = iframe.contentWindow as Window;
        const post = vi.spyOn(win, "postMessage").mockImplementation(() => {});
        const fetchesBefore = fetchMock.mock.calls.length;
        warn.mockClear();
        act(() => {
          window.dispatchEvent(new MessageEvent("message", { data: { pi: "home", v: 1, type: "applyRolePreset", payload }, source: win }));
        });
        assertGolden(id, {
          navigate: navigate.mock.calls,
          prefill: takeRolesPrefill(),
          replies: post.mock.calls.map((c) => c[0]).filter((m) => (m as { type?: string })?.type !== "status"),
          notice: screen.queryByTestId("home-frame-notice")?.textContent ?? null,
          extraFetches: fetchMock.mock.calls.length - fetchesBefore,
          warnings: warn.mock.calls.map((c: unknown[]) => c.map(String).join(" ")),
        });
      });
    }
  }
});
