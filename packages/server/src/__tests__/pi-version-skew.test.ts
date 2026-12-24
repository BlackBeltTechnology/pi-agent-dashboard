/**
 * Unit tests for the pi version-skew detection module.
 *
 * See change: unified-bootstrap-install \u00a79.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Resolution, ToolRegistry } from "@blackbelt-technology/pi-dashboard-shared/tool-registry/index.js";
import { beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error -- .mjs release gate helper, no type declarations.
import { rangeIsSatisfiable } from "../../../../scripts/verify-published-imports.mjs";
// @ts-expect-error -- .mjs release gate, no type declarations; exported for fixture-driven tests.
import { checkPiPinCoherence, collectFailures } from "../../../../scripts/verify-release-deps.mjs";
import {
  compareVersions,
  computeCompatibility,
  computePiBelowFloor,
  isAbove,
  isBelow,
  parseVersion,
  readCurrentPiVersion,
  readPiCompatibility,
} from "../pi/pi-version-skew.js";

const REPO_ROOT = path.resolve(__dirname, "../../../..");
const PINNED_PI = "1.11.0";
const BELOW_FLOOR_PI = "0.99.2";

/**
 * The governed pi pins must move together, one version across: server dep,
 * piCompatibility.minimum, piCompatibility.recommended, docker/Dockerfile, the
 * four pnpm-workspace.yaml overrides (pi-coding-agent, pi-ai, pi-tui, pi-agent-core), every
 * publishable `@earendil-works` pi peer lower bound + devDependency, and the
 * checker's own minVersion. The literals are deliberate (design \u00a76) \u2014 this test asserts
 * coherence, so deriving them would make it a tautology.
 * See change: update-pi-core-0-85-adopt-apis (test-plan #E1, #E2, #E3, #E4, #E5, #E6, #E11, #X13),
 * update-pi-core-1-0-adopt-apis (test-plan #E1, #E2),
 * update-pi-core-1-5-adopt-apis (test-plan #E1),
 * update-pi-core-1-11-adopt-apis (test-plan #E1, #E2).
 */
const overridesYaml = (version: string) =>
  "overrides:\n" +
  `  "@earendil-works/pi-coding-agent": ${version}\n` +
  `  "@earendil-works/pi-ai": ${version}\n` +
  `  "@earendil-works/pi-tui": ${version}\n` +
  `  "@earendil-works/pi-agent-core": ${version}\n`;

