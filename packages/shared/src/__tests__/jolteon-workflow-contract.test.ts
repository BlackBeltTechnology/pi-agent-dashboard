/**
 * Repo-lint: Jolteon runtime release workflow
 * (change: add-sculta-modelling, design D6; test-plan #E73, #E74).
 *
 * WHY. `.github/workflows/jolteon-runtime.yml` builds a third-party binary
 * (wrong-nebula/jolteon) from a dispatch input and publishes it as a GitHub
 * Release of THIS repository. Three things must hold:
 *   - no dispatch input: the upstream commit is a literal in the reviewed file (`env.UPSTREAM_SHA` = the
 *     checkout `ref`), checked as 40-hex before the upstream checkout;
 *   - the build covers exactly the dashboard runtime targets, on the same
 *     native runners as `_runtime-asset.yml` (static musl on Linux), with no
 *     cache and no `shell:` key (Windows legs run in the default pwsh);
 *   - the release never becomes "latest" and never overwrites: `publish` is
 *     the only `contents: write` job, re-hashes every archive against its
 *     `.sha512`, refuses an existing release, then
 *     `gh release create --prerelease --latest=false`.
 *
 * The checkers are pure functions over the parsed YAML; every rule has a
 * mutated copy of the real file that must fail. The packer
 * (`scripts/pack-jolteon.mjs`) is exercised directly for the SHA / version /
 * tag rules and the archive + `.sha512` round trip.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import url from "node:url";
import zlib from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

const here = path.dirname(url.fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(here, "..", "..", "..", "..");
const WORKFLOWS_DIR = path.join(REPO_ROOT, ".github", "workflows");
const JOLTEON_FILE = "jolteon-runtime.yml";
const RUNTIME_ASSET_FILE = "_runtime-asset.yml";
const UPSTREAM_REPO = "wrong-nebula/jolteon";
const CACHE_KEYS = ["cache", "enable-cache", "bundler-cache", "cache-from", "cache-to"];
const SHA_PIN = /@[0-9a-f]{40}$/;

// ── types + helpers ─────────────────────────────────────────────────────────

type Step = { name?: string; uses?: string; run?: string; if?: string; env?: Record<string, unknown>; with?: Record<string, unknown>; [k: string]: unknown };
type Job = { permissions?: unknown; needs?: string | string[]; strategy?: any; steps?: Step[]; [k: string]: unknown };
type Wf = { on?: any; permissions?: unknown; jobs?: Record<string, Job>; [k: string]: unknown };
type Target = { platform: string; arch: string };

interface PackModule {
  SHA_RE: RegExp;
  VERSION_RE: RegExp;
  checkSha(sha: string | undefined): string;
  deriveVersion(cargoToml: string, sha: string): string;
  releaseTag(version: string): string;
  assetName(version: string, platform: string, arch: string): string;
  pack(opts: { src: string; target: string; platform: string; arch: string; notices: string; out: string; version: string }): { archive: string; checksum: string };
  verifyDir(dir: string, targets: readonly Target[]): { version: string; tag: string; files: string[] };
}

let TARGETS: readonly Target[] = [];
let packer: PackModule;
beforeAll(async () => {
  const lib = await import(url.pathToFileURL(path.join(REPO_ROOT, "scripts", "lib", "runtime-release.mjs")).href);
  TARGETS = lib.RUNTIME_ASSET_TARGETS as Target[];
  packer = (await import(url.pathToFileURL(path.join(REPO_ROOT, "scripts", "pack-jolteon.mjs")).href)) as PackModule;
});

const readWf = (file: string): Wf => parseYaml(fs.readFileSync(path.join(WORKFLOWS_DIR, file), "utf8")) as Wf;
const clone = <T>(v: T): T => structuredClone(v);
const stepsOf = (job: Job | undefined): Step[] => (Array.isArray(job?.steps) ? job!.steps! : []);
const label = (s: Step, i: number) => `steps[${i}]${[s.name, s.uses].filter(Boolean).length ? ` (${[s.name, s.uses].filter(Boolean).join(" · ")})` : ""}`;
const runOf = (s: Step): string => (typeof s.run === "string" ? s.run : "");
const writeGrants = (p: unknown): string[] => {
  if (typeof p === "string") return p === "write-all" ? ["write-all"] : [];
  if (p && typeof p === "object") return Object.entries(p as Record<string, unknown>).filter(([, v]) => v === "write").map(([k]) => `${k}: write`);
  return [];
};
/** `{platform-arch → os}` of a job's `strategy.matrix.include`. */
const matrixRows = (job: Job | undefined): Record<string, any>[] => (Array.isArray(job?.strategy?.matrix?.include) ? job!.strategy.matrix.include : []);
const pairKey = (r: { platform?: unknown; arch?: unknown }) => `${r.platform}-${r.arch}`;
/** Every path in `node` whose key is `key`. */
function keyPaths(node: unknown, key: string, at = "$"): string[] {
  if (Array.isArray(node)) return node.flatMap((v, i) => keyPaths(v, key, `${at}[${i}]`));
  if (node && typeof node === "object")
    return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) => [...(k === key ? [`${at}.${k}`] : []), ...keyPaths(v, key, `${at}.${k}`)]);
  return [];
}
const nonEmpty = (v: unknown): boolean => !(v === undefined || v === null || v === false || (typeof v === "string" && v.trim() === ""));
const cacheHits = (file: string, wf: Wf): string[] => {
  const out: string[] = [];
  for (const [jobName, job] of Object.entries(wf.jobs ?? {}))
    stepsOf(job).forEach((s, i) => {
      if (typeof s.uses === "string" && /^actions\/cache(\/|@)/.test(s.uses)) out.push(`${file} job ${jobName} ${label(s, i)}: uses ${s.uses}`);
      for (const k of CACHE_KEYS) if (nonEmpty(s.with?.[k])) out.push(`${file} job ${jobName} ${label(s, i)}: with.${k}`);
    });
  return out;
};

