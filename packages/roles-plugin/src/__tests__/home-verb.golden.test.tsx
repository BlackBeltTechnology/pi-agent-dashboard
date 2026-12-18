/**
 * Task 3.4: the roles plugin's `applyRolePreset` home-verb handler, registered
 * in the runtime registry and reached through the host's REAL `HomeFrame`
 * postMessage bridge, reproduces the 1.12 `home-frame/*` goldens unchanged
 * (prefill, navigation, replies, notice, fetches, refusal log lines) for
 * first-party and other-tier frames and every payload shape.
 * See change: extract-roles-from-core.
 */
import { registerHomeVerbHandler } from "@blackbelt-technology/dashboard-plugin-runtime";
import { __resetHomeVerbHandlersForTests } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import type { HomeStatusSnapshot } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import type { HomeMarker } from "@blackbelt-technology/pi-dashboard-shared/home-marker.js";
import { takeRolesPrefill } from "@blackbelt-technology/pi-dashboard-shared/roles-prefill.js";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HomeFrame } from "../../../client/src/components/folder/HomeFrame.js";
import { resetHomeBridgeLog } from "../../../client/src/lib/home/home-bridge.js";
import { I18nProvider } from "../../../client/src/lib/i18n/i18n.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { applyRolePresetHandler } from "../home-verb.js";

const navigate = vi.fn();
vi.mock("../../../client/src/lib/nav/useTrackedNavigate.js", () => ({ useTrackedNavigate: () => navigate }));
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
vi.mock("../../../client/src/hooks/useHomeStatus.js", () => ({ useHomeStatus: () => STATUS }));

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
  __resetHomeVerbHandlersForTests();
  expect(registerHomeVerbHandler("roles", applyRolePresetHandler)).toBe(true);
  localStorage.removeItem("pi-dashboard-language");
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response(new TextEncoder().encode("<html></html>"), { status: 200, headers: { "content-type": "text/html" } }));
  vi.stubGlobal("fetch", fetchMock);
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  takeRolesPrefill();
});
afterEach(() => {
  cleanup();
  __resetHomeVerbHandlersForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("applyRolePreset through the roles plugin handler (1.12 goldens)", () => {
  for (const firstParty of [true, false]) {
    for (const [name, payload] of PAYLOADS) {
      const id = `home-frame/${firstParty ? "first-party" : "other"}|${name}`;
      it(id, async () => {
        const handle = vi.spyOn(applyRolePresetHandler, "handle");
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
        // Served by the plugin handler, never by the core branch.
        expect(handle).toHaveBeenCalledTimes(firstParty && name === "two-roles" ? 1 : 0);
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
