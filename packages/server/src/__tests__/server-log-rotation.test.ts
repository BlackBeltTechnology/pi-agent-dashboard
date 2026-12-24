/**
 * `server.log` rotation: copy to `.1`, truncate in place, never rename.
 * See change: harden-log-retention-and-meta-writes (D4).
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rotateServerLog, type ServerLogRotationOptions, startServerLogRotation } from "../persistence/server-log-rotation.js";

let dir: string;
let logPath: string;
let warn: ReturnType<typeof vi.fn<Console["warn"]>>;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "slog-"));
  logPath = path.join(dir, "server.log");
  warn = vi.fn<Console["warn"]>();
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const options = (extra: Partial<ServerLogRotationOptions> = {}): ServerLogRotationOptions => ({
  logPath,
  maxBytes: 10,
  isUnsafeTestHomeScan: () => false,
  log: { warn, info: () => {} },
  ...extra,
});
const read = (p: string) => fs.readFileSync(p, "utf-8");
const enospc = async () => {
  throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
};

describe("rotateServerLog", () => {
  it("at the cap: moves the content to server.log.1 (replacing it) and truncates in place", async () => {
    fs.writeFileSync(logPath, "0123456789");
    fs.writeFileSync(`${logPath}.1`, "older generation");
    const { ino } = fs.statSync(logPath);
    expect(await rotateServerLog(options())).toBe(true);
    expect(read(`${logPath}.1`)).toBe("0123456789");
    expect(read(logPath)).toBe("");
    expect(fs.statSync(logPath).ino).toBe(ino);
  });

  it("below the cap: changes nothing", async () => {
    fs.writeFileSync(logPath, "012345678");
    expect(await rotateServerLog(options())).toBe(false);
    expect(read(logPath)).toBe("012345678");
    expect(fs.existsSync(`${logPath}.1`)).toBe(false);
  });

  it("maxBytes 0 disables, and an unsafe test home blocks", async () => {
    fs.writeFileSync(logPath, "0123456789");
    await rotateServerLog(options({ maxBytes: 0 }));
    await rotateServerLog(options({ isUnsafeTestHomeScan: () => true }));
    expect(read(logPath)).toBe("0123456789");
    expect(fs.existsSync(`${logPath}.1`)).toBe(false);
  });

  it("a missing log is not an error", async () => {
    expect(await rotateServerLog(options())).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it("truncates and logs when the copy fails", async () => {
    fs.writeFileSync(logPath, "0123456789");
    expect(await rotateServerLog(options({ copyFile: enospc }))).toBe(true);
    expect(read(logPath)).toBe("");
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it.skipIf(process.getuid?.() === 0)("a refused truncate is contained, logged once, and retried", async () => {
    fs.writeFileSync(logPath, "0123456789");
    fs.chmodSync(logPath, 0o444);
    const opts = options();
    expect(await rotateServerLog(opts)).toBe(false);
    expect(await rotateServerLog(opts)).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    fs.chmodSync(logPath, 0o644);
    expect(await rotateServerLog(opts)).toBe(true);
    expect(read(logPath)).toBe("");
  });

  it.skipIf(process.getuid?.() === 0)("logs the same error again after a healthy check in between", async () => {
    const opts = options();
    fs.writeFileSync(logPath, "0123456789");
    fs.chmodSync(logPath, 0o444);
    await rotateServerLog(opts);
    fs.chmodSync(logPath, 0o644);
    fs.truncateSync(logPath, 0); // cleaned up by hand
    await rotateServerLog(opts);
    fs.writeFileSync(logPath, "0123456789");
    fs.chmodSync(logPath, 0o444);
    await rotateServerLog(opts);
    fs.chmodSync(logPath, 0o644);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe("startServerLogRotation", () => {
  it("checks at start, then repeats until stopped", async () => {
    fs.writeFileSync(logPath, "0123456789");
    const stop = startServerLogRotation(options({ intervalMs: 20 }));
    await vi.waitFor(() => expect(read(logPath)).toBe(""));
    fs.writeFileSync(logPath, "abcdefghijk");
    await vi.waitFor(() => expect(read(`${logPath}.1`)).toBe("abcdefghijk"));
    await vi.waitFor(() => expect(read(logPath)).toBe(""));
    stop();
    await new Promise((r) => setTimeout(r, 60));
    fs.writeFileSync(logPath, "0123456789");
    await new Promise((r) => setTimeout(r, 60));
    expect(read(logPath)).toBe("0123456789");
  });
});

describe("a detached writer holding the log as inherited append stdout", () => {
  it("keeps writing into the truncated file, at its start", async () => {
    const fd = fs.openSync(logPath, "a");
    // Writes 1000 bytes, then one line per stdin message.
    const child = spawn(
      process.execPath,
      ["-e", `process.stdout.write("x".repeat(1000)); process.stdin.on("data", () => process.stdout.write("after\\n"));`],
      { detached: true, stdio: ["pipe", fd, fd] },
    );
    fs.closeSync(fd);
    try {
      await vi.waitFor(() => expect(fs.statSync(logPath).size).toBe(1000), 10_000);
      expect(await rotateServerLog(options({ maxBytes: 1000 }))).toBe(true);
      child.stdin?.write("go");
      await vi.waitFor(() => expect(read(logPath)).toBe("after\n"), 10_000);
      expect(fs.statSync(logPath).size).toBe(6);
      expect(fs.statSync(`${logPath}.1`).size).toBe(1000);
    } finally {
      const exited = once(child, "exit");
      child.kill();
      await exited; // Windows cannot remove the dir while the log is held
    }
  });
});