describe("pi pin block \u2014 1.11.0", () => {
  const serverPkg = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, "packages/server/package.json"), "utf-8"),
  );
  const dockerfile = fs.readFileSync(path.join(REPO_ROOT, "docker/Dockerfile"), "utf-8");
  const workspaceYaml = fs.readFileSync(path.join(REPO_ROOT, "pnpm-workspace.yaml"), "utf-8");
  const gateSource = fs.readFileSync(
    path.join(REPO_ROOT, "scripts/verify-release-deps.mjs"),
    "utf-8",
  );

  interface PinFixture {
    serverPkg: {
      dependencies: Record<string, string>;
      piCompatibility: { minimum: string; recommended: string; maximum: null };
    };
    dockerfile: string;
    workspaceYaml: string;
    checkerMinVersion: string;
  }

  /** A coherent six-pin fixture; mutate one surface to inject drift. */
  const coherentFixture = (version: string): PinFixture => ({
    serverPkg: {
      dependencies: { "@earendil-works/pi-coding-agent": `^${version}` },
      piCompatibility: { minimum: version, recommended: version, maximum: null },
    },
    dockerfile: `RUN npm install -g @earendil-works/pi-coding-agent@${version} openspec`,
    workspaceYaml: overridesYaml(version),
    checkerMinVersion: version,
  });

  const runCheck = (f: PinFixture) =>
    checkPiPinCoherence(f.serverPkg, f.dockerfile, f.workspaceYaml, f.checkerMinVersion);

  it("E1: piCompatibility declares recommended AND minimum 1.11.0 (lockstep)", () => {
    expect(serverPkg.piCompatibility).toEqual({
      minimum: PINNED_PI,
      recommended: PINNED_PI,
      maximum: null,
    });
  });

  it("E1: the server dependency is pinned to ^1.11.0", () => {
    expect(serverPkg.dependencies["@earendil-works/pi-coding-agent"]).toBe(`^${PINNED_PI}`);
  });

  it("E1: a coherent six-pin fixture passes the checker", () => {
    expect(runCheck(coherentFixture(PINNED_PI))).toBeFalsy();
  });

  it("E2: flipping exactly ONE pin is drift, named per surface \u2014 6/6", () => {
    const flips: Array<[string, (f: PinFixture) => PinFixture]> = [
      [
        "server dep",
        (f) => ({
          ...f,
          serverPkg: {
            ...f.serverPkg,
            dependencies: { "@earendil-works/pi-coding-agent": `^${BELOW_FLOOR_PI}` },
          },
        }),
      ],
      [
        "piCompatibility.recommended",
        (f) => ({
          ...f,
          serverPkg: {
            ...f.serverPkg,
            piCompatibility: { ...f.serverPkg.piCompatibility, recommended: BELOW_FLOOR_PI },
          },
        }),
      ],
      [
        "piCompatibility.minimum",
        (f) => ({
          ...f,
          serverPkg: {
            ...f.serverPkg,
            piCompatibility: { ...f.serverPkg.piCompatibility, minimum: BELOW_FLOOR_PI },
          },
        }),
      ],
      [
        "docker/Dockerfile",
        (f) => ({
          ...f,
          dockerfile: `RUN npm install -g @earendil-works/pi-coding-agent@${BELOW_FLOOR_PI} openspec`,
        }),
      ],
      [
        "pnpm-workspace.yaml overrides",
        (f) => ({
          ...f,
          workspaceYaml: overridesYaml(PINNED_PI).replace(
            `"@earendil-works/pi-coding-agent": ${PINNED_PI}`,
            `"@earendil-works/pi-coding-agent": ${BELOW_FLOOR_PI}`,
          ),
        }),
      ],
      ["verify-release-deps.mjs minVersion", (f) => ({ ...f, checkerMinVersion: BELOW_FLOOR_PI })],
    ];
    for (const [label, flip] of flips) {
      const drift = runCheck(flip(coherentFixture(PINNED_PI)));
      expect(drift, `${label} flip must fail`).toBeTruthy();
      expect(String(drift)).toMatch(/pi pin drift/i);
      expect(String(drift), `${label} flip must name itself`).toContain(label);
    }
  });

  it("E3: a lagging minimum is named as the drifted surface", () => {
    const f = coherentFixture(PINNED_PI);
    f.serverPkg.piCompatibility.minimum = "0.78.0";
    const drift = runCheck(f);
    expect(drift).toBeTruthy();
    expect(String(drift)).toContain("piCompatibility.minimum");
    expect(String(drift)).toContain("0.78.0");
  });

  it("E3: all governed pin surfaces report 1.11.0 and the gate passes", () => {
    expect(serverPkg.dependencies["@earendil-works/pi-coding-agent"]).toContain(PINNED_PI);
    expect(serverPkg.piCompatibility.recommended).toBe(PINNED_PI);
    expect(serverPkg.piCompatibility.minimum).toBe(PINNED_PI);
    expect(dockerfile).toContain(`@earendil-works/pi-coding-agent@${PINNED_PI}`);
    for (const dep of ["pi-coding-agent", "pi-ai", "pi-tui", "pi-agent-core"]) {
      expect(workspaceYaml).toContain(`"@earendil-works/${dep}": ${PINNED_PI}`);
    }
    expect(gateSource).toContain(`minVersion: "${PINNED_PI}"`);

    expect(collectFailures({ repoRoot: REPO_ROOT })).toEqual([]);
  });

  it("E4: a Dockerfile pin left behind the server dep is caught as drift", () => {
    const drift = checkPiPinCoherence(
      {
        dependencies: { "@earendil-works/pi-coding-agent": `^${PINNED_PI}` },
        piCompatibility: { minimum: PINNED_PI, recommended: PINNED_PI },
      },
      "RUN npm install -g @earendil-works/pi-coding-agent@0.84.0 openspec",
      overridesYaml(PINNED_PI),
      PINNED_PI,
    );
    expect(drift).toBeTruthy();
    expect(String(drift)).toMatch(/pi pin drift/i);
    // The report must name the surface that drifted, not just that something did.
    expect(String(drift)).toContain("docker/Dockerfile");
    expect(String(drift)).toContain("0.84.0");
  });

  it("E4: a stale dependency is caught against the gate rule, not as a missing pin", () => {
    // Fixture tree: server dep left at 0.99.2 while the gate rule floors at 1.11.0.
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pi-pin-divergence-"));
    fs.mkdirSync(path.join(tmp, "packages/server"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "docker"), { recursive: true });
    fs.writeFileSync(
      path.join(tmp, "packages/server/package.json"),
      JSON.stringify({
        dependencies: { "@earendil-works/pi-coding-agent": `^${BELOW_FLOOR_PI}` },
        piCompatibility: { minimum: PINNED_PI, recommended: PINNED_PI },
      }),
    );
    fs.writeFileSync(
      path.join(tmp, "docker/Dockerfile"),
      `RUN npm install -g @earendil-works/pi-coding-agent@${PINNED_PI} openspec`,
    );
    fs.writeFileSync(
      path.join(tmp, "pnpm-workspace.yaml"),
      overridesYaml(PINNED_PI),
    );

    const failures = collectFailures({ repoRoot: tmp });
    expect(failures.length).toBeGreaterThan(0);
    expect(failures.join("\n")).toMatch(/pi-coding-agent/);
    // The original reason (a stale declared dependency / pin drift) must still
    // be present \u2014 not only a "missing pin" error.
    expect(failures.join("\n")).toMatch(/pi pin drift|Stale pin/i);
    expect(failures.join("\n")).not.toMatch(/missing a governed pi pin/i);
  });

  it("E5: below-floor versions are hard-blocked, naming running + required", () => {
    const range = { minimum: PINNED_PI, recommended: PINNED_PI, maximum: null };
    // boundaries: 0.99.2 / 1.10.9 (just below) blocked; 1.11.0 / 1.11.1 not. The
    // two-digit minor must compare as a number (1.9.1 < 1.11.0).
    for (const v of ["0.86.1", BELOW_FLOOR_PI, "0.99.9", "1.0.4", "1.1.0", "1.3.0", "1.5.0", "1.5.9", "1.6.0", "1.6.1", "1.7.0", "1.7.9", "1.8.0", "1.9.1", "1.10.9"]) {
      const out = computeCompatibility(range, v);
      expect(out.error, `${v} must be blocked`).toBeTruthy();
      expect(out.error).toContain(v);
      expect(out.error).toContain(PINNED_PI);
    }
    // `1.11.1` is ABOVE the pinned floor (maximum is null), so it must be allowed.
    for (const v of [PINNED_PI, "1.11.1"]) {
      const out = computeCompatibility(range, v);
      expect(out.error, `${v} must not be blocked`).toBeUndefined();
      expect(out.upgradeRecommended).toBeFalsy();
    }
  });

  // Review round 2 B2: the /api/health advisory treats a pre-release of the
  // floor as below it (SemVer), naming both versions; build metadata does not.
  it("E5b: a pre-release of the floor is hard-blocked by the health advisory", () => {
    const range = { minimum: PINNED_PI, recommended: PINNED_PI, maximum: null };
    const out = computeCompatibility(range, `${PINNED_PI}-beta.1`);
    expect(out.error).toContain(`${PINNED_PI}-beta.1`);
    expect(out.error).toContain(PINNED_PI);
    expect(computeCompatibility(range, `${PINNED_PI}+build.7`).error).toBeUndefined();
  });

  // Review round 3 B2: SemVer pre-release precedence, both orders.
  it("E5c: pre-release vs pre-release floors follow SemVer precedence", () => {
    const betaFloor = { minimum: "1.0.0-beta.1", recommended: "1.0.0", maximum: null };
    expect(computeCompatibility(betaFloor, "1.0.0-rc.1").error).toBeUndefined();
    expect(computeCompatibility(betaFloor, "1.0.0-alpha.9").error).toContain("1.0.0-alpha.9");
    expect(computePiBelowFloor("1.0.0-rc.1", "1.0.0-beta.1")).toBeNull();
    expect(computePiBelowFloor("1.0.0-alpha.9", "1.0.0-beta.1")).toEqual({ minimum: "1.0.0-beta.1" });
  });

  it("E6: the hint band is empty under lockstep while the branch stays reachable", () => {
    const range = { minimum: PINNED_PI, recommended: PINNED_PI, maximum: null };
    for (let minor = 78; minor <= 87; minor++) {
      const out = computeCompatibility(range, `0.${minor}.0`);
      expect(out.upgradeRecommended === true && out.error === undefined).toBe(false);
    }
    // The hint branch itself must still exist \u2014 a synthetic range drives it
    // (packages/server/src/__tests__/pi-version-skew-recommended-0-84.test.ts
    // stays untouched as the companion coverage).
    const synthetic = computeCompatibility(
      { minimum: "0.78.0", recommended: "0.84.1", maximum: null },
      "0.84.0",
    );
    expect(synthetic.error).toBeUndefined();
    expect(synthetic.upgradeRecommended).toBe(true);
  });

  it("E2: publishable peer ranges follow the 1.11.0 floor (optional, no upper bound)", () => {
    const pkgRoot = path.join(REPO_ROOT, "packages");
    const peers: Array<{ name: string; range: string }> = [];
    for (const dir of fs.readdirSync(pkgRoot)) {
      const pkgPath = path.join(pkgRoot, dir, "package.json");
      if (!fs.existsSync(pkgPath)) continue;
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8"));
      const range = pkg.peerDependencies?.["@earendil-works/pi-coding-agent"];
      if (range) peers.push({ name: dir, range });
    }
    // 10th: packages/untrusted-content-guard (change: add-untrusted-content-guard).
    // 11th: packages/path-containment-guard (change: add-path-containment-guard-extension).
    // 12th: packages/sim-extension (change: add-self-improvement-memory).
    // 13th: packages/codegraph-extension (change: add-codegraph-code-plane).
    // 14th: packages/context-manager (change: context-manager-kernel).
    // 15th: packages/ticket-cycle-extension (change: add-ticket-handling-tool).
    expect(peers.length).toBe(15);
    for (const { name, range } of peers) {
      expect(range, `${name} peer range must follow the floor`).toBe(`>=${PINNED_PI}`);
    }
  });

  it("X13: the resolved pi in node_modules satisfies the server dependency range", () => {
    const declared = String(serverPkg.dependencies["@earendil-works/pi-coding-agent"]);
    const resolvedPkg = path.join(
      REPO_ROOT,
      "packages/server/node_modules/@earendil-works/pi-coding-agent/package.json",
    );
    const hoistedPkg = path.join(
      REPO_ROOT,
      "node_modules/@earendil-works/pi-coding-agent/package.json",
    );
    // Resolve exactly as the server does: nested copy wins, else the hoisted one.
    const target = fs.existsSync(resolvedPkg) ? resolvedPkg : hoistedPkg;
    const resolved = JSON.parse(fs.readFileSync(target, "utf-8")).version as string;

    // `parseVersion` DISCARDS a prerelease suffix, so `0.84.1-rc.0` would
    // otherwise satisfy the numeric comparison below while actually sitting
    // BELOW stable `0.84.1` and outside `^0.84.1`. Reject it up front.
    expect(resolved, `resolved ${resolved} must not be a prerelease`).not.toMatch(/[-+]/);

    // Real semver range satisfaction (caret semantics differ below/above 1.0).
    expect(rangeIsSatisfiable(declared, resolved), `resolved ${resolved} vs declared ${declared}`).toBe(true);
  });
});

