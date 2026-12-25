import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findExecutable } from "../platform/find-executable.js";

const suffix = process.platform === "win32" ? ".exe" : "";

describe("findExecutable", () => {
  let dir: string;
  const folder = (name: string) => path.join(dir, name);
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "find-executable-"));
    for (const name of ["a", "b"]) fs.mkdirSync(folder(name));
    fs.writeFileSync(path.join(folder("b"), `rg${suffix}`), "", { mode: 0o755 });
  });
  afterEach(() => {
    fs.chmodSync(folder("a"), 0o755);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("returns the first runnable file, or null", () => {
    const found = findExecutable("rg", [folder("a"), folder("b")]);
    expect(found?.toLowerCase()).toBe(path.join(folder("b"), `rg${suffix}`).toLowerCase());
    expect(findExecutable("fd", [folder("a"), folder("b")])).toBeNull();
    expect(findExecutable("rg", [])).toBeNull();
  });

  // root reads every folder, so the fault cannot be produced there.
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("goes on past a folder it may not search", () => {
    fs.chmodSync(folder("a"), 0o000);
    expect(findExecutable("rg", [folder("a"), folder("b")])).toBe(path.join(folder("b"), "rg"));
  });
});
