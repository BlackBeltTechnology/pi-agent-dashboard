/**
 * Welcome tutorial boot copy + first-party trust tier.
 * Explicit temp dirs only — never the real HOME. See change: add-welcome-tutorial (tasks 4.1, 2.5 server half).
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isFirstPartyWelcome,
  isWelcomeDir,
  readWelcomeVersion,
  resetWelcomeTrustCache,
  syncWelcome,
} from "../welcome-seed.js";

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});
beforeEach(() => resetWelcomeTrustCache());

function tmp(): string {
  const r = realpathSync(mkdtempSync(join(tmpdir(), "welcome-seed-")));
  roots.push(r);
  return r;
}

function put(root: string, rel: string, content: string): void {
  const file = join(root, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/** A shipped tutorial: version, marker, a page, a shot. */
function shipped(version = "1.0.0", shotManifestVersion: string | number = 1, page = "PAGE v1"): string {
  const root = join(tmp(), "shipped");
  put(root, "version.json", JSON.stringify({ version, shotManifestVersion }));
  put(root, ".pi/home.json", JSON.stringify({ v: 1, entry: "{lang}/index.html", fallback: "en" }));
  put(root, "en/index.html", page);
  put(root, "shots/en/light/a.webp", "shipped-shot");
  return root;
}

const silent = (): ((m: string) => void) => vi.fn();

describe("readWelcomeVersion", () => {
  it("reads a valid version.json and rejects junk", () => {
    const root = tmp();
    expect(readWelcomeVersion(root)).toBeNull();
    put(root, "version.json", "{nope");
    expect(readWelcomeVersion(root)).toBeNull();
    put(root, "version.json", JSON.stringify({ version: "" }));
    expect(readWelcomeVersion(root)).toBeNull();
    put(root, "version.json", JSON.stringify({ version: "2", shotManifestVersion: [1] }));
    expect(readWelcomeVersion(root)).toBeNull();
    put(root, "version.json", JSON.stringify({ version: "2" }));
    expect(readWelcomeVersion(root)).toEqual({ version: "2" });
    put(root, "version.json", JSON.stringify({ version: "2", shotManifestVersion: 3 }));
    expect(readWelcomeVersion(root)).toEqual({ version: "2", shotManifestVersion: 3 });
  });
});

describe("syncWelcome", () => {
  it("first boot creates the directory from the shipped copy, marker included", () => {
    const src = shipped();
    const target = join(tmp(), "dashboard", "welcome");
    const res = syncWelcome({ shippedDir: src, targetDir: target, log: silent() });
    expect(res).toMatchObject({ action: "created", version: "1.0.0" });
    expect(readFileSync(join(target, "en/index.html"), "utf8")).toBe("PAGE v1");
    expect(existsSync(join(target, ".pi/home.json"))).toBe(true);
    expect(readWelcomeVersion(target)?.version).toBe("1.0.0");
  });

  it("upgrade overwrites pages when the version differs", () => {
    const target = join(tmp(), "welcome");
    syncWelcome({ shippedDir: shipped("1.0.0", 1, "OLD"), targetDir: target, log: silent() });
    put(target, "en/stale.html", "removed in v2");
    const res = syncWelcome({ shippedDir: shipped("1.1.0", 1, "NEW"), targetDir: target, log: silent() });
    expect(res).toMatchObject({ action: "upgraded", version: "1.1.0" });
    expect(readFileSync(join(target, "en/index.html"), "utf8")).toBe("NEW");
    expect(existsSync(join(target, "en/stale.html"))).toBe(false);
  });

  it("same version is a no-op and does not rewrite the directory", () => {
    const src = shipped();
    const target = join(tmp(), "welcome");
    syncWelcome({ shippedDir: src, targetDir: target, log: silent() });
    put(target, "en/index.html", "LOCALLY EDITED");
    const res = syncWelcome({ shippedDir: src, targetDir: target, log: silent() });
    expect(res).toEqual({ action: "noop", version: "1.0.0" });
    expect(readFileSync(join(target, "en/index.html"), "utf8")).toBe("LOCALLY EDITED");
  });

  it("preserves user-refreshed shots while the shot manifest version is unchanged", () => {
    const target = join(tmp(), "welcome");
    syncWelcome({ shippedDir: shipped("1.0.0", 1), targetDir: target, log: silent() });
    put(target, "shots/en/light/a.webp", "USER-REFRESHED");
    put(target, "shots/en/light/extra.webp", "USER-EXTRA");
    const res = syncWelcome({ shippedDir: shipped("1.1.0", 1, "NEW"), targetDir: target, log: silent() });
    expect(res).toMatchObject({ action: "upgraded", shotsPreserved: true });
    expect(readFileSync(join(target, "shots/en/light/a.webp"), "utf8")).toBe("USER-REFRESHED");
    expect(readFileSync(join(target, "shots/en/light/extra.webp"), "utf8")).toBe("USER-EXTRA");
    expect(readFileSync(join(target, "en/index.html"), "utf8")).toBe("NEW");
  });

  it("replaces user shots when the shot manifest version changed", () => {
    const target = join(tmp(), "welcome");
    syncWelcome({ shippedDir: shipped("1.0.0", 1), targetDir: target, log: silent() });
    put(target, "shots/en/light/a.webp", "USER-REFRESHED");
    put(target, "shots/en/light/extra.webp", "USER-EXTRA");
    const res = syncWelcome({ shippedDir: shipped("1.1.0", 2), targetDir: target, log: silent() });
    expect(res).toMatchObject({ action: "upgraded", shotsPreserved: false });
    expect(readFileSync(join(target, "shots/en/light/a.webp"), "utf8")).toBe("shipped-shot");
    expect(existsSync(join(target, "shots/en/light/extra.webp"))).toBe(false);
  });

  it("leaves no tmp/old sibling behind and cleans a crashed earlier attempt", () => {
    const parent = tmp();
    const target = join(parent, "welcome");
    mkdirSync(join(parent, "welcome.tmp-99999"));
    mkdirSync(join(parent, "welcome.old-99999"));
    syncWelcome({ shippedDir: shipped("1.0.0"), targetDir: target, log: silent() });
    syncWelcome({ shippedDir: shipped("1.1.0"), targetDir: target, log: silent() });
    expect(readdirSync(parent)).toEqual(["welcome"]);
  });

  it.skipIf(process.getuid?.() === 0)("a failed copy keeps the previous installed copy intact (atomic replace)", () => {
    const target = join(tmp(), "welcome");
    syncWelcome({ shippedDir: shipped("1.0.0", 1, "OLD"), targetDir: target, log: silent() });
    const broken = shipped("2.0.0", 1, "NEW");
    // Unreadable file → cpSync throws mid-copy.
    writeFileSync(join(broken, "en/unreadable.html"), "x", { mode: 0o000 });
    const log = silent();
    const res = syncWelcome({ shippedDir: broken, targetDir: target, log });
    expect(res).toEqual({ action: "skipped", reason: "copy-failed" });
    expect(readFileSync(join(target, "en/index.html"), "utf8")).toBe("OLD");
    expect(readWelcomeVersion(target)?.version).toBe("1.0.0");
    expect(readdirSync(dirname(target))).toEqual(["welcome"]);
  });

  it("is a silent no-op when the shipped dir is missing or has no valid version.json", () => {
    const target = join(tmp(), "welcome");
    const log = silent();
    expect(syncWelcome({ shippedDir: join(tmp(), "nope"), targetDir: target, log })).toEqual({
      action: "skipped",
      reason: "shipped-missing",
    });
    const bad = tmp();
    put(bad, "version.json", "{x");
    expect(syncWelcome({ shippedDir: bad, targetDir: target, log })).toMatchObject({ action: "skipped" });
    expect(existsSync(target)).toBe(false);
    expect(log).not.toHaveBeenCalled();
  });
});