// ── checkers ────────────────────────────────────────────────────────────────

/** #E73 — trigger, input hygiene, matrix, toolchain, no cache, no `shell:`. */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one linear list of #E73 contract rules, each appending its own violation.
function checkJolteonBuild(wf: Wf, runtimeAsset: Wf, targets: readonly Target[]): string[] {
  const v: string[] = [];
  const f = JOLTEON_FILE;

  // trigger: workflow_dispatch only, no inputs (the built commit is reviewed, never typed at dispatch)
  const on = wf.on;
  const triggers = on && typeof on === "object" ? Object.keys(on) : [String(on)];
  if (JSON.stringify(triggers) !== JSON.stringify(["workflow_dispatch"])) v.push(`${f}: must trigger on workflow_dispatch only (got ${JSON.stringify(triggers)})`);
  const inputs = Object.keys(on?.workflow_dispatch?.inputs ?? {});
  if (inputs.length) v.push(`${f}: workflow_dispatch must declare no input (got ${JSON.stringify(inputs)})`);
  if (/\b(inputs|github\.event)\./.test(JSON.stringify(wf))) v.push(`${f}: must not reference dispatch inputs or event data`);

  // permissions: top-level exactly {contents: read}
  if (JSON.stringify(wf.permissions) !== JSON.stringify({ contents: "read" })) v.push(`${f}: top-level permissions must equal exactly {contents: read}`);

  // no `shell:` anywhere (steps, job defaults, workflow defaults)
  for (const p of keyPaths(wf, "shell")) v.push(`${f}: \`shell:\` key at ${p} (Windows legs must use the default shell)`);

  // no cache anywhere, here or in _runtime-asset.yml
  v.push(...cacheHits(f, wf), ...cacheHits(RUNTIME_ASSET_FILE, runtimeAsset));

  const build = wf.jobs?.build;
  if (!build) return [...v, `${f}: no \`build\` job`];

  // matrix = RUNTIME_ASSET_TARGETS, on the _runtime-asset.yml runners
  const rows = matrixRows(build);
  const want = new Map(matrixRows(runtimeAsset.jobs?.build).map((r) => [pairKey(r), r.os]));
  const got = new Map(rows.map((r) => [pairKey(r), r.os]));
  const targetKeys = targets.map(pairKey).sort();
  if (JSON.stringify([...got.keys()].sort()) !== JSON.stringify(targetKeys))
    v.push(`${f} job build: matrix pairs ${JSON.stringify([...got.keys()].sort())} differ from RUNTIME_ASSET_TARGETS ${JSON.stringify(targetKeys)}`);
  for (const [k, runner] of got)
    if (want.get(k) !== runner) v.push(`${f} job build: ${k} runs on ${runner}, ${RUNTIME_ASSET_FILE} uses ${want.get(k)}`);
  for (const r of rows)
    if (r.platform === "linux" && !/^(x86_64|aarch64)-unknown-linux-musl$/.test(String(r.target))) v.push(`${f} job build: linux target ${r.target} is not a static musl target`);

  // one literal commit: workflow env = checkout ref, never overridden, 40-hex check before the checkout
  const steps = stepsOf(build);
  const check = steps.findIndex((s) => /pack-jolteon\.mjs check-sha\b/.test(runOf(s)));
  const upstream = steps.findIndex((s) => String(s.uses).startsWith("actions/checkout") && s.with?.repository === UPSTREAM_REPO);
  if (check < 0) v.push(`${f} job build: no 40-hex UPSTREAM_SHA check step`);
  if (upstream < 0) v.push(`${f} job build: no checkout of ${UPSTREAM_REPO}`);
  const sha = (wf as { env?: Record<string, unknown> }).env?.UPSTREAM_SHA;
  if (typeof sha !== "string" || !/^[0-9a-f]{40}$/.test(sha)) v.push(`${f}: env.UPSTREAM_SHA must be a literal 40-hex commit (got ${JSON.stringify(sha)})`);
  if (upstream >= 0 && steps[upstream].with?.ref !== sha) v.push(`${f} job build: the ${UPSTREAM_REPO} checkout ref must be the literal env.UPSTREAM_SHA commit (got ${JSON.stringify(steps[upstream].with?.ref)})`);
  for (const [jobName, job] of Object.entries(wf.jobs ?? {}))
    if ("UPSTREAM_SHA" in ((job as { env?: object }).env ?? {}) || stepsOf(job).some((s) => "UPSTREAM_SHA" in (s.env ?? {}))) v.push(`${f} job ${jobName}: must not override UPSTREAM_SHA`);
  if (check >= 0 && upstream >= 0 && check > upstream) v.push(`${f} job build: UPSTREAM_SHA check (steps[${check}]) runs after the ${UPSTREAM_REPO} checkout (steps[${upstream}])`);

  // toolchain + node pins
  const rust = steps.find((s) => String(s.uses).startsWith("dtolnay/rust-toolchain"));
  if (!rust || !SHA_PIN.test(String(rust.uses)) || String(rust.with?.toolchain) !== "1.100.1") v.push(`${f} job build: dtolnay/rust-toolchain must be pinned by full commit SHA with toolchain 1.100.1`);
  const node = steps.find((s) => String(s.uses).startsWith("actions/setup-node"));
  if (!node || !SHA_PIN.test(String(node.uses)) || String(node.with?.["node-version"]) !== "26") v.push(`${f} job build: actions/setup-node must be pinned by SHA with node-version 26`);

  // build, notices, pack, upload
  const cargo = steps.find((s) => /cargo build --release --locked --bin jolteon --target \$\{\{ matrix\.target \}\}/.test(runOf(s)));
  if (!cargo) v.push(`${f} job build: no \`cargo build --release --locked --bin jolteon --target \${{ matrix.target }}\` step`);
  else if (String((cargo.env as any)?.MACOSX_DEPLOYMENT_TARGET ?? (build as any).env?.MACOSX_DEPLOYMENT_TARGET) !== "13.0") v.push(`${f} job build: cargo build must set MACOSX_DEPLOYMENT_TARGET=13.0`);
  if (!steps.some((s) => /cargo about generate\b.*THIRD-PARTY-LICENSES\.html/.test(runOf(s)))) v.push(`${f} job build: no \`cargo about generate\` → THIRD-PARTY-LICENSES.html step`);
  if (!steps.some((s) => /node scripts\/pack-jolteon\.mjs pack\b/.test(runOf(s)))) v.push(`${f} job build: no \`node scripts/pack-jolteon.mjs pack\` step`);
  if (!steps.some((s) => String(s.uses).startsWith("actions/upload-artifact"))) v.push(`${f} job build: archives are not uploaded as workflow artifacts`);
  return v;
}

