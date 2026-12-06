#!/usr/bin/env node
/**
 * Builds a first-party plugin's runtime-delivered client (`dist/client/`) with the SDK Vite preset, and
 * rewrites its manifest for `npm pack`.
 *
 *   node scripts/build-plugin-client.mjs build   <pkgDir>   # preset build: entry = manifest `client`, one lazy chunk per claim `module`
 *   node scripts/build-plugin-client.mjs prepack <pkgDir>   # build, then rewrite claim `module` src → dist/client in package.json (backup kept)
 *   node scripts/build-plugin-client.mjs postpack <pkgDir>  # restore package.json from the backup
 *
 * Why the rewrite: in the workspace (build-time bundled) path a claim `module` names a SOURCE file
 * (`./src/client/X.tsx`) that the generated registry validates and lazy-imports. In the runtime path a `module`
 * must sit inside the asset root (`dist/client/`). The workspace manifest is therefore unchanged; only the
 * packed manifest points `module` at the built chunk (`./dist/client/X.js`, name = source basename).
 *
 * See change: externalize-flows-and-subagents (task 6.1, D9).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BACKUP = "package.json.prepack-backup";
const OUT_DIR = "dist/client";

const stem = (file) => path.basename(file).replace(/\.[cm]?[jt]sx?$/, "");

/** Output chunk name → source path for every claim `module`; throws on a basename collision. */
export function lazyModulesOf(manifest) {
  const lazy = {};
  for (const claim of manifest.claims ?? []) {
    if (!claim.module) continue;
    const name = stem(claim.module);
    const src = claim.module.replace(/^\.\//, "");
    if (lazy[name] && lazy[name] !== src) throw new Error(`lazy module name collision "${name}": ${lazy[name]} vs ${src}`);
    lazy[name] = src;
  }
  return lazy;
}

/** The packed manifest: claim `module` → `./dist/client/<name>.js`. Pure; leaves other fields untouched. */
export function rewriteManifest(pkg) {
  const m = pkg["pi-dashboard-plugin"];
  if (!m) throw new Error("no pi-dashboard-plugin manifest");
  const claims = (m.claims ?? []).map((c) => (c.module ? { ...c, module: `./${OUT_DIR}/${stem(c.module)}.js` } : c));
  return { ...pkg, "pi-dashboard-plugin": { ...m, claims } };
}

async function build(pkgDir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"));
  const m = pkg["pi-dashboard-plugin"];
  if (!m?.client || !m.clientBundle) throw new Error(`${pkgDir}: manifest needs client + clientBundle`);
  if (path.dirname(m.clientBundle.replace(/^\.\//, "")) !== OUT_DIR) throw new Error(`clientBundle must be ./${OUT_DIR}/index.js`);
  const clientUtils = path.join(repoRoot, "packages/client-utils/src");
  const jiti = createJiti(import.meta.url, { interopDefault: true });
  const { buildDashboardClient } = await jiti.import(path.join(repoRoot, "packages/dashboard-plugin-runtime/src/vite-plugin/index.ts"));
  await buildDashboardClient({
    root: pkgDir,
    entry: m.client.replace(/^\.\//, ""),
    lazyModules: lazyModulesOf(m),
    outDir: OUT_DIR,
    // Bundled client-utils helpers (MinimalChatView, useZoomPan…) carry Tailwind classes too.
    styles: m.clientStyles ? { sources: ["src", ...(fs.existsSync(clientUtils) ? [path.relative(pkgDir, clientUtils)] : [])] } : false,
  });
  console.error(`[build-plugin-client] ${m.id} → ${path.relative(repoRoot, path.join(pkgDir, OUT_DIR))}`);
}

function prepack(pkgDir) {
  const file = path.join(pkgDir, "package.json");
  const backup = path.join(pkgDir, BACKUP);
  if (fs.existsSync(backup)) throw new Error(`${backup} exists: a previous pack did not finish; restore it first (postpack)`);
  const original = fs.readFileSync(file, "utf8");
  fs.writeFileSync(backup, original);
  fs.writeFileSync(file, `${JSON.stringify(rewriteManifest(JSON.parse(original)), null, 2)}\n`);
}

function postpack(pkgDir) {
  const backup = path.join(pkgDir, BACKUP);
  if (!fs.existsSync(backup)) return;
  fs.renameSync(backup, path.join(pkgDir, "package.json"));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, dirArg] = process.argv.slice(2);
  const pkgDir = path.resolve(dirArg ?? process.cwd());
  if (mode === "build") await build(pkgDir);
  else if (mode === "prepack") {
    await build(pkgDir);
    prepack(pkgDir);
  } else if (mode === "postpack") postpack(pkgDir);
  else {
    console.error("usage: build-plugin-client.mjs build|prepack|postpack <pkgDir>");
    process.exit(2);
  }
}
