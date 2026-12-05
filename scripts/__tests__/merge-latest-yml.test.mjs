/**
 * scripts/merge-latest-yml.py — the latest-mac.yml / latest.yml arch-leg merge + --verify.
 *
 * Covers test-plan U6: the `minimumSystemVersion` update gate must survive the
 * merge. The merge seeds root keys from whichever file the caller's glob yields
 * FIRST, so a leg-asymmetric injection would make the shipped gate depend on
 * glob order rather than intent — the script rejects that instead of silently
 * inheriting.
 *
 * Skips when python3/pyyaml is unavailable on a DEV machine. Under CI it does
 * NOT skip — a gate that silently runs zero assertions on the one machine that
 * matters is not a gate, so a missing interpreter is a loud failure there.
 *
 * See change: upgrade-electron-runtime.
 */

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SCRIPT = path.resolve(import.meta.dirname, "..", "merge-latest-yml.py");

const pyyaml = spawnSync("python3", ["-c", "import yaml"], { encoding: "utf8" });
const havePyyaml = pyyaml.status === 0;

describe("the merge contract is actually exercised", () => {
  it("has python3 + pyyaml available (required under CI, advisory locally)", () => {
    // Under CI this must hold, or the suites below skip silently and the macOS
    // update gate ships unverified. Locally a missing interpreter is fine.
    if (!process.env.CI) return;
    expect(
      havePyyaml,
      `python3 with pyyaml is required in CI. python3 -c 'import yaml' said: ${
        pyyaml.stderr || pyyaml.error?.message || "not found"
      }`,
    ).toBe(true);
  });
});

function leg({ arch, minimumSystemVersion }) {
  const lines = [
    "version: 0.7.1",
    "files:",
    `  - url: PI-Dashboard-0.7.1-${arch}.dmg`,
    `    sha512: sha-${arch}`,
    "    size: 123",
    `path: PI-Dashboard-0.7.1-${arch}.dmg`,
    `sha512: sha-${arch}`,
    "releaseDate: '2026-08-22T00:00:00.000Z'",
  ];
  if (minimumSystemVersion !== undefined) {
    lines.push(`minimumSystemVersion: ${minimumSystemVersion}`);
  }
  return `${lines.join("\n")}\n`;
}

function runMerge(legs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "merge-latest-yml-"));
  const paths = legs.map((content, i) => {
    const p = path.join(dir, `leg-${i}`, "latest-mac.yml");
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
    return p;
  });
  const res = spawnSync("python3", [SCRIPT, ...paths], { encoding: "utf8" });
  return {
    status: res.status,
    stdout: res.stdout ?? "",
    merged: fs.existsSync(paths[0]) ? fs.readFileSync(paths[0], "utf8") : null,
    paths,
  };
}

describe.skipIf(!havePyyaml)("U6: the update gate survives the arm64 + x64 merge", () => {
  it("retains minimumSystemVersion when both legs inject it", () => {
    const r = runMerge([
      leg({ arch: "arm64", minimumSystemVersion: "21.0.0" }),
      leg({ arch: "x64", minimumSystemVersion: "21.0.0" }),
    ]);
    expect(r.status).toBe(0);
    expect(r.merged).toMatch(/^minimumSystemVersion: 21\.0\.0$/m);
  });

  it("still lists every arch's DMG in files[]", () => {
    const r = runMerge([
      leg({ arch: "arm64", minimumSystemVersion: "21.0.0" }),
      leg({ arch: "x64", minimumSystemVersion: "21.0.0" }),
    ]);
    expect(r.merged).toContain("PI-Dashboard-0.7.1-arm64.dmg");
    expect(r.merged).toContain("PI-Dashboard-0.7.1-x64.dmg");
    // The extra legs are consumed so only the merged file uploads.
    expect(fs.existsSync(r.paths[1])).toBe(false);
  });

  it("REJECTS a leg-asymmetric injection instead of depending on glob order", () => {
    // The failure this guards: the arm64 leg (glob-first) carries no field, so
    // the merged output silently loses the gate and every below-floor client is
    // offered an artifact its OS refuses to launch.
    const r = runMerge([
      leg({ arch: "arm64" }),
      leg({ arch: "x64", minimumSystemVersion: "21.0.0" }),
    ]);
    expect(r.status).not.toBe(0);
    expect(r.stdout).toMatch(/disagree on minimumSystemVersion/);
    expect(r.stdout).toMatch(/glob order/);
  });

  it("REJECTS the mirror case too (glob-first leg carries it, the other does not)", () => {
    const r = runMerge([
      leg({ arch: "arm64", minimumSystemVersion: "21.0.0" }),
      leg({ arch: "x64" }),
    ]);
    expect(r.status).not.toBe(0);
    expect(r.stdout).toMatch(/disagree on minimumSystemVersion/);
  });

  it("REJECTS legs that inject different values", () => {
    const r = runMerge([
      leg({ arch: "arm64", minimumSystemVersion: "21.0.0" }),
      leg({ arch: "x64", minimumSystemVersion: "20.0.0" }),
    ]);
    expect(r.status).not.toBe(0);
    expect(r.stdout).toMatch(/disagree on minimumSystemVersion/);
  });
});