/** #E74 — the publish job: sole writer, re-hash, refuse existing, prerelease + not latest. */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one linear list of #E74 contract rules, each appending its own violation.
function checkJolteonPublish(wf: Wf): string[] {
  const v: string[] = [];
  const f = JOLTEON_FILE;
  for (const [jobName, job] of Object.entries(wf.jobs ?? {})) {
    const grants = writeGrants(job.permissions ?? wf.permissions);
    if (jobName === "publish") {
      if (JSON.stringify(grants) !== JSON.stringify(["contents: write"])) v.push(`${f} job publish: must grant exactly contents: write (got ${JSON.stringify(grants)})`);
    } else if (grants.length) v.push(`${f} job ${jobName}: only publish may hold a write scope (got ${JSON.stringify(grants)})`);
  }
  const publish = wf.jobs?.publish;
  if (!publish) return [...v, `${f}: no \`publish\` job`];
  const needs = Array.isArray(publish.needs) ? publish.needs : [publish.needs];
  if (!needs.includes("build")) v.push(`${f} job publish: must need build`);

  const steps = stepsOf(publish);
  const verify = steps.findIndex((s) => /node scripts\/pack-jolteon\.mjs verify\b/.test(runOf(s)));
  const refuse = steps.findIndex((s) => /gh release view\b/.test(runOf(s)) && /exit 1\b/.test(runOf(s)));
  const create = steps.findIndex((s) => /gh release create\b/.test(runOf(s)));
  if (verify < 0) v.push(`${f} job publish: no step re-hashing each archive against its .sha512 (pack-jolteon.mjs verify)`);
  if (refuse < 0) v.push(`${f} job publish: no step failing when the release already exists`);
  if (create < 0) return [...v, `${f} job publish: no \`gh release create\` step`];
  if (verify > create) v.push(`${f} job publish: .sha512 re-check runs after gh release create`);
  if (refuse > create) v.push(`${f} job publish: existing-release refusal runs after gh release create`);
  const cmd = runOf(steps[create]);
  if (!/(^|\s)--prerelease(\s|$)/.test(cmd)) v.push(`${f} job publish: gh release create lacks --prerelease`);
  if (!/(^|\s)--latest=false(\s|$)/.test(cmd)) v.push(`${f} job publish: gh release create lacks --latest=false`);
  const tag = String(steps[create].env?.TAG ?? "");
  if (!/^\$\{\{\s*steps\.verify\.outputs\.tag\s*\}\}$/.test(tag) || !/"\$TAG"/.test(cmd)) v.push(`${f} job publish: gh release create must use the verified tag via env TAG (got ${JSON.stringify(tag)})`);
  if (verify >= 0 && steps[verify].id !== "verify") v.push(`${f} job publish: the verify step must have id: verify`);
  return v;
}