/**
 * A session running below the floor is flagged; the floor is the lockstep
 * `piCompatibility.minimum`. Unknown / unparseable versions raise no flag.
 * See change: update-pi-core-1-0-adopt-apis (test-plan #E5).
 */
describe("computePiBelowFloor — below-floor session flag (E5)", () => {
  // 1.9.1 vs 1.11.0: a two-digit minor compares as a number, not as text.
  // See change: update-pi-core-1-11-adopt-apis (test-plan #E2).
  it("flags 0.87.1, 1.8.0 and 1.9.1 against minimum 1.11.0, carrying the required version", () => {
    expect(computePiBelowFloor("0.87.1", "1.11.0")).toEqual({ minimum: "1.11.0" });
    expect(computePiBelowFloor("1.8.0", "1.11.0")).toEqual({ minimum: "1.11.0" });
    expect(computePiBelowFloor("1.9.1", "1.11.0")).toEqual({ minimum: "1.11.0" });
  });

  it("does not flag a session at the floor", () => {
    expect(computePiBelowFloor("1.11.0", "1.11.0")).toBe(null);
  });

  it("does not flag a session above the floor", () => {
    expect(computePiBelowFloor("1.11.1", "1.11.0")).toBe(null);
    expect(computePiBelowFloor("1.12.0", "1.11.0")).toBe(null);
  });

  it("does not flag an unreported version", () => {
    expect(computePiBelowFloor(undefined, "1.11.0")).toBe(null);
  });

  // Review B1: a pre-release of the floor is BELOW it (SemVer); build metadata is not.
  it("flags a pre-release of the floor and of earlier versions", () => {
    expect(computePiBelowFloor("1.0.0-beta.1", "1.0.0")).toEqual({ minimum: "1.0.0" });
    expect(computePiBelowFloor("0.99.9-rc.1", "1.0.0")).toEqual({ minimum: "1.0.0" });
  });

  it("does not flag build metadata at the floor or a pre-release above it", () => {
    expect(computePiBelowFloor("1.0.0+build.7", "1.0.0")).toBeNull();
    expect(computePiBelowFloor("1.0.1-rc.1", "1.0.0")).toBeNull();
  });

  it("does not flag an unparseable version", () => {
    expect(computePiBelowFloor("dev", "1.0.0")).toBeNull();
    expect(computePiBelowFloor("", "1.0.0")).toBeNull();
  });

  // Review round 2 B1: a numeric prefix with trailing junk is NOT a version.
  it("does not flag a malformed version with a numeric prefix", () => {
    // Review round 3 B1: empty identifiers and leading-zero numeric prerelease
    // identifiers are invalid SemVer too.
    for (const v of ["0.99.9garbage", "0.87.1.4", "0.87", "v0.87.1x", "0.87.1-", "0.87.1+", "0.99.9-.", "0.99.9-01", "0.99.9+.", "01.0.0"]) {
      expect(computePiBelowFloor(v, "1.0.0"), v).toBeNull();
    }
  });
});