describe("trust tier", () => {
  function installed() {
    const src = shipped();
    const welcomeDir = join(tmp(), "dashboard", "welcome");
    syncWelcome({ shippedDir: src, targetDir: welcomeDir, log: silent() });
    return { src, welcomeDir };
  }

  it("is first-party for the welcome dir whose manifest files match the shipped copy", () => {
    const { src, welcomeDir } = installed();
    expect(isFirstPartyWelcome(welcomeDir, { shippedDir: src, welcomeDir })).toBe(true);
  });

  it("is other for any directory that is not the welcome dir", () => {
    const { src, welcomeDir } = installed();
    const other = tmp();
    put(other, ".pi/home.json", "{}");
    expect(isFirstPartyWelcome(other, { shippedDir: src, welcomeDir })).toBe(false);
  });

  it("is other when a manifest file was tampered with", () => {
    const { src, welcomeDir } = installed();
    put(welcomeDir, "en/index.html", "<script>evil()</script>");
    expect(isFirstPartyWelcome(welcomeDir, { shippedDir: src, welcomeDir })).toBe(false);
  });

  it("is other when a manifest file is missing or the marker changed", () => {
    const { src, welcomeDir } = installed();
    rmSync(join(welcomeDir, "en/index.html"));
    expect(isFirstPartyWelcome(welcomeDir, { shippedDir: src, welcomeDir })).toBe(false);
    syncWelcome({ shippedDir: src, targetDir: welcomeDir, log: silent() }); // same version: noop, still broken
    put(welcomeDir, "en/index.html", "PAGE v1");
    expect(isFirstPartyWelcome(welcomeDir, { shippedDir: src, welcomeDir })).toBe(true);
    put(welcomeDir, ".pi/home.json", JSON.stringify({ v: 1, entry: "evil.html" }));
    expect(isFirstPartyWelcome(welcomeDir, { shippedDir: src, welcomeDir })).toBe(false);
  });

  it("ignores shots/ and extra files (user-refreshed shots, auto-seeded defaults)", () => {
    const { src, welcomeDir } = installed();
    put(welcomeDir, "shots/en/light/a.webp", "USER-REFRESHED");
    put(welcomeDir, "AGENTS.md", "seeded");
    expect(isFirstPartyWelcome(welcomeDir, { shippedDir: src, welcomeDir })).toBe(true);
  });

  it("is other when the shipped dir is missing (dev checkout)", () => {
    const welcomeDir = tmp();
    put(welcomeDir, "version.json", JSON.stringify({ version: "1" }));
    expect(isFirstPartyWelcome(welcomeDir, { shippedDir: join(tmp(), "nope"), welcomeDir })).toBe(false);
  });

  it("follows a symlinked spelling of the welcome dir", () => {
    const { src, welcomeDir } = installed();
    const link = join(tmp(), "link");
    symlinkSync(welcomeDir, link);
    expect(isWelcomeDir(link, welcomeDir)).toBe(true);
    expect(isFirstPartyWelcome(link, { shippedDir: src, welcomeDir })).toBe(true);
    expect(isWelcomeDir(tmp(), welcomeDir)).toBe(false);
    expect(isWelcomeDir("", welcomeDir)).toBe(false);
  });
});
