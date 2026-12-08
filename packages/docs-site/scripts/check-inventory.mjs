/**
 * Docs inventory check: does the feature registry cover everything user-facing?
 *
 * Two pure cores plus a CLI:
 *   harvestInventory(root)  -> sorted, unique ids harvested from the source tree
 *   checkInventory({...})   -> gap report { uncovered, unmappedBullets, staleKeys, ok }
 *
 * Id forms (all heuristics are regex scans, deterministic, no AST, no network):
 *   route:<path>        wouter `useRoute("…")` (multi-line ok) and `<Route path="…">`
 *                       anywhere under packages/client/src, plus `shell-overlay-route`
 *                       claim lines in generated/plugin-registry.tsx. Skipped: plugins
 *                       whose id contains `demo` or `fixture`, and `/api/` paths.
 *   dialog:<Name>       every `<Name>Dialog.tsx` under packages/client/src and the
 *                       bundled plugins' src/.
 *   settings:<id>       `{ id: "x", label: …, icon: … }` item lines (single line) in
 *                       components/settings/SettingsPanel.tsx. Group headers have no icon.
 *   plugin-page:<dir>   bundled plugin (packages/server/package.json
 *                       piDashboard.bundledPlugins) whose `pi-dashboard-plugin` manifest
 *                       claims a page slot: shell-overlay-route | content-view |
 *                       settings-section | resource-page-section.
 *   command:/<name>     `registerCommand("name"` in packages/<pkg>/src (demo/fixture
 *                       packages skipped) and manifest `command-route` claims.
 * Test files (`__tests__/`, `*.test.*`, `*.spec.*`) are never scanned. Commented-out
 * code is not stripped; a false id is excluded via src/inventory-exclusions.json.
 *
 * Coverage: an id is covered when some registry ShotTarget lists it in `covers`
 * (optional string[]) or it is a key of src/inventory-exclusions.json `{ id: reason }`.
 * Bullets of docs/user-features.md are normalized (lowercase, `**` dropped, whitespace
 * collapsed) and must each be a key (normalized the same way) of
 * src/user-features-map.json `{ bullet: featureId | { exclude: reason } }`.
 *
 * Run: `tsx scripts/check-inventory.mjs` (tsx needed to import the TS registry).
 * Exits non-zero on gaps. See change: add-public-docs-animated-tutorials (design D4).
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PAGE_SLOTS = new Set(["shell-overlay-route", "content-view", "settings-section", "resource-page-section"]);
const SKIP_DIRS = new Set(["node_modules", "dist", "build", "__tests__", "__mocks__", ".git"]);
const SKIPPED_PLUGIN = /demo|fixture/;

// ---------- checkInventory (pure) ----------

/** Case-, whitespace- and `**`-insensitive form of a bullet / map key. */
export function normalizeBullet(text) {
  return String(text).replace(/\*\*/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

function extractBullets(md) {
  const out = [];
  for (const line of String(md ?? "").split(/\r?\n/)) {
    const m = /^\s*[-*]\s+(.+)$/.exec(line);
    if (m) out.push(normalizeBullet(m[1]));
  }
  return out;
}

function collectCovers(registry) {
  const covered = new Set();
  const visit = (node) => {
    for (const target of node?.shots ?? []) {
      if (Array.isArray(target?.covers)) for (const id of target.covers) covered.add(String(id));
    }
    for (const child of node?.children ?? []) visit(child);
  };
  for (const node of registry ?? []) visit(node);
  return covered;
}

export function checkInventory({ inventory, registry, exclusions, featuresMap, bulletsMd }) {
  const covered = collectCovers(registry);
  const excluded = exclusions ?? {};
  const uncovered = [...new Set(inventory ?? [])]
    .filter((id) => !covered.has(id) && !Object.hasOwn(excluded, id))
    .sort();

  const bullets = new Set(extractBullets(bulletsMd));
  const mapped = new Set(Object.keys(featuresMap ?? {}).map(normalizeBullet));
  const unmappedBullets = [...bullets].filter((b) => !mapped.has(b));
  const staleKeys = Object.keys(featuresMap ?? {}).filter((k) => !bullets.has(normalizeBullet(k)));

  return { uncovered, unmappedBullets, staleKeys, ok: !uncovered.length && !unmappedBullets.length && !staleKeys.length };
}

// ---------- harvestInventory (pure over a directory tree) ----------

function isTestFile(name) {
  return /\.(test|spec)\.[cm]?[jt]sx?$/.test(name);
}

function* walk(dir) {
  let names;
  try {
    names = readdirSync(dir).sort();
  } catch {
    return;
  }
  for (const name of names) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) yield* walk(full);
    else if (!isTestFile(name)) yield full;
  }
}

const read = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
};

const isCode = (f) => /\.[cm]?[jt]sx?$/.test(f);
const isApiPath = (p) => p === "/api" || p.startsWith("/api/");