describe("pi-version-skew", () => {
  beforeEach(() => {
    // Cache (formerly `_resetVersionSkewCache`) removed under change:
    // eliminate-electron-runtime-install (task 3.6) along with
    // updateBootstrapCompatibility. Tests now exercise pure helpers only.
  });

  describe("parseVersion", () => {
    it("parses simple x.y.z", () => {
      expect(parseVersion("1.2.3")).toEqual([1, 2, 3]);
    });
    it("parses with v prefix", () => {
      expect(parseVersion("v0.6.7")).toEqual([0, 6, 7]);
    });
    it("ignores pre-release suffix", () => {
      expect(parseVersion("0.6.7-beta.1")).toEqual([0, 6, 7]);
    });
    it("ignores build metadata", () => {
      expect(parseVersion("0.6.7+abc")).toEqual([0, 6, 7]);
    });
    it("returns null for non-numeric", () => {
      expect(parseVersion("latest")).toBeNull();
      expect(parseVersion("")).toBeNull();
    });
  });

  describe("compareVersions", () => {
    it("equal versions", () => {
      expect(compareVersions("0.6.7", "0.6.7")).toBe(0);
    });
    it("lower major", () => {
      expect(compareVersions("0.9.9", "1.0.0")).toBe(-1);
    });
    it("higher major", () => {
      expect(compareVersions("2.0.0", "1.9.9")).toBe(1);
    });
    it("lower minor", () => {
      expect(compareVersions("0.5.7", "0.6.0")).toBe(-1);
    });
    it("lower patch", () => {
      expect(compareVersions("0.6.6", "0.6.7")).toBe(-1);
    });
    it("unparseable sorts as equal (conservative)", () => {
      expect(compareVersions("latest", "0.6.7")).toBe(0);
    });
  });

  describe("isBelow / isAbove", () => {
    it("isBelow", () => {
      expect(isBelow("0.5.0", "0.6.7")).toBe(true);
      expect(isBelow("0.6.7", "0.6.7")).toBe(false);
      expect(isBelow("0.7.0", "0.6.7")).toBe(false);
    });
    it("isAbove with .x wildcard", () => {
      expect(isAbove("0.10.0", "0.9.x")).toBe(true);
      expect(isAbove("0.9.5", "0.9.x")).toBe(false);
      expect(isAbove("0.9.99998", "0.9.x")).toBe(false);
    });
    it("isAbove with concrete version", () => {
      expect(isAbove("1.0.1", "1.0.0")).toBe(true);
      expect(isAbove("1.0.0", "1.0.0")).toBe(false);
    });
  });

  describe("readPiCompatibility", () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-skew-"));
    });

    it("reads the field from a well-formed package.json", () => {
      const pkg = path.join(tmpDir, "package.json");
      fs.writeFileSync(
        pkg,
        JSON.stringify({ piCompatibility: { minimum: "1.0.0", recommended: "1.2.0", maximum: "2.x" } }),
      );
      expect(readPiCompatibility(pkg)).toEqual({
        minimum: "1.0.0",
        recommended: "1.2.0",
        maximum: "2.x",
      });
    });

    it("tolerates null maximum", () => {
      const pkg = path.join(tmpDir, "package.json");
      fs.writeFileSync(
        pkg,
        JSON.stringify({ piCompatibility: { minimum: "1.0.0", recommended: "1.2.0", maximum: null } }),
      );
      expect(readPiCompatibility(pkg).maximum).toBeNull();
    });

    it("falls back to defaults when field is missing", () => {
      const pkg = path.join(tmpDir, "package.json");
      fs.writeFileSync(pkg, JSON.stringify({ name: "something" }));
      expect(readPiCompatibility(pkg)).toEqual({
        minimum: "0.6.7",
        recommended: "0.6.7",
        maximum: null,
      });
    });

    it("falls back to defaults when file is unreadable", () => {
      expect(readPiCompatibility("/does/not/exist")).toEqual({
        minimum: "0.6.7",
        recommended: "0.6.7",
        maximum: null,
      });
    });
  });

  describe("computeCompatibility", () => {
    const range = { minimum: "0.6.7", recommended: "0.6.7", maximum: null };

    it("returns range unchanged when pi is not yet installed", () => {
      expect(computeCompatibility(range, undefined)).toEqual({ ...range, current: undefined });
    });

    it("flags upgradeRecommended when below minimum", () => {
      const out = computeCompatibility(range, "0.5.0");
      expect(out.current).toBe("0.5.0");
      expect(out.upgradeRecommended).toBe(true);
    });

    it("sets error naming both versions when below minimum", () => {
      const out = computeCompatibility(
        { minimum: "0.78.0", recommended: "0.78.0", maximum: null },
        "0.74.2",
      );
      expect(out.error).toBeTruthy();
      expect(out.error).toContain("0.74.2");
      expect(out.error).toContain("0.78.0");
    });

    it("leaves error absent at or above minimum", () => {
      expect(
        computeCompatibility({ minimum: "0.5.0", recommended: "0.6.7", maximum: null }, "0.6.0").error,
      ).toBeUndefined();
      expect(computeCompatibility(range, "0.6.7").error).toBeUndefined();
    });

    it("leaves error absent when pi is unresolvable", () => {
      expect(computeCompatibility(range, undefined).error).toBeUndefined();
    });

    it("flags upgradeRecommended when below recommended (but >= minimum)", () => {
      const out = computeCompatibility(
        { minimum: "0.5.0", recommended: "0.6.7", maximum: null },
        "0.6.0",
      );
      expect(out.upgradeRecommended).toBe(true);
    });

    it("no upgrade flag when at or above recommended", () => {
      const out = computeCompatibility(range, "0.6.7");
      expect(out.upgradeRecommended).toBeUndefined();
      expect(out.upgradeDashboard).toBeUndefined();
    });

    it("flags upgradeDashboard when above maximum", () => {
      const out = computeCompatibility(
        { minimum: "0.6.7", recommended: "0.6.7", maximum: "0.9.x" },
        "0.10.0",
      );
      expect(out.upgradeDashboard).toBe(true);
    });
  });

  // See change: warn-pi-version-skew-in-cli.
  describe("readCurrentPiVersion (realpath symlinks)", () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-skew-realpath-"));
    });

    function stubRegistry(resolvedPath: string): ToolRegistry {
      return {
        resolve: (name: string): Resolution => ({
          ok: true,
          name,
          path: resolvedPath,
          source: "system",
          tried: [],
          resolvedAt: Date.now(),
        }),
      } as unknown as ToolRegistry;
    }

    it("npm-global symlinked bin launcher resolves to the real package.json", () => {
      // Simulate ~/.nvm/.../bin/pi → ../lib/node_modules/@earendil-works/pi-coding-agent/dist/cli.js
      const nodeRoot = path.join(tmpDir, "node-install");
      const binDir = path.join(nodeRoot, "bin");
      const pkgDir = path.join(nodeRoot, "lib", "node_modules", "@earendil-works", "pi-coding-agent");
      const distDir = path.join(pkgDir, "dist");
      fs.mkdirSync(binDir, { recursive: true });
      fs.mkdirSync(distDir, { recursive: true });
      fs.writeFileSync(path.join(distDir, "cli.js"), "// stub");
      fs.writeFileSync(
        path.join(pkgDir, "package.json"),
        JSON.stringify({ name: "@earendil-works/pi-coding-agent", version: "0.74.0" }),
      );
      // The bad path (what old code computed) must NOT exist.
      // That is: nodeRoot/package.json. We leave it absent.

      const binLink = path.join(binDir, "pi");
      // relative symlink matches npm's install layout.
      fs.symlinkSync(
        path.relative(binDir, path.join(distDir, "cli.js")),
        binLink,
      );

      const registry = stubRegistry(binLink);
      expect(readCurrentPiVersion(registry)).toBe("0.74.0");
    });

    // E16 — the registry fallback is scope-agnostic: any `*/pi-coding-agent`
    // manifest behind the `pi` bin is read. See change: drop-mariozechner-pi-fork.
    it("non-symlinked path is a no-op under realpath", () => {
      const pkgDir = path.join(tmpDir, "pkg");
      const distDir = path.join(pkgDir, "dist");
      fs.mkdirSync(distDir, { recursive: true });
      const cli = path.join(distDir, "cli.js");
      fs.writeFileSync(cli, "// stub");
      fs.writeFileSync(
        path.join(pkgDir, "package.json"),
        JSON.stringify({ name: "@other/pi-coding-agent", version: "0.69.0" }),
      );
      const registry = stubRegistry(cli);
      expect(readCurrentPiVersion(registry)).toBe("0.69.0");
    });

    it("dangling symlink returns undefined", () => {
      const link = path.join(tmpDir, "dangling-pi");
      fs.symlinkSync(path.join(tmpDir, "does-not-exist", "cli.js"), link);
      const registry = stubRegistry(link);
      expect(readCurrentPiVersion(registry)).toBeUndefined();
    });
  });
});

