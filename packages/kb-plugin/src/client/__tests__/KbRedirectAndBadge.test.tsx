/**
 * The retired overlay route is a replace-redirect to the Folder settings page (test-plan #F10), and the
 * rail badge shows the warning pill with the stale count.
 * See change: redesign-kb-folder-page-and-stale-resolver (design D1).
 */
import { decodeFolderPath, encodeFolderPath } from "@blackbelt-technology/dashboard-plugin-runtime/sdk";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { KbPageBadge } from "../KbPageBadge.js";
import { KbSettingsClaim } from "../KbSettingsClaim.js";
import { kbSettingsUrl } from "../kb-api.js";
import { resetKbStatsStores } from "../useKbStats.js";
import { createHarness } from "./page-harness.js";

beforeEach(() => resetKbStatsStores());
afterEach(() => {
  cleanup();
  resetKbStatsStores();
  vi.restoreAllMocks();
});

describe("KbSettingsClaim (replace-redirect)", () => {
  it("F10: a valid folder replaces the URL with /settings/addon/kb; Back does not return to the old route", async () => {
    const cwd = "/Users/x/proj";
    const old = `/folder/${encodeFolderPath(cwd)}/kb`;
    const loc = memoryLocation({ path: old, record: true });
    render(
      <Router hook={loc.hook}>
        <KbSettingsClaim params={{}} cwd={decodeFolderPath(encodeFolderPath(cwd)) ?? undefined} onBack={() => {}} />
      </Router>,
    );
    await waitFor(() => expect(loc.history?.[loc.history.length - 1]).toBe(kbSettingsUrl(cwd)));
    expect(loc.history?.[loc.history.length - 1]).toBe(`/folder/${encodeFolderPath(cwd)}/settings/addon/kb`);
    // replace, not push: the old route is no longer in the history
    expect(loc.history).not.toContain(old);
  });

  it("F10: a malformed token (no decoded cwd) shows 'Invalid folder path.' and does not redirect", () => {
    const loc = memoryLocation({ path: "/folder/%%%/kb", record: true });
    const { getByTestId } = render(
      <Router hook={loc.hook}>
        <KbSettingsClaim params={{}} cwd={undefined} onBack={() => {}} />
      </Router>,
    );
    expect(getByTestId("kb-settings-bad-cwd").textContent).toContain("Invalid folder path");
    expect(loc.history).toEqual(["/folder/%%%/kb"]);
  });
});

describe("KbPageBadge", () => {
  const stats = (staleCount: number) => ({ files: 1, chunks: 1, indexed: true, staleCount, indexing: false, jobStatus: "idle" });
  const json = (body: unknown): Response => ({ ok: true, headers: new Headers({ "content-type": "application/json" }), json: async () => body }) as unknown as Response;

  it("shows a warning pill with the count and the accessible 'N stale'", async () => {
    (globalThis as { fetch?: unknown }).fetch = vi.fn(async () => json(stats(37)));
    const r = createHarness().render(<KbPageBadge cwd="/repo" />);
    const pill = await waitFor(() => r.getByTestId("kb-page-badge"));
    expect(pill.getAttribute("data-tone")).toBe("warning");
    expect(pill.querySelector('span[aria-hidden="true"]')?.textContent).toBe("37");
    expect(pill.querySelector(".sr-only")?.textContent).toBe("37 stale");
  });

  it("renders nothing at 0 stale rows", async () => {
    const f = vi.fn(async () => json(stats(0)));
    (globalThis as { fetch?: unknown }).fetch = f;
    const r = createHarness().render(<KbPageBadge cwd="/repo" />);
    await waitFor(() => expect(f).toHaveBeenCalled());
    expect(r.queryByTestId("kb-page-badge")).toBeNull();
  });
});