describe.skipIf(!havePyyaml)("the merge keeps its pre-existing contract", () => {
  it("merges legs that carry no gate field at all", () => {
    const r = runMerge([leg({ arch: "arm64" }), leg({ arch: "x64" })]);
    expect(r.status).toBe(0);
    expect(r.merged).not.toMatch(/minimumSystemVersion/);
    expect(r.merged).toContain("PI-Dashboard-0.7.1-arm64.dmg");
    expect(r.merged).toContain("PI-Dashboard-0.7.1-x64.dmg");
  });

  it("mirrors path/sha512 from the first file for legacy readers", () => {
    const r = runMerge([
      leg({ arch: "arm64", minimumSystemVersion: "21.0.0" }),
      leg({ arch: "x64", minimumSystemVersion: "21.0.0" }),
    ]);
    expect(r.merged).toMatch(/^path: PI-Dashboard-0\.7\.1-arm64\.dmg$/m);
    expect(r.merged).toMatch(/^sha512: sha-arm64$/m);
  });

  it("is a no-op for a single leg", () => {
    const r = runMerge([leg({ arch: "arm64", minimumSystemVersion: "21.0.0" })]);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/no merge needed/);
  });
});

// ── Windows merge + verify (change: release-pipeline-followups-0-12) ──────────

const GOLDEN_DIR = path.resolve(import.meta.dirname, "fixtures", "merge-latest-yml", "mac-golden");

function winLeg({ arch, version = "0.12.0", sha = `sha-${arch}`, size = 100, releaseDate = "2026-12-04T00:00:00Z" }) {
  const exe = `PI-Dashboard-Setup-${version}-${arch}.exe`;
  return [
    `version: ${version}`,
    "files:",
    `  - url: ${exe}`,
    `    sha512: ${sha}`,
    `    size: ${size}`,
    `path: ${exe}`,
    `sha512: ${sha}`,
    `releaseDate: '${releaseDate}'`,
    "",
  ].join("\n");
}

function writeLegs(legs, name = "latest.yml") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "merge-latest-win-"));
  return legs.map((content, i) => {
    const p = path.join(dir, `leg-${i}`, name);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
    return p;
  });
}

function mergeFiles(paths) {
  const res = spawnSync("python3", [SCRIPT, ...paths], { encoding: "utf8" });
  return {
    status: res.status,
    stdout: res.stdout ?? "",
    merged: fs.existsSync(paths[0]) ? fs.readFileSync(paths[0], "utf8") : null,
  };
}

function urlsOf(yml) {
  return [...yml.matchAll(/^- url: (.+)$/gm)].map((m) => m[1]);
}

