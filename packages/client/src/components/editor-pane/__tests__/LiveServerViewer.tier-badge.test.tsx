/**
 * LiveServerViewer — preview tier badge + tier-5/legacy own-origin hint (test-plan #RF1).
 * See change: enable-remote-preview-origins-by-default (D4 / tasks 3.1-3.3).
 *
 * Matrix: tier {1-4, 5, legacy} × target {port, static} × dashboard host {IP, host name, https name}.
 * The hu rendering lives in `LiveServerViewer.tier-badge.hu.test.tsx` (the i18n language is a module singleton).
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../lib/api/api-context.js", () => ({ getApiBase: () => "" }));

import LiveServerViewer from "../LiveServerViewer.js";
import { installTierFake, legacyReply, ORIGIN_A, originReply, type Reply, TIER5_PATH, type TierFake, TWELVE_HOURS } from "./live-tier-fake.js";

let fake: TierFake;
const flush = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  fake = installTierFake();
});
afterEach(() => {
  cleanup();
  fake.restore();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Tier = 1 | 2 | 3 | 4 | 5 | "legacy";
type Target = "port" | "static";
type HostKind = "ip" | "hostname" | "https";

const HOSTS: Record<HostKind, { hostname: string; protocol: string }> = {
  ip: { hostname: "192.168.1.5", protocol: "http:" },
  hostname: { hostname: "dash.example.com", protocol: "http:" },
  https: { hostname: "dash.example.com", protocol: "https:" },
};
const stubHost = (kind: HostKind) => {
  const { hostname, protocol } = HOSTS[kind];
  vi.stubGlobal("location", { ...window.location, hostname, protocol, origin: `${protocol}//${hostname}:8000`, host: `${hostname}:8000` });
};

const replyFor = (tier: Tier, id: string): Reply => {
  const exp = Date.now() + TWELVE_HOURS;
  if (tier === "legacy") return legacyReply(id, 1, exp);
  if (tier === 5) return { body: { success: true, tier: 5, path: TIER5_PATH, expiresAt: exp, tokenId: "tid5" } };
  if (tier === 3) return originReply(ORIGIN_A, exp, { tier: 3, path: `/?k=${"K".repeat(22)}` });
  return originReply(ORIGIN_A, exp, { tier });
};
const viewerFor = (target: Target) =>
  target === "static" ? <LiveServerViewer path="static:/p/m/a/index.html" cwd="/p" /> : <LiveServerViewer path="live:http://localhost:5173/" />;
const open = async (tier: Tier, target: Target, host: HostKind, rootAbsolute = false) => {
  stubHost(host);
  fake.onMint = () => replyFor(tier, target === "static" ? "stat1234" : "abc12345");
  fake.egress.rootAbsolute = rootAbsolute;
  render(viewerFor(target));
  await flush(1_000);
  expect(screen.getByTestId("live-iframe")).toBeTruthy();
};

const BADGE: Record<string, string> = {
  1: "Own origin (tier 1)",
  2: "Own origin (tier 2)",
  3: "Own origin (tier 3)",
  4: "Own origin (tier 4)",
  5: "Path preview",
  legacy: "Legacy path",
};

describe("#RF1 — tier badge (every tier, both targets)", () => {
  const cases: Array<{ tier: Tier; target: Target }> = [];
  for (const tier of [1, 2, 3, 4] as const) for (const target of ["port", "static"] as const) cases.push({ tier, target });
  cases.push({ tier: "legacy", target: "port" }, { tier: "legacy", target: "static" }, { tier: 5, target: "port" });

  it.each(cases)("tier $tier · $target: text badge, role=status, not interactive", async ({ tier, target }) => {
    await open(tier, target, "ip");
    const badge = screen.getByTestId("live-tier-badge");
    expect(badge.textContent).toBe(BADGE[String(tier)]); // meaning carried by text alone
    expect(badge.getAttribute("role")).toBe("status");
    expect(badge.tagName).toBe("SPAN");
    expect(badge.closest("button, a, [role=button]")).toBeNull();
    expect(badge.hasAttribute("tabindex")).toBe(false);
    expect(screen.getAllByTestId("live-tier-badge")).toHaveLength(1);
  });

  it("no badge before a capability is minted", async () => {
    stubHost("ip");
    fake.onMint = () => ({ never: true });
    render(viewerFor("port"));
    await flush(1_000);
    expect(screen.queryByTestId("live-tier-badge")).toBeNull();
  });
});

describe("#RF1 — remedy hint (tier 5 / legacy only; port AND static)", () => {
  it.each([1, 2, 3, 4] as const)("tier %i: no hint of any kind", async (tier) => {
    for (const target of ["port", "static"] as const) {
      await open(tier, target, "ip", true);
      expect(screen.queryByTestId("live-tier-hint")).toBeNull();
      expect(screen.queryByTestId("live-tier-remedy")).toBeNull();
      expect(screen.queryByTestId("live-hint-root-absolute")).toBeNull();
      expect(screen.queryByTestId("live-hint-base-path")).toBeNull();
      cleanup();
    }
  });

  const pathCases: Array<{ tier: "legacy" | 5; target: Target; host: HostKind }> = [];
  for (const host of ["ip", "hostname", "https"] as const) {
    pathCases.push({ tier: "legacy", target: "port", host }, { tier: "legacy", target: "static", host }, { tier: 5, target: "port", host });
  }
  it.each(pathCases)("tier $tier · $target · host $host: one remedy line", async ({ tier, target, host }) => {
    await open(tier, target, host);
    const remedy = screen.getByTestId("live-tier-remedy");
    expect(screen.getAllByTestId("live-tier-remedy")).toHaveLength(1);
    const text = remedy.textContent ?? "";
    if (host === "ip") {
      // Opening by IP is what unlocks tier 3; the config routes are named too.
      expect(text).toContain("IP address");
      expect(text).toContain("tier 3");
      expect(text).toContain("portPool");
      expect(text).toContain("wildcard");
      expect(text).toContain("ipDnsSuffix");
    } else {
      // A host name / https page cannot use the pool: plain-http IP only, wildcard recommended.
      expect(text).toContain("plain-http IP");
      expect(text).toContain("portPool");
      expect(text).toContain("wildcard");
      expect(text).toContain("ipDnsSuffix");
      expect(text).toMatch(/recommend/i);
    }
    if (tier === 5) {
      // Tier 5 keeps the base path + copy button; the remedy sits inside that hint (no duplicate strip).
      expect(screen.getByTestId("live-base-path").textContent).toBe(TIER5_PATH);
      expect(screen.getByRole("button", { name: /copy/i })).toBeTruthy();
      expect(screen.getByTestId("live-hint-base-path").contains(remedy)).toBe(true);
      expect(screen.queryByTestId("live-tier-hint")).toBeNull();
    } else {
      expect(screen.getByTestId("live-tier-hint").contains(remedy)).toBe(true);
      expect(screen.getByTestId("live-tier-hint").textContent).toContain("Root-absolute assets and Vite dev servers can break");
      expect(screen.queryByTestId("live-hint-base-path")).toBeNull();
    }
  });

  it("root-absolute hint on a static legacy page also carries the remedy (and replaces the generic hint)", async () => {
    await open("legacy", "static", "hostname", true);
    const hint = screen.getByTestId("live-hint-root-absolute");
    expect(hint.textContent).toContain("This page uses root-absolute paths (/app.js) that cannot resolve here.");
    expect(hint.contains(screen.getByTestId("live-tier-remedy"))).toBe(true);
    expect(screen.queryByTestId("live-tier-hint")).toBeNull();
    expect(screen.getByTestId("live-tier-badge").textContent).toBe("Legacy path");
  });
});
