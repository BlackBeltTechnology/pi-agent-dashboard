/**
 * #X9 (test-plan): with `uv` absent from PATH the `pi-omni-embed` JS shim exits non-zero printing the uv
 * install step, and spawns no Python. Also pins what the shim runs when uv IS present (stub uv).
 * See change: add-omni-embedding-retrieval.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const BIN = new URL("../../bin/pi-omni-embed.mjs", import.meta.url).pathname;
const PKG = new URL("../../", import.meta.url).pathname.replace(/\/$/, "");
const posix = process.platform !== "win32";

/** A PATH dir holding recording stubs for python/python3 (and optionally uv); returns the dir + marker file. */
function stubDir(withUv: boolean) {
  const dir = mkdtempSync(join(tmpdir(), "omni-shim-"));
  const marker = join(dir, "marker.log");
  for (const name of ["python", "python3", ...(withUv ? ["uv"] : [])]) {
    const p = join(dir, name);
    writeFileSync(p, `#!/bin/sh\necho "${name} $@" >> "${marker}"\nexit 0\n`);
    chmodSync(p, 0o755);
  }
  return { dir, marker };
}

function run(args: string[], env: Record<string, string>) {
  return spawnSync(process.execPath, [BIN, ...args], { env, encoding: "utf8", timeout: 30_000 });
}

describe.skipIf(!posix)("pi-omni-embed shim (X9)", () => {
  it("exits non-zero printing the uv install step and spawns no Python when uv is absent", () => {
    const { dir, marker } = stubDir(false);
    const r = run(["doctor"], { PATH: dir });
    expect(r.status, r.stderr).not.toBe(0);
    expect(r.stderr).toContain("uv");
    expect(r.stderr).toMatch(/astral\.sh\/uv\/install\.sh/);
    expect(existsSync(marker)).toBe(false); // neither python nor python3 ran
  });

  it("--help lists the commands without needing uv", () => {
    const r = run(["--help"], { PATH: stubDir(false).dir });
    expect(r.status).toBe(0);
    for (const cmd of ["serve", "pull", "validate", "doctor", "eval build-srt"]) expect(r.stdout).toContain(cmd);
  });

  it("runs the module through `uv run --frozen` against this package, quick tier for doctor", () => {
    const { dir, marker } = stubDir(true);
    const r = run(["doctor"], { PATH: dir, HOME: dir });
    expect(r.status, r.stderr).toBe(0);
    const line = readFileSync(marker, "utf8").trim();
    expect(line).toBe(`uv run --project ${PKG} --frozen python -m omni_embed doctor`);
  });

  it("adds the deep extra for serve/pull/validate, but not for the fake backend", () => {
    const { dir, marker } = stubDir(true);
    run(["serve"], { PATH: dir, HOME: dir });
    run(["serve", "--backend", "fake"], { PATH: dir, HOME: dir });
    const [real, fake] = readFileSync(marker, "utf8").trim().split("\n");
    expect(real).toContain("--extra deep");
    expect(fake).not.toContain("--extra");
  });
});
