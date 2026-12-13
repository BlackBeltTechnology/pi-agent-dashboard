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

// ── macOS DMG + ZIP merge and --platform mac verify ──────────────────────────
// MacUpdater only installs a .zip, so the merged latest-mac.yml must list one
// ZIP per built arch with real hashes. See change: add-macos-update-zip (D3).

function macZipLeg({ arch, version = "0.13.0", min = "21.0.0" }) {
  const lines = [`version: ${version}`, "files:"];
  for (const ext of ["zip", "dmg"]) {
    lines.push(`  - url: PI-Dashboard-${version}-${arch}.${ext}`, `    sha512: sha-${arch}-${ext}`, "    size: 10");
  }
  lines.push(
    `path: PI-Dashboard-${version}-${arch}.zip`,
    `sha512: sha-${arch}-zip`,
    "releaseDate: '2026-12-04T00:00:00.000Z'",
    `minimumSystemVersion: ${min}`,
    "",
  );
  return lines.join("\n");
}

function macLegTree(order) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "merge-latest-mac-"));
  const byArch = {};
  for (const arch of ["arm64", "x64"]) {
    const p = path.join(root, `electron-darwin-${arch}`, "latest-mac.yml");
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, macZipLeg({ arch }));
    byArch[arch] = p;
  }
  return order.map((a) => byArch[a]);
}

const cSort = (paths) => {
  const r = spawnSync("sort", { input: `${paths.join("\n")}\n`, encoding: "utf8", env: { ...process.env, LC_ALL: "C" } });
  return r.stdout.trim().split("\n");
};

describe.skipIf(!havePyyaml)("E5: macOS DMG+ZIP merge keeps every ZIP and is deterministic", () => {
  it("sorted args twice, and reversed args through LC_ALL=C sort, give the same 4-entry file", () => {
    const outs = [macLegTree(["arm64", "x64"]), macLegTree(["arm64", "x64"]), cSort(macLegTree(["x64", "arm64"]))].map(
      (paths) => mergeFiles(paths),
    );
    for (const r of outs) expect(r.status, r.stdout).toBe(0);
    expect(urlsOf(outs[0].merged)).toEqual([
      "PI-Dashboard-0.13.0-arm64.zip",
      "PI-Dashboard-0.13.0-arm64.dmg",
      "PI-Dashboard-0.13.0-x64.zip",
      "PI-Dashboard-0.13.0-x64.dmg",
    ]);
    expect(outs[1].merged).toBe(outs[0].merged);
    expect(outs[2].merged).toBe(outs[0].merged);
    // Root keys = the arm64 leg's first entry.
    expect(outs[0].merged).toMatch(/^path: PI-Dashboard-0\.13\.0-arm64\.zip$/m);
    expect(outs[0].merged).toMatch(/^sha512: sha-arm64-zip$/m);
  });
});

// A release-shaped macOS tree: electron-darwin-<arch>/ dirs holding the real
// DMG/ZIP bytes, plus a merged latest-mac.yml built from them unless overridden.
function macRelease({ archs = ["arm64", "x64"], version = "0.13.0", zips = {}, extra = [] } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "verify-latest-mac-"));
  const info = {};
  const put = (arch, name) => {
    const dir = path.join(root, `electron-darwin-${arch}`, "make");
    fs.mkdirSync(dir, { recursive: true });
    const buf = Buffer.from(`bytes of ${name}`);
    fs.writeFileSync(path.join(dir, name), buf);
    info[name] = { url: name, sha512: sha512b64(buf), size: buf.length };
  };
  for (const arch of archs) {
    for (const z of zips[arch] ?? [`PI-Dashboard-${version}-${arch}.zip`]) put(arch, z);
    put(arch, `PI-Dashboard-${version}-${arch}.dmg`);
  }
  for (const [arch, name] of extra) put(arch, name);
  const dirs = archs.map((a) => path.join(root, `electron-darwin-${a}`));
  return { root, dirs, info };
}

function macYml({ entries, version = "0.13.0", rootPath, rootSha, min = "21.0.0" }) {
  const lines = [`version: ${version}`, "files:"];
  for (const e of entries) lines.push(`  - url: ${e.url}`, `    sha512: ${e.sha512}`, `    size: ${e.size}`);
  lines.push(`path: ${rootPath ?? entries[0].url}`, `sha512: ${rootSha ?? entries[0].sha512}`, "releaseDate: '2026-12-04T00:00:00Z'");
  if (min !== null) lines.push(`minimumSystemVersion: ${min}`);
  return `${lines.join("\n")}\n`;
}

function verifyMac(root, ymlContent, dirs, version = "0.13.0") {
  const yml = path.join(root, "merged", "latest-mac.yml");
  fs.mkdirSync(path.dirname(yml), { recursive: true });
  fs.writeFileSync(yml, ymlContent);
  const res = spawnSync("python3", [SCRIPT, "--verify", yml, "--version", version, "--platform", "mac", ...dirs], { encoding: "utf8" });
  return { status: res.status, out: `${res.stdout ?? ""}${res.stderr ?? ""}` };
}

