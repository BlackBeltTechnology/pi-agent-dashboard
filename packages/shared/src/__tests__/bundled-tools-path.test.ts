/**
 * PATH append/remove for the desktop app's agent CLI tools.
 * See change: bundle-agent-cli-tools (test-plan E15-E17).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { appendBundledTools, bundledToolsDir, removeBundledTools, TOOLS_DIR_ENV } from "../platform/bundled-tools-path.js";

const DIR = "/app/resources/tools/bin";
const posix = { platform: "linux" as const, isDirectory: () => true };

describe("append on POSIX (E15)", () => {
  it.each([
    ["absent", "/usr/bin:/bin"],
    ["first", `${DIR}:/usr/bin:/bin`],
    ["twice", `${DIR}:/usr/bin:${DIR}:/bin`],
    ["last", `/usr/bin:/bin:${DIR}`],
  ])("folder %s → once, last, other entries in order", (_name, PATH) => {
    const env: NodeJS.ProcessEnv = { PATH, [TOOLS_DIR_ENV]: DIR };
    appendBundledTools(env, posix);
    expect(env.PATH).toBe(`/usr/bin:/bin:${DIR}`);
  });

  it("compares entries exactly: another case is another folder", () => {
    const env: NodeJS.ProcessEnv = { PATH: DIR.toUpperCase(), [TOOLS_DIR_ENV]: DIR };
    appendBundledTools(env, posix);
    expect(env.PATH).toBe(`${DIR.toUpperCase()}:${DIR}`);
  });

  it("remove restores the PATH and drops the variable, even when the folder is gone", () => {
    const env: NodeJS.ProcessEnv = { PATH: `/usr/bin:/bin:${DIR}`, [TOOLS_DIR_ENV]: DIR };
    removeBundledTools(env, { platform: "linux" });
    expect(env).toEqual({ PATH: "/usr/bin:/bin" });
  });
});

describe("Windows spelling (E16)", () => {
  const WIN = "C:\\App\\resources\\tools\\bin";
  it.each([
    ["other case", "c:\\APP\\Resources\\tools\\BIN"],
    ["forward slashes", "C:/App/resources/tools/bin"],
    ["trailing separator", `${WIN}\\`],
  ])("%s", (_name, spelled) => {
    const env: NodeJS.ProcessEnv = { Path: `C:\\Windows;${spelled};C:\\Git`, [TOOLS_DIR_ENV]: WIN };
    appendBundledTools(env, { platform: "win32", isDirectory: () => true });
    expect(env).toEqual({ Path: `C:\\Windows;C:\\Git;${WIN}`, [TOOLS_DIR_ENV]: WIN });
    removeBundledTools(env, { platform: "win32" });
    expect(env).toEqual({ Path: "C:\\Windows;C:\\Git" });
  });
});

describe("nothing to append (E17)", () => {
  it.each([
    ["empty value", "", () => true],
    ["missing folder", DIR, () => false],
    [
      "lookup that throws",
      DIR,
      () => {
        throw new Error("EACCES");
      },
    ],
  ])("%s leaves PATH unchanged", (_name, value, isDirectory) => {
    const env: NodeJS.ProcessEnv = { PATH: "/usr/bin", [TOOLS_DIR_ENV]: value };
    appendBundledTools(env, { platform: "linux", isDirectory });
    expect(env.PATH).toBe("/usr/bin");
  });
});

describe("bundledToolsDir", () => {
  it("names <resources>/tools/bin only when that folder exists", () => {
    const resources = fs.mkdtempSync(path.join(os.tmpdir(), "tools-dir-"));
    try {
      expect(bundledToolsDir(resources)).toBeUndefined();
      const bin = path.join(resources, "tools", "bin");
      fs.mkdirSync(bin, { recursive: true });
      expect(bundledToolsDir(resources)).toBe(bin);
    } finally {
      fs.rmSync(resources, { recursive: true, force: true });
    }
  });
});
