/**
 * The consented-update failure dialog (test-plan #X10) and its main.ts wiring
 * pin (test-plan #X11).
 *
 * `showUpdateFailureDialog` takes every Electron dependency as an argument, so
 * the fakes here are plain functions — no electron mock. main.ts runs `main()`
 * on import, so its wiring is pinned structurally (as
 * quit-rejection-owner.test.ts does).
 *
 * See change: add-macos-update-zip (D5).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { RELEASES_URL, showUpdateFailureDialog } from "../lib/update-dialogs.js";

const INFO = {
  version: "0.13.0",
  cause: "macOS rejected the update's signature — install the DMG manually.",
  logPath: "/Users/x/Library/Logs/PI Dashboard/electron-main.log",
};

function deps(response: number) {
  return {
    showMessageBox: vi.fn(async (_opts: { message: string; detail?: string; buttons: string[] }) => ({ response })),
    openExternal: vi.fn(),
    resetQuitState: vi.fn(),
  };
}

describe("X10: failure dialog content and actions", () => {
  it("response 0 (Open Releases Page) opens RELEASES_URL once", async () => {
    const d = deps(0);
    await showUpdateFailureDialog(INFO, d);
    expect(d.openExternal).toHaveBeenCalledOnce();
    expect(d.openExternal).toHaveBeenCalledWith(RELEASES_URL);
    expect(d.resetQuitState).toHaveBeenCalledOnce();
  });

  it("response 1 (Close) opens nothing", async () => {
    const d = deps(1);
    await showUpdateFailureDialog(INFO, d);
    expect(d.openExternal).not.toHaveBeenCalled();
    expect(d.resetQuitState).toHaveBeenCalledOnce();
  });

  it("shows the cause, the log path and both buttons", async () => {
    for (const r of [0, 1]) {
      const d = deps(r);
      await showUpdateFailureDialog(INFO, d);
      expect(d.showMessageBox).toHaveBeenCalledOnce();
      const opts = d.showMessageBox.mock.calls[0][0];
      const text = `${opts.message}\n${opts.detail ?? ""}`;
      expect(text).toContain(INFO.cause);
      expect(text).toContain(INFO.logPath);
      expect(opts.buttons).toEqual(["Open Releases Page", "Close"]);
    }
  });

  it("resets the quit state before the dialog waits for the user", async () => {
    const d = deps(1);
    let resetBeforeShow = false;
    d.showMessageBox.mockImplementation(async () => {
      resetBeforeShow = d.resetQuitState.mock.calls.length === 1;
      return { response: 1 };
    });
    await showUpdateFailureDialog(INFO, d);
    expect(resetBeforeShow).toBe(true);
  });
});

describe("X11: main.ts wires the failure dialog into startUpdaters", () => {
  const mainSrc = readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../main.ts"),
    "utf-8",
  );
  const start = mainSrc.indexOf("function startUpdaters(");
  const body = mainSrc.slice(start, mainSrc.indexOf("\n}\n", start));

  it("passes safeOpenExternal and an isQuitting = false reset closure", () => {
    expect(start).toBeGreaterThan(-1);
    expect(body).toMatch(/showUpdateFailureDialog\(/);
    expect(body).toMatch(/openExternal:\s*safeOpenExternal/);
    expect(body).toMatch(/resetQuitState:\s*\(\)\s*=>\s*\{?\s*isQuitting\s*=\s*false/);
  });

  // CodeRabbit (PR #1257): a ready dialog left open across a failed or replaced
  // attempt must not set the quit flag or install.
  it("Restart Now acts only while the attempt can still install", () => {
    expect(body).toMatch(/response === 0 && canInstallUpdate\(\)/);
  });

  it("passes the consented version to downloadAndInstall", () => {
    expect(body).toMatch(/downloadAndInstall\(version\)/);
    expect(body).not.toMatch(/downloadAndInstall\(\)/);
  });
});