// ── tar reader (test-only) ──────────────────────────────────────────────────

function tarMembers(gz: Buffer): { name: string; mode: number; data: Buffer }[] {
  const buf = zlib.gunzipSync(gz);
  const out: { name: string; mode: number; data: Buffer }[] = [];
  for (let off = 0; off + 512 <= buf.length; ) {
    const h = buf.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const str = (a: number, b: number) => h.subarray(a, b).toString("utf8").replace(/\0.*$/s, "");
    const size = Number.parseInt(str(124, 136).trim() || "0", 8);
    out.push({ name: str(0, 100), mode: Number.parseInt(str(100, 108).trim(), 8), data: Buffer.from(buf.subarray(off + 512, off + 512 + size)) });
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

const CARGO_TOML = '[workspace]\nmembers = ["crates/jolteon-cli"]\n\n[workspace.package]\nversion = "0.1.0"\nedition = "2021"\nlicense = "MIT"\n';
const SHA = "211fdc43be42782a6597f5432a77b14f6e5b5b29";

function fakeUpstream(root: string, opts: { ofl?: boolean; targets: { target: string; platform: string }[] }) {
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, "Cargo.toml"), CARGO_TOML);
  fs.writeFileSync(path.join(root, "LICENSE"), "MIT License\n");
  if (opts.ofl) {
    fs.mkdirSync(path.join(root, "assets", "fonts"), { recursive: true });
    fs.writeFileSync(path.join(root, "assets", "fonts", "OFL.txt"), "SIL OPEN FONT LICENSE Version 1.1\n");
  }
  for (const t of opts.targets) {
    const dir = path.join(root, "target", t.target, "release");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, t.platform === "win32" ? "jolteon.exe" : "jolteon"), `bin-${t.target}`);
  }
  fs.writeFileSync(path.join(root, "THIRD-PARTY-LICENSES.html"), "<html></html>\n");
}

