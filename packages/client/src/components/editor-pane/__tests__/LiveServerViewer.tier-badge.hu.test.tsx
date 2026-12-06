/**
 * LiveServerViewer — tier badge + remedy hint in Hungarian (test-plan #RF1, locale hu).
 * Separate file: the i18n language is a module singleton, so the `hu` switch must not leak into the English tests.
 * See change: enable-remote-preview-origins-by-default (D4 / task 3.1).
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../lib/api/api-context.js", () => ({ getApiBase: () => "" }));

import { I18nProvider, loadCatalog } from "../../../lib/i18n/i18n.js";
import { huCatalog } from "../../../lib/i18n/i18n-hu.js";
import LiveServerViewer from "../LiveServerViewer.js";
import { installTierFake, legacyReply, ORIGIN_A, originReply, type Reply, TIER5_PATH, type TierFake, TWELVE_HOURS } from "./live-tier-fake.js";

let fake: TierFake;
const flush = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  localStorage.setItem("pi-dashboard-language", "hu");
  await loadCatalog("hu");
  fake = installTierFake();
});
afterEach(() => {
  cleanup();
  fake.restore();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.removeItem("pi-dashboard-language");
});

type Tier = 3 | 5 | "legacy";
const replyFor = (tier: Tier): Reply => {
  const exp = Date.now() + TWELVE_HOURS;
  if (tier === "legacy") return legacyReply("abc12345", 1, exp);
  if (tier === 5) return { body: { success: true, tier: 5, path: TIER5_PATH, expiresAt: exp, tokenId: "tid5" } };
  return originReply(ORIGIN_A, exp, { tier: 3, path: `/?k=${"K".repeat(22)}` });
};
const open = async (tier: Tier, hostname: string, protocol: string) => {
  vi.stubGlobal("location", { ...window.location, hostname, protocol, origin: `${protocol}//${hostname}:8000` });
  fake.onMint = () => replyFor(tier);
  render(
    <I18nProvider>
      <LiveServerViewer path="live:http://localhost:5173/" />
    </I18nProvider>,
  );
  await flush(1_000);
};

describe("#RF1 (hu) — tier badge and remedy", () => {
  it("catalog carries every live.tier.* key", () => {
    for (const k of ["own", "path", "legacy", "hint", "remedy.ip", "remedy.host"]) expect(huCatalog[`live.tier.${k}`]).toBeTruthy();
  });

  it("tier 3: badge in hu, no hint", async () => {
    await open(3, "192.168.1.5", "http:");
    expect(screen.getByTestId("live-tier-badge").textContent).toBe("Saját origin (3. szint)");
    expect(screen.getByTestId("live-tier-badge").getAttribute("role")).toBe("status");
    expect(screen.queryByTestId("live-tier-remedy")).toBeNull();
  });

  it("legacy · IP host: hu badge + hu hint + IP remedy, no English fallback", async () => {
    await open("legacy", "192.168.1.5", "http:");
    expect(screen.getByTestId("live-tier-badge").textContent).toBe("Régi útvonal");
    expect(screen.getByTestId("live-tier-hint").textContent).toContain(huCatalog["live.tier.hint"]);
    expect(screen.getByTestId("live-tier-remedy").textContent).toBe(huCatalog["live.tier.remedy.ip"]);
    expect(screen.getByTestId("live-tier-hint").textContent).not.toContain("Root-absolute");
  });

  it.each([
    ["host name", "dash.example.com", "http:"],
    ["https name", "dash.example.com", "https:"],
  ])("tier 5 · %s: path badge + base path + host remedy in hu", async (_n, hostname, protocol) => {
    await open(5, hostname, protocol);
    expect(screen.getByTestId("live-tier-badge").textContent).toBe("Útvonalas előnézet");
    expect(screen.getByTestId("live-tier-remedy").textContent).toBe(huCatalog["live.tier.remedy.host"]);
    expect(screen.getByTestId("live-base-path").textContent).toBe(TIER5_PATH);
  });
});
