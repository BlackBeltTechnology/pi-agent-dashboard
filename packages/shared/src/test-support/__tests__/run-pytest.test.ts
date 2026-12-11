/**
 * `run-pytest.ts` — the shared helper the pytest wrapper tests call (change: pool-satellite-ci-jobs, D1/D2;
 * test-plan #E12, #E13, #X1, #X2). A fake `uv` / `ffmpeg` on an isolated PATH stands in for the toolchain.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { checkPytestToolchain, REPO_ROOT, runPytest } from "../run-pytest.js";

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

/** A PATH dir holding executable shell scripts `name → body`. */
function fakeBin(scripts: Record<string, string>): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "pi-fake-uv-"));
  dirs.push(d);
  for (const [name, body] of Object.entries(scripts)) {
    fs.writeFileSync(path.join(d, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  }
  return d;
}

const posix = process.platform !== "win32";

describe("toolchain check (E12)", () => {
  const empty = () => fakeBin({});

  it("uv absent, flag unset → skip reason naming uv", () => {
    expect(checkPytestToolchain({ env: { PATH: empty() } })).toMatch(/\buv\b/);
  });

  it("uv absent, PI_PYTEST_REQUIRED=1 → throws naming uv", () => {
    expect(() => checkPytestToolchain({ env: { PATH: empty(), PI_PYTEST_REQUIRED: "1" } })).toThrow(/\buv\b/);
  });

  it.skipIf(!posix)("ffmpeg absent when requested, flag unset → skip reason naming ffmpeg", () => {
    const bin = fakeBin({ uv: "exit 0" });
    expect(checkPytestToolchain({ ffmpeg: true, env: { PATH: bin } })).toMatch(/ffmpeg/);
    expect(checkPytestToolchain({ ffmpeg: false, env: { PATH: bin } })).toBeNull();
  });

  it.skipIf(!posix)("ffprobe absent while ffmpeg is present → skip reason naming ffprobe (the suites need both)", () => {
    const bin = fakeBin({ uv: "exit 0", ffmpeg: "exit 0" });
    expect(checkPytestToolchain({ ffmpeg: true, env: { PATH: bin } })).toMatch(/ffprobe/);
    expect(checkPytestToolchain({ ffmpeg: true, env: { PATH: fakeBin({ uv: "exit 0", ffmpeg: "exit 0", ffprobe: "exit 0" }) } })).toBeNull();
  });

  it.skipIf(!posix)("ffmpeg absent when requested, PI_PYTEST_REQUIRED=1 → throws naming ffmpeg", () => {
    const bin = fakeBin({ uv: "exit 0" });
    expect(() => checkPytestToolchain({ ffmpeg: true, env: { PATH: bin, PI_PYTEST_REQUIRED: "1" } })).toThrow(/ffmpeg/);
  });
});

describe.skipIf(!posix)("runPytest through a fake uv", () => {
  it("E13: argv, cache env and cwd", async () => {
    const rec = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pi-fake-rec-")), "rec");
    dirs.push(path.dirname(rec));
    const bin = fakeBin({
      uv: `printf '%s\\n' "$@" > "${rec}.argv"; printf '%s\\n%s\\n%s\\n' "$UV_CACHE_DIR" "$UV_PYTHON_INSTALL_DIR" "$PYTHONDONTWRITEBYTECODE" > "${rec}.env"; pwd > "${rec}.cwd"; echo "3 passed"`,
    });
    const pkg = path.join(REPO_ROOT, "packages", "music-production");
    const testsDir = path.join(pkg, "tests");
    const deep = path.join(testsDir, "test_analysis_deep.py");
    const requirements = path.join(pkg, "requirements-core.txt");
    await runPytest({ testsDir, requirements, ignore: [deep], ffmpeg: true, env: { PATH: bin } });

    const argv = fs.readFileSync(`${rec}.argv`, "utf8").trim().split("\n");
    expect(argv.slice(0, 6)).toEqual(["run", "--no-project", "--python", "3.14", "--with", "pytest"]);
    // Nothing is written into the tree: no .pytest_cache (cache plugin off), no __pycache__ (env below).
    expect(argv.join(" ")).toContain("-p no:cacheprovider");
    expect(argv).toContain("--with-requirements");
    expect(argv[argv.indexOf("--with-requirements") + 1]).toBe(requirements);
    expect(argv).toContain(testsDir);
    expect(argv).toContain(`--ignore=${deep}`);
    for (const a of [requirements, testsDir, deep]) expect(path.isAbsolute(a)).toBe(true);

    const cache = path.join(os.tmpdir(), "pi-uv-cache");
    const [uvCache, uvPython, noBytecode] = fs.readFileSync(`${rec}.env`, "utf8").trim().split("\n");
    expect(noBytecode).toBe("1");
    expect(uvCache.startsWith(cache)).toBe(true);
    expect(uvPython.startsWith(cache)).toBe(true);
    expect(fs.realpathSync(fs.readFileSync(`${rec}.cwd`, "utf8").trim())).toBe(fs.realpathSync(REPO_ROOT));
  });

  it("X1: a pytest failure throws carrying the FAILED line", async () => {
    const bin = fakeBin({ uv: `echo "FAILED tests/test_x.py::test_a - assert 1 == 2"; echo "1 failed"; exit 1` });
    await expect(runPytest({ testsDir: "/abs/tests", env: { PATH: bin } })).rejects.toThrow("FAILED tests/test_x.py::test_a");
  });

  it("X2: exit 0 with a SKIPPED summary line throws naming it", async () => {
    const bin = fakeBin({ uv: `echo "SKIPPED [1] tests/test_edit.py:138: ffmpeg not found"; echo "3 passed, 1 skipped"; exit 0` });
    await expect(runPytest({ testsDir: "/abs/tests", env: { PATH: bin } })).rejects.toThrow("tests/test_edit.py:138");
  });

  it("a stalled uv is killed at the run timeout, not left behind by the vitest timeout", async () => {
    // "timed out … killed" is only produced when execFile killed the child (err.killed), so no clock bound is needed.
    const bin = fakeBin({ uv: "exec /bin/sleep 30" });
    await expect(runPytest({ testsDir: "/abs/tests", env: { PATH: bin }, timeoutMs: 500 })).rejects.toThrow(/timed out after 500 ms and was killed/);
  });

  it("a clean run resolves with the output", async () => {
    const bin = fakeBin({ uv: `echo "3 passed"` });
    await expect(runPytest({ testsDir: "/abs/tests", env: { PATH: bin } })).resolves.toContain("3 passed");
  });
});