describe.skipIf(!havePyyaml)("Windows latest.yml merge (D2: x64 first, deterministic)", () => {
  it("E1: arm64 then x64 leg → x64 first, root seeded from the x64 leg, second path deleted", () => {
    const paths = writeLegs([
      winLeg({ arch: "arm64", releaseDate: "T1" }),
      winLeg({ arch: "x64", releaseDate: "T2" }),
    ]);
    const r = mergeFiles(paths);
    expect(r.status).toBe(0);
    expect(urlsOf(r.merged)).toEqual(["PI-Dashboard-Setup-0.12.0-x64.exe", "PI-Dashboard-Setup-0.12.0-arm64.exe"]);
    expect(r.merged).toMatch(/^path: PI-Dashboard-Setup-0\.12\.0-x64\.exe$/m);
    expect(r.merged).toMatch(/^sha512: sha-x64$/m);
    expect(r.merged).toMatch(/^releaseDate: '?T2'?$/m);
    expect(fs.existsSync(paths[1])).toBe(false);
  });

  it("E2: the merged file is byte-identical whatever the argv order", () => {
    const a = writeLegs([winLeg({ arch: "x64", releaseDate: "T2" }), winLeg({ arch: "arm64", releaseDate: "T1" })]);
    const b = writeLegs([winLeg({ arch: "arm64", releaseDate: "T1" }), winLeg({ arch: "x64", releaseDate: "T2" })]);
    const ra = mergeFiles(a);
    const rb = mergeFiles(b);
    expect(ra.status).toBe(0);
    expect(rb.status).toBe(0);
    expect(rb.merged).toBe(ra.merged);
  });

  it("E3: an unknown arch ranks after x64 and arm64", () => {
    const r = mergeFiles(writeLegs([winLeg({ arch: "arm64" }), winLeg({ arch: "ia32" }), winLeg({ arch: "x64" })]));
    expect(r.status).toBe(0);
    expect(urlsOf(r.merged)).toEqual([
      "PI-Dashboard-Setup-0.12.0-x64.exe",
      "PI-Dashboard-Setup-0.12.0-arm64.exe",
      "PI-Dashboard-Setup-0.12.0-ia32.exe",
    ]);
  });

  it("E5: a URL repeated across legs is listed once", () => {
    const r = mergeFiles(writeLegs([winLeg({ arch: "arm64" }), winLeg({ arch: "x64" }), winLeg({ arch: "x64" })]));
    expect(r.status).toBe(0);
    expect(urlsOf(r.merged)).toEqual(["PI-Dashboard-Setup-0.12.0-x64.exe", "PI-Dashboard-Setup-0.12.0-arm64.exe"]);
  });
});

describe.skipIf(!havePyyaml)("E4: macOS output is byte-identical to the pre-change golden", () => {
  const cases = {
    "both-gated": [leg({ arch: "arm64", minimumSystemVersion: "21.0.0" }), leg({ arch: "x64", minimumSystemVersion: "21.0.0" })],
    "no-gate": [leg({ arch: "arm64" }), leg({ arch: "x64" })],
    "single-leg": [leg({ arch: "arm64", minimumSystemVersion: "21.0.0" })],
  };
  for (const [name, legs] of Object.entries(cases)) {
    it(`${name}`, () => {
      const r = runMerge(legs);
      expect(r.status).toBe(0);
      expect(r.merged).toBe(fs.readFileSync(path.join(GOLDEN_DIR, `${name}.yml`), "utf8"));
    });
  }
});

// A release-shaped tree: one dir per Windows leg holding its installer, and a
// merged latest.yml built from the real bytes unless a field is overridden.
function sha512b64(buf) {
  return crypto.createHash("sha512").update(buf).digest("base64");
}

function winRelease({ installers = ["x64", "arm64"], version = "0.12.0" } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "verify-latest-win-"));
  const info = {};
  for (const arch of installers) {
    const dir = path.join(root, `electron-win32-${arch}`, "nested");
    fs.mkdirSync(dir, { recursive: true });
    const name = `PI-Dashboard-Setup-${version}-${arch}.exe`;
    const buf = Buffer.from(`installer bytes for ${arch}`);
    fs.writeFileSync(path.join(dir, name), buf);
    info[arch] = { url: name, sha512: sha512b64(buf), size: buf.length };
  }
  const dirs = installers.map((a) => path.join(root, `electron-win32-${a}`));
  return { root, dirs, info };
}

function latestYml({ entries, version = "0.12.0", rootPath, rootSha }) {
  const lines = [`version: ${version}`, "files:"];
  for (const e of entries) lines.push(`  - url: ${e.url}`, `    sha512: ${e.sha512}`, `    size: ${e.size}`);
  lines.push(`path: ${rootPath ?? entries[0].url}`, `sha512: ${rootSha ?? entries[0].sha512}`, "releaseDate: '2026-12-04T00:00:00Z'", "");
  return lines.join("\n");
}

function verify(root, ymlContent, dirs, version = "0.12.0") {
  const yml = path.join(root, "merged", "latest.yml");
  if (ymlContent !== null) {
    fs.mkdirSync(path.dirname(yml), { recursive: true });
    fs.writeFileSync(yml, ymlContent);
  }
  const target = ymlContent === null ? path.join(root, "missing", "latest.yml") : yml;
  const res = spawnSync("python3", [SCRIPT, "--verify", target, "--version", version, ...dirs], { encoding: "utf8" });
  return { status: res.status, out: `${res.stdout ?? ""}${res.stderr ?? ""}`, stdout: res.stdout ?? "" };
}

