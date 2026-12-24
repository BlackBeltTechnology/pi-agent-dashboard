/**
 * Startup writers of pi's settings.json keep the user's file: never replaced when unreadable, symlink and
 * permissions kept, pi's own lock respected. See change: preserve-settings-file-identity.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerBridgeExtension } from "../bridge-register.js";
import { updatePiSettingsSync } from "../pi-settings-sync-write.js";
import { deregisterPluginBridge, reconcilePluginBridgePackages, registerPluginBridge } from "../plugin-bridge-register.js";

const lockfile = createRequire(import.meta.url)("proper-lockfile") as typeof import("proper-lockfile");

let home: string;
let file: string;
let ext: string;
let bridge: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "settings-sync-"));
  file = path.join(home, ".pi", "agent", "settings.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  ext = path.join(home, "ext");
  fs.mkdirSync(ext);
  fs.writeFileSync(path.join(ext, "package.json"), '{"name":"ext"}');
  bridge = path.join(home, "bridge.ts");
  fs.writeFileSync(bridge, "");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());
const json = () => JSON.parse(fs.readFileSync(file, "utf-8"));
const leftovers = () => fs.readdirSync(path.dirname(file)).filter((f) => f !== "settings.json");

const writers: Array<[string, () => unknown]> = [
  ["registerBridgeExtension", () => registerBridgeExtension(ext, { homedir: home })],
  ["registerPluginBridge", () => registerPluginBridge("demo", bridge, { homedir: home })],
  ["deregisterPluginBridge", () => deregisterPluginBridge("demo", { homedir: home })],
  ["reconcilePluginBridgePackages", () => reconcilePluginBridgePackages({ homedir: home })],
];

describe.each(writers)("%s", (name, write) => {
  it.each(['{"packages":[],"theme":"dark",}', '{"packages":["npm:a"', "[1]", "null"])("leaves unreadable settings %s untouched", (text) => {
    fs.writeFileSync(file, text);
    write();
    expect(fs.readFileSync(file, "utf-8")).toBe(text);
    expect(leftovers()).toEqual([]);
  });

  // A directory in its place fails to read on every OS, also as root.
  it("logs and goes on when the settings cannot be read", () => {
    fs.mkdirSync(file);
    expect(write).not.toThrow();
    expect(console.error).toHaveBeenCalled();
    expect(fs.statSync(file).isDirectory()).toBe(true);
  });

  it.skipIf(process.platform === "win32")("keeps a symlink and the file's permissions", () => {
    const target = path.join(home, "dotfiles.json");
    const seed: Record<string, unknown> = { theme: "dark" };
    if (name === "deregisterPluginBridge") seed.dashboardPluginBridges = { "dashboard-demo": bridge };
    if (name === "reconcilePluginBridgePackages") seed.dashboardPluginBridges = { "dashboard-demo": bridge };
    fs.writeFileSync(target, JSON.stringify(seed));
    fs.chmodSync(target, 0o600);
    fs.symlinkSync(target, file);
    write();
    expect(json()).not.toEqual(seed);
    expect(json().theme).toBe("dark");
    expect(fs.lstatSync(file).isSymbolicLink()).toBe(true);
    expect(fs.statSync(target).mode & 0o777).toBe(0o600);
    expect(leftovers()).toEqual([]);
  });
});

it("registerBridgeExtension strict throws on unreadable settings", () => {
  fs.writeFileSync(file, "{");
  expect(() => registerBridgeExtension(ext, { homedir: home, strict: true })).toThrow(/cannot be read as a JSON object/);
});

describe("updatePiSettingsSync", () => {
  const add = (s: Record<string, unknown>) => {
    s.added = true;
    return true;
  };

  it("creates the file when absent and treats a blank file as empty", () => {
    expect(updatePiSettingsSync(file, add)).toBe("written");
    fs.writeFileSync(file, " \n");
    expect(updatePiSettingsSync(file, add)).toBe("written");
    expect(json()).toEqual({ added: true });
  });

  it("writes nothing when the callback reports no change", () => {
    expect(updatePiSettingsSync(file, () => false)).toBe("unchanged");
    expect(fs.existsSync(file)).toBe(false);
  });

  it("holds the lock pi takes while it reads and writes, then releases it", () => {
    fs.writeFileSync(file, "{}");
    updatePiSettingsSync(file, (s) => {
      expect(() => lockfile.lockSync(file, { realpath: false })).toThrow(expect.objectContaining({ code: "ELOCKED" }));
      return add(s);
    });
    lockfile.lockSync(file, { realpath: false })();
  });

  it("releases the lock when the callback throws", () => {
    expect(() => updatePiSettingsSync(file, () => { throw new Error("boom"); })).toThrow("boom");
    expect(leftovers()).toEqual([]);
  });

  it("waits for a held lock, then goes on with a warning and leaves that lock alone", () => {
    fs.writeFileSync(file, "{}");
    const release = lockfile.lockSync(file, { realpath: false });
    expect(updatePiSettingsSync(file, add, { waitMs: 60 })).toBe("written");
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("still locked"));
    expect(fs.existsSync(`${file}.lock`)).toBe(true);
    release();
  });

  it("without the lock, a blank file may be pi mid-write and is left alone", () => {
    fs.writeFileSync(file, "");
    const release = lockfile.lockSync(file, { realpath: false });
    expect(updatePiSettingsSync(file, add, { waitMs: 0 })).toBe("unreadable");
    expect(fs.readFileSync(file, "utf-8")).toBe("");
    release();
  });

  it("waits only once for a lock that stays held", () => {
    fs.writeFileSync(file, "{}");
    const release = lockfile.lockSync(file, { realpath: false });
    updatePiSettingsSync(file, add, { waitMs: 0 });
    // Would exceed the test timeout if it waited again.
    updatePiSettingsSync(file, add, { waitMs: 3_600_000 });
    release();
  });

  it("neither writes nor releases once another process took the lock over", () => {
    fs.writeFileSync(file, "{}");
    const lock = `${file}.lock`;
    expect(() =>
      updatePiSettingsSync(file, (s) => {
        // Suspended past the stale limit: the next holder replaced the lock.
        fs.rmdirSync(lock);
        fs.mkdirSync(lock);
        const later = new Date(Date.now() + 5_000);
        fs.utimesSync(lock, later, later);
        return add(s);
      }),
    ).toThrow(/lock was taken over/);
    expect(json()).toEqual({});
    expect(leftovers()).toEqual(["settings.json.lock"]);
  });

  it.skipIf(process.platform === "win32")("follows a chain of links to a file that does not exist yet", () => {
    const middle = path.join(home, "middle.json");
    const target = path.join(home, "missing.json");
    fs.symlinkSync("missing.json", middle);
    fs.symlinkSync(middle, file);
    expect(updatePiSettingsSync(file, add)).toBe("written");
    expect(fs.lstatSync(file).isSymbolicLink() && fs.lstatSync(middle).isSymbolicLink()).toBe(true);
    expect(JSON.parse(fs.readFileSync(target, "utf-8"))).toEqual({ added: true });
  });

  it.skipIf(process.platform === "win32")("a dangling link in place of the lock does not loop forever", () => {
    fs.writeFileSync(file, "{}");
    fs.symlinkSync(path.join(home, "nowhere"), `${file}.lock`);
    expect(updatePiSettingsSync(file, add, { waitMs: 60 })).toBe("written");
  });

  it("takes over a lock left by a crashed process", () => {
    fs.writeFileSync(file, "{}");
    fs.mkdirSync(`${file}.lock`);
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(`${file}.lock`, old, old);
    expect(updatePiSettingsSync(file, add, { waitMs: 0 })).toBe("written");
    expect(console.warn).not.toHaveBeenCalled();
    expect(leftovers()).toEqual([]);
  });
});