describe("below-floor pi fails closed on --no-mcp (spawn-scope-no-mcp X1)", () => {
  it("a pi whose parser predates --no-mcp reports it as an unknown option (exit-1 path)", async () => {
    // Locate the installed pi (nearest node_modules up the tree), then import its arg parser
    // by absolute path (the package exports map hides deep imports).
    let pkgDir = "";
    for (let dir = REPO_ROOT; ; dir = path.dirname(dir)) {
      const candidate = path.join(dir, "node_modules/@earendil-works/pi-coding-agent");
      if (fs.existsSync(path.join(candidate, "package.json"))) {
        pkgDir = candidate;
        break;
      }
      if (dir === path.dirname(dir)) throw new Error("installed pi-coding-agent not found");
    }
    const dist = path.join(pkgDir, "dist");
    const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf-8")) as { version: string };
    const { parseArgs } = (await import(pathToFileURL(path.join(dist, "cli", "args.js")).href)) as {
      parseArgs: (argv: string[]) => { unknownFlags: Map<string, string | boolean> };
    };
    const parsed = parseArgs(["--mode", "rpc", "--no-mcp"]);
    if (isBelow(pkg.version, "1.0.4")) {
      // Baseline: the flag is unclaimed → pi's services layer turns it into an
      // `Unknown option: --no-mcp` error diagnostic and main exits 1.
      expect(parsed.unknownFlags.has("no-mcp")).toBe(true);
    } else {
      // Floor raised: pi claims the flag itself.
      expect(parsed.unknownFlags.has("no-mcp")).toBe(false);
    }
  });
});