function harvestRoutes(clientSrc, ids) {
  const useRoute = /\buseRoute\(\s*["'`]([^"'`]+)["'`]/g;
  const routeEl = /<Route\s[^>]*?\bpath=(?:"([^"]+)"|\{\s*["'`]([^"'`]+)["'`]\s*\})/g;
  for (const file of walk(clientSrc)) {
    if (!isCode(file)) continue;
    const src = read(file);
    for (const m of src.matchAll(useRoute)) ids.add(`route:${m[1]}`);
    for (const m of src.matchAll(routeEl)) ids.add(`route:${m[1] ?? m[2]}`);
  }
  // Plugin overlay routes: one claim per line in the generated registry.
  const registry = read(join(clientSrc, "generated", "plugin-registry.tsx"));
  const claim = /pluginId:\s*"([^"]+)"[^\n]*?\bslot:\s*"shell-overlay-route"[^\n]*?\bpath:\s*"([^"]+)"/g;
  for (const m of registry.matchAll(claim)) {
    if (SKIPPED_PLUGIN.test(m[1]) || isApiPath(m[2])) continue;
    ids.add(`route:${m[2]}`);
  }
}

function harvestDialogs(dirs, ids) {
  for (const dir of dirs) {
    for (const file of walk(dir)) {
      const m = /([A-Za-z0-9_]+Dialog)\.tsx$/.exec(file);
      if (m) ids.add(`dialog:${m[1]}`);
    }
  }
}

function harvestSettings(clientSrc, ids) {
  const src = read(join(clientSrc, "components", "settings", "SettingsPanel.tsx"));
  for (const m of src.matchAll(/\{\s*id:\s*"([\w-]+)",\s*label:[^\n]*\bicon:/g)) ids.add(`settings:${m[1]}`);
}

function bundledPluginDirs(root) {
  const pkg = readJson(join(root, "packages", "server", "package.json"));
  const list = pkg?.piDashboard?.bundledPlugins;
  return Array.isArray(list) ? list.map(String).filter((d) => !SKIPPED_PLUGIN.test(d)) : [];
}

function harvestPlugins(root, ids) {
  for (const dir of bundledPluginDirs(root)) {
    const manifest = readJson(join(root, "packages", dir, "package.json"))?.["pi-dashboard-plugin"];
    for (const claim of manifest?.claims ?? []) {
      if (PAGE_SLOTS.has(claim?.slot)) ids.add(`plugin-page:${dir}`);
      if (claim?.slot === "command-route" && typeof claim.command === "string") {
        ids.add(`command:/${claim.command.replace(/^\//, "")}`);
      }
    }
  }
}

function harvestCommands(root, ids) {
  const packagesDir = join(root, "packages");
  let pkgs;
  try {
    pkgs = readdirSync(packagesDir).sort();
  } catch {
    return;
  }
  for (const pkg of pkgs) {
    if (SKIPPED_PLUGIN.test(pkg)) continue;
    for (const file of walk(join(packagesDir, pkg, "src"))) {
      if (!isCode(file)) continue;
      for (const m of read(file).matchAll(/\bregisterCommand\(\s*["'`]([^"'`]+)["'`]/g)) ids.add(`command:/${m[1]}`);
    }
  }
}

export function harvestInventory(root) {
  const ids = new Set();
  const clientSrc = join(root, "packages", "client", "src");
  harvestRoutes(clientSrc, ids);
  harvestDialogs([clientSrc, ...bundledPluginDirs(root).map((d) => join(root, "packages", d, "src"))], ids);
  harvestSettings(clientSrc, ids);
  harvestPlugins(root, ids);
  harvestCommands(root, ids);
  return [...ids].sort();
}

// ---------- CLI ----------

function loadMap(file) {
  if (!existsSync(file)) writeFileSync(file, "{}\n");
  return readJson(file) ?? {};
}

export function formatReport(report) {
  const section = (title, items) => (items.length ? [`${title} (${items.length}):`, ...items.map((i) => `  ${i}`)] : []);
  return [
    ...section("Uncovered inventory ids (add to a target's `covers` or src/inventory-exclusions.json)", report.uncovered),
    ...section("Unmapped docs/user-features.md bullets (add to src/user-features-map.json)", report.unmappedBullets),
    ...section("Stale src/user-features-map.json keys (bullet no longer exists)", report.staleKeys),
  ];
}

export async function main() {
  const root = join(HERE, "..", "..", "..");
  const { REGISTRY } = await import(pathToFileURL(join(HERE, "..", "src", "docs-registry.ts")).href);
  const report = checkInventory({
    inventory: harvestInventory(root),
    registry: REGISTRY,
    exclusions: loadMap(join(HERE, "..", "src", "inventory-exclusions.json")),
    featuresMap: loadMap(join(HERE, "..", "src", "user-features-map.json")),
    bulletsMd: read(join(root, "docs", "user-features.md")),
  });
  if (report.ok) {
    console.log("check-inventory: OK, no gaps");
    return 0;
  }
  console.error(`check-inventory: gaps found\n${formatReport(report).join("\n")}`);
  console.error(
    `check-inventory: ${report.uncovered.length} uncovered, ${report.unmappedBullets.length} unmapped bullet(s), ${report.staleKeys.length} stale key(s)`,
  );
  return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(await main());
