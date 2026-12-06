#!/usr/bin/env node
/**
 * assert-bundled-bash-resolvable.mjs — build-time proof that the SHIPPED
 * pi-coding-agent resolves the SHIPPED bundled bash.exe on Windows.
 *
 * Why: pi's getShellConfig() (bash tool, `!`, `!cmd`) resolves only a file named
 * `bash.exe` — `%ProgramFiles%\Git\bin\bash.exe`, then the first `where bash.exe`
 * hit. On a host without Git for Windows it silently picks the WSL launcher in
 * System32. The bundle therefore ships `usr/bin/bash.exe` (copy of sh.exe) and the
 * spawn PATH puts `usr/bin` ahead of System32 (windowsBashSource "bundled").
 * This gate proves it against the real artifacts, never a re-implementation of
 * the PATH logic (a replica can pass while production differs, cf. #720).
 *
 * What it does (win32 only; exit 0 elsewhere):
 *   1. Loads `normalizeEnvPathKey`, `ensureWindowsSystemPath`,
 *      `ensureBundledGitOnPath`, `resolvePiShell` from the SHIPPED shared source
 *      via the bundle's jiti, and pi's `getShellConfig` via `import()` of the
 *      shipped pi dist.
 *   2. Builds the child env in `buildSpawnEnv` order: inherited env, PATH key
 *      normalised, `ProgramFiles*` + `ProgramW6432` pointed at an empty dir (no Git for Windows),
 *      a stub host dir holding a `bash.exe` on PATH (deterministic stand-in for a
 *      host shell, independent of what the runner ships), then the two helpers.
 *   3. Runs a child Node (cwd = empty temp dir, so `where.exe`'s cwd-first search
 *      finds nothing) twice:
 *        bashSource "bundled" → pi's shell MUST equal the bundle's usr\bin\bash.exe
 *        bashSource "host"    → pi's shell MUST equal the stub's bash.exe
 *      and in both the shipped `resolvePiShell` replica MUST agree with pi. The
 *      replica runs pi's git-on-PATH step through the shipped `probeGitShellPath`
 *      (`git var GIT_SHELL_PATH`); the bundled git reports its own root, which has
 *      no `bin\bash.exe`, so that step yields nothing in both runs. The runner's
 *      host Git stays on the inherited PATH: if git ever reported a PATH-derived
 *      `sh.exe`, the host run would leave the stub and go red.
 *   3b. A third run, "git-on-path": no bundled-git helper, `ProgramFiles*` still
 *      masked, PATH = `<GitRoot>\cmd` ; stub ; inherited PATH minus host-Git /
 *      `sh` / `bash` dirs (System32 kept) ; `<GitRoot>\usr\bin`. `<GitRoot>` is
 *      derived from the runner Git's `cmd\git.exe` hit and its `GIT_SHELL_PATH`.
 *      Only pi's git-on-PATH step reaches `<GitRoot>\bin\bash.exe` there; pi and
 *      the replica MUST both pick it. No usable runner Git FAILS the leg.
 *   4. Exec checks only when the target arch equals the runner arch (the
 *      win32-arm64 leg builds on an x64 runner and cannot execute arm64 binaries):
 *        bundled run → `echo "$BASH_VERSION"; set -o` through pi's returned shell:
 *                      non-empty version and `posix … off`.
 *        host run    → bundled git still works with usr\bin last: `git --version`
 *                      and a commit through a `#!/bin/sh` pre-commit hook.
 *
 * Env: GIT_TARGET_ARCH (x64|arm64, default process.arch);
 *      BUNDLE_RESOURCES_DIR (default <electron>/resources — tests point it at a
 *      bundle copy with usr/bin/bash.exe deleted to prove the gate goes red).
 *
 * Node-native, no shell (no `shell: bash` on Windows runners).
 * See change: fix-windows-bundled-bash-exe (design D4), sync-pi-shell-git-on-path
 * (design D4: probe wiring, git-on-path run).
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ELECTRON_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SELF = fileURLToPath(import.meta.url);

/** Normalise a Windows path for comparison: backslashes, no trailing sep, lower-case. */
export function normWin(p) {
  return String(p ?? "")
    .replace(/\//g, "\\")
    .replace(/\\+$/, "")
    .toLowerCase();
}

/** Layout of the shipped bundle under `resourcesDir`. Pure. */
export function bundleLayout(resourcesDir) {
  const server = path.join(resourcesDir, "server");
  const nm = path.join(server, "node_modules");
  const platformDir = path.join(nm, "@blackbelt-technology", "pi-dashboard-shared", "src", "platform");
  return {
    gitDir: path.join(resourcesDir, "git"),
    serverPkg: path.join(server, "package.json"),
    jitiDir: path.join(nm, "jiti"),
    piEntry: path.join(nm, "@earendil-works", "pi-coding-agent", "dist", "index.js"),
    platformDir,
    helpers: {
      envPathKey: path.join(platformDir, "env-path-key.ts"),
      windowsPath: path.join(platformDir, "ensure-windows-path.ts"),
      bundledGit: path.join(platformDir, "ensure-bundled-git.ts"),
      resolvePiShell: path.join(platformDir, "resolve-pi-shell.ts"),
      gitShellPathProbe: path.join(platformDir, "git-shell-path-probe.ts"),
    },
  };
}

function fail(message) {
  console.error(`\u2717 assert-bundled-bash-resolvable: ${message}`);
  process.exit(1);
}

async function loadShared(layout) {
  for (const [what, p] of [
    ["jiti", layout.jitiDir],
    ["pi entry", layout.piEntry],
    ...Object.entries(layout.helpers),
  ]) {
    if (!existsSync(p)) fail(`bundle layout changed — update gate. Missing ${what}: ${p}`);
  }
  const require = createRequire(layout.serverPkg);
  const { createJiti } = require("jiti");
  const jiti = createJiti(import.meta.url, { interopDefault: true });
  return {
    normalizeEnvPathKey: (await jiti.import(layout.helpers.envPathKey)).normalizeEnvPathKey,
    ensureWindowsSystemPath: (await jiti.import(layout.helpers.windowsPath)).ensureWindowsSystemPath,
    ensureBundledGitOnPath: (await jiti.import(layout.helpers.bundledGit)).ensureBundledGitOnPath,
    resolvePiShell: (await jiti.import(layout.helpers.resolvePiShell)).resolvePiShell,
    probeGitShellPath: (await jiti.import(layout.helpers.gitShellPathProbe)).probeGitShellPath,
  };
}

/** pi's `GIT_FOR_WINDOWS_SHELL_SUFFIX` (`usr\bin\sh.exe`). */
const GIT_SHELL_SUFFIX = path.win32.join("usr", "bin", "sh.exe");

/**
 * The runner's own Git for Windows root, for the git-on-path run. Pure (I/O injected).
 * Probes the first `where git.exe` hit in a `cmd` dir (only the `cmd` launcher's
 * output was measured), derives `<root>` exactly as pi does (trailing `\` kept) and
 * requires `<root>cmd\git.exe` to be that hit and `<root>bin\bash.exe` to exist.
 * Any failure calls `fail` (exits the gate) — never a silent skip.
 */
export function locateRunnerGit({ whereHits, probe, exists, fail: failWith }) {
  const w = path.win32;
  const hit = whereHits.find((h) => w.basename(w.dirname(h)).toLowerCase() === "cmd");
  if (!hit) return failWith(`[git-on-path] no Git for Windows cmd\\git.exe on the runner PATH (where git.exe: ${JSON.stringify(whereHits)})`);
  const out = probe(hit);
  if (out === null) return failWith(`[git-on-path] git var GIT_SHELL_PATH failed for ${hit} (non-zero exit, timeout or launch failure; Git >= 2.47 needed)`);
  const gitShell = w.normalize(out.trim());
  if (!gitShell.toLowerCase().endsWith(`\\${GIT_SHELL_SUFFIX}`)) {
    return failWith(`[git-on-path] unexpected GIT_SHELL_PATH output from ${hit}: ${JSON.stringify(out)}`);
  }
  const root = gitShell.slice(0, -GIT_SHELL_SUFFIX.length);
  if (normWin(w.join(root, "cmd", "git.exe")) !== normWin(hit)) {
    return failWith(`[git-on-path] GIT_SHELL_PATH root ${root} is not the probed ${hit}'s install`);
  }
  const bash = w.join(root, "bin", "bash.exe");
  if (!exists(bash)) return failWith(`[git-on-path] runner Git has no ${bash}`);
  return root;
}

/**
 * Env of the git-on-path run. Pure. One `PATH` key; `ProgramFiles*` masked; no
 * bundled-git vars; PATH = `<root>cmd` ; stub ; inherited minus dirs holding
 * `git.exe` / `sh.exe` / `bash.exe` (except `<SystemRoot>\System32`) ; `<root>usr\bin`.
 */
export function gitOnPathEnv({ inheritedEnv, gitRoot, stubDir, emptyDir, exists }) {
  const w = path.win32;
  const env = {};
  let pathValue = "";
  let systemRoot = "C:\\Windows";
  for (const [k, v] of Object.entries(inheritedEnv)) {
    const lk = k.toLowerCase();
    if (lk === "path") pathValue = v ?? "";
    else if (/^(programfiles(\(x86\))?|programw6432|git_exec_path|ssl_cert_file)$/.test(lk)) continue;
    else {
      if (lk === "systemroot" && v) systemRoot = v;
      env[k] = v;
    }
  }
  const system32 = normWin(w.join(systemRoot, "System32"));
  const kept = pathValue
    .split(";")
    .map((d) => d.trim())
    .filter((d) => d !== "")
    .filter((d) => normWin(d) === system32 || !["git.exe", "sh.exe", "bash.exe"].some((f) => exists(w.join(d, f))));
  env.PATH = [w.join(gitRoot, "cmd"), stubDir, ...kept, w.join(gitRoot, "usr", "bin")].join(";");
  env.ProgramFiles = emptyDir;
  env["ProgramFiles(x86)"] = emptyDir;
  env.ProgramW6432 = emptyDir;
  return env;
}

/** Child mode: resolve with the SHIPPED pi + replica, print one JSON line. */
async function childMain(resourcesDir) {
  const layout = bundleLayout(resourcesDir);
  const out = { pi: null, piArgs: null, piTransport: null, piCommandEnv: null, error: null, replica: null, diag: null, gitProbe: null };
  try {
    const w = spawnSync("where", ["bash.exe"], { encoding: "utf8", timeout: 10_000, windowsHide: true });
    out.diag = {
      cwd: process.cwd(),
      programFiles: process.env.ProgramFiles ?? null,
      programFilesX86: process.env["ProgramFiles(x86)"] ?? null,
      pathHead: String(process.env.PATH ?? "").split(";").slice(0, 8),
      where: String(w.stdout ?? "").trim().split(/\r?\n/),
    };
  } catch {
    /* diagnostics only */
  }
  try {
    const pi = await import(pathToFileURL(layout.piEntry).href);
    const cfg = pi.getShellConfig();
    out.pi = cfg.shell;
    out.piArgs = cfg.args;
    // pi >= 1.8 on Windows bash: command travels in an env var (or stdin), not argv.
    out.piTransport = cfg.commandTransport ?? null;
    out.piCommandEnv = pi.SHELL_COMMAND_ENV_VAR ?? "PI_BASH_COMMAND";
  } catch (err) {
    out.error = String(err?.message ?? err).split("\n")[0];
  }
  try {
    const { resolvePiShell, probeGitShellPath } = await loadShared(layout);
    out.replica =
      resolvePiShell({
        env: process.env,
        gitShellPath: (gitExe) => {
          const stdout = probeGitShellPath(gitExe, process.env);
          out.gitProbe = { gitExe, stdout };
          return stdout;
        },
      })?.path ?? null;
  } catch (err) {
    out.replicaError = String(err?.message ?? err);
  }
  process.stdout.write(`${JSON.stringify(out)}\n`);
}

function buildEnv(shared, layout, { emptyDir, stubDir, bashSource }) {
  let env = shared.normalizeEnvPathKey({ ...process.env }, "win32");
  // `ProgramW6432` too: the OS re-derives a 64-bit child's `ProgramFiles` from it
  // (measured on windows-latest: overriding ProgramFiles alone is ignored).
  for (const key of Object.keys(env)) {
    if (/^(programfiles(\(x86\))?|programw6432)$/i.test(key)) delete env[key];
  }
  env.ProgramFiles = emptyDir;
  env["ProgramFiles(x86)"] = emptyDir;
  env.ProgramW6432 = emptyDir;
  env.PATH = `${stubDir};${env.PATH ?? ""}`;
  env.GATE_RESOURCES_DIR = path.dirname(layout.gitDir);
  env = shared.ensureWindowsSystemPath(env, { platform: "win32" });
  env = shared.ensureBundledGitOnPath(env, {
    platform: "win32",
    source: "bundled",
    gitDir: layout.gitDir,
    bashSource,
  });
  return env;
}

function runChild(env, cwd, resourcesDir) {
  const r = spawnSync(process.execPath, [SELF, "--child", resourcesDir], {
    env,
    cwd,
    encoding: "utf8",
    timeout: 60_000,
    windowsHide: true,
  });
  if (r.status !== 0) fail(`child process failed (${r.status}): ${(r.stderr || r.stdout || "").trim()}`);
  const line = (r.stdout || "").trim().split(/\r?\n/).pop() ?? "";
  try {
    return JSON.parse(line);
  } catch {
    return fail(`child printed no JSON: ${JSON.stringify(r.stdout)}`);
  }
}

function printDiag(label, got) {
  console.error(`  [${label}] child diagnostics: ${JSON.stringify(got.diag, null, 2)}`);
}

/** Canonical form of an existing file (8.3 short temp names like RUNNER~1 → long); else the input. */
function canon(p) {
  try {
    return normWin(realpathSync.native(p));
  } catch {
    return normWin(p);
  }
}

function checkResolution(label, got, expected) {
  if (got.error || canon(got.pi) !== canon(expected)) printDiag(label, got);
  if (got.error) fail(`[${label}] pi getShellConfig() threw: ${got.error} (expected ${expected})`);
  if (canon(got.pi) !== canon(expected)) {
    fail(`[${label}] pi resolved ${got.pi}, expected ${expected}`);
  }
  if (got.replicaError) fail(`[${label}] shipped resolvePiShell failed to load: ${got.replicaError}`);
  if (canon(got.replica) !== canon(got.pi)) {
    fail(`[${label}] shipped resolvePiShell (${got.replica}) disagrees with pi (${got.pi}) — replica drifted`);
  }
  console.log(`  [${label}] pi shell = ${got.pi}`);
  const probe = got.gitProbe;
  console.log(
    probe
      ? `  [${label}] git.exe=${probe.gitExe} GIT_SHELL_PATH=${probe.stdout === null ? "(null: non-zero exit or launch failure)" : JSON.stringify(probe.stdout.trim())}`
      : `  [${label}] git.exe=(none probed)`,
  );
}

function execBundledBash(env, got) {
  // Pass the command the way pi's getShellConfig() says it does (commandTransport):
  // "env" → in got.piCommandEnv, "stdin" → on stdin, absent → appended to args.
  const cmd = 'echo "VERSION=$BASH_VERSION"; set -o';
  const args = [...(got.piArgs ?? ["-c"])];
  let childEnv = env;
  let input;
  if (got.piTransport === "env") childEnv = { ...env, [got.piCommandEnv ?? "PI_BASH_COMMAND"]: cmd };
  else if (got.piTransport === "stdin") input = cmd;
  else args.push(cmd);
  const r = spawnSync(got.pi, args, {
    env: childEnv,
    input,
    encoding: "utf8",
    timeout: 60_000,
    windowsHide: true,
  });
  if (r.status !== 0) fail(`[bundled] bash exec exit ${r.status}: ${(r.stderr || "").trim()}`);
  const version = /^VERSION=(.+)$/m.exec(r.stdout || "")?.[1]?.trim();
  if (!version) fail(`[bundled] $BASH_VERSION is empty — shell is not running as bash`);
  if (!/^posix\s+off\s*$/m.test(r.stdout || "")) fail(`[bundled] expected 'posix off' in bash mode:\n${r.stdout}`);
  console.log(`  [bundled] bash ${version}, posix off`);
}

function execBundledGitHook(env, tmpRoot) {
  const v = spawnSync("git", ["--version"], { env, encoding: "utf8", timeout: 30_000, windowsHide: true });
  if (v.status !== 0) fail(`[host] bundled git --version failed: ${(v.stderr || "").trim()}`);
  const repo = path.join(tmpRoot, "hook-repo");
  mkdirSync(repo, { recursive: true });
  const git = (...args) => spawnSync("git", args, { env, cwd: repo, encoding: "utf8", timeout: 60_000, windowsHide: true });
  for (const args of [
    ["init", "-q"],
    ["config", "user.email", "gate@example.invalid"],
    ["config", "user.name", "gate"],
    ["config", "core.autocrlf", "false"],
  ]) {
    const r = git(...args);
    if (r.status !== 0) fail(`[host] git ${args.join(" ")} failed: ${(r.stderr || "").trim()}`);
  }
  const hooksDir = path.join(repo, ".git", "hooks");
  mkdirSync(hooksDir, { recursive: true });
  writeFileSync(path.join(hooksDir, "pre-commit"), "#!/bin/sh\necho HOOK_RAN_OK\n", { mode: 0o755 });
  writeFileSync(path.join(repo, "a.txt"), "x\n");
  git("add", "a.txt");
  const c = git("commit", "-q", "-m", "gate");
  const text = `${c.stdout || ""}${c.stderr || ""}`;
  if (c.status !== 0) fail(`[host] git commit failed with usr\\bin last: ${text.trim()}`);
  if (!text.includes("HOOK_RAN_OK")) fail(`[host] #!/bin/sh pre-commit hook did not run:\n${text}`);
  console.log(`  [host] ${(v.stdout || "").trim()}; commit through #!/bin/sh hook OK`);
}

async function main() {
  if (process.platform !== "win32") {
    console.log("  [bash-gate] not win32 — skipping");
    return;
  }
  const resourcesDir = path.resolve(process.env.BUNDLE_RESOURCES_DIR ?? path.join(ELECTRON_DIR, "resources"));
  const layout = bundleLayout(resourcesDir);
  const usrBin = path.join(layout.gitDir, "usr", "bin");
  const shExe = path.join(usrBin, "sh.exe");
  const bundledBash = path.join(usrBin, "bash.exe");
  if (!existsSync(shExe)) fail(`bundle has no usr\\bin\\sh.exe (${shExe})`);

  const shared = await loadShared(layout);
  const tmpRoot = mkdtempSync(path.join(tmpdir(), "bash-gate-"));
  try {
    const emptyDir = path.join(tmpRoot, "no-git");
    const stubDir = path.join(tmpRoot, "stub-host");
    const cwd = path.join(tmpRoot, "cwd");
    for (const d of [emptyDir, stubDir, cwd]) mkdirSync(d, { recursive: true });
    const stubBash = path.join(stubDir, "bash.exe");
    // Resolution-only stand-in for a host shell (never executed: its DLLs live in usr\bin).
    copyFileSync(shExe, stubBash);

    const where = spawnSync("where.exe", ["where.exe"], { encoding: "utf8", windowsHide: true });
    console.log(`  [bash-gate] System32\\bash.exe present on runner: ${existsSync("C:\\Windows\\System32\\bash.exe")}`);
    if (where.status !== 0) fail("where.exe is not resolvable on this runner");

    const targetArch = (process.env.GIT_TARGET_ARCH || process.arch) === "arm64" ? "arm64" : "x64";
    const canExec = targetArch === process.arch;

    // ── bashSource "bundled": pi must pick the bundled bash.exe ───────────
    const bundledEnv = buildEnv(shared, layout, { emptyDir, stubDir, bashSource: "bundled" });
    const bundledRun = runChild(bundledEnv, cwd, resourcesDir);
    checkResolution("bundled", bundledRun, bundledBash);

    // ── bashSource "host": pi must pick the host's first bash.exe (the stub) ─
    const hostEnv = buildEnv(shared, layout, { emptyDir, stubDir, bashSource: "host" });
    const hostRun = runChild(hostEnv, cwd, resourcesDir);
    checkResolution("host", hostRun, stubBash);

    // ── git-on-path: only pi's `git var GIT_SHELL_PATH` step reaches <GitRoot>\bin\bash.exe ─
    const whereGit = spawnSync("where", ["git.exe"], { encoding: "utf8", timeout: 10_000, windowsHide: true });
    const gitRoot = locateRunnerGit({
      whereHits: String(whereGit.stdout ?? "").trim().split(/\r?\n/).filter(Boolean),
      probe: (gitExe) => shared.probeGitShellPath(gitExe, process.env),
      exists: existsSync,
      fail,
    });
    const gitOnPath = gitOnPathEnv({ inheritedEnv: process.env, gitRoot, stubDir, emptyDir, exists: existsSync });
    const gitOnPathRun = runChild(gitOnPath, cwd, resourcesDir);
    checkResolution("git-on-path", gitOnPathRun, path.win32.join(gitRoot, "bin", "bash.exe"));

    if (canExec) {
      execBundledBash(bundledEnv, bundledRun);
      execBundledGitHook(hostEnv, tmpRoot);
    } else {
      console.log(`  [bash-gate] exec skipped (cross-arch: target ${targetArch} on ${process.arch} runner) — resolution verified only`);
    }
    console.log("\u2713 assert-bundled-bash-resolvable: pi resolves the bundled bash.exe in both modes and agrees on the git-on-PATH step");
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  if (process.argv[2] === "--child") {
    childMain(process.argv[3]).catch((err) => {
      console.error(err?.stack ?? err);
      process.exit(1);
    });
  } else {
    main().catch((err) => fail(err?.stack ?? String(err)));
  }
}
