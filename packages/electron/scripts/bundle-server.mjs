#!/usr/bin/env node
/**
 * Bundle the dashboard server into Electron's resources.
 * Creates resources/server/ with the server source, shared types,
 * and a minimal node_modules with production dependencies.
 *
 * For cross-platform builds, use --source-only to skip npm install
 * (native modules must be built on the target platform).
 *
 * Usage:
 *   node packages/electron/scripts/bundle-server.mjs
 *   node packages/electron/scripts/bundle-server.mjs --source-only
 *   node packages/electron/scripts/bundle-server.mjs --release-lock=<version>
 *
 * `--release-lock=<version>` (release / nightly builds): install the third-party
 * tree from `server@<version>`'s published `runtime-lock.json` with `npm ci`
 * instead of floating ranges, then audit the installed tree. Fails closed —
 * never falls back to the floating install. See change:
 * pin-electron-bundle-dependency-tree.
 *
 * Replaces bundle-server.sh — same operations, no MSYS/bash dependency.
 * `cp -R` → `fs.cpSync`, `find` → recursive `readdir`, `chmod` →
 * `fs.chmodSync`, `du` → recursive size sum, `xattr -d` → spawn (macOS
 * only). Path math via `path.resolve` / `path.join` so Win32 drive
 * letters and POSIX absolute paths both round-trip correctly.
 *
 * See change: eliminate-bash-on-windows-runners.
 */
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
// Relative import on purpose: this script runs under plain Node before any
// workspace install is guaranteed. Shared with the runtime-overlay stager.
// See change: electron-runtime-overlay-updates (D1, E22).
import { writeRuntimeManifest } from "../../shared/src/runtime-overlay/manifest.mjs";
import {
  collectPluginRuntimeDeps,
  materializeBundledPlugins,
  readBundledPluginIds,
} from "../../shared/src/runtime-overlay/materialize-plugins.mjs";
// GO/NO-GO for the OS-keychain binding (pure; fixture-tested). See change: encrypt-credentials-at-rest (D5, E88).
import { checkKeyringBundle, codesignVerify } from "./assert-keyring-bundle.mjs";
import { rewriteBundledManifest } from "./lib/bundled-manifest.mjs";
import { resolveToolsArch } from "./lib/cli-tools.mjs";
import { dropWorkspaceCopies, pruneBundle } from "./lib/prune-bundle.mjs";
import {
  auditInstalledTree,
  fetchPublishedLock,
  parseReleaseLockArgs,
  readBundledWorkspaces,
  rebaseRuntimeLock,
  withTempLockFile,
} from "./lib/release-lock.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ELECTRON_DIR = path.resolve(__dirname, "..");

// Target platform for the bundled-git step. Cross-building win32 from
// another OS is unsupported (win32 legs run on windows-latest), so the
// build host is the target. See change: embed-git-bash-on-windows.
function resolveTargetPlatformForGit() {
  return process.env.npm_config_target_platform || process.platform;
}
const PROJECT_DIR = path.resolve(ELECTRON_DIR, "..", "..");
const SERVER_BUNDLE = path.join(ELECTRON_DIR, "resources", "server");

// pnpm's per-package `node_modules` are symlinks into the `.pnpm`
// content-addressed store. Copied verbatim into the bundle they become broken
// links that make the bundle's own `npm install` skip node-pty → empty
// `prebuilds/` → the GO/NO-GO guard fails. Exclude any `node_modules` segment
// from workspace/plugin package-tree copies. Windows-safe split: the path may
// use `\` on win32 — exactly the leg where node-pty prebuilds are load-bearing
// — so split on both separators, NOT `path.sep`.
// See change: adopt-pnpm-for-dev-ci (design.md §D4).
const excludeNodeModules = (src) => !src.split(/[\\/]/).includes("node_modules");