const TRIPLE: Record<string, string> = {
  "darwin-arm64": "aarch64-apple-darwin",
  "darwin-x64": "x86_64-apple-darwin",
  "linux-x64": "x86_64-unknown-linux-musl",
  "linux-arm64": "aarch64-unknown-linux-musl",
  "win32-x64": "x86_64-pc-windows-msvc",
};

// ── tests ───────────────────────────────────────────────────────────────────

const real = () => readWf(JOLTEON_FILE);
const runtimeAsset = () => readWf(RUNTIME_ASSET_FILE);
const mutate = (fn: (wf: any) => void): Wf => {
  const wf = clone(real());
  fn(wf);
  return wf;
};
const buildStep = (wf: any, re: RegExp): any => wf.jobs.build.steps.find((s: Step) => re.test(runOf(s)));
const publishStep = (wf: any, re: RegExp): any => wf.jobs.publish.steps.find((s: Step) => re.test(runOf(s)));

describe("jolteon-runtime.yml — build contract (#E73)", () => {
  it("real file passes", () => {
    expect(checkJolteonBuild(real(), runtimeAsset(), TARGETS)).toEqual([]);
  });

  it("_runtime-asset.yml carries no cache key and covers RUNTIME_ASSET_TARGETS", () => {
    const ra = runtimeAsset();
    expect(cacheHits(RUNTIME_ASSET_FILE, ra)).toEqual([]);
    expect(matrixRows(ra.jobs?.build).map(pairKey).sort()).toEqual(TARGETS.map(pairKey).sort());
  });

  it("(a) a dropped matrix pair fails", () => {
    const vs = checkJolteonBuild(mutate((wf) => wf.jobs.build.strategy.matrix.include.pop()), runtimeAsset(), TARGETS);
    expect(vs.some((m) => m.includes("differ from RUNTIME_ASSET_TARGETS"))).toBe(true);
  });

  it("(b) a changed runner fails", () => {
    const vs = checkJolteonBuild(
      mutate((wf) => (wf.jobs.build.strategy.matrix.include.find((r: any) => r.platform === "darwin" && r.arch === "x64").os = "macos-14")),
      runtimeAsset(),
      TARGETS,
    );
    expect(vs.some((m) => m.includes("darwin-x64 runs on macos-14"))).toBe(true);
  });

  it("(c) a dispatch input, a non-literal or differing commit, or an override fails", () => {
    const ra = runtimeAsset();
    const upstream = (wf: any) => wf.jobs.build.steps.find((s: Step) => s.with?.repository === UPSTREAM_REPO);
    const has = (fn: (wf: any) => void, text: string) => expect(checkJolteonBuild(mutate(fn), ra, TARGETS).some((m) => m.includes(text)), text).toBe(true);
    has((wf) => (wf.on.workflow_dispatch = { inputs: { upstream_sha: { type: "string" } } }), "must declare no input");
    has((wf) => (upstream(wf).with.ref = "${{ inputs.upstream_sha }}"), "must not reference dispatch inputs");
    has((wf) => (upstream(wf).with.ref = "main"), "checkout ref must be the literal");
    has((wf) => (wf.env.UPSTREAM_SHA = "main"), "must be a literal 40-hex commit");
    has((wf) => (buildStep(wf, /check-sha/).env = { UPSTREAM_SHA: "main" }), "must not override UPSTREAM_SHA");
  });

  it("(d) a `shell:` key fails", () => {
    const vs = checkJolteonBuild(mutate((wf) => (buildStep(wf, /check-sha/).shell = "bash")), runtimeAsset(), TARGETS);
    expect(vs.some((m) => m.includes("`shell:` key"))).toBe(true);
    const vd = checkJolteonBuild(mutate((wf) => (wf.defaults = { run: { shell: "bash" } })), runtimeAsset(), TARGETS);
    expect(vd.some((m) => m.includes("$.defaults.run.shell"))).toBe(true);
  });

  it("the 40-hex check must precede the upstream checkout", () => {
    const vs = checkJolteonBuild(
      mutate((wf) => {
        const steps = wf.jobs.build.steps;
        const i = steps.findIndex((s: Step) => /check-sha/.test(runOf(s)));
        steps.push(steps.splice(i, 1)[0]);
      }),
      runtimeAsset(),
      TARGETS,
    );
    expect(vs.some((m) => m.includes("runs after the wrong-nebula/jolteon checkout"))).toBe(true);
  });

  it("a second trigger, a write top-level or a non-musl Linux target fails", () => {
    const ra = runtimeAsset();
    expect(checkJolteonBuild(mutate((wf) => (wf.on.push = { branches: ["develop"] })), ra, TARGETS).some((m) => m.includes("workflow_dispatch only"))).toBe(true);
    expect(checkJolteonBuild(mutate((wf) => (wf.permissions = { contents: "write" })), ra, TARGETS).some((m) => m.includes("{contents: read}"))).toBe(true);
    expect(
      checkJolteonBuild(mutate((wf) => (wf.jobs.build.strategy.matrix.include.find((r: any) => r.platform === "linux").target = "x86_64-unknown-linux-gnu")), ra, TARGETS).some((m) =>
        m.includes("not a static musl target"),
      ),
    ).toBe(true);
  });

  it("a cache on any step fails", () => {
    const vs = checkJolteonBuild(
      mutate((wf) => (wf.jobs.build.steps.find((s: Step) => String(s.uses).startsWith("actions/setup-node")).with.cache = "pnpm")),
      runtimeAsset(),
      TARGETS,
    );
    expect(vs.some((m) => m.includes("job build") && m.includes("with.cache"))).toBe(true);
  });
});