const all = (info) => Object.values(info);
const errs = (r) => errorLines(r.out).join("\n");

describe.skipIf(!havePyyaml)("--verify --platform mac: merged latest-mac.yml matches the DMGs + ZIPs", () => {
  it("E6: a consistent set passes with no ::error::", () => {
    const { root, dirs, info } = macRelease({ extra: [["arm64", "PI-Dashboard-0.13.0-arm64.zip.blockmap"]] });
    delete info["PI-Dashboard-0.13.0-arm64.zip.blockmap"];
    const r = verifyMac(root, macYml({ entries: all(info) }), dirs);
    expect(r.status, r.out).toBe(0);
    expect(errorLines(r.out)).toEqual([]);
  });

  it("E7: 0 ZIPs for arm64 fails naming the missing arm64 ZIP", () => {
    const { root, dirs, info } = macRelease({ zips: { arm64: [] } });
    const r = verifyMac(root, macYml({ entries: all(info) }), dirs);
    expect(r.status).toBe(1);
    expect(errs(r)).toMatch(/arm64.*no ZIP|no ZIP.*arm64/);
  });

  it("E7: exactly 1 ZIP per arch passes", () => {
    const { root, dirs, info } = macRelease();
    expect(verifyMac(root, macYml({ entries: all(info) }), dirs).status).toBe(0);
  });

  it("E7: 2 listed ZIPs for arm64 fails naming the duplicate", () => {
    const { root, dirs, info } = macRelease({
      zips: { arm64: ["PI-Dashboard-0.13.0-arm64.zip", "PI-Dashboard-0.13.0-arm64-copy.zip"] },
    });
    const r = verifyMac(root, macYml({ entries: all(info) }), dirs);
    expect(r.status).toBe(1);
    expect(errs(r)).toContain("PI-Dashboard-0.13.0-arm64-copy.zip");
  });

  for (const ext of ["zip", "dmg"]) {
    for (const field of ["sha512", "size"]) {
      it(`E8: a wrong ${field} on the ${ext.toUpperCase()} entry fails naming file + field`, () => {
        const { root, dirs, info } = macRelease();
        const name = `PI-Dashboard-0.13.0-x64.${ext}`;
        const e = info[name];
        info[name] = field === "size" ? { ...e, size: e.size + 1 } : { ...e, sha512: `${e.sha512[0] === "A" ? "B" : "A"}${e.sha512.slice(1)}` };
        const r = verifyMac(root, macYml({ entries: all(info) }), dirs);
        expect(r.status).toBe(1);
        expect(errs(r)).toMatch(new RegExp(`${name.replace(/\./g, "\\.")}.*${field}`));
      });
    }
  }

  it("E9a: a root version other than the release version fails", () => {
    const { root, dirs, info } = macRelease();
    const r = verifyMac(root, macYml({ entries: all(info), version: "0.12.9" }), dirs);
    expect(r.status).toBe(1);
    expect(errs(r)).toMatch(/0\.13\.0/);
    expect(errs(r)).toMatch(/0\.12\.9/);
  });

  it("E9b: a filename carrying another version token fails", () => {
    const { root, dirs, info } = macRelease({ zips: { arm64: ["PI-Dashboard-0.12.9-arm64.zip"] } });
    const r = verifyMac(root, macYml({ entries: all(info) }), dirs);
    expect(r.status).toBe(1);
    expect(errs(r)).toMatch(/PI-Dashboard-0\.12\.9-arm64\.zip.*version/);
  });

  it("E10a: root path ≠ files[0].url fails", () => {
    const { root, dirs, info } = macRelease();
    const r = verifyMac(root, macYml({ entries: all(info), rootPath: "PI-Dashboard-0.13.0-x64.zip" }), dirs);
    expect(r.status).toBe(1);
    expect(errs(r)).toMatch(/root path/);
  });

  it("E10b: root sha512 ≠ files[0].sha512 fails", () => {
    const { root, dirs, info } = macRelease();
    const r = verifyMac(root, macYml({ entries: all(info), rootSha: "nope" }), dirs);
    expect(r.status).toBe(1);
    expect(errs(r)).toMatch(/root sha512/);
  });

  it("E10c: a missing minimumSystemVersion fails", () => {
    const { root, dirs, info } = macRelease();
    const r = verifyMac(root, macYml({ entries: all(info), min: null }), dirs);
    expect(r.status).toBe(1);
    expect(errs(r)).toMatch(/minimumSystemVersion/);
  });

  // CodeRabbit (PR #1257): the version token is compared exactly, and the arch
  // is read from the filename suffix, so a prerelease version that itself
  // carries an arch-like segment still pairs correctly.
  it("E9c: a same-prefix prerelease filename under a stable version fails", () => {
    const { root, dirs, info } = macRelease({ zips: { arm64: ["PI-Dashboard-0.13.0-rc.1-arm64.zip"] } });
    const r = verifyMac(root, macYml({ entries: all(info) }), dirs);
    expect(r.status).toBe(1);
    expect(errs(r)).toMatch(/PI-Dashboard-0\.13\.0-rc\.1-arm64\.zip.*version/);
  });

  it("E9d: a prerelease version with an arm64 segment pairs each arch by its suffix", () => {
    const version = "0.13.0-rc-arm64";
    const { root, dirs, info } = macRelease({ version });
    const r = verifyMac(root, macYml({ entries: all(info), version }), dirs, version);
    expect(r.status, r.out).toBe(0);
  });

  it("E11c: a non-mapping files[] entry fails", () => {
    const { root, dirs, info } = macRelease();
    const yml = macYml({ entries: all(info) }).replace("path:", "  - just-a-string\npath:");
    const r = verifyMac(root, yml, dirs);
    expect(r.status).toBe(1);
    expect(errs(r)).toMatch(/not a mapping/);
  });

  it("E11a: a listed foo.zip with no file fails as an extra entry", () => {
    const { root, dirs, info } = macRelease();
    const r = verifyMac(root, macYml({ entries: [...all(info), { url: "foo.zip", sha512: "x", size: 1 }] }), dirs);
    expect(r.status).toBe(1);
    expect(errs(r)).toMatch(/extra entry.*foo\.zip|foo\.zip.*extra entry/);
  });

  it("E11b: a .zip.blockmap sidecar is not an installer", () => {
    const { root, dirs, info } = macRelease({ extra: [["arm64", "PI-Dashboard-0.13.0-arm64.zip.blockmap"]] });
    delete info["PI-Dashboard-0.13.0-arm64.zip.blockmap"];
    const r = verifyMac(root, macYml({ entries: all(info) }), dirs);
    expect(r.status, r.out).toBe(0);
  });

  it("E12: a Windows ZIP does not satisfy the macOS arm64 ZIP", () => {
    const { root, dirs, info } = macRelease({ zips: { arm64: [] } });
    const winDir = path.join(root, "electron-win32-x64", "zip", "x64");
    fs.mkdirSync(winDir, { recursive: true });
    fs.writeFileSync(path.join(winDir, "PI-Dashboard-win32-x64.zip"), "win");
    const r = verifyMac(root, macYml({ entries: all(info) }), dirs);
    expect(r.status).toBe(1);
    expect(errs(r)).toMatch(/arm64/);
    expect(errs(r)).toMatch(/ZIP/);
  });
});

