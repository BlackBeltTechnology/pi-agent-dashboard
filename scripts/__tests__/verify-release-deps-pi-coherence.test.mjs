/**
 * pi pin coherence gate: the single-source pi-version pins (server dep
 * range, `piCompatibility.minimum`, `piCompatibility.recommended`, the
 * docker/Dockerfile global-install pin, the pnpm-workspace.yaml override, and
 * the checker's own `minVersion`) MUST resolve to one normalized version.
 * Drives the exported checkPiPinCoherence fn with fixtures (importing the
 * module must not run the CLI).
 *
 * See change: update-pi-core-0-85-adopt-apis (test-plan #E1/#E2/#E3).
 * update-pi-core-1-0-adopt-apis widens the governed set to the pi-ai / pi-tui
 * overrides plus every `@earendil-works` pi peer lower bound and devDependency
 * range in the root + packages/* manifests (test-plan #E4).
 * update-pi-core-1-5-adopt-apis moves the lockstep to 1.5.0 (test-plan #E4, #E5,
 * #E6, #E8). update-pi-core-1-6-adopt-apis moves it to 1.6.0 (test-plan #E4, #E5).
 * update-pi-core-1-7-adopt-apis moves it to 1.7.0 (test-plan #E4, #E5).
 * update-pi-core-1-8-adopt-apis moves it to 1.8.0 (test-plan #E1).
 * update-pi-core-1-11-adopt-apis moves it to 1.11.0 and governs pi-agent-core (test-plan #E1).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkPiPinCoherence, checkPiRangeShapes, piManifests } from "../verify-release-deps.mjs";

const V = "1.11.0";
const serverPkg = (dep, recommended, minimum = recommended) => ({
  dependencies: { "@earendil-works/pi-coding-agent": dep },
  piCompatibility: { recommended, minimum },
});
const dockerfile = (pin) =>
  `RUN npm install -g @earendil-works/pi-coding-agent@${pin} openspec \\`;
const workspace = (pin, { ai = pin, tui = pin, core = pin } = {}) =>
  "overrides:\n" +
  `  "@earendil-works/pi-coding-agent": ${pin}\n` +
  `  "@earendil-works/pi-ai": ${ai}\n` +
  `  "@earendil-works/pi-tui": ${tui}\n` +
  (core === null ? "" : `  "@earendil-works/pi-agent-core": ${core}\n`);
const check = (pkg, dock, ws, checker = V, manifests) =>
  checkPiPinCoherence(pkg, dock, ws, checker, manifests);
const manifest = (path, pkg) => ({ path, pkg });
const peerPkg = (range, devRange) => ({
  peerDependencies: { "@earendil-works/pi-coding-agent": range },
  peerDependenciesMeta: { "@earendil-works/pi-coding-agent": { optional: true } },
  ...(devRange ? { devDependencies: { "@earendil-works/pi-tui": devRange } } : {}),
});

describe("checkPiPinCoherence — six governed pins", () => {
  it("E8: coherent six-pin fixture passes", () => {
    expect(check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V))).toBeNull();
  });

  it("E10: differing syntaxes for the same version pass (normalized compare)", () => {
    // ^0.85.1 / ~0.85.1 / 0.85.1 / @0.85.1 all floor to 0.85.1
    expect(check(serverPkg(`~${V}`, V), dockerfile(V), workspace(V))).toBeNull();
  });

  it("E9: a drifted recommended fails and names it", () => {
    const err = check(serverPkg(`^${V}`, "0.84.4"), dockerfile(V), workspace(V));
    expect(err).toBeTruthy();
    expect(err).toContain("drift");
    expect(err).toContain("piCompatibility.recommended");
  });

  it("E9b: a drifted Dockerfile pin fails and names it", () => {
    const err = check(serverPkg(`^${V}`, V), dockerfile("0.84.4"), workspace(V));
    expect(err).toBeTruthy();
    expect(err).toContain("docker/Dockerfile");
  });

  it("E3: a lagging minimum fails and names it specifically", () => {
    const err = check(serverPkg(`^${V}`, V, "0.78.0"), dockerfile(V), workspace(V));
    expect(err).toBeTruthy();
    expect(err).toContain("piCompatibility.minimum");
    expect(err).toContain("0.78.0");
  });

  it("a stale pnpm-workspace override fails and names it", () => {
    const err = check(serverPkg(`^${V}`, V), dockerfile(V), workspace("0.84.4"));
    expect(err).toBeTruthy();
    expect(err).toContain("pnpm-workspace.yaml overrides");
  });

  it("a stale checker minVersion fails and names it", () => {
    const err = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V), "0.84.4");
    expect(err).toBeTruthy();
    expect(err).toContain("verify-release-deps.mjs minVersion");
  });

  it("missing a governed pin is reported", () => {
    expect(check(serverPkg(`^${V}`, V), "no pin here", workspace(V))).toContain("missing");
    expect(check(serverPkg(`^${V}`, V), dockerfile(V), "no override here")).toContain("missing");
  });

  it("E4: a drifted pi-tui override fails and names it", () => {
    const err = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V, { tui: "0.98.0" }));
    expect(err).toBeTruthy();
    expect(err).toContain("pnpm-workspace.yaml overrides @earendil-works/pi-tui");
    expect(err).not.toContain("overrides @earendil-works/pi-ai");
  });

  it("E4: a missing pi-ai override is reported", () => {
    const ws = `overrides:\n  "@earendil-works/pi-coding-agent": ${V}\n  "@earendil-works/pi-tui": ${V}\n`;
    const err = check(serverPkg(`^${V}`, V), dockerfile(V), ws);
    expect(err).toContain("missing");
    expect(err).toContain("@earendil-works/pi-ai");
  });

  it("E4: coherent manifests (peer lower bounds + devDeps) pass", () => {
    const manifests = [
      manifest("package.json", peerPkg(`>=${V}`, `^${V}`)),
      manifest("packages/a/package.json", peerPkg(`>=${V}`)),
    ];
    expect(check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V), V, manifests)).toBeNull();
  });

  it("E4: a drifted peer lower bound fails naming exactly that manifest", () => {
    const manifests = [
      manifest("package.json", peerPkg(`>=${V}`)),
      manifest("packages/a/package.json", peerPkg(">=0.86.1")),
    ];
    const err = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V), V, manifests);
    expect(err).toBeTruthy();
    expect(err).toContain("packages/a/package.json peerDependencies.@earendil-works/pi-coding-agent");
    // only the drifted manifest is named, not the coherent root one
    expect(err.match(/peerDependencies\./g)).toHaveLength(1);
  });

  it("E4: a drifted pi devDependency fails naming the manifest", () => {
    const manifests = [manifest("packages/b/package.json", peerPkg(`>=${V}`, "^0.86.1"))];
    const err = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V), V, manifests);
    expect(err).toContain("packages/b/package.json devDependencies.@earendil-works/pi-tui");
  });

  // update-pi-core-1-1-adopt-apis (test-plan #E2): the 1.0.0 → 1.1.0 lockstep move —
  // each pin left on the old floor is drift, named at exactly its own location.
  it("E2 (1.1): a pin left on 1.0.0 is drift naming exactly that location", () => {
    const tui = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V, { tui: "1.0.0" }));
    expect(tui).toContain("pnpm-workspace.yaml overrides @earendil-works/pi-tui");
    expect(tui).not.toContain("overrides @earendil-works/pi-ai");

    const peer = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V), V, [
      manifest("packages/a/package.json", peerPkg(">=1.0.0")),
    ]);
    expect(peer).toContain("packages/a/package.json peerDependencies.@earendil-works/pi-coding-agent");

    const min = check(serverPkg(`^${V}`, V, "1.0.0"), dockerfile(V), workspace(V));
    expect(min).toContain("piCompatibility.minimum");
    expect(min).toContain("1.0.0");
  });

  // update-pi-core-1-3-adopt-apis (test-plan #E2): the 1.1.0 → 1.3.0 lockstep move —
  // each pin left on the old floor is drift, named at exactly its own location.
  it("E2 (1.3): a pin left on 1.1.0 is drift naming exactly that location", () => {
    const tui = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V, { tui: "1.1.0" }));
    expect(tui).toContain("pnpm-workspace.yaml overrides @earendil-works/pi-tui");
    expect(tui).not.toContain("overrides @earendil-works/pi-ai");

    const peer = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V), V, [
      manifest("packages/a/package.json", peerPkg(">=1.1.0")),
    ]);
    expect(peer).toContain("packages/a/package.json peerDependencies.@earendil-works/pi-coding-agent");

    const min = check(serverPkg(`^${V}`, V, "1.1.0"), dockerfile(V), workspace(V));
    expect(min).toContain("piCompatibility.minimum");
    expect(min).toContain("1.1.0");
  });

  // update-pi-core-1-6-adopt-apis (test-plan #E4): the 1.5.0 → 1.6.0 lockstep
  // move — each pin left on 1.5.0 is drift, named at exactly its own location.
  it("E4 (1.6): a pin left on 1.5.0 is drift naming exactly that location", () => {
    const peer = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V), V, [
      manifest("packages/kb-extension/package.json", peerPkg(">=1.5.0")),
    ]);
    expect(peer).toContain("packages/kb-extension/package.json peerDependencies.@earendil-works/pi-coding-agent");

    const dev = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V), V, [
      manifest("packages/b/package.json", peerPkg(`>=${V}`, "^1.5.0")),
    ]);
    expect(dev).toContain("packages/b/package.json devDependencies.@earendil-works/pi-tui");

    const dock = check(serverPkg(`^${V}`, V), dockerfile("1.5.0"), workspace(V));
    expect(dock).toContain("docker/Dockerfile");

    const tui = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V, { tui: "1.5.0" }));
    expect(tui).toContain("pnpm-workspace.yaml overrides @earendil-works/pi-tui");
    expect(tui).not.toContain("overrides @earendil-works/pi-ai");

    const checker = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V), "1.5.0");
    expect(checker).toContain("verify-release-deps.mjs minVersion");

    const min = check(serverPkg(`^${V}`, V, "1.5.0"), dockerfile(V), workspace(V));
    expect(min).toContain("piCompatibility.minimum");
    expect(min).toContain("1.5.0");
  });

  // update-pi-core-1-8-adopt-apis (test-plan #E1): the 1.7.0 → 1.8.0 lockstep
  // move — each pin left on 1.7.0 is drift, named at exactly its own location.
  it("E1 (1.8): a pin left on 1.7.0 is drift naming exactly that location", () => {
    const peer = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V), V, [
      manifest("packages/kb-extension/package.json", peerPkg(">=1.7.0")),
    ]);
    expect(peer).toContain("packages/kb-extension/package.json peerDependencies.@earendil-works/pi-coding-agent");

    const dep = check(serverPkg("^1.7.0", V), dockerfile(V), workspace(V));
    expect(dep).toContain('server dep ("1.7.0")');

    const dock = check(serverPkg(`^${V}`, V), dockerfile("1.7.0"), workspace(V));
    expect(dock).toContain("docker/Dockerfile");

    const checker = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V), "1.7.0");
    expect(checker).toContain("verify-release-deps.mjs minVersion");

    const min = check(serverPkg(`^${V}`, V, "1.7.0"), dockerfile(V), workspace(V));
    expect(min).toContain("piCompatibility.minimum");
    expect(min).toContain("1.7.0");
    expect(min).toContain(V);
  });

  // update-pi-core-1-11-adopt-apis (test-plan #E1): pi-agent-core joins the
  // governed set — override, peer and devDependency — and the floor is 1.11.0.
  it("E1 (1.11): pi-agent-core is governed and a lagging minimum is drift", () => {
    expect(check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V))).toBeNull();

    const newer = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V, { core: "1.12.0" }));
    expect(newer).toContain('overrides @earendil-works/pi-agent-core ("1.12.0")');
    expect(newer).not.toContain("overrides @earendil-works/pi-ai");

    const absent = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V, { core: null }));
    expect(absent).toContain("missing");
    expect(absent).toContain("overrides @earendil-works/pi-agent-core");

    const stalePeer = [
      manifest("packages/context-manager/package.json", {
        peerDependencies: { "@earendil-works/pi-agent-core": ">=1.8.0" },
        peerDependenciesMeta: { "@earendil-works/pi-agent-core": { optional: true } },
      }),
    ];
    const label = "packages/context-manager/package.json peerDependencies.@earendil-works/pi-agent-core";
    expect(check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V), V, stalePeer)).toContain(label);
    expect(checkPiRangeShapes(stalePeer, V)).toEqual([expect.stringContaining(label)]);

    const min = check(serverPkg(`^${V}`, V, "1.8.0"), dockerfile(V), workspace(V));
    expect(min).toContain('piCompatibility.minimum ("1.8.0")');
  });

  // update-pi-core-1-7-adopt-apis (test-plan #E4): the 1.6.0 → 1.7.0 lockstep
  // move — each pin left on 1.6.0 is drift, named at exactly its own location.
  it("E4 (1.7): a pin left on 1.6.0 is drift naming exactly that location", () => {
    const peer = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V), V, [
      manifest("packages/kb-extension/package.json", peerPkg(">=1.6.0")),
    ]);
    expect(peer).toContain("packages/kb-extension/package.json peerDependencies.@earendil-works/pi-coding-agent");

    const dev = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V), V, [
      manifest("packages/b/package.json", peerPkg(`>=${V}`, "^1.6.0")),
    ]);
    expect(dev).toContain("packages/b/package.json devDependencies.@earendil-works/pi-tui");

    const dock = check(serverPkg(`^${V}`, V), dockerfile("1.6.0"), workspace(V));
    expect(dock).toContain("docker/Dockerfile");

    const tui = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V, { tui: "1.6.0" }));
    expect(tui).toContain("pnpm-workspace.yaml overrides @earendil-works/pi-tui");
    expect(tui).not.toContain("overrides @earendil-works/pi-ai");

    const checker = check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V), "1.6.0");
    expect(checker).toContain("verify-release-deps.mjs minVersion");

    const min = check(serverPkg(`^${V}`, V, "1.6.0"), dockerfile(V), workspace(V));
    expect(min).toContain("piCompatibility.minimum");
    expect(min).toContain("1.6.0");
  });

  // test-plan #E5: the server dependency is `^<minimum>`; the stale spec pin
  // `^1.0.0` is drift naming the server dependency range.
  it("E5 (1.6): a server dependency left at ^1.0.0 is drift", () => {
    expect(check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V))).toBeNull();
    const err = check(serverPkg("^1.0.0", V), dockerfile(V), workspace(V));
    expect(err).toBeTruthy();
    expect(err).toContain('server dep ("1.0.0")');
  });

  // test-plan #E6: the extension's new pi-ai devDependency follows the floor.
  it("E6 (1.6): the extension pi-ai devDependency is governed (^<floor>)", () => {
    const extPkg = (devRange) => ({
      peerDependencies: { "@earendil-works/pi-ai": `>=${V}` },
      peerDependenciesMeta: { "@earendil-works/pi-ai": { optional: true } },
      devDependencies: { "@earendil-works/pi-ai": devRange },
    });
    const ok = [manifest("packages/extension/package.json", extPkg(`^${V}`))];
    expect(check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V), V, ok)).toBeNull();
    const bad = [manifest("packages/extension/package.json", extPkg("^1.3.0"))];
    expect(check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V), V, bad)).toContain(
      "packages/extension/package.json devDependencies.@earendil-works/pi-ai",
    );
  });

  it("ungoverned pi-coding-agent scopes are not governed here", () => {
    const pkg = {
      ...peerPkg(`>=${V}`),
      devDependencies: { "@other/pi-coding-agent": ">=0.80.10" },
    };
    const manifests = [manifest("packages/c/package.json", pkg)];
    expect(check(serverPkg(`^${V}`, V), dockerfile(V), workspace(V), V, manifests)).toBeNull();
  });
});

/**
 * test-plan E28 — the gate is what actually holds the repo's OWN pins
 * together at HEAD, not just synthetic fixtures.
 *
 * The floor asserted here is `1.11.0` rather than an exact equality: the
 * requirement is "`^1.11.0` or later, and every other pin agrees", so a later
 * lockstep bump must NOT have to edit this test. What it forbids is a pin below
 * the floor or any disagreement between the governed surfaces.
 * See change: delegate-provider-oauth-to-pi-ai (D3), update-pi-core-1-0-adopt-apis.
 */
