/**
 * Home-verb handler registry dispatch from `HomeFrame` (change:
 * extract-roles-from-core, P2 task 2.6). Test-plan C26 (2.27), C27 (2.28),
 * C28-at-the-bridge (2.29): a plugin-registered handler is validated and
 * tier-checked by the host before dispatch (schema first since P3 task 3.4,
 * like the built-in verbs); its prefill reproduces the 1.12 golden; invalid
 * payloads are logged once per (directory, reason); with no handler and no
 * core branch the verb is ignored with one log line.
 */
import { type HomeVerbHandler, registerHomeVerbHandler } from "@blackbelt-technology/dashboard-plugin-runtime";
import { __resetHomeVerbHandlersForTests } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import type { HomeStatusSnapshot } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import type { HomeMarker } from "@blackbelt-technology/pi-dashboard-shared/home-marker.js";
import { publishRolesPrefill, takeRolesPrefill } from "@blackbelt-technology/pi-dashboard-shared/roles-prefill.js";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertGolden } from "../../../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { createHomeBridge, resetHomeBridgeLog } from "../../../lib/home/home-bridge.js";
import { I18nProvider } from "../../../lib/i18n/i18n.js";
import { HomeFrame } from "../HomeFrame.js";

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
const DIR = "/home/u/welcome";
const fetchMock = vi.fn();
let warn: ReturnType<typeof vi.spyOn>;

/** Test double of the plugin-owned `applyRolePreset` handler (today's validation + prefill + navigation). */
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const REF_RE = /^[^\s/]+\/\S+$/;
function roleHandler(spy: (roles: Record<string, string>) => void): HomeVerbHandler<Record<string, string>> {
  return {
    verb: "applyRolePreset",
    tiers: ["first-party"],
    validate(payload) {
      const roles = (payload as { roles?: unknown } | undefined)?.roles;
      if (typeof roles !== "object" || roles === null || Array.isArray(roles)) return { ok: false, reason: "bad-schema" };
      const entries = Object.entries(roles);
      if (entries.length === 0 || entries.length > 32) return { ok: false, reason: "bad-schema" };
      for (const [n, r] of entries) {
        if (!NAME_RE.test(n) || typeof r !== "string" || r.length > 200 || !REF_RE.test(r)) return { ok: false, reason: "bad-schema" };
      }
      return { ok: true, value: roles as Record<string, string> };
    },
    handle(roles, ctx) {
      spy(roles);
      publishRolesPrefill(roles);
      ctx.navigate("/settings/default-model");
    },
  };
}

beforeEach(() => {
  navigate.mockReset();
  resetHomeBridgeLog();
  __resetHomeVerbHandlersForTests();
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

async function mountFrame(firstParty: boolean) {
  render(
    <I18nProvider>
      <HomeFrame cwd={DIR} dirId="d1" marker={MARKER} firstParty={firstParty} onSpawnSession={vi.fn()} onLoadFailed={vi.fn()} />
    </I18nProvider>,
  );
  const iframe = (await screen.findByTestId("home-frame-iframe")) as HTMLIFrameElement;
  const win = iframe.contentWindow as Window;
  const post = vi.spyOn(win, "postMessage").mockImplementation(() => {});
  return {
    post,
    send(data: unknown) {
      act(() => {
        window.dispatchEvent(new MessageEvent("message", { data, source: win }));
      });
    },
  };
}

const TWO_ROLES = { roles: { coding: "anthropic/claude-sonnet-4:high", fast: "openai/gpt-5-mini" } };
const verb = (payload: unknown, extra: Record<string, unknown> = {}) => ({ pi: "home", v: 1, type: "applyRolePreset", payload, ...extra });

describe("C26: handler tiers are enforced by the host", () => {
  for (const firstParty of [false, true]) {
    const id = `home-frame/${firstParty ? "first-party" : "other"}|two-roles`;
    it(`${firstParty ? "first-party" : "other"}-tier frame`, async () => {
      const spy = vi.fn();
      registerHomeVerbHandler("roles", roleHandler(spy));
      const frame = await mountFrame(firstParty);
      const fetchesBefore = fetchMock.mock.calls.length;
      warn.mockClear();
      frame.send(verb(TWO_ROLES));
      if (firstParty) {
        expect(spy).toHaveBeenCalledTimes(1);
      } else {
        expect(spy).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalledTimes(1);
      }
      // Same observable result as today's core branch (the 1.12 golden).
      assertGolden(id, {
        navigate: navigate.mock.calls,
        prefill: takeRolesPrefill(),
        replies: frame.post.mock.calls.map((c) => c[0]).filter((m) => (m as { type?: string })?.type !== "status"),
        notice: screen.queryByTestId("home-frame-notice")?.textContent ?? null,
        extraFetches: fetchMock.mock.calls.length - fetchesBefore,
        warnings: warn.mock.calls.map((c: unknown[]) => c.map(String).join(" ")),
      });
    });
  }
});

describe("C27: invalid payloads are logged once per (directory, reason)", () => {
  it("three identical bad payloads → one log line; a different reason → a second", async () => {
    const spy = vi.fn();
    registerHomeVerbHandler("roles", roleHandler(spy));
    const frame = await mountFrame(true);
    warn.mockClear();
    for (let i = 0; i < 3; i++) frame.send(verb({ roles: { "../x": "anthropic/claude-sonnet-4" } }));
    expect(spy).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain(DIR);
    expect(String(warn.mock.calls[0]?.[0])).toContain("bad-schema");
    frame.send({ ...verb(TWO_ROLES), v: 2 });
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[1]?.[0])).toContain("bad-version");
    expect(spy).not.toHaveBeenCalled();
    expect(takeRolesPrefill()).toBeNull();
  });
});

describe("C28 (bridge): no handler and no core branch", () => {
  it("ignores applyRolePreset twice with one log line, no navigation, no prefill, no throw", () => {
    const frameWin = {};
    const log = vi.fn();
    const nav = vi.fn();
    const bridge = createHomeBridge({
      dir: DIR,
      selfEncodedCwd: "x",
      assetEntries: [],
      tier: "first-party",
      getFrameWindow: () => frameWin,
      post: vi.fn(),
      log,
      verbHandler: () => undefined,
      handlers: {
        onReady: vi.fn(),
        navigate: nav,
        openDialog: vi.fn(),
        spawn: vi.fn(),
        confirmSpawn: vi.fn(),
        refreshShots: vi.fn(),
        fetchAsset: vi.fn(),
      },
    });
    expect(() => {
      bridge.handleMessage({ source: frameWin, data: verb(TWO_ROLES) });
      bridge.handleMessage({ source: frameWin, data: verb(TWO_ROLES) });
    }).not.toThrow();
    expect(log).toHaveBeenCalledTimes(1);
    expect(nav).not.toHaveBeenCalled();
    expect(takeRolesPrefill()).toBeNull();
  });
});
