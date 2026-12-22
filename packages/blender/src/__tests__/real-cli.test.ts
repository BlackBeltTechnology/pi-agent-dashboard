/**
 * L1-real: the `pi-blender sculta` / `pi-blender jolteon` passthroughs through the real launcher
 * (`bin/pi-blender`) against real Sculta (provisioned from the pin; network) and a local Jolteon build.
 * Gated by `SCULTA_E2E=1` and `JOLTEON_BIN` (the pinned Jolteon has no assets yet).
 *
 *   SCULTA_E2E=1 JOLTEON_BIN=/path/to/jolteon vitest run src/__tests__/real-cli.test.ts
 *
 * See change: add-sculta-modelling (test-plan E66; task 5.9).
 */
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const LAUNCHER = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), "bin", "pi-blender");
const SCULTA_CACHE = path.join(os.tmpdir(), "pi-sculta-test-cache");
const TIMEOUT = 600_000;

const tmpDirs: string[] = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function run(args: string[], cwd: string, input?: string) {
  return spawnSync(process.execPath, [LAUNCHER, ...args], {
    cwd,
    input,
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "", SCULTA_HOME: SCULTA_CACHE },
    timeout: TIMEOUT,
  });
}

describe.skipIf(process.env.SCULTA_E2E !== "1" || !process.env.JOLTEON_BIN)("real CLI passthroughs (SCULTA_E2E, JOLTEON_BIN)", { timeout: TIMEOUT }, () => {
  const cwd = (): string => {
    const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pi-real-cli-")));
    tmpDirs.push(d);
    return d;
  };

  it("E66(a)+(c): `sculta eval --strict --out a.glb` writes a.glb (exit 0); `jolteon render a.glb --mode pt --spp 16 --out a.png` writes a.png (exit 0)", () => {
    const dir = cwd();
    const s = run(["sculta", "eval", "--strict", "--out", "a.glb"], dir, "p = box(1, 1, 1)\n");
    expect(s.status, s.stderr).toBe(0);
    expect(s.stdout.trim().length).toBeGreaterThan(0);
    expect(fs.statSync(path.join(dir, "a.glb")).size).toBeGreaterThan(0);

    // Jolteon's default strict render oracle fails an unconverged 16-spp frame (exit 1, PNG still written);
    // `--no-strict` is Jolteon's own flag, passed through unparsed like every other argument.
    const j = run(["jolteon", "render", "a.glb", "--mode", "pt", "--spp", "16", "--out", "a.png", "--no-strict"], dir);
    expect(j.status, `${j.stdout}\n${j.stderr}`).toBe(0);
    expect(fs.readFileSync(path.join(dir, "a.png")).subarray(1, 4).toString("latin1")).toBe("PNG");

    // Spec argv verbatim: pi-blender's exit equals Jolteon's own exit for the same argv (passthrough fidelity).
    fs.rmSync(path.join(dir, "a.png"));
    const direct = spawnSync(process.env.JOLTEON_BIN as string, ["render", "a.glb", "--mode", "pt", "--spp", "16", "--out", "direct.png"], { cwd: dir, encoding: "utf8", timeout: TIMEOUT });
    const pass = run(["jolteon", "render", "a.glb", "--mode", "pt", "--spp", "16", "--out", "a.png"], dir);
    expect(pass.status).toBe(direct.status);
    expect(fs.existsSync(path.join(dir, "a.png"))).toBe(true);
  });

  it("E66(b): a boolean strict mode rejects → Sculta's exit 3 passes through, a.glb absent", () => {
    // Same trigger as real-sculta E12(b): the pinned version has no reliable "approximate boolean" script.
    const dir = cwd();
    const s = run(["sculta", "eval", "--strict", "--out", "a.glb"], dir, "a = sphere(1) | cut(sphere(1, at=(0.0000001, 0, 0)))\n");
    expect(s.status, `${s.stdout}\n${s.stderr}`).toBe(3);
    expect(fs.existsSync(path.join(dir, "a.glb"))).toBe(false);
  });
});