const errorLines = (out) => out.split("\n").filter((l) => l.startsWith("::error::"));

describe.skipIf(!havePyyaml)("--verify: merged Windows metadata matches the installers", () => {
  it("passes a correct merged file", () => {
    const { root, dirs, info } = winRelease();
    const r = verify(root, latestYml({ entries: [info.x64, info.arm64] }), dirs);
    expect(r.status, r.out).toBe(0);
  });

  it("E6: no Windows installers and no latest.yml → exit 0, says so", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "verify-empty-"));
    const d1 = path.join(root, "d1");
    const d2 = path.join(root, "d2");
    fs.mkdirSync(d1);
    fs.mkdirSync(d2);
    const r = verify(root, null, [d1, d2]);
    expect(r.status, r.out).toBe(0);
    expect(r.stdout).toMatch(/no Windows installers/);
  });

  it("X1: an installer missing from files[] fails, naming it", () => {
    const { root, dirs, info } = winRelease();
    const r = verify(root, latestYml({ entries: [info.x64] }), dirs);
    expect(r.status).toBe(1);
    expect(errorLines(r.out).join("\n")).toContain("PI-Dashboard-Setup-0.12.0-arm64.exe");
  });

  it("X2: a files[] entry without an installer fails, naming it", () => {
    const { root, dirs, info } = winRelease({ installers: ["x64"] });
    const arm = { url: "PI-Dashboard-Setup-0.12.0-arm64.exe", sha512: "abc", size: 1 };
    const r = verify(root, latestYml({ entries: [info.x64, arm] }), dirs);
    expect(r.status).toBe(1);
    expect(errorLines(r.out).join("\n")).toMatch(/PI-Dashboard-Setup-0\.12\.0-arm64\.exe.*no installer/);
  });

  it("X3: a sha512 off by one character fails, naming the entry and sha512", () => {
    const { root, dirs, info } = winRelease();
    const bad = { ...info.arm64, sha512: `${info.arm64.sha512[0] === "A" ? "B" : "A"}${info.arm64.sha512.slice(1)}` };
    const r = verify(root, latestYml({ entries: [info.x64, bad] }), dirs);
    expect(r.status).toBe(1);
    expect(errorLines(r.out).join("\n")).toMatch(/arm64\.exe.*sha512/);
  });

  it("X4: a size off by one fails, naming the entry and size", () => {
    const { root, dirs, info } = winRelease();
    const bad = { ...info.x64, size: info.x64.size + 1 };
    const r = verify(root, latestYml({ entries: [bad, info.arm64], rootSha: info.x64.sha512 }), dirs);
    expect(r.status).toBe(1);
    expect(errorLines(r.out).join("\n")).toMatch(/x64\.exe.*size/);
  });

  it("X5: a version other than the release version fails, naming both", () => {
    const { root, dirs, info } = winRelease();
    const r = verify(root, latestYml({ entries: [info.x64, info.arm64] }), dirs, "0.12.1");
    expect(r.status).toBe(1);
    const errs = errorLines(r.out).join("\n");
    expect(errs).toContain("0.12.1");
    expect(errs).toContain("0.12.0");
  });

  it("X6: arm64-first order fails, naming the order", () => {
    const { root, dirs, info } = winRelease();
    const r = verify(root, latestYml({ entries: [info.arm64, info.x64] }), dirs);
    expect(r.status).toBe(1);
    expect(errorLines(r.out).join("\n")).toMatch(/order/);
  });

  it("X7: a root path that is not files[0] fails, naming root path", () => {
    const { root, dirs, info } = winRelease();
    const r = verify(root, latestYml({ entries: [info.x64, info.arm64], rootPath: info.arm64.url }), dirs);
    expect(r.status).toBe(1);
    expect(errorLines(r.out).join("\n")).toMatch(/root `?path`?/);
  });

  it("X8: installers present but no latest.yml fails, naming the file", () => {
    const { root, dirs } = winRelease();
    const r = verify(root, null, dirs);
    expect(r.status).toBe(1);
    expect(errorLines(r.out).join("\n")).toContain(path.join(root, "missing", "latest.yml"));
  });

  it("X9: corrupt YAML fails with an ::error:: naming the file", () => {
    const { root, dirs } = winRelease();
    const r = verify(root, "version: 0.12.0\nfiles: [\n", dirs);
    expect(r.status).toBe(1);
    expect(errorLines(r.out).join("\n")).toContain(path.join(root, "merged", "latest.yml"));
  });
});
