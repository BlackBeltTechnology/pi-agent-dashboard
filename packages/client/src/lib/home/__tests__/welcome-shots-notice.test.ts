/**
 * Notices for the tutorial's screenshot refresh / reset: every outcome of the server maps to one clear sentence
 * (what happened, and what stays), in English by default.
 * See change: add-welcome-tutorial (task 5.8).
 */
import { describe, expect, it } from "vitest";
import { describeRefreshResult, describeResetResult } from "../welcome-shots-notice.js";

// The default text of `t(key, vars, fallback)` when no catalog entry exists.
const t = (_key: string, _vars?: Record<string, string | number>, fallback?: string) => fallback ?? "";

describe("describeRefreshResult", () => {
  it("counts updated / skipped / failed", () => {
    expect(describeRefreshResult(t, { ok: true, lang: "en", produced: 12, skipped: 2, failed: 1, failures: [] })).toBe(
      "Screenshots refreshed: 12 updated, 2 skipped, 1 failed.",
    );
  });

  it("says the shipped shots stay when nothing was produced", () => {
    expect(describeRefreshResult(t, { ok: true, lang: "en", produced: 0, skipped: 1, failed: 4, failures: [] })).toMatch(/shipped screenshots stay/);
  });

  it("no driver: names Playwright + the install command; agent-browser variant says it is not enough", () => {
    const base = { ok: false, code: "no-driver", message: "m" } as const;
    expect(describeRefreshResult(t, { ...base, agentBrowser: false })).toMatch(/no browser driver.*npx playwright install chromium.*shipped screenshots stay/);
    expect(describeRefreshResult(t, { ...base, agentBrowser: true })).toMatch(/agent-browser is installed.*needs Playwright/);
  });

  it("busy / runner-missing / timeout / failed", () => {
    expect(describeRefreshResult(t, { ok: false, code: "busy", message: "m" })).toMatch(/already running/);
    expect(describeRefreshResult(t, { ok: false, code: "runner-missing", message: "m" })).toMatch(/cannot capture/);
    expect(describeRefreshResult(t, { ok: false, code: "timeout", message: "m" })).toMatch(/too long/);
    expect(describeRefreshResult(t, { ok: false, code: "auth-refused", message: "m" })).toMatch(/did not admit the capture browser.*shipped screenshots stay/);
    expect(describeRefreshResult(t, { ok: false, code: "failed", message: "boom" })).toBe("Screenshots could not be refreshed: boom");
    expect(describeRefreshResult(t, { ok: false, code: "not-installed", message: "no tutorial" })).toMatch(/no tutorial/);
  });
});

describe("describeResetResult", () => {
  it("restored / nothing shipped / failure", () => {
    expect(describeResetResult(t, { ok: true, restored: true, files: 24 })).toBe("Shipped screenshots restored (24 files).");
    expect(describeResetResult(t, { ok: true, restored: false, files: 0 })).toMatch(/this build ships none/);
    expect(describeResetResult(t, { ok: false, code: "failed", message: "disk full" })).toBe("Could not restore the shipped screenshots: disk full");
    expect(describeResetResult(t, { ok: false, code: "busy", message: "m" })).toMatch(/already running/);
  });
});
