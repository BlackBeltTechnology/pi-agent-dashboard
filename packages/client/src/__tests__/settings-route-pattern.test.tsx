/**
 * The settings route grew a second optional segment (`/settings/:page?/:sub?`)
 * so `/settings/plugins/<id>` resolves instead of `replace`-bouncing to
 * General. Two consecutive optional segments must be verified against wouter's
 * compiled pattern rather than assumed — a one-line risk, a one-line test
 * (design D2).
 *
 * The folder-scoped settings route deliberately did NOT grow the segment:
 * plugin configuration is global, and `/folder/:cwd/settings/...` renders
 * `DirectorySettings`, a different component entirely.
 *
 * Covers test-plan rows E6, E7.
 * See change: plugin-settings-pages.
 */

import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router, useRoute } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import { baseConfig, mockApi } from "../components/remote-access/__tests__/harness.js";
import { SettingsPanel } from "../components/settings/SettingsPanel.js";

vi.mock("../hooks/usePackageOperations.js", () => ({ usePackageOperations: () => ({ install: vi.fn(), remove: vi.fn(), update: vi.fn(), statusFor: () => "idle", messageFor: () => "" }) }));
vi.mock("../hooks/useAddonIssues.js", () => ({ useAddonIssues: () => ({ count: 0 }) }));
vi.mock("../components/Gateway/GatewayPairQR.js", () => ({ GatewayPairQR: () => <div data-testid="pair-qr-stub" /> }));
vi.mock("../components/connectivity/UsersSection.js", () => ({ UsersSection: () => <div data-testid="users-stub" /> }));

const SETTINGS_PATTERN = "/settings/:page?/:sub?";

function matchAt(
  path: string,
  pattern: string,
): [boolean, Record<string, string | undefined> | null] {
  const { hook } = memoryLocation({ path });
  const { result } = renderHook(() => useRoute(pattern), {
    wrapper: ({ children }) => <Router hook={hook}>{children}</Router>,
  });
  const [match, params] = result.current;
  return [match, (params ?? null) as Record<string, string | undefined> | null];
}

const CLIENT_SRC = path.resolve(
  path.dirname(url.fileURLToPath(import.meta.url)),
  "..",
);

/**
 * @structural-pin route patterns live in App.tsx and settings-controller.ts string literals; both sites must stay widened together
 */
describe("settings route pattern", () => {
  // Both route sites must carry the second segment. `SettingsPanel` owns the
  // interpretation, but `App` owns whether the URL matches AT ALL — widening
  // only the panel leaves a bookmarked plugin page falling through to the
  // dashboard root, with the settings view never mounted. (task 2.4)
  it("is widened at BOTH route sites, not just the panel", () => {
    for (const rel of ["App.tsx", "components/settings/settings-controller.ts"]) {
      const src = fs.readFileSync(path.join(CLIENT_SRC, rel), "utf-8");
      expect(src, rel).toContain('useRoute("/settings/:page?/:sub?")');
      expect(src, rel).not.toContain('useRoute("/settings/:page?")');
    }
  });

  // (test-plan #E6)
  it("splits two consecutive optional segments unambiguously", () => {
    const [bareMatch, bareParams] = matchAt("/settings/plugins", SETTINGS_PATTERN);
    expect(bareMatch).toBe(true);
    expect(bareParams?.page).toBe("plugins");
    expect(bareParams?.sub).toBeUndefined();

    const [deepMatch, deepParams] = matchAt("/settings/plugins/roles", SETTINGS_PATTERN);
    expect(deepMatch).toBe(true);
    expect(deepParams?.page).toBe("plugins");
    expect(deepParams?.sub).toBe("roles");
  });

  it("still matches the bare and single-segment settings routes", () => {
    expect(matchAt("/settings", SETTINGS_PATTERN)[0]).toBe(true);
    expect(matchAt("/settings/general", SETTINGS_PATTERN)[1]?.page).toBe("general");
  });

  it("does not swallow a fourth segment", () => {
    expect(matchAt("/settings/plugins/roles/extra", SETTINGS_PATTERN)[0]).toBe(false);
  });

  // (test-plan #E7, retired by url-routing "Folder settings carries a :sub") — the folder route now
  // carries `:page?/:sub?` (Library tab), still no third segment, and `plugins` is not a folder page.
  it("gives the folder-scoped settings route a page and a sub segment", () => {
    const folderPattern = "/folder/:encodedCwd/settings/:page?/:sub?";
    const [match, subParams] = matchAt("/folder/L3RtcA/settings/library/agents", folderPattern);
    expect(match).toBe(true);
    expect(subParams?.sub).toBe("agents");
    const [tooDeep] = matchAt("/folder/L3RtcA/settings/library/agents/x", folderPattern);
    expect(tooDeep).toBe(false);

    // A bare `plugins` there falls through the existing invalid-page fallback,
    // because `plugins` is not in VALID_FOLDER_SETTINGS_PAGES.
    const [bareMatch, bareParams] = matchAt("/folder/L3RtcA/settings/plugins", folderPattern);
    expect(bareMatch).toBe(true);
    expect(bareParams?.page).toBe("plugins");
    // Read the real list out of App.tsx rather than restating it here: a local
    // copy would keep passing after App.tsx started accepting `plugins`.
    const app = fs.readFileSync(path.join(CLIENT_SRC, "App.tsx"), "utf-8");
    const decl = app.match(/const VALID_FOLDER_SETTINGS_PAGES = \[(.*?)\]/s);
    expect(decl, "VALID_FOLDER_SETTINGS_PAGES not found in App.tsx").toBeTruthy();
    expect(decl![1]).not.toContain('"plugins"');
    expect(app).toContain('"/folder/:encodedCwd/settings/:page?/:sub?"');
  });
});

// (settings-hotfix 9.5, test-plan #N1) the retired Devices page lands on its section of Remote access.
describe("settings URL aliases: Devices → Remote access", () => {
  let scrolled: string[];
  beforeEach(() => {
    scrolled = [];
    window.localStorage.clear();
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.getAttribute("data-testid") ?? "");
    };
    mockApi({ config: baseConfig() });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  const open = async (from: string) => {
    window.history.replaceState({}, "", from);
    const before = window.history.length;
    render(<SettingsPanel />);
    await screen.findByTestId("remote-devices");
    await waitFor(() => expect(window.location.pathname).toBe("/settings/remote-access"));
    return before;
  };
  it.each(["/settings/devices", "/settings?tab=devices", "/settings/pairing"])("%s → replace to /settings/remote-access, no hash, Devices section scrolled into view", async (from) => {
    const before = await open(from);
    expect(window.location.hash).toBe("");
    await waitFor(() => expect(scrolled).toContain("remote-devices"));
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(window.history.length).toBe(before);
  });
  it("a remembered devices last page opens /settings as Remote access at Devices", async () => {
    window.localStorage.setItem("dashboard:settings-last-page", "devices");
    await open("/settings");
    await waitFor(() => expect(scrolled).toContain("remote-devices"));
    expect(window.location.hash).toBe("");
  });
  it("/settings/network lands on Remote access without a Devices scroll", async () => {
    await open("/settings/network");
    expect(scrolled).not.toContain("remote-devices");
  });
});