describe.skipIf(!havePyyaml)("--refresh (macos-notarization: DMG mutated after electron-builder)", () => {
  function setup() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mly-refresh-"));
    const dmg = path.join(dir, "PI-Dashboard-0.7.1-arm64.dmg");
    const zip = path.join(dir, "PI-Dashboard-0.7.1-arm64.zip");
    fs.writeFileSync(dmg, "original-dmg");
    fs.writeFileSync(zip, "zip-bytes");
    const b64 = (f) => crypto.createHash("sha512").update(fs.readFileSync(f)).digest("base64");
    const yml = path.join(dir, "latest-mac.yml");
    fs.writeFileSync(
      yml,
      [
        "version: 0.7.1",
        "files:",
        "  - url: PI-Dashboard-0.7.1-arm64.dmg",
        `    sha512: ${b64(dmg)}`,
        `    size: ${fs.statSync(dmg).size}`,
        "  - url: PI-Dashboard-0.7.1-arm64.zip",
        `    sha512: ${b64(zip)}`,
        `    size: ${fs.statSync(zip).size}`,
        "path: PI-Dashboard-0.7.1-arm64.dmg",
        `sha512: ${b64(dmg)}`,
        "minimumSystemVersion: 13.0.0",
        "",
      ].join("\n"),
    );
    return { dir, dmg, zip, yml };
  }
  const run = (args) => spawnSync("python3", [SCRIPT, ...args], { encoding: "utf8" });

  it("a stapled DMG fails --verify until refreshed, then passes (ZIP entry untouched)", () => {
    const { dir, dmg, zip, yml } = setup();
    fs.appendFileSync(dmg, "stapled-ticket");
    const before = run(["--verify", yml, "--version", "0.7.1", "--platform", "mac", dir]);
    expect(before.status).toBe(1);
    expect(before.stdout).toContain("sha512 does not match");

    const r = run(["--refresh", yml, dmg]);
    expect(r.status).toBe(0);
    const after = run(["--verify", yml, "--version", "0.7.1", "--platform", "mac", dir]);
    expect(after.stdout + after.stderr).toContain("verified");
    expect(after.status).toBe(0);
    expect(fs.existsSync(zip)).toBe(true);
  });

  it("refuses a file with no files[] entry", () => {
    const { dir, yml } = setup();
    const stray = path.join(dir, "PI-Dashboard-0.7.1-x64.dmg");
    fs.writeFileSync(stray, "x");
    expect(run(["--refresh", yml, stray]).status).toBe(1);
  });
});