// ── parse args ────────────────────────────────────────────────────────────
const SOURCE_ONLY = process.argv.slice(2).includes("--source-only");
// Release-lock mode (design D1): validated BEFORE any work so a misuse exits
// non-zero without installing or deleting anything.
let RELEASE_LOCK;
try {
  RELEASE_LOCK = parseReleaseLockArgs(process.argv.slice(2), {
    serverVersion: JSON.parse(readFileSync(path.join(PROJECT_DIR, "packages", "server", "package.json"), "utf8")).version,
  });
} catch (err) {
  console.error(`\u2717 ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
// How the third-party tree was installed; recorded in runtime-manifest.json
// (absent in source-only mode). See change: pin-electron-bundle-dependency-tree.
let installMode;

console.log("→ Bundling dashboard server...");

// pi/openspec/tsx are regular `dependencies` of packages/server/package.json.
// They get materialized under resources/server/node_modules/ by the
// `npm install --omit=dev` step below — same as every other workspace
// dep. No synthetic dependency block needed at this layer.

// ── clean & re-create target structure ───────────────────────────────────
rmSync(SERVER_BUNDLE, { recursive: true, force: true });
mkdirSync(path.join(SERVER_BUNDLE, "packages"), { recursive: true });
// Client lands under packages/dist/client/ so the server can find it
// (server.ts resolves path.join(__dirname, '../../dist/client') from
// packages/server/src/).
mkdirSync(path.join(SERVER_BUNDLE, "packages", "dist", "client"), {
  recursive: true,
});

// ── copy workspace source ─────────────────────────────────────────────────────────
// dashboard-plugin-runtime: included so the server-side plugin loader
// (e.g. pluginRegistryHash exported from server/loader.ts) ships with the
// bundle. Without this, npm install resolves it from the registry, which
// can be older than the working-tree HEAD and miss symbols added in the
// current dev cycle (e.g. pluginRegistryHash). Symlink materialization
// below normalizes node_modules/@blackbelt-technology/* into a copy.
//
// mcp-client-plugin: a direct server dependency (add-radius-provider-login).
// Installed from the registry, its `shared ^<base>` does not match the bundled
// `<base>-ci.*` workspace, so npm nests a stale published shared that lacks
// current source (e.g. src/cwd-guard.ts) and the server boots into RECOVERY
// MODE. It stays in piDashboard.bundledPlugins too: the loader discovers
// plugins from resources/plugins/, not node_modules.
//
// The rest: first-party deps of the server / extension / bundled plugins.
// Bundled plugins ship WITHOUT node_modules and resolve imports only via
// resources/server/node_modules, so each first-party dep must be installed
// here from workspace source (registry copies are missing or nest stale
// shared). Coverage is enforced transitively by bundled-plugins-complete.test.ts.
const BUNDLED_WORKSPACE_PKGS = [
  "server",
  "shared",
  "extension",
  "dashboard-plugin-runtime",
  "app-kit", // dashboard-plugin-runtime (./embedded-app; client-side only)
  "mcp-client-plugin",
  "mcp-core", // server / mcp-client-plugin / mcp-server-plugin / apple-tools (MCP config library, not a plugin)
  "bus-client", // extension
  "client-utils", // automation / flows / keycloak-resolver / subagents plugins
  "document-converter", // server
  "kb", // kb-plugin
  "codegraph-driver", // codegraph-plugin (CLI adapter library, not a plugin)
  "mcp-server-plugin", // bundled plugin (chat-gateway no longer depends on it; see decouple-plugins-from-core 2.6)
  "session-distiller", // cost-estimator, sim-extension
  "sim-extension", // sim-plugin (./core library + observe worker)
  "system-one", // system-one-plugin
  "craft-apps", // craft-web-plugin (provisionWeb)
  "nano-banana", // craft-apps
  "openspec-pipeline", // server (ship-it/plan-proposal skills + CLI); its `prepare` is stripped below
];
for (const pkg of BUNDLED_WORKSPACE_PKGS) {
  cpSync(
    path.join(PROJECT_DIR, "packages", pkg),
    path.join(SERVER_BUNDLE, "packages", pkg),
    { recursive: true, dereference: false, filter: excludeNodeModules },
  );
  // The install below is --omit=dev, but npm 10's arborist still resolves
  // workspace devDependencies and crashes in #loadPeerSet ("Cannot read
  // properties of null (reading 'edgesOut')") on mcp-client-plugin's vitest.
  // Dev deps never ship, so drop them from the bundled copy. `scripts.prepare`
  // goes too (openspec-pipeline's calls ../../scripts/tsc7.mjs, absent here).
  const pkgJsonPath = path.join(SERVER_BUNDLE, "packages", pkg, "package.json");
  const pkgJson = rewriteBundledManifest(JSON.parse(readFileSync(pkgJsonPath, "utf8")));
  writeFileSync(pkgJsonPath, `${JSON.stringify(pkgJson, null, 2)}\n`);
}

// ── copy first-party plugins ───────────────────────────────────────────────────────
// Monorepo plugin packages ship inside `resources/plugins/<id>/` so the
// runtime `findBundledPluginsDir()` walk-up locates them after extraction
// (lands at `~/.pi-dashboard/resources/plugins/`). Without this, every
// fresh Electron install sees zero plugins because:
//   1. `findMonorepoRoot()` can't find pnpm-workspace.yaml under the
//      managed dir,
//   2. `findInstalledPluginsDir()` looks at `~/.pi/dashboard/plugins/` which
//      only third-party installs populate,
//   3. `findBundledPluginsDir()` walks up from loader.ts for
//      `resources/plugins/` — the path we feed here.
//
// Fixture-only plugins (manifest.fixture === true, e.g. demo-plugin) are
// excluded — same rule as the build-time PLUGIN_REGISTRY filter in
// production builds.
// See change: add-plugin-activation-ui (deployment gap follow-up).
//
// The id list is `packages/server/package.json#piDashboard.bundledPlugins` —
// the ONE list, shared with the runtime-overlay stager through
// `materializeBundledPlugins`. See change: electron-runtime-overlay-updates.
const SERVER_PKG_JSON = path.join(PROJECT_DIR, "packages", "server", "package.json");
const bundledPluginIds = materializeBundledPlugins({
  ids: readBundledPluginIds(SERVER_PKG_JSON),
  resolveSource: (id) => path.join(PROJECT_DIR, "packages", id),
  destDir: path.join(SERVER_BUNDLE, "resources", "plugins"),
});
console.log(
  `  Bundled ${bundledPluginIds.length} first-party plugin(s) into resources/plugins/`,
);

// ── locate built client ──────────────────────────────────────────────────
const clientCandidates = [
  path.join(PROJECT_DIR, "dist", "client"),
  path.join(PROJECT_DIR, "packages", "dist"),
  path.join(PROJECT_DIR, "packages", "client", "dist"),
];
let clientSrc = "";
for (const c of clientCandidates) {
  if (existsSync(path.join(c, "index.html"))) {
    clientSrc = c;
    break;
  }
}
if (clientSrc) {
  cpSync(clientSrc, path.join(SERVER_BUNDLE, "packages", "dist", "client"), {
    recursive: true,
    dereference: false,
  });
  console.log(`  Client copied from ${clientSrc}`);
} else {
  // GO/NO-GO: a bundled server without a client is never a shippable
  // artifact. Fail loudly instead of producing an API-only bundle.
  // Same idiom as the node-pty / bundled-git GO/NO-GO blocks below.
  // See change: fix-stale-bundled-server-cache.
  console.error("\u2717 client materialization GO/NO-GO failed — no built client found");
  console.error(`  Searched: ${clientCandidates.join(", ")}`);
  console.error("  Run `npm run build` first to produce the client bundle.");
  process.exit(1);
}

// ── synthetic workspace package.json ─────────────────────────────────────
// NOTE: intentionally NO "type": "module" here — node_modules contain CJS
// packages (e.g. node-pty) that break if loaded as ESM.
//
// pi-coding-agent / openspec / tsx are declared as production dependencies
// here so the `npm install --omit=dev` step below materializes them under
// `resources/server/node_modules/`. The .app ships a complete pre-installed,
// read-only runtime — no offline cacache, no runtime install. Versions come
// from `packages/server/package.json`; the bundle is the single source of
// truth for pi/openspec/tsx versions, refreshed via electron-updater
// whole-.app replacement.
//
// Root `dependencies` = the bundled plugins' third-party `dependencies` union.
// Plugins ship under resources/plugins/<id>/ WITHOUT node_modules and resolve
// only via resources/server/node_modules; root deps take the root slot there
// (a workspace's dep may be nested out of reach). A specifier conflict with a
// bundle workspace or another plugin, or a non-registry specifier, throws and
// fails the build. Workspace manifests are read from repo SOURCE (pre-strip).
// See change: bundle-plugin-third-party-deps (design D1, D3).
let pluginRuntimeDeps;
try {
  pluginRuntimeDeps = collectPluginRuntimeDeps({
    ids: readBundledPluginIds(SERVER_PKG_JSON),
    resolveSource: (id) => path.join(PROJECT_DIR, "packages", id),
    workspaceManifests: BUNDLED_WORKSPACE_PKGS.map((p) =>
      JSON.parse(readFileSync(path.join(PROJECT_DIR, "packages", p, "package.json"), "utf8")),
    ),
  });
} catch (err) {
  console.error(`✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
console.log(`  Plugin runtime deps → bundle root: ${Object.keys(pluginRuntimeDeps).join(", ") || "(none)"}`);
const bundlePkg = {
  name: "pi-dashboard-bundled-server",
  private: true,
  workspaces: BUNDLED_WORKSPACE_PKGS.map((p) => `packages/${p}`),
  dependencies: pluginRuntimeDeps,
};
writeFileSync(
  path.join(SERVER_BUNDLE, "package.json"),
  `${JSON.stringify(bundlePkg, null, 2)}\n`,
);

// ── ship manual-launch helpers ────────────────────────────────────────
// Three self-locating scripts at the server-bundle root that boot the
// bundled dashboard server without the Electron wrapper and without a
// system Node install. See packages/electron/scripts/server-launch-helpers/
// README.md. Used by testers and CI smoke. Argv shape matches
// packages/shared/src/platform/node-spawn.ts::buildNodeImportArgvParts.
// See change: add-bundle-manual-launch-scripts.
const LAUNCH_HELPERS_DIR = path.join(
  ELECTRON_DIR,
  "scripts",
  "server-launch-helpers",
);
const LAUNCH_HELPER_FILES = [
  "start-server.cmd",
  "start-server.ps1",
  "start-server.sh",
  "README.md",
];
for (const name of LAUNCH_HELPER_FILES) {
  const src = path.join(LAUNCH_HELPERS_DIR, name);
  const dst = path.join(SERVER_BUNDLE, name);
  cpSync(src, dst);
  // Preserve executable bit on the .sh helper. Some host filesystems
  // (notably Docker bind-mounts from macOS) strip the bit during cpSync.
  if (name.endsWith(".sh") && process.platform !== "win32") {
    try { chmodSync(dst, 0o755); } catch { /* best-effort */ }
  }
}
console.log(
  `  Bundled ${LAUNCH_HELPER_FILES.length} launch helper(s) into server bundle root`,
);

// ── source-only short-circuit ────────────────────────────────────────────
// Strip dev-only files early — must run BEFORE the source-only
// short-circuit so Docker cross-builds also benefit. Two reasons:
//   1. These files don't belong in the production runtime bundle.
//   2. macOS xattrs (`@` flag) on these files confuse Docker Desktop's
//      filesystem virtualization, producing EACCES during electron-
//      forge's asar pack step.
for (const pkg of BUNDLED_WORKSPACE_PKGS) {
  // Top-level test / lint / config files
  for (const cfg of [
    "vitest.config.ts",
    "vitest.config.js",
    "vite.config.ts",
    "vite.config.js",
    ".eslintrc.cjs",
    ".eslintrc.json",
    "eslint.config.js",
    "eslint.config.mjs",
    "tsconfig.tsbuildinfo",
  ]) {
    rmSync(path.join(SERVER_BUNDLE, "packages", pkg, cfg), { force: true });
  }
  rmSync(path.join(SERVER_BUNDLE, "packages", pkg, "src", "__tests__"), {
    recursive: true,
    force: true,
  });
}
// Recursively strip TypeScript incremental build cache anywhere in the bundle.
walkPaths(SERVER_BUNDLE, (p, name) => {
  if (name === "tsconfig.tsbuildinfo" || name.endsWith(".tsbuildinfo")) {
    try { rmSync(p, { force: true }); } catch {}
  }
});
// On macOS hosts, recursively strip extended attributes from the entire
// bundle. Without this, Docker Desktop's filesystem layer can mis-translate
// the `com.apple.quarantine` xattr into broken Linux perms inside the
// container, surfacing as random EACCES on otherwise-valid files.
if (process.platform === "darwin") {
  try {
    spawnSync("xattr", ["-cr", SERVER_BUNDLE], { stdio: "ignore" });
  } catch { /* xattr is macOS-only and best-effort */ }
}

if (SOURCE_ONLY) {
  stampRuntimeManifest();
  console.log("  Source-only mode — skipping npm install (run on target platform)");
  const sizeH = humanBytes(dirSizeBytes(SERVER_BUNDLE));
  console.log(`✓ Server source bundled (${sizeH}) at ${SERVER_BUNDLE}`);
  process.exit(0);
}

// ── npm install --omit=dev ───────────────────────────────────────────────
// When TARGET_ARCH is set (cross-arch macOS local builds via --mac-both),
// we forward it as `npm_config_target_arch` so native module prebuilds
// (notably node-pty's prebuilds/darwin-<arch>/pty.node) are downloaded
// for the target arch rather than the host arch. Defense-in-depth
// alongside the `arch -x86_64` wrapper used by build-installer.sh on
// Apple Silicon hosts requesting --arch x64.
// See change: add-darwin-x64-build.
const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const targetArch = process.env.TARGET_ARCH;
const npmEnv = targetArch
  ? { ...process.env, npm_config_target_arch: targetArch }
  : process.env;
if (targetArch) {
  console.log(`  TARGET_ARCH=${targetArch} — setting npm_config_target_arch`);
}
if (RELEASE_LOCK.mode === "release-lock") {
  await installFromReleaseLock(RELEASE_LOCK.version);
  installMode = "release-lock";
} else {
  const npmInstall = spawnSync(
    npmCmd,
    // --no-package-lock: the repo lockfile is pnpm-lock.yaml; do NOT let this
    // internal npm install write a stray package-lock.json into resources/server/
    // (second-lockfile leak). See change: adopt-pnpm-for-dev-ci (§9.3).
    ["install", "--omit=dev", "--no-audit", "--no-fund", "--no-package-lock"],
    {
      cwd: SERVER_BUNDLE,
      encoding: "utf8",
      env: npmEnv,
      // shell:true on Windows so npm.cmd is found via PATHEXT.
      shell: process.platform === "win32",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  // Mirror the bash script's `|| true`: print the tail and continue. Real
  // failures are caught by the next-step file-shape checks.
  const npmOut = (npmInstall.stdout || "") + (npmInstall.stderr || "");
  const tail = npmOut.trim().split(/\r?\n/).slice(-5).join("\n");
  if (tail) console.log(tail);
  installMode = "floating";
  console.log("  Install mode: floating (npm install against declared ranges)");
}

// ── GO/NO-GO: assert node-pty prebuilds for all required targets ────────
// Phase 1.1.k of eliminate-electron-runtime-install. node-pty@1.2.0-beta.13
// ships prebuilds for all six triples; if a future bump regresses the set,
// fail the build here rather than at user-install time.
{
  const prebuildsDir = path.join(SERVER_BUNDLE, "node_modules", "node-pty", "prebuilds");
  const required = ["darwin-arm64", "darwin-x64", "linux-x64", "win32-x64"];
  const advisory = ["linux-arm64", "win32-arm64"];
  const missingRequired = required.filter(
    (t) => !existsSync(path.join(prebuildsDir, t)),
  );
  const missingAdvisory = advisory.filter(
    (t) => !existsSync(path.join(prebuildsDir, t)),
  );
  if (missingRequired.length > 0) {
    console.error(
      `✗ node-pty prebuilds GO/NO-GO failed at ${prebuildsDir}`,
    );
    console.error(`  Missing required triples: ${missingRequired.join(", ")}`);
    console.error(
      `  Required set: ${required.join(", ")}. See change: ` +
        `eliminate-electron-runtime-install task 1.1.k and design.md F1.`,
    );
    process.exit(1);
  }
  console.log(
    `  node-pty prebuilds OK — ${required.length}/${required.length} required triples present` +
      (missingAdvisory.length > 0
        ? ` (advisory missing: ${missingAdvisory.join(", ")})`
        : " (all 6 triples present)"),
  );
}

// ── GO/NO-GO: assert koffi prebuilt for win32 (Tier-2 zombie detection) ──
// koffi delivers prebuilt koffi.node in its npm tarball (no node-gyp). It is
// an optionalDependency used ONLY on win32 for the identity-safe boot-parent
// liveness check (OpenProcess + WaitForSingleObject). macOS/Linux never load
// it (POSIX uses the live-ppid signal), so the assert is win32-only. Mirrors
// the node-pty GO/NO-GO above so a future koffi bump that drops the prebuild
// fails the build here rather than silently regressing every Windows user to
// Tier 1. See change: electron-attach-ownership-fixes.
//
// koffi 3.x delivers the prebuild via per-platform @koromix/koffi-<os>-<arch>
// optional packages (koffi 2.x bundled them under koffi/build/koffi/). Both
// win32 legs install the x64 optional package (win32-arm64 bundles an
// x64-emulated server — no win32-arm64 koffi prebuild exists), so we assert
// the x64 binary regardless of target arch. Check the 3.x layout first, then
// fall back to the 2.x layout so a future bump either way still passes.
if (resolveTargetPlatformForGit() === "win32") {
  const koffiCandidates = [
    path.join(SERVER_BUNDLE, "node_modules", "@koromix", "koffi-win32-x64", "win32_x64", "koffi.node"),
    path.join(SERVER_BUNDLE, "node_modules", "koffi", "build", "koffi", "win32_x64", "koffi.node"),
  ];
  const koffiNode = koffiCandidates.find((p) => existsSync(p));
  if (!koffiNode) {
    console.error(
      `\u2717 koffi prebuild GO/NO-GO failed; searched:\n  ${koffiCandidates.join("\n  ")}`,
    );
    console.error(
      "  koffi (optionalDependency) win32_x64 prebuild absent \u2014 Windows Tier-2",
    );
    console.error(
      "  zombie detection would silently degrade to Tier 1. See change: " +
        "electron-attach-ownership-fixes task 1b.2.",
    );
    process.exit(1);
  }
  console.log(`  koffi win32_x64 prebuild OK at ${koffiNode}`);
}

// ── Bundle Windows git+sh (dugite-native) — win32 targets only ───────────
// Runs after the node-pty GO/NO-GO. download-git-windows.mjs is a no-op on
// non-win32 hosts, so the spawn is cheap on mac/linux. Arch flows via
// npm_config_target_arch (threaded by the win32 Bundle step env).
// See change: embed-git-bash-on-windows.
if (resolveTargetPlatformForGit() === "win32") {
  const gitScript = path.join(__dirname, "download-git-windows.mjs");
  const dl = spawnSync(process.execPath, [gitScript], {
    cwd: ELECTRON_DIR,
    encoding: "utf8",
    env: process.env,
    stdio: "inherit",
  });
  if (dl.status !== 0) {
    console.error("\u2717 download-git-windows.mjs failed — bundled git GO/NO-GO failed");
    process.exit(1);
  }

  // ── GO/NO-GO: assert the bundled git tree is complete ──────────────────
  const GIT_DIR = path.join(ELECTRON_DIR, "resources", "git");
  const required = [
    path.join("cmd", "git.exe"),
    path.join("usr", "bin", "sh.exe"),
    // download-git-windows.mjs copies sh.exe -> bash.exe: pi's getShellConfig only
    // resolves a file named bash.exe. See change: fix-windows-bundled-bash-exe.
    path.join("usr", "bin", "bash.exe"),
    "THIRD-PARTY-LICENSE.txt",
  ];
  const missing = required.filter((rel) => !existsSync(path.join(GIT_DIR, rel)));
  const libDir = ["mingw64", "clangarm64"].find((d) => existsSync(path.join(GIT_DIR, d)));
  if (missing.length > 0 || !libDir) {
    console.error(`\u2717 bundled git GO/NO-GO failed at ${GIT_DIR}`);
    if (missing.length > 0) console.error(`  Missing: ${missing.join(", ")}`);
    if (!libDir) console.error("  Missing arch libdir (mingw64 / clangarm64)");
    console.error("  See change: embed-git-bash-on-windows.");
    process.exit(1);
  }
  console.log(`  bundled git OK — git.exe + usr/bin/sh.exe + usr/bin/bash.exe + ${libDir}/ + license present`);
}

// ── Bundle the agent CLI tools (rg, fd, jq, uv) — every target ───────────
// Download into resources/tools/ + GO/NO-GO. Arch follows the installer target
// (GIT_TARGET_ARCH first), not the emulated server's on Windows arm64.
// See change: bundle-agent-cli-tools.
{
  const target = ["--platform", resolveTargetPlatformForGit(), "--arch", resolveToolsArch()];
  for (const args of [
    [path.join(__dirname, "download-cli-tools.mjs"), ...target],
    [path.join(__dirname, "assert-cli-tools.mjs"), path.join(ELECTRON_DIR, "resources", "tools"), ...target],
  ]) {
    if (spawnSync(process.execPath, args, { stdio: "inherit" }).status !== 0) {
      console.error(`\u2717 ${path.basename(args[0])} failed \u2014 bundled CLI tools GO/NO-GO failed`);
      process.exit(1);
    }
  }
}

// ── strip __tests__ from workspace source ────────────────────────────────
// Test config + __tests__ already stripped above (before source-only exit).
// This block kept for full-mode runs that need the same cleanup post-install.
for (const pkg of BUNDLED_WORKSPACE_PKGS) {
  rmSync(path.join(SERVER_BUNDLE, "packages", pkg, "src", "__tests__"), {
    recursive: true,
    force: true,
  });
}

const NM = path.join(SERVER_BUNDLE, "node_modules");

// ── materialize workspace symlinks under @blackbelt-technology/* ─────────
// npm workspaces creates symlinks like
//   node_modules/@blackbelt-technology/pi-dashboard-server -> ../../packages/server
// which are valid inside the bundle. BUT Node's `fs.cpSync(..., { recursive:
// true, dereference: false })` has a quirk: it rewrites RELATIVE symlinks as
// ABSOLUTE paths pointing to the build host's source location. Any copy of the
// bundle onto another machine would then resolve those paths to nothing,
// breaking cliPath and everything pi-coding-agent depends on.
//
// docker-make.sh already does this replacement for Docker (Linux/Windows)
// builds. Replicate here so native-macOS builds (which run bundle-server.mjs
// directly via build-installer.sh, no docker-make.sh) also ship a
// symlink-free bundle. The smoke test
// `packages/electron/src/lib/__tests__/launch-source.smoke.test.ts` Tier A
// pins this invariant.
const BB_DIR = path.join(SERVER_BUNDLE, "node_modules", "@blackbelt-technology");
if (existsSync(BB_DIR)) {
  let materialized = 0;
  for (const name of readdirSync(BB_DIR)) {
    const linkPath = path.join(BB_DIR, name);
    let st;
    try { st = lstatSync(linkPath); } catch { continue; }
    if (!st.isSymbolicLink()) continue;
    let target;
    try { target = readlinkSync(linkPath); } catch { continue; }
    const absTarget = path.isAbsolute(target)
      ? target
      : path.resolve(path.dirname(linkPath), target);
    if (!existsSync(absTarget)) {
      console.log(`  ⚠ Symlink target missing, leaving as-is: ${name} → ${target}`);
      continue;
    }
    // Replace symlink with copy via tmp + rename for atomicity.
    const tmpPath = `${linkPath}.materializing`;
    rmSync(tmpPath, { recursive: true, force: true });
    cpSync(absTarget, tmpPath, {
      recursive: true,
      dereference: true,
      filter: excludeNodeModules,
    });
    rmSync(linkPath, { force: true });
    renameSync(tmpPath, linkPath);
    materialized += 1;
  }
  if (materialized > 0) {
    console.log(`  Materialized ${materialized} workspace symlink(s) under @blackbelt-technology/`);
  }
}

// ── materialize pi-dashboard-web into node_modules ─────────────────────────
// server.ts resolves the client via:
//   createRequire(...).resolve("@blackbelt-technology/pi-dashboard-web/package.json")
// then joins "dist" off that package dir. To make this canonical lookup
// succeed in the bundled layout (resources/server/node_modules/...), copy
// the built client into node_modules/@blackbelt-technology/pi-dashboard-web/.
// packages/server/package.json doesn't declare pi-dashboard-web as a dep, so
// `npm install` above did NOT pull it from the registry; we must place it
// here explicitly. Mirrors the symlink-materialization above but for a
// package that isn't a transitive npm dep of the server.
//
// Without this, the server falls back to sibling-path arithmetic which
// silently misses the bundle's `packages/dist/client/` location.
if (clientSrc) {
  const webPkgDest = path.join(
    SERVER_BUNDLE,
    "node_modules",
    "@blackbelt-technology",
    "pi-dashboard-web",
  );
  rmSync(webPkgDest, { recursive: true, force: true });
  mkdirSync(webPkgDest, { recursive: true });
  cpSync(
    path.join(PROJECT_DIR, "packages", "client", "package.json"),
    path.join(webPkgDest, "package.json"),
  );
  cpSync(clientSrc, path.join(webPkgDest, "dist"), {
    recursive: true,
    dereference: false,
  });
  console.log(`  Materialized pi-dashboard-web into node_modules/@blackbelt-technology/`);
}

// ── GO/NO-GO: assert pi-dashboard-web materialized ───────────────────────
// Post-condition for change: fix-stale-bundled-server-cache. server.ts
// resolves the client via createRequire(...).resolve(
//   "@blackbelt-technology/pi-dashboard-web/package.json"). If the
// materialize block above did not produce dist/index.html there, the
// shipped .app falls back to API-only mode. Fail here rather than ship it.
{
  const webIndexHtml = path.join(
    SERVER_BUNDLE,
    "node_modules",
    "@blackbelt-technology",
    "pi-dashboard-web",
    "dist",
    "index.html",
  );
  if (!existsSync(webIndexHtml)) {
    console.error("\u2717 pi-dashboard-web materialization GO/NO-GO failed");
    console.error(`  Expected: ${webIndexHtml}`);
    console.error(
      "  The 'materialize pi-dashboard-web into node_modules' step did not " +
        "produce the client. See change: fix-stale-bundled-server-cache.",
    );
    process.exit(1);
  }
  console.log("  pi-dashboard-web materialization OK — dist/index.html present");
}

// ── canonical layout: workspace source ships ONCE, then prune ────────────
// Materialization above made `node_modules/@blackbelt-technology/<pkg>` a full
// copy, so `packages/<dir>` is a second copy nothing reads (launch, overlay
// compat, doctor, bridge registration and the helpers all use the node_modules
// path). Delete it (keep `packages/dist` = the served client) and empty the
// synthetic `workspaces` list — the input of an install that already ran. The
// field stays as `[]`: `findMonorepoRoot` (plugin loader) stops at it, which is how
// a bundle is its own root; without it a packaged app inside a checkout adopts
// that checkout as its plugin workspace.
// ORDER IS LOAD-BEARING: the release-lock `npm ci` + auditInstalledTree need the
// `packages/<dir>` link targets, so this runs strictly after the install and the
// materialization. The shared prune runs last so it also sees the materialized
// first-party trees and `resources/plugins`; the keyring GO/NO-GO below then
// proves what ships. docker-make.sh applies the same helper.
// See change: slim-windows-install-file-count (design D1, D2).
dropWorkspaceCopies(SERVER_BUNDLE);
pruneBundle(SERVER_BUNDLE);

// ── GO/NO-GO: assert the OS-keychain binding for the TARGET triple ───────
// change: encrypt-credentials-at-rest (design D5, tasks 11.1; test-plan E88, E89).
// Runs after the node_modules prune and workspace materialization so it proves what
// ships: the .node of `@napi-rs/keyring-<triple>` for `TARGET_ARCH ?? process.arch`
// (npm_config_target_arch does not select optional packages — spike rows 3, 6), the
// worker entry in the materialized server package, matching main/platform versions
// (skew loads silently — row 11) and, on Linux, the surviving LICENSE.third-party.md.
{
  const arch = process.env.TARGET_ARCH || process.arch;
  const platform = resolveTargetPlatformForGit();
  const result = checkKeyringBundle({
    bundleDir: SERVER_BUNDLE,
    platform,
    arch,
    // The static signature check needs `codesign`; macOS hosts only.
    verifySignature: process.platform === "darwin" ? codesignVerify : undefined,
  });
  if (!result.ok) {
    console.error(`\u2717 @napi-rs/keyring GO/NO-GO failed (target ${platform}/${arch}, triple ${result.triple})`);
    for (const e of result.errors) console.error(`  - ${e}`);
    console.error("  See change: encrypt-credentials-at-rest (design D5).");
    process.exit(1);
  }
  console.log(`  @napi-rs/keyring OK \u2014 ${result.triple} binding, worker entry and version match present`);
}

// ── fix spawn-helper +x on POSIX (npm hoisting may skip postinstall) ─────
if (process.platform !== "win32") {
  let fixed = 0;
  walkPaths(SERVER_BUNDLE, (p, name) => {
    if (name === "spawn-helper") {
      try {
        chmodSync(p, 0o755);
        fixed += 1;
      } catch {}
    }
  });
  if (fixed > 0) console.log(`  Fixed spawn-helper execute permissions (${fixed} file(s))`);
}

// ── strip macOS quarantine flags from native binaries ────────────────────
if (process.platform === "darwin") {
  const nodePtyDir = path.join(NM, "node-pty");
  if (existsSync(nodePtyDir)) {
    const targets = [];
    walkPaths(nodePtyDir, (p, name) => {
      if (name === "spawn-helper" || name.endsWith(".node")) targets.push(p);
    });
    for (const t of targets) {
      // xattr is macOS-only; ignore failures (xattr -d on a file without the
      // attr exits 1 but is harmless).
      spawnSync("xattr", ["-d", "com.apple.quarantine", t], { stdio: "ignore" });
    }
    if (targets.length > 0) {
      console.log(`  Removed quarantine flags from ${targets.length} node-pty binar(ies)`);
    }
  }
}

stampRuntimeManifest();

// ── final size report ────────────────────────────────────────────────────
const finalSize = humanBytes(dirSizeBytes(SERVER_BUNDLE));
console.log(`✓ Server bundled (${finalSize}) at ${SERVER_BUNDLE}`);

// ── write freshness stamp ────────────────────────────────────────────────
// Consumed by build-installer.sh's freshness gate. Written ONLY here, after
// every GO/NO-GO passed, so a failed or partial bundle never leaves a stamp
// that would cause the next build to skip rebundling. Source-only runs exit
// before this point and intentionally write no stamp.
// See change: fix-stale-bundled-server-cache.
{
  let gitSha = "nogit";
  try {
    const r = spawnSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: PROJECT_DIR,
      encoding: "utf8",
    });
    if (r.status === 0 && r.stdout.trim()) gitSha = r.stdout.trim();
  } catch { /* git absent — keep nogit */ }
  const stamp = `${gitSha}-${Math.floor(Date.now() / 1000)}`;
  writeFileSync(path.join(SERVER_BUNDLE, ".bundle-stamp"), `${stamp}\n`);
  console.log(`  Wrote freshness stamp: ${stamp}`);
}

// ────────────────────────────────────────────────────────────────────────
// helpers
// ────────────────────────────────────────────────────────────────────────

/**
 * Release-lock install (design D2–D4): fetch `server@X`'s published
 * `runtime-lock.json`, rebase it onto this bundle's workspace layout, `npm ci`
 * it, audit the installed tree. Any failure exits non-zero — never a floating
 * fallback. The temporary `package-lock.json` is always removed (second-lockfile
 * leak guard, as for the floating path's `--no-package-lock`).
 */
async function installFromReleaseLock(version) {
  const lockFile = path.join(SERVER_BUNDLE, "package-lock.json");
  try {
    await withTempLockFile(lockFile, () => releaseLockInstall(version, lockFile));
  } catch (err) {
    // process.exit only AFTER withTempLockFile removed the lock (its finally).
    console.error(`\u2717 release-lock install failed: ${err instanceof Error ? err.message : String(err)}`);
    console.error("  Release builds never fall back to the floating install. See change: pin-electron-bundle-dependency-tree.");
    process.exit(1);
  }
}

async function releaseLockInstall(version, lockFile) {
  const published = await fetchPublishedLock({ version });
  const workspaces = readBundledWorkspaces(PROJECT_DIR, BUNDLED_WORKSPACE_PKGS);
  const bundledPlugins = new Set();
  for (const id of readBundledPluginIds(SERVER_PKG_JSON)) {
    const pj = path.join(PROJECT_DIR, "packages", id, "package.json");
    if (existsSync(pj)) bundledPlugins.add(JSON.parse(readFileSync(pj, "utf8")).name);
  }
  const { lock, stats } = rebaseRuntimeLock(published, { workspaces, bundledPlugins, pluginUnion: pluginRuntimeDeps, version });
  writeFileSync(lockFile, `${JSON.stringify(lock, null, 2)}\n`);
  console.log(
    `  Release lock: server@${version} (rebased: ${stats.linked} workspaces linked, ${stats.dropped} first-party entries dropped, ${stats.thirdParty} third-party kept)`,
  );

  const ci = spawnSync(npmCmd, ["ci", "--omit=dev", "--no-audit", "--no-fund", "--allow-remote=all"], {
    cwd: SERVER_BUNDLE,
    encoding: "utf8",
    env: npmEnv,
    shell: process.platform === "win32",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const out = ((ci.stdout || "") + (ci.stderr || "")).trim();
  if (ci.error || ci.status !== 0) {
    throw new Error(`npm ci exited ${ci.status ?? ci.error?.message}\n${out.split(/\r?\n/).slice(-15).join("\n")}`);
  }
  const tail = out.split(/\r?\n/).slice(-5).join("\n");
  if (tail) console.log(tail);

  const audited = auditInstalledTree({ bundleDir: SERVER_BUNDLE, lock, workspaces });
  console.log(
    `  Install mode: release-lock (server@${version}) — audited ${audited.thirdParty} third-party packages against ${audited.lockEntries} lock entries, ${audited.firstParty} first-party links`,
  );
}

/**
 * Stamp `resources/server/runtime-manifest.json` (origin `bundled`) so the
 * bundle carries the same identity/compat declaration as a staged overlay.
 * `minShellVersion` = `piDashboard.minShellVersion`, `nodeEngines` = the
 * server's `engines.node`, `piVersion` = the installed pi (absent in
 * source-only mode, before install). See change: electron-runtime-overlay-updates.
 */
function stampRuntimeManifest() {
  const serverPkg = JSON.parse(readFileSync(SERVER_PKG_JSON, "utf8"));
  let piVersion;
  try {
    piVersion = JSON.parse(
      readFileSync(
        path.join(SERVER_BUNDLE, "node_modules", "@earendil-works", "pi-coding-agent", "package.json"),
        "utf8",
      ),
    ).version;
  } catch { /* not installed yet (source-only) */ }
  writeRuntimeManifest(SERVER_BUNDLE, {
    version: serverPkg.version,
    minShellVersion: serverPkg.piDashboard?.minShellVersion,
    nodeEngines: serverPkg.engines?.node,
    origin: "bundled",
    ...(piVersion ? { piVersion } : {}),
    ...(installMode ? { installMode } : {}),
    ...(installMode === "release-lock" && RELEASE_LOCK.mode === "release-lock" ? { lockVersion: RELEASE_LOCK.version } : {}),
  });
  console.log(`  Wrote runtime-manifest.json (version ${serverPkg.version})`);
}

/**
 * Recursively visit every file under `root`, calling `cb(absPath, name)`
 * for files only. Directories are descended but not yielded.
 */
function walkPaths(root, cb) {
  const stack = [root];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const full = path.join(cur, e.name);
      if (e.isDirectory()) {
        stack.push(full);
      } else if (e.isFile()) {
        try {
          cb(full, e.name);
        } catch {}
      }
    }
  }
}

/**
 * Recursive directory size in bytes. Sums file sizes only; matches
 * `du -sh` semantics closely enough for the report. Defensively
 * try/catches every fs call so symlink loops / permission errors
 * don't abort the script.
 */
function dirSizeBytes(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const full = path.join(cur, e.name);
      if (e.isDirectory()) {
        stack.push(full);
      } else if (e.isFile()) {
        try {
          total += statSync(full).size;
        } catch {}
      }
    }
  }
  return total;
}

function humanBytes(bytes) {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)}K`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}M`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)}G`;
}
