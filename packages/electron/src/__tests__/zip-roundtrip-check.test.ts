/**
 * test-plan E16 (add-macos-update-zip, design D4): the macOS update ZIP
 * round-trip check. A source `.app` vs the `.app` extracted from the ZIP must
 * agree file for file (path · mode · sha256) and symlink for symlink (target).
 * Fault injection: a flipped byte, a symlink replaced by a regular file and a
 * changed mode bit each fail naming the path; an identical copy passes.
 *
 * The codesign half of the script needs a real signed bundle, so these cases
 * set ZIPCHECK_SKIP_CODESIGN=1; the CI darwin legs run the full script on the
 * real artifact (test-plan E15).
 *
 * Skipped on win32 (symlinks) and when no zip tool (ditto / zip) or python3 exists.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../scripts/zip-roundtrip-check.sh");

const has = (cmd: string) => spawnSync("sh", ["-c", `command -v ${cmd}`]).status === 0;
const haveDitto = has("ditto");
const canRun = process.platform !== "win32" && has("python3") && (haveDitto || (has("zip") && has("unzip")));

let tmp: string;
let src: string;

/** ZIP `<dir>/<name>.app` keeping the .app as the archive's top entry. */
function zipApp(appDir: string, out: string) {
  const r = haveDitto
    ? spawnSync("ditto", ["-c", "-k", "--keepParent", appDir, out])
    : spawnSync("zip", ["-qry", out, path.basename(appDir)], { cwd: path.dirname(appDir) });
  expect(r.status, String(r.stderr)).toBe(0);
}

function copyApp(name: string): string {
  const dir = path.join(tmp, name, "Fixture.app");
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  fs.cpSync(src, dir, { recursive: true, verbatimSymlinks: true });
  return dir;
}

function check(app: string) {
  const zip = path.join(tmp, `${path.basename(path.dirname(app))}.zip`);
  zipApp(app, zip);
  const r = spawnSync("bash", [SCRIPT, src, zip], {
    encoding: "utf8",
    env: { ...process.env, ZIPCHECK_SKIP_CODESIGN: "1", RUNNER_TEMP: tmp },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "zipcheck-")));
  src = path.join(tmp, "src", "Fixture.app");
  const macos = path.join(src, "Contents", "MacOS");
  const fw = path.join(src, "Contents", "Frameworks", "Lib.framework", "Versions", "A");
  fs.mkdirSync(macos, { recursive: true });
  fs.mkdirSync(fw, { recursive: true });
  fs.writeFileSync(path.join(macos, "fixture"), "#!/bin/sh\necho hi\n", { mode: 0o755 });
  fs.writeFileSync(path.join(src, "Contents", "Info.plist"), "<plist/>\n", { mode: 0o644 });
  fs.writeFileSync(path.join(fw, "Lib"), "binary-bytes", { mode: 0o755 });
  fs.symlinkSync("A", path.join(src, "Contents", "Frameworks", "Lib.framework", "Versions", "Current"));
  fs.symlinkSync("Versions/Current/Lib", path.join(src, "Contents", "Frameworks", "Lib.framework", "Lib"));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe.skipIf(!canRun)("zip-roundtrip-check.sh (E16)", () => {
  it("an identical copy passes", () => {
    const r = check(copyApp("same"));
    expect(r.status, r.out).toBe(0);
  });

  it("(a) one flipped byte fails naming the file", () => {
    const app = copyApp("flip");
    const f = path.join(app, "Contents", "Info.plist");
    const buf = fs.readFileSync(f);
    buf[0] ^= 0x01;
    fs.writeFileSync(f, buf);
    const r = check(app);
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("Contents/Info.plist");
  });

  it("(b) a symlink replaced by a regular file fails naming the link", () => {
    const app = copyApp("link");
    const link = path.join(app, "Contents", "Frameworks", "Lib.framework", "Lib");
    fs.rmSync(link);
    fs.writeFileSync(link, "binary-bytes", { mode: 0o755 });
    const r = check(app);
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("Contents/Frameworks/Lib.framework/Lib");
  });

  it("(c) a changed mode bit fails naming the file", () => {
    const app = copyApp("mode");
    fs.chmodSync(path.join(app, "Contents", "MacOS", "fixture"), 0o644);
    const r = check(app);
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("Contents/MacOS/fixture");
  });

  it("extracts outside the source tree and cleans up after itself", () => {
    const r = check(copyApp("clean"));
    expect(r.status, r.out).toBe(0);
    expect(fs.readdirSync(path.join(tmp, "src"))).toEqual(["Fixture.app"]);
    expect(fs.readdirSync(tmp).filter((n) => n.startsWith("zipcheck."))).toEqual([]);
  });
});
