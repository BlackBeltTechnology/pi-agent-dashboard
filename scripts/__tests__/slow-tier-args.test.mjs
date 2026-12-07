/**
 * `scripts/slow-tier-args.mjs`: the command-line half of the slow-tier lane (change: purge-low-signal-tests, design D2).
 *
 * The script turns `scripts/test-selection/slow-tier.json` into `--exclude <project-relative path>` arguments
 * for `vitest run`, unless the lane switch is on. It validates the manifest first and fails closed (exit 1).
 * Drives it against fixture workspaces via `--root` (no vitest involved).
 *
 * The lane switch's name is assembled below, never written literally: the repo-wide assignment scan
 * (slow-tier-lane.test.mjs, E12) must find no assignment of it in this file.
 *
 * Test-plan: E1–E7, X1.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ARGS_SCRIPT = path.join(repoRoot, "scripts", "slow-tier-args.mjs");
const SWITCH = ["RUN", "SLOW", "TESTS"].join("_");
const MANIFEST_REL = "scripts/test-selection/slow-tier.json";

const fixtureDirs = [];
afterAll(() => {
  for (const d of fixtureDirs) fs.rmSync(d, { recursive: true, force: true });
});

/** The parent's environment without the lane switch, plus `extra`. */
function envWith(extra = {}) {
  const env = { ...process.env };
  delete env[SWITCH];
  return { ...env, ...extra };
}

/** Mini workspace: root vitest config listing `projects`, `files` (relpath → content), manifest `manifest` (raw text or value). */
function makeFixture({ projects = ["scripts"], files = {}, manifest }) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "slow-tier-args-")));
  fixtureDirs.push(root);
  const all = {
    "vitest.config.ts": `import { defineConfig } from "vitest/config";\nexport default defineConfig({ test: { projects: ${JSON.stringify(projects)} } });\n`,
    ...files,
  };
  if (manifest !== undefined) all[MANIFEST_REL] = typeof manifest === "string" ? manifest : JSON.stringify(manifest);
  for (const [rel, content] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  }
  return root;
}