describe("repo HEAD — governed pins agree at or above the 1.11.0 floor", () => {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");
  const FLOOR = "1.11.0";

  const serverPkg = JSON.parse(read("packages/server/package.json"));
  const dockerfileText = read("docker/Dockerfile");
  const workspaceYamlText = read("pnpm-workspace.yaml");
  const checkerText = read("scripts/verify-release-deps.mjs");

  const checkerPin = checkerText.match(
    /dep:\s*"@earendil-works\/pi-coding-agent"[\s\S]*?minVersion:\s*"([^"]+)"/,
  )?.[1];

  const floorOf = (value) => String(value ?? "").match(/(\d+\.\d+\.\d+)/)?.[1];

  it("the coherence gate passes on the real tree (incl. every manifest)", () => {
    expect(
      checkPiPinCoherence(
        serverPkg,
        dockerfileText,
        workspaceYamlText,
        checkerPin,
        piManifests(repoRoot),
      ),
    ).toBeNull();
  });

  it("every governed pin resolves at or above the floor", () => {
    const dockerPin = dockerfileText.match(
      /@earendil-works\/pi-coding-agent@(\S+)/,
    )?.[1];
    const overridePin = workspaceYamlText.match(
      /^\s*"@earendil-works\/pi-coding-agent":\s*(\S+)/m,
    )?.[1];

    const pins = {
      "server dep": serverPkg.dependencies["@earendil-works/pi-coding-agent"],
      "piCompatibility.minimum": serverPkg.piCompatibility.minimum,
      "piCompatibility.recommended": serverPkg.piCompatibility.recommended,
      "docker/Dockerfile": dockerPin,
      "pnpm-workspace.yaml override": overridePin,
      "verify-release-deps.mjs minVersion": checkerPin,
    };

    for (const [name, value] of Object.entries(pins)) {
      const floor = floorOf(value);
      expect(floor, `${name} must declare a version`).toBeTruthy();
      expect(
        floor.localeCompare(FLOOR, undefined, { numeric: true }) >= 0,
        `${name} = "${value}" is below the ${FLOOR} floor`,
      ).toBe(true);
    }
  });

  // test-plan #E8: after `pnpm install` the tree resolves exactly ONE copy of
  // each pi package at the floor, and the release-age exclusions follow it.
  it("E8: the installed tree resolves one pi copy each at the floor", () => {
    const names = ["pi-coding-agent", "pi-ai", "pi-tui", "pi-schema"];
    const found = {};
    const record = (scopeDir) => {
      for (const name of names) {
        const pj = path.join(scopeDir, name, "package.json");
        if (fs.existsSync(pj)) (found[name] ??= []).push(JSON.parse(fs.readFileSync(pj, "utf8")).version);
      }
    };
    const subdirs = (dir) =>
      fs.existsSync(dir)
        ? fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith("."))
        : [];
    // `node_modules/<pkg>` and `node_modules/@scope/<pkg>`, each with a nested `node_modules`.
    const packageDirs = (nm) =>
      subdirs(nm).flatMap((ent) => {
        const full = path.join(nm, ent.name);
        if (ent.name === "@earendil-works") record(full);
        return ent.name.startsWith("@") ? subdirs(full).map((s) => path.join(full, s.name)) : [full];
      });
    const walk = (nm, depth) => {
      if (depth > 6) return;
      for (const pkg of packageDirs(nm)) walk(path.join(pkg, "node_modules"), depth + 1);
    };
    walk(path.join(repoRoot, "node_modules"), 0);
    for (const pkg of fs.readdirSync(path.join(repoRoot, "packages"))) {
      walk(path.join(repoRoot, "packages", pkg, "node_modules"), 0);
    }
    for (const name of ["pi-coding-agent", "pi-ai", "pi-tui", "pi-schema"]) {
      expect(found[name], `@earendil-works/${name} copies`).toEqual([FLOOR]);
    }
    const exclude = workspaceYamlText.split("minimumReleaseAgeExclude:")[1] ?? "";
    expect(exclude).toContain(`'@earendil-works/pi-schema@${FLOOR}'`);
    expect(exclude).not.toMatch(/@earendil-works\/[\w-]+@1\.5\.0/);
  });

  it("the checker reaches the coherence gate at all (not vacuous)", () => {
    // A drifted fixture MUST fail, so a green run above cannot be vacuous.
    const drifted = checkPiPinCoherence(
      { ...serverPkg, piCompatibility: { ...serverPkg.piCompatibility, minimum: "0.78.0" } },
      dockerfileText,
      workspaceYamlText,
      checkerPin,
    );
    expect(drifted).toBeTruthy();
    expect(drifted).toContain("piCompatibility.minimum");
  });
});