describe("jolteon-runtime.yml — publish contract (#E74)", () => {
  it("real file passes; publish is the only contents: write job", () => {
    expect(checkJolteonPublish(real())).toEqual([]);
  });

  it("dropping --latest=false fails", () => {
    const vs = checkJolteonPublish(mutate((wf) => (publishStep(wf, /gh release create/).run = runOf(publishStep(wf, /gh release create/)).replace(/\s*--latest=false/, ""))));
    expect(vs).toContain(`${JOLTEON_FILE} job publish: gh release create lacks --latest=false`);
  });

  it("dropping --prerelease fails", () => {
    const vs = checkJolteonPublish(mutate((wf) => (publishStep(wf, /gh release create/).run = runOf(publishStep(wf, /gh release create/)).replace(/\s*--prerelease/, ""))));
    expect(vs).toContain(`${JOLTEON_FILE} job publish: gh release create lacks --prerelease`);
  });

  it("dropping the existing-release refusal fails", () => {
    const vs = checkJolteonPublish(mutate((wf) => (wf.jobs.publish.steps = wf.jobs.publish.steps.filter((s: Step) => !/gh release view/.test(runOf(s))))));
    expect(vs.some((m) => m.includes("failing when the release already exists"))).toBe(true);
  });

  it("dropping the .sha512 re-check fails", () => {
    const vs = checkJolteonPublish(mutate((wf) => (wf.jobs.publish.steps = wf.jobs.publish.steps.filter((s: Step) => !/pack-jolteon\.mjs verify/.test(runOf(s))))));
    expect(vs.some((m) => m.includes(".sha512"))).toBe(true);
  });

  it("a second write-scoped job fails", () => {
    const vs = checkJolteonPublish(mutate((wf) => (wf.jobs.build.permissions = { contents: "write" })));
    expect(vs.some((m) => m.includes("job build: only publish may hold a write scope"))).toBe(true);
  });
});