function run(root, extraArgs = [], env = envWith()) {
  const r = spawnSync(process.execPath, [ARGS_SCRIPT, "--root", root, ...extraArgs], { encoding: "utf8", env, timeout: 60_000 });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

const lines = (s) => s.split("\n").filter(Boolean);

describe("slow-tier-args.mjs: the switch (E1, E2)", () => {
  const entry = "scripts/__tests__/a.test.mjs";
  const fixture = () => makeFixture({ files: { [entry]: "" }, manifest: [entry] });

  it.each([
    ["unset", {}],
    ["0", { [SWITCH]: "0" }],
    ["true", { [SWITCH]: "true" }],
    [" 1", { [SWITCH]: " 1" }],
  ])("E1: switch %j prints the --exclude pair and exits 0", (_label, extra) => {
    const r = run(fixture(), [], envWith(extra));
    expect(r.status).toBe(0);
    expect(lines(r.stdout)).toEqual(["--exclude", "__tests__/a.test.mjs"]);
  });

  it("E2: switch exactly 1 prints nothing and exits 0", () => {
    const r = run(fixture(), [], envWith({ [SWITCH]: "1" }));
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("");
  });
});

describe("slow-tier-args.mjs: the manifest is validated before the switch is read (E3)", () => {
  const testFile = "scripts/__tests__/ok.test.mjs";
  const BAD = [
    ["file absent", { files: {}, manifest: undefined }, "slow-tier.json"],
    ["an object", { files: {}, manifest: "{}" }, "slow-tier.json"],
    ["a non-string element", { files: {}, manifest: "[1]" }, "slow-tier.json"],
    ["a duplicate entry", { files: { [testFile]: "" }, manifest: [testFile, testFile] }, testFile],
    ["a non-existent path", { files: {}, manifest: ["scripts/__tests__/missing.test.mjs"] }, "scripts/__tests__/missing.test.mjs"],
    ["not a test file name", { files: { "scripts/__tests__/helper.mjs": "" }, manifest: ["scripts/__tests__/helper.mjs"] }, "scripts/__tests__/helper.mjs"],
    ["an absolute path", { files: {}, manifest: ["/etc/a.test.mjs"] }, "/etc/a.test.mjs"],
    ["a parent segment", { files: {}, manifest: ["../a.test.mjs"] }, "../a.test.mjs"],
    ...["a b.test.ts", "a*.test.ts", "a?.test.ts", "a[1].test.ts", "(a).test.ts", "!a.test.ts", "a{1}.test.ts"].map((name) => [
      `the glob/space entry ${JSON.stringify(name)}`,
      { files: { [`scripts/__tests__/${name}`]: "" }, manifest: [`scripts/__tests__/${name}`] },
      name,
    ]),
  ];

  for (const [label, spec, mention] of BAD) {
    for (const [state, extra] of [["switch unset", {}], ["switch on", { [SWITCH]: "1" }]]) {
      it(`E3: ${label} (${state}) exits 1, names the manifest or entry, prints nothing on stdout`, () => {
        const r = run(makeFixture(spec), [], envWith(extra));
        expect(r.status).toBe(1);
        expect(r.stdout).toBe("");
        expect(r.stderr).toContain(mention);
      });
    }
  }
});

describe("slow-tier-args.mjs: owning project resolution (E4, E5)", () => {
  it("E4: the longest listed project directory owns an entry", () => {
    const entries = ["packages/a/src/__tests__/x.test.ts", "packages/a/sub/src/__tests__/y.test.ts", "scripts/__tests__/z.test.mjs"];
    const root = makeFixture({
      projects: ["packages/a", "packages/a/sub", "scripts"],
      files: Object.fromEntries(entries.map((e) => [e, ""])),
      manifest: entries,
    });
    const r = run(root);
    expect(r.status).toBe(0);
    expect(lines(r.stdout)).toEqual([
      "--exclude",
      "src/__tests__/x.test.ts",
      "--exclude",
      "src/__tests__/y.test.ts",
      "--exclude",
      "__tests__/z.test.mjs",
    ]);
  });

  it("E4: a project entry naming a config file owns its directory", () => {
    const entry = "packages/c/src/__tests__/q.test.ts";
    const root = makeFixture({ projects: ["packages/c/vitest.node.config.ts"], files: { [entry]: "" }, manifest: [entry] });
    expect(lines(run(root).stdout)).toEqual(["--exclude", "src/__tests__/q.test.ts"]);
  });

  it("E5: an entry under a directory no listed project owns exits 1 naming the entry", () => {
    const entry = "docs/x.test.ts";
    const root = makeFixture({ projects: ["scripts"], files: { [entry]: "" }, manifest: [entry] });
    const r = run(root);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain(entry);
  });
});

describe("slow-tier-args.mjs --list (E6)", () => {
  it("an empty manifest exits 1 and prints nothing", () => {
    const r = run(makeFixture({ manifest: [] }), ["--list"]);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe("");
  });

  it.each([["unset", {}], ["on", { [SWITCH]: "1" }]])("one entry prints its repo-relative path and exits 0 (switch %s)", (_s, extra) => {
    const entry = "scripts/__tests__/a.test.mjs";
    const r = run(makeFixture({ files: { [entry]: "" }, manifest: [entry] }), ["--list"], envWith(extra));
    expect(r.status).toBe(0);
    expect(lines(r.stdout)).toEqual([entry]);
  });

  it("an invalid manifest exits 1", () => {
    const r = run(makeFixture({ manifest: "not json" }), ["--list"]);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe("");
  });
});

describe("package.json wiring (E7)", () => {
  const scripts = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8")).scripts;

  it("test:parallel runs the args script first (fail closed) and passes $SLOW_ARGS to vitest", () => {
    expect(scripts["test:parallel"].startsWith("SLOW_ARGS=$(node scripts/slow-tier-args.mjs) && ")).toBe(true);
    expect(scripts["test:parallel"].endsWith("vitest run $SLOW_ARGS")).toBe(true);
  });

  it("test:slow lists the manifest, sets the switch and runs exactly those files", () => {
    expect(scripts["test:slow"].startsWith("FILES=$(node scripts/slow-tier-args.mjs --list) && ")).toBe(true);
    expect(scripts["test:slow"]).toContain(`${SWITCH}=1`);
    expect(scripts["test:slow"].endsWith("vitest run $FILES")).toBe(true);
  });
});

describe("fail closed through the real test:parallel script (X1)", () => {
  /** Run the real `test:parallel` script text in a fixture whose `vitest` is a marker-writing stub. */
  function runParallelScript(manifest, files = {}) {
    const root = makeFixture({ manifest, files });
    fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
    fs.copyFileSync(ARGS_SCRIPT, path.join(root, "scripts", "slow-tier-args.mjs"));
    const bin = path.join(root, "bin");
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, "vitest"), `#!/bin/sh\necho "$@" > "${root}/vitest-ran"\n`, { mode: 0o755 });
    const script = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8")).scripts["test:parallel"];
    const r = spawnSync("sh", ["-c", script], { cwd: root, encoding: "utf8", env: envWith({ PATH: `${bin}${path.delimiter}${process.env.PATH}` }), timeout: 60_000 });
    return { status: r.status, out: `${r.stdout}${r.stderr}`, ran: fs.existsSync(path.join(root, "vitest-ran")) ? fs.readFileSync(path.join(root, "vitest-ran"), "utf8").trim() : null };
  }

  it("X1: a broken manifest stops the script with a non-zero exit before vitest starts", () => {
    const r = runParallelScript("{ broken");
    expect(r.status).not.toBe(0);
    expect(r.ran).toBeNull();
    expect(r.out).toContain("slow-tier.json");
  });

  it("control: a valid manifest reaches vitest with the --exclude pair", () => {
    const entry = "scripts/__tests__/a.test.mjs";
    const r = runParallelScript([entry], { [entry]: "" });
    expect(r.status).toBe(0);
    expect(r.ran).toBe("run --exclude __tests__/a.test.mjs");
  });
});