describe("scripts/pack-jolteon.mjs — SHA, version, tag, archives (#E73, #E74)", () => {
  it("checkSha accepts only a full lowercase 40-hex commit", () => {
    expect(packer.checkSha(SHA)).toBe(SHA);
    for (const bad of ["main", SHA.slice(0, 7), SHA.slice(0, 39), SHA.toUpperCase(), `${SHA}\n`, "", undefined]) expect(() => packer.checkSha(bad as string)).toThrow();
  });

  it("version = <crate version>-g<sha7>; tag jolteon-runtime-<version>, never with '+'", () => {
    const version = packer.deriveVersion(CARGO_TOML, SHA);
    expect(version).toBe("0.1.0-g211fdc4");
    expect(packer.releaseTag(version)).toBe("jolteon-runtime-0.1.0-g211fdc4");
    expect(packer.VERSION_RE.source).toBe("^[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.]+)?-g[0-9a-f]{7}$");
    expect(() => packer.deriveVersion(CARGO_TOML.replace('"0.1.0"', '"0.1.0+meta"'), SHA)).toThrow();
    expect(() => packer.releaseTag("0.1.0+meta-g211fdc4")).toThrow();
    expect(packer.deriveVersion('[package]\nname = "x"\nversion = "1.2.3-rc.1"\n', SHA)).toBe("1.2.3-rc.1-g211fdc4");
  });

  it("packs every target, verifyDir re-hashes them; tamper and missing target fail; OFL.txt only when upstream ships one", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jolteon-pack-"));
    try {
      const src = path.join(tmp, "upstream");
      const out = path.join(tmp, "dist");
      const legs = TARGETS.map((t) => ({ ...t, target: TRIPLE[pairKey(t)] }));
      fakeUpstream(src, { ofl: true, targets: legs });
      const version = packer.deriveVersion(CARGO_TOML, SHA);
      for (const t of legs) {
        const { archive, checksum } = packer.pack({ src, target: t.target, platform: t.platform, arch: t.arch, notices: path.join(src, "THIRD-PARTY-LICENSES.html"), out, version });
        expect(path.basename(archive)).toBe(packer.assetName(version, t.platform, t.arch));
        expect(path.basename(archive)).toBe(`jolteon-${version}-${t.platform}-${t.arch}.tar.gz`);
        expect(checksum).toBe(`${archive}.sha512`);
        const members = tarMembers(fs.readFileSync(archive));
        const exe = t.platform === "win32" ? "jolteon.exe" : "jolteon";
        expect(members.map((m) => m.name)).toEqual([exe, "LICENSE", "OFL.txt", "THIRD-PARTY-LICENSES.html"]);
        expect(members[0].mode).toBe(0o755);
        expect(members[0].data.toString()).toBe(`bin-${t.target}`);
        expect(members[2].data.toString()).toContain("SIL OPEN FONT LICENSE");
      }
      expect(packer.verifyDir(out, TARGETS)).toMatchObject({ version, tag: `jolteon-runtime-${version}` });

      // tamper one archive byte → verifyDir fails naming it
      const victim = path.join(out, packer.assetName(version, "linux", "x64"));
      const bytes = fs.readFileSync(victim);
      bytes[bytes.length - 1] ^= 0xff;
      fs.writeFileSync(victim, bytes);
      expect(() => packer.verifyDir(out, TARGETS)).toThrow(/linux-x64/);

      // a missing target fails
      fs.rmSync(victim);
      fs.rmSync(`${victim}.sha512`);
      expect(() => packer.verifyDir(out, TARGETS)).toThrow(/linux-x64/);

      // an upstream without a font licence packs without OFL.txt (Jolteon 211fdc4 ships no font)
      const bare = path.join(tmp, "bare");
      fakeUpstream(bare, { ofl: false, targets: [legs[0]] });
      const bareOut = packer.pack({ src: bare, target: legs[0].target, platform: legs[0].platform, arch: legs[0].arch, notices: path.join(bare, "THIRD-PARTY-LICENSES.html"), out: path.join(tmp, "dist2"), version });
      const bareExe = legs[0].platform === "win32" ? "jolteon.exe" : "jolteon";
      expect(tarMembers(fs.readFileSync(bareOut.archive)).map((m) => m.name)).toEqual([bareExe, "LICENSE", "THIRD-PARTY-LICENSES.html"]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
