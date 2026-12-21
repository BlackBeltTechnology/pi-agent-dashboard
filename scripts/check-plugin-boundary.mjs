#!/usr/bin/env node
/**
 * Plugin/core boundary gate. Core packages and plugins SHALL NOT import plugin
 * packages. A ratcheting allowlist (`scripts/plugin-boundary-allowlist.json`)
 * records the known edges: a NEW edge or a STALE row fails the run.
 *
 *   node scripts/check-plugin-boundary.mjs [--root <dir>] [--allowlist <file>]
 *                                          [--no-allowlist] [--write-baseline]
 *                                          [--strict] [--debt-base <file>]
 *
 *   --no-allowlist    report every edge as NEW (ignore the allowlist file)
 *   --write-baseline  rewrite the allowlist from current edges; rows that still
 *                     match keep reason/disposition/removedBy, stale rows drop;
 *                     `pluginLiteralRows` re-baselined (new hits seeded `fix`,
 *                     counts refreshed, key always written)
 *   --strict          also fail on every matching `fix` row (edge or plugin literal)
 *   --debt-base <f>   debt only shrinks: fail on a `fix` row absent from base
 *                     allowlist <f>, or a grown `fix` literal count
 *
 * Plugin set = packages whose `package.json#pi-dashboard-plugin` or adjacent
 * `dashboard-plugin.json` exists (never a name pattern). "Core" = every other
 * `packages/*` package. Edges: ts imports (`ts.preProcessFile`), mock / dynamic
 * template literals, all four package.json dependency fields, CSS `@source`.
 * Rows are keyed `(from, to)` — line numbers never enter the key, so churn
 * above an import does not invalidate a row.
 *
 * Exemptions are computed from manifests on every run, never stored as rows:
 *   - the generated client plugin registry / plugin-sources.css;
 *   - `packages/client/package.json` `dependencies` on a bundled plugin
 *     (non-fixture, declares `client`);
 *   - fixture plugins used from tests or `devDependencies`.
 *
 * `./host` symbol check (design D6/X7): the runtime root re-exports every
 * `dashboard-plugin-runtime/src/host.ts` name as `@deprecated` for one minor. An
 * in-repo plugin file (test or prod) importing / re-exporting such a name from
 * the package ROOT fails unless the allowlist's `hostRootImports` has a row
 * `{ file, expires, reason }` covering it. `expires` (`MAJOR.MINOR[.PATCH]`) is
 * inclusive: valid while the runtime package version <= `expires`, an error once
 * greater. A row whose file no longer violates is STALE. Skipped when
 * `src/host.ts` is absent.
 *
 * Flow-literal check (D8): a string literal starting `flow:` / `flow_` /
 * `flow-`, or containing `pi-flows`, in a NON-TEST core source
 * (`packages/{extension,server,shared,client}/src`) fails — core names no
 * pi-flows channel, message or entry type. Comments are ignored; the generated
 * client plugin registry is exempt. Known catalog / false-positive hits live in
 * the allowlist's `literalRows` (`{ file, literal, reason }`); a row with no
 * matching literal is STALE.
 *
 * Plugin-literal check (enforce-plugin-boundary-in-ci D5): a non-test core literal
 * (same scope as D8; module specifiers excluded — those are edges) naming a
 * plugin fails: equal to a manifest id / claim `customType` / plugin package
 * name, starting `<id>.` `<id>:` `<id>-` `<id>_` `plugin.<id>.`, or holding
 * `/api/plugins/<id>` + `/` `?` `` ` `` or end. Case-sensitive; names read from
 * manifests every run. Rows: `pluginLiteralRows` `{ file, literal, count, reason,
 * disposition: keep|fix }` — NEW above count, STALE below; malformed row = exit 2.
 *
 * Role-vocabulary check (extract-roles-from-core D6): a non-test core source
 * (`packages/{extension,server,shared,client,dashboard-plugin-runtime}/src`) naming role
 * mechanics fails — providers.json role keys, role WS verbs / event channels, `/api/roles*`,
 * `providers.json#roles`, `unresolved-role`, a default role ref (`@fast[:level]`) as a whole
 * literal, or the identifiers `lookupRole` / `DEFAULT_ROLE_NAMES` / `loadRoleConfig` /
 * `saveRoleConfig`. Rows: `roleVocabRows` `{ file, literal, count, reason, disposition: keep }`,
 * at most `ROLE_VOCAB_KEEP_MAX` (4) — NEW above count, STALE below.
 *
 * Unique ids: two plugin packages declaring one manifest id fail in every mode
 * (incl. --write-baseline), never allowlistable.
 *
 * Edge dispositions (D6): `integration-keep` | `fix` only (else exit 2);
 * `integration-keep` only on `test` edges and `devDependencies` `pkg` edges
 * (else INVALID-KEEP). A plugin in several dependency fields counts as the most
 * production-like one.
 *
 * Exit: 0 ok, 1 violations, 2 script error. No dependencies beyond `typescript`.
 *
 * See change: decouple-plugins-from-core; update-flows-plugin (D8); enforce-plugin-boundary-in-ci;
 * extract-roles-from-core (D6).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ALLOWLIST_REL = "scripts/plugin-boundary-allowlist.json";
const PACKAGES = "packages";
const SKIP_DIRS = new Set(["node_modules", "dist", "build", "coverage", ".git", ".worktrees", "release", "out"]);
const SOURCE_FILE = /\.[cm]?[jt]sx?$/;
const DEP_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
const KIND_ORDER = ["prod", "test", "pkg", "css", "host"];
// Built by concatenation: the pnpm contract test scans string literals for undeclared workspace imports.
const RUNTIME_ROOT = `${"@blackbelt-technology"}/dashboard-plugin-runtime`;
const RUNTIME_HOST = `${RUNTIME_ROOT}/host`;
const RUNTIME_DIR = "packages/dashboard-plugin-runtime";
const GENERATED = new Set([
  "packages/client/src/generated/plugin-registry.tsx",
  "packages/client/src/generated/plugin-sources.css",
]);
const CLIENT_PKG = "packages/client/package.json";

/** Test sources: test dirs, `*.test.*` / `*.spec.*`, and vitest/jest setup files. */
const TEST_PATH =
  /(^|\/)(__tests__|__mocks__|tests?|test-support|e2e)\/|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)(vitest|jest)[.-][\w.-]*setup[\w.-]*\.[cm]?[jt]s$|(^|\/)[\w.-]*\.setup\.[cm]?[jt]s$|(^|\/)setup\.[cm]?[jt]s$/;
export const isTestFile = (rel) => TEST_PATH.test(rel);

const MOCK_LITERAL = /\b(?:vi|jest)\s*\.\s*(?:do)?(?:mock|unmock|importActual|requireActual)\s*\(\s*(["'`])([^"'`$]+)\1/g;
const DYNAMIC_TEMPLATE = /\b(?:import|require)\s*\(\s*`([^`$]*)/g;
const CSS_SOURCE = /@source\s+(?:not\s+)?(?:inline\()?\s*["']([^"']+)["']/g;

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** One record per `packages/<dir>` holding a package.json. */
function loadPackages(root) {
  const base = path.join(root, PACKAGES);
  const pkgs = [];
  for (const dir of fs.existsSync(base) ? fs.readdirSync(base).sort() : []) {
    const json = readJson(path.join(base, dir, "package.json"));
    if (!json) continue;
    const sidecar = readJson(path.join(base, dir, "dashboard-plugin.json"));
    const manifest = json["pi-dashboard-plugin"] ?? sidecar;
    const m = manifest && typeof manifest === "object" ? manifest : {};
    pkgs.push({
      dir,
      name: json.name,
      isPlugin: Boolean(manifest),
      fixture: m.fixture === true,
      hasClient: Boolean(m.client),
      id: typeof m.id === "string" && m.id ? m.id : null,
      customTypes: (Array.isArray(m.claims) ? m.claims : []).map((c) => c?.customType).filter((t) => typeof t === "string" && t),
    });
  }
  return pkgs;
}

function buildContext(root) {
  const pkgs = loadPackages(root);
  const byDir = new Map(pkgs.map((p) => [p.dir, p]));
  const byName = new Map(pkgs.filter((p) => p.name).map((p) => [p.name, p]));
  const bundled = new Set(pkgs.filter((p) => p.isPlugin && !p.fixture && p.hasClient).map((p) => p.dir));
  return { root, byDir, byName, bundled };
}

function* walk(dir, base = dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* walk(path.join(dir, entry.name), base);
    } else if (entry.isFile()) {
      yield path.relative(base, path.join(dir, entry.name)).split(path.sep).join("/");
    }
  }
}

const packageDirOf = (rel) => (rel.startsWith(`${PACKAGES}/`) ? rel.split("/")[1] : null);

/** Package dir a module specifier or relative path points at, or null. */
function resolveTarget(spec, fromRel, ctx) {
  if (spec.startsWith(".")) {
    const joined = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec));
    return packageDirOf(joined);
  }
  const m = spec.match(/^(@[^/]+\/[^/]+|[^/@][^/]*)/);
  return m ? (ctx.byName.get(m[1])?.dir ?? null) : null;
}

/** Every module specifier of a ts/js file: imports, requires, mock literals. */
function tsSpecifiers(content) {
  const specs = new Set();
  for (const f of ts.preProcessFile(content, true, true).importedFiles) specs.add(f.fileName);
  return specs;
}

/** Offsets of block comments, so literal scanners skip commented-out code. */
function blockComments(content) {
  return [...content.matchAll(/\/\*[\s\S]*?\*\//g)].map((m) => [m.index, m.index + m[0].length]);
}

function isCommented(content, index, blocks) {
  if (blocks.some(([a, b]) => index >= a && index < b)) return true;
  const lineStart = content.lastIndexOf("\n", index) + 1;
  return /(^|[^:])\/\//.test(content.slice(lineStart, index));
}

/** `vi|jest.(do)?mock|importActual("lit")` and `` import(`lit${x}`) `` prefixes. */
function literalSpecifiers(content) {
  const specs = new Set();
  const blocks = blockComments(content);
  for (const re of [MOCK_LITERAL, DYNAMIC_TEMPLATE]) {
    for (const m of content.matchAll(re)) {
      if (!isCommented(content, m.index, blocks)) specs.add(m[2] ?? m[1]);
    }
  }
  return specs;
}

function scanTsFile(rel, content, ctx) {
  const specs = new Set([...tsSpecifiers(content), ...literalSpecifiers(content)]);
  const kind = isTestFile(rel) ? "test" : "prod";
  const refs = [];
  for (const spec of specs) {
    const to = resolveTarget(spec, rel, ctx);
    if (isHostSpecifier(spec)) refs.push({ from: rel, to: "dashboard-plugin-runtime/host", kind: "host" });
    else if (to) refs.push({ from: rel, to, kind });
  }
  return refs;
}

const isHostSpecifier = (spec) => spec === RUNTIME_HOST || spec.startsWith(`${RUNTIME_HOST}/`);

function scanPackageJson(rel, json, ctx) {
  const refs = [];
  for (const field of DEP_FIELDS) {
    for (const dep of Object.keys(json?.[field] ?? {})) {
      const to = ctx.byName.get(dep)?.dir;
      if (to) refs.push({ from: rel, to, kind: "pkg", field });
    }
  }
  return refs;
}

function scanCssFile(rel, content, ctx) {
  const refs = [];
  for (const m of content.matchAll(CSS_SOURCE)) {
    const to = resolveTarget(m[1].startsWith(".") ? m[1] : `./${m[1]}`, rel, ctx);
    if (to) refs.push({ from: rel, to, kind: "css" });
  }
  return refs;
}

/** Raw references of one file, before plugin classification and exemptions. */
function scanFile(rel, ctx) {
  const abs = path.join(ctx.root, rel);
  if (SOURCE_FILE.test(rel)) return scanTsFile(rel, fs.readFileSync(abs, "utf8"), ctx);
  if (rel.endsWith(".css")) return scanCssFile(rel, fs.readFileSync(abs, "utf8"), ctx);
  if (/^packages\/[^/]+\/package\.json$/.test(rel)) return scanPackageJson(rel, readJson(abs), ctx);
  return [];
}

function isExempt(ref, ctx) {
  if (GENERATED.has(ref.from)) return true;
  const target = ctx.byDir.get(ref.to);
  if (target.fixture && (ref.kind === "test" || ref.field === "devDependencies")) return true;
  return ref.from === CLIENT_PKG && ref.field === "dependencies" && ctx.bundled.has(ref.to);
}

function isViolation(ref, ctx) {
  if (ref.kind === "host") return !isTestFile(ref.from) && ctx.byDir.get(packageDirOf(ref.from))?.isPlugin === true;
  if (ref.to === packageDirOf(ref.from)) return false;
  return ctx.byDir.get(ref.to)?.isPlugin === true && !isExempt(ref, ctx);
}

// Most production-like first (design D6): a plugin listed in several fields keeps the earliest.
const FIELD_RANK = ["dependencies", "peerDependencies", "optionalDependencies", "devDependencies"];

/**
 * Forbidden edges, one per `(from, to)`, sorted by kind then path. `pkg` edges carry the
 * dependency `field` (the most production-like one when a plugin is listed in several).
 */
export function findEdges(root) {
  const ctx = buildContext(root);
  const edges = new Map();
  for (const rel of walk(path.join(root, PACKAGES), root)) {
    for (const ref of scanFile(rel, ctx)) if (isViolation(ref, ctx)) mergeEdge(edges, ref);
  }
  return [...edges.values()].sort(compareRows);
}

/** Add `ref` as an edge, or lift an existing pkg edge's `field` to the more production-like one. */
function mergeEdge(edges, ref) {
  const prev = edges.get(rowKey(ref));
  if (!prev) edges.set(rowKey(ref), { from: ref.from, to: ref.to, kind: ref.kind, ...(ref.field ? { field: ref.field } : {}) });
  else if (ref.field && FIELD_RANK.indexOf(ref.field) < FIELD_RANK.indexOf(prev.field)) prev.field = ref.field;
}

/** Workspace plugin ids declared by more than one package → violation lines (never allowlistable). */
export function findDuplicateIds(root) {
  const byId = new Map();
  for (const p of loadPackages(root)) {
    if (!p.isPlugin || !p.id) continue;
    byId.set(p.id, [...(byId.get(p.id) ?? []), `${PACKAGES}/${p.dir}`]);
  }
  return [...byId]
    .filter(([, dirs]) => dirs.length > 1)
    .map(([id, dirs]) => `DUPLICATE-ID plugin id "${id}" is declared by ${dirs.join(", ")} — plugin ids must be unique; rename one`);
}

const rowKey = (r) => `${r.from}\u0000${r.to}`;
const kindRank = (k) => (KIND_ORDER.indexOf(k) === -1 ? KIND_ORDER.length : KIND_ORDER.indexOf(k));
const compareRows = (a, b) =>
  kindRank(a.kind) - kindRank(b.kind) || a.from.localeCompare(b.from) || a.to.localeCompare(b.to);

/** Names exported by `dashboard-plugin-runtime/src/host.ts` (empty when absent). */
function hostExportNames(root) {
  const file = path.join(root, RUNTIME_DIR, "src", "host.ts");
  if (!fs.existsSync(file)) return new Set();
  const sf = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const names = new Set();
  for (const n of sf.statements) {
    if (ts.isExportDeclaration(n) && n.exportClause && ts.isNamedExports(n.exportClause)) {
      for (const e of n.exportClause.elements) names.add(e.name.text);
    } else if (ts.isVariableStatement(n) && n.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
      for (const d of n.declarationList.declarations) if (ts.isIdentifier(d.name)) names.add(d.name.text);
    } else if (
      (ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) &&
      n.name &&
      n.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    ) {
      names.add(n.name.text);
    }
  }
  return names;
}

/** Host names a file imports / re-exports from the package ROOT (not a subpath). */
function rootHostNamesOf(content, hostNames) {
  const sf = ts.createSourceFile("x.tsx", content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = new Set();
  for (const n of sf.statements) {
    const named = ts.isImportDeclaration(n) ? n.importClause?.namedBindings : ts.isExportDeclaration(n) ? n.exportClause : undefined;
    if (!(ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) || n.moduleSpecifier?.text !== RUNTIME_ROOT) continue;
    if (!named || !(ts.isNamedImports(named) || ts.isNamedExports(named))) continue;
    for (const e of named.elements) {
      const name = (e.propertyName ?? e.name).text;
      if (hostNames.has(name)) found.add(name);
    }
  }
  return [...found].sort();
}

/** In-repo plugin files that import a `./host` name from the runtime root: `{ file, names }`. */
export function findHostRootImports(root) {
  const hostNames = hostExportNames(root);
  if (hostNames.size === 0) return [];
  const ctx = buildContext(root);
  const out = [];
  for (const rel of walk(path.join(root, PACKAGES), root)) {
    if (!SOURCE_FILE.test(rel) || rel.startsWith(`${RUNTIME_DIR}/`)) continue;
    if (ctx.byDir.get(packageDirOf(rel))?.isPlugin !== true) continue;
    const content = fs.readFileSync(path.join(root, rel), "utf8");
    if (!content.includes(RUNTIME_ROOT)) continue;
    const names = rootHostNamesOf(content, hostNames);
    if (names.length) out.push({ file: rel, names });
  }
  return out.sort((a, b) => a.file.localeCompare(b.file));
}

/** `MAJOR.MINOR[.PATCH]` → numeric triple; a missing patch is `Infinity` (the whole minor is covered). */
function parseVersionLoose(v) {
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(v ?? ""));
  return m ? [Number(m[1]), Number(m[2]), m[3] === undefined ? Number.POSITIVE_INFINITY : Number(m[3])] : null;
}
const compareVersions = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

function runtimeVersion(root) {
  const v = readJson(path.join(root, RUNTIME_DIR, "package.json"))?.version;
  const parsed = parseVersionLoose(v);
  return parsed ? { text: v, parsed } : null;
}

/** Compare host-root imports with `hostRootImports` rows → violation lines. */
export function reconcileHostRoot(imports, rows, version) {
  const lines = [];
  const rowByFile = new Map(rows.map((r) => [r.file, r]));
  const importFiles = new Set(imports.map((i) => i.file));
  for (const { file, names } of imports) {
    const row = rowByFile.get(file);
    if (!row) {
      lines.push(
        `HOST-IMPORT ${file} imports ${names.join(", ")} from the runtime root — import it from the ./host subpath of dashboard-plugin-runtime (./test-support for __reset*ForTests helpers)`,
      );
      continue;
    }
    const expires = parseVersionLoose(row.expires);
    if (!expires) {
      lines.push(`HOST-IMPORT allowlist row for ${file} has no valid "expires" (MAJOR.MINOR[.PATCH])`);
    } else if (version && compareVersions(version.parsed, expires) > 0) {
      lines.push(
        `EXPIRED host-import allowlist row ${file} (expires ${row.expires}; runtime is ${version.text}) — migrate ${file} to ./host or ./test-support and delete the row`,
      );
    }
  }
  for (const row of rows) {
    if (!importFiles.has(row.file)) lines.push(`STALE host-import allowlist row ${row.file} — no host name imported from the root any more, delete it`);
  }
  return lines;
}

// ── Flow-literal check (update-flows-plugin D8) ─────────────────────
const LITERAL_CORE = ["extension", "server", "shared", "client"];
const FLOW_LITERAL = /^(flow[:_-])|pi-flows/;

const MOCK_CALL = /^(?:vi|jest)\.(?:do)?(?:mock|unmock|importActual|requireActual)$/;

/**
 * A literal that IS a module specifier (import/export from, `import()`, `require()`, `vi.mock()`,
 * `import x = require()`, `import("x")` types, `declare module "x"`). Those are import edges, which
 * the edge check owns; the plugin-literal check skips them (enforce-plugin-boundary-in-ci).
 */
function isModuleSpecifier(n) {
  const owner = templateOwner(n);
  if (owner !== n) return owner ? isModuleSpecifier(owner) : false;
  const p = n.parent;
  if (!p) return false;
  if ((ts.isImportDeclaration(p) || ts.isExportDeclaration(p)) && p.moduleSpecifier === n) return true;
  if (ts.isExternalModuleReference(p) || (ts.isModuleDeclaration(p) && p.name === n)) return true;
  if (ts.isLiteralTypeNode(p) && p.parent && ts.isImportTypeNode(p.parent)) return true;
  return ts.isCallExpression(p) && p.arguments[0] === n && isSpecifierCallee(p.expression);
}

/** A template part (`import(\`pkg${x}\`)`) belongs to its TemplateExpression (or null); any other node is its own owner. */
function templateOwner(n) {
  if (!(ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n))) return n;
  let t = n.parent;
  while (t && !ts.isTemplateExpression(t)) t = t.parent;
  return t ?? null;
}

/** `import(...)`, `require(...)`, `vi|jest.(do)?mock|unmock|importActual|requireActual(...)`. */
function isSpecifierCallee(callee) {
  if (callee.kind === ts.SyntaxKind.ImportKeyword) return true;
  if (ts.isIdentifier(callee)) return callee.text === "require";
  return ts.isPropertyAccessExpression(callee) && MOCK_CALL.test(callee.getText());
}

/**
 * String-literal texts (plain + no-substitution template + template heads/spans) with their line.
 * `skipSpecifiers` drops module specifiers (see `isModuleSpecifier`).
 */
function stringLiterals(rel, content, { skipSpecifiers = false } = {}) {
  const kind = rel.endsWith(".tsx") || rel.endsWith(".jsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(rel, content, ts.ScriptTarget.Latest, true, kind);
  const out = [];
  const visit = (n) => {
    if (
      (ts.isStringLiteral(n) ||
        ts.isNoSubstitutionTemplateLiteral(n) ||
        ts.isTemplateHead(n) ||
        ts.isTemplateMiddle(n) ||
        ts.isTemplateTail(n)) &&
      !(skipSpecifiers && isModuleSpecifier(n))
    ) {
      out.push({ literal: n.text, line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1 });
    }
    // JSX attribute string values are StringLiterals too; JSX text is not a literal.
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

const isLiteralScope = (rel) =>
  LITERAL_CORE.some((p) => rel.startsWith(`${PACKAGES}/${p}/src/`)) &&
  SOURCE_FILE.test(rel) &&
  !rel.endsWith(".d.ts") &&
  !isTestFile(rel) &&
  !GENERATED.has(rel) &&
  !rel.startsWith(`${PACKAGES}/client/src/generated/`);

/** Every flow literal in non-test core sources: `{ file, line, literal }`. */
export function findFlowLiterals(root) {
  const out = [];
  for (const rel of walk(path.join(root, PACKAGES), root)) {
    if (!isLiteralScope(rel)) continue;
    const content = fs.readFileSync(path.join(root, rel), "utf8");
    if (!/flow[:_-]|pi-flows/.test(content)) continue;
    for (const { literal, line } of stringLiterals(rel, content)) {
      if (FLOW_LITERAL.test(literal)) out.push({ file: rel, line, literal });
    }
  }
  return out.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

/** Compare literal hits with `literalRows` (`{ file, literal }`) → violation lines. */
export function reconcileLiterals(hits, rows) {
  const lines = [];
  const key = (r) => `${r.file}\u0000${r.literal}`;
  const allowed = new Set(rows.map(key));
  const seen = new Set(hits.map(key));
  for (const h of hits) {
    if (!allowed.has(key(h))) {
      lines.push(`FLOW-LITERAL ${h.file}:${h.line} "${h.literal.slice(0, 80)}" — core names no pi-flows channel/type; move it into the flows plugin or a generic seam`);
    }
  }
  for (const r of rows) {
    if (!seen.has(key(r))) lines.push(`STALE literal allowlist row ${r.file} "${r.literal}" — no such literal any more, delete it`);
  }
  return lines;
}

// ── Plugin-literal check (enforce-plugin-boundary-in-ci D2/D4/D5) ────
export const SEED_REASON = "seeded by enforce-plugin-boundary-in-ci: move into the plugin or justify keep";
const LITERAL_DISPOSITIONS = new Set(["keep", "fix"]);
const NAMESPACE_SEPARATORS = [".", ":", "-", "_"];

/** Every name a plugin is known by, from manifests and package.json: `{ id, exact: Set, prefixes, route }[]`. */
function pluginNames(root) {
  return loadPackages(root)
    .filter((p) => p.isPlugin && p.id)
    .map((p) => ({
      id: p.id,
      exact: new Set([p.id, ...p.customTypes, ...(p.name ? [p.name] : [])]),
      prefixes: [...NAMESPACE_SEPARATORS.map((s) => `${p.id}${s}`), `plugin.${p.id}.`],
      route: `/api/plugins/${p.id}`,
    }));
}

/** The id of the first plugin a literal text names, or null (design D5; case-sensitive). */
function namedPlugin(text, plugins) {
  if (!text) return null;
  for (const p of plugins) {
    if (p.exact.has(text) || p.prefixes.some((x) => text.startsWith(x))) return p.id;
    let i = text.indexOf(p.route);
    while (i !== -1) {
      const next = text[i + p.route.length];
      if (next === undefined || next === "/" || next === "?" || next === "`") return p.id;
      i = text.indexOf(p.route, i + 1);
    }
  }
  return null;
}

/** Every core literal naming a plugin: `{ file, line, literal, id }`, sorted by file then line. */
export function findPluginLiterals(root) {
  const plugins = pluginNames(root);
  if (plugins.length === 0) return [];
  const out = [];
  for (const rel of walk(path.join(root, PACKAGES), root)) {
    if (!isLiteralScope(rel)) continue;
    for (const { literal, line } of stringLiterals(rel, fs.readFileSync(path.join(root, rel), "utf8"), { skipSpecifiers: true })) {
      const id = namedPlugin(literal, plugins);
      if (id) out.push({ file: rel, line, literal, id });
    }
  }
  return out.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

const literalKey = (r) => `${r.file}\u0000${r.literal}`;
const fmtLiteral = (s) => JSON.stringify(s.length > 80 ? `${s.slice(0, 80)}…` : s);

/** Hits grouped per `(file, literal)` → `Map<key, hit[]>`. */
function groupHits(hits) {
  const groups = new Map();
  for (const h of hits) groups.set(literalKey(h), [...(groups.get(literalKey(h)) ?? []), h]);
  return groups;
}

/** Throws (script error) on a malformed plugin-literal row, naming it. */
function validatePluginLiteralRows(rows) {
  const seen = new Set();
  for (const r of rows) {
    if (seen.has(literalKey(r))) throw new Error(`pluginLiteralRows: duplicate row ${r?.file} ${JSON.stringify(r?.literal)} — one row per (file, literal)`);
    seen.add(literalKey(r));
    const name = `${r?.file} ${JSON.stringify(r?.literal)}`;
    if (typeof r?.file !== "string" || typeof r?.literal !== "string") throw new Error(`pluginLiteralRows: row ${name} needs "file" and "literal"`);
    if (!Number.isInteger(r.count) || r.count < 1) throw new Error(`pluginLiteralRows: row ${name} needs a positive integer "count"`);
    if (typeof r.reason !== "string" || !r.reason.trim() || r.reason === PLACEHOLDER) {
      throw new Error(`pluginLiteralRows: row ${name} needs a non-placeholder "reason"`);
    }
    if (!LITERAL_DISPOSITIONS.has(r.disposition)) throw new Error(`pluginLiteralRows: row ${name} has disposition ${JSON.stringify(r.disposition)} (keep | fix)`);
  }
}

/** Compare plugin-literal hits with counted `pluginLiteralRows` → NEW (above count) / STALE (below) lines. */
export function reconcilePluginLiterals(hits, rows) {
  const lines = [];
  const groups = groupHits(hits);
  const rowByKey = new Map(rows.map((r) => [literalKey(r), r]));
  for (const [key, group] of groups) {
    const allowed = rowByKey.get(key)?.count ?? 0;
    for (const h of group.slice(allowed)) {
      lines.push(
        `NEW plugin-literal ${h.file}:${h.line} ${fmtLiteral(h.literal)} — core names plugin "${h.id}" (${group.length} found, ${allowed} allowlisted); move it into the plugin or a generic seam`,
      );
    }
  }
  for (const r of rows) {
    const found = groups.get(literalKey(r))?.length ?? 0;
    if (found < r.count) lines.push(`STALE plugin-literal row ${r.file} ${fmtLiteral(r.literal)} — count ${r.count}, found ${found}; lower the count or delete the row`);
  }
  return lines;
}

/** Rewrite `pluginLiteralRows` from current hits: counts refreshed, annotations kept, new hits seeded as `fix`. */
function rebaselinePluginLiterals(hits, rows) {
  const old = new Map(rows.map((r) => [literalKey(r), r]));
  return [...groupHits(hits)]
    .map(([key, group]) => {
      const { file, literal } = group[0];
      const prev = old.get(key);
      return { file, literal, count: group.length, reason: prev?.reason ?? SEED_REASON, disposition: prev?.disposition ?? "fix", ...prev, count: group.length };
    })
    .sort((a, b) => a.file.localeCompare(b.file) || a.literal.localeCompare(b.literal));
}

/** Optional `pluginLiteralRows` (`{ file, literal, count, reason, disposition }`). */
function loadPluginLiteralRows(file) {
  if (!fs.existsSync(file)) return [];
  const rows = readJson(file)?.pluginLiteralRows;
  if (rows === undefined) return [];
  if (!Array.isArray(rows)) throw new Error(`${file}: "pluginLiteralRows" must be an array`);
  return rows;
}

// ── Role-vocabulary check (extract-roles-from-core D6, testing strategy 6) ──
const ROLE_VOCAB_CORE = [...LITERAL_CORE, "dashboard-plugin-runtime"];
/** Mirrors the roles plugin's `DEFAULT_ROLE_NAMES` (core may not import it). */
const ROLE_NAMES = ["planning", "coding", "compact", "fast", "vision", "research", "naming"];
/**
 * Role mechanics a core literal may not name: providers.json role keys, role WS verbs, role
 * event channels (`role:x` — a bare `role:` namespace guard is not a channel), the role routes,
 * the role-store / `#roles` paths, and a default role ref in code (`@fast`, `@fast:high`; user
 * copy that mentions a role inside a sentence is not code).
 */
const ROLE_VOCAB_LITERAL = [
  /^(roles|rolePresets|activePreset)$/,
  /^role_(set|remove|preset_\w+)$|^roles_list$|request_roles/,
  /^roles?:[\w-]/,
  /providers\.json#roles/,
  /\/api\/roles(?:$|[/?`])/,
  /unresolved-role/,
  new RegExp(`^@(${ROLE_NAMES.join("|")})(:\\w+)?$`),
];
/** Role-store / role-resolver identifiers core may not reference. */
const ROLE_VOCAB_IDENTIFIERS = new Set(["lookupRole", "DEFAULT_ROLE_NAMES", "loadRoleConfig", "saveRoleConfig"]);
/** Design D6: the role-vocabulary keep rows are exactly four (two `GET /api/roles*` tiers, `unresolved-role`, Home `roles`). */
export const ROLE_VOCAB_KEEP_MAX = 4;

const isRoleVocabScope = (rel) =>
  ROLE_VOCAB_CORE.some((p) => rel.startsWith(`${PACKAGES}/${p}/src/`)) &&
  SOURCE_FILE.test(rel) &&
  !rel.endsWith(".d.ts") &&
  !isTestFile(rel) &&
  !rel.startsWith(`${PACKAGES}/client/src/generated/`);

/** Every role-vocabulary literal / identifier in non-test core sources: `{ file, line, literal }`. */
export function findRoleVocab(root) {
  const out = [];
  for (const rel of walk(path.join(root, PACKAGES), root)) {
    if (!isRoleVocabScope(rel)) continue;
    const content = fs.readFileSync(path.join(root, rel), "utf8");
    const kind = rel.endsWith(".tsx") || rel.endsWith(".jsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(rel, content, ts.ScriptTarget.Latest, true, kind);
    const visit = (n) => {
      let text = null;
      if (ts.isIdentifier(n)) {
        if (ROLE_VOCAB_IDENTIFIERS.has(n.text)) text = n.text;
      } else if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) {
        if (!isModuleSpecifier(n) && ROLE_VOCAB_LITERAL.some((re) => re.test(n.text))) text = n.text;
      }
      if (text !== null) out.push({ file: rel, line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1, literal: text });
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return out.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

/** Throws (script error) on a malformed `roleVocabRows` row: every row is a reasoned, counted `keep`. */
function validateRoleVocabRows(rows) {
  for (const r of rows) {
    const name = `${r?.file} ${JSON.stringify(r?.literal)}`;
    if (typeof r?.file !== "string" || typeof r?.literal !== "string") throw new Error(`roleVocabRows: row ${name} needs "file" and "literal"`);
    if (!Number.isInteger(r.count) || r.count < 1) throw new Error(`roleVocabRows: row ${name} needs a positive integer "count"`);
    if (typeof r.reason !== "string" || !r.reason.trim() || r.reason === PLACEHOLDER) throw new Error(`roleVocabRows: row ${name} needs a non-placeholder "reason"`);
    if (r.disposition !== "keep") throw new Error(`roleVocabRows: row ${name} has disposition ${JSON.stringify(r.disposition)} (keep only — core carries no role debt)`);
  }
}

/** Role-vocab hits vs counted `roleVocabRows` → NEW / STALE lines, plus a cap breach naming every row. */
export function reconcileRoleVocab(hits, rows) {
  const lines = [];
  if (rows.length > ROLE_VOCAB_KEEP_MAX) {
    lines.push(
      `ROLE-VOCAB-KEEP ${rows.length} keep rows > ${ROLE_VOCAB_KEEP_MAX} (extract-roles-from-core D6): ${rows.map((r) => `${r.file} ${fmtLiteral(r.literal)}`).join("; ")} — remove the literal instead of widening the list`,
    );
  }
  const groups = groupHits(hits);
  const rowByKey = new Map(rows.map((r) => [literalKey(r), r]));
  for (const [key, group] of groups) {
    for (const h of group.slice(rowByKey.get(key)?.count ?? 0)) {
      lines.push(`ROLE-VOCAB ${h.file}:${h.line} ${fmtLiteral(h.literal)} — core names no role mechanics; move it into the roles plugin or a generic alias seam`);
    }
  }
  for (const r of rows) {
    const found = groups.get(literalKey(r))?.length ?? 0;
    if (found < r.count) lines.push(`STALE role-vocab row ${r.file} ${fmtLiteral(r.literal)} — count ${r.count}, found ${found}; lower the count or delete the row`);
  }
  return lines;
}

/** Optional `roleVocabRows` (`{ file, literal, count, reason, disposition: "keep" }`). */
function loadRoleVocabRows(file) {
  if (!fs.existsSync(file)) return [];
  const rows = readJson(file)?.roleVocabRows;
  if (rows === undefined) return [];
  if (!Array.isArray(rows)) throw new Error(`${file}: "roleVocabRows" must be an array`);
  return rows;
}

// ── Edge dispositions (D6), strict debt (D1) and debt-only-shrinks (D3) ──
const EDGE_DISPOSITIONS = new Set(["integration-keep", "fix"]);
const canKeep = (edge) => edge.kind === "test" || (edge.kind === "pkg" && edge.field === "devDependencies");

/** Throws (script error) on an edge row whose disposition is neither `integration-keep` nor `fix`. */
function validateEdgeDispositions(rows) {
  for (const r of rows) {
    if (!r.disposition || r.disposition === PLACEHOLDER) continue; // reported as UNANNOTATED
    if (!EDGE_DISPOSITIONS.has(r.disposition)) {
      throw new Error(`allowlist row ${fmtEdge(r)} has disposition ${JSON.stringify(r.disposition)} (integration-keep | fix)`);
    }
  }
}

/** `integration-keep` rows on an edge that is not a test or devDependencies edge → violation lines. */
export function invalidKeeps(edges, rows) {
  const edgeByKey = new Map(edges.map((e) => [rowKey(e), e]));
  return rows
    .filter((r) => r.disposition === "integration-keep" && edgeByKey.has(rowKey(r)) && !canKeep(edgeByKey.get(rowKey(r))))
    .map((r) => {
      const e = edgeByKey.get(rowKey(r));
      return `INVALID-KEEP allowlist entry ${fmtEdge(e)}${e.field ? ` (${e.field})` : ""} — integration-keep is only for test edges and devDependencies; fix the edge or mark it fix`;
    });
}

/** Strict mode: every matching `fix` row (edge or plugin literal) is remaining debt. */
export function strictDebt(edges, rows, hits, literalRows) {
  const edgeKeys = new Set(edges.map(rowKey));
  const groups = groupHits(hits);
  return [
    ...rows.filter((r) => r.disposition === "fix" && edgeKeys.has(rowKey(r))).map((r) => `DEBT edge ${fmtEdge(r)} — disposition fix: remove the edge`),
    ...literalRows
      .filter((r) => r.disposition === "fix" && groups.has(literalKey(r)))
      .map((r) => `DEBT plugin-literal ${r.file} ${fmtLiteral(r.literal)} ×${groups.get(literalKey(r)).length} — disposition fix: move it into the plugin or justify keep`),
  ];
}

/** Read a base allowlist for `--debt-base`; any failure is a script error naming the file. */
function loadDebtBase(file) {
  let json;
  try {
    json = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(`--debt-base ${file} unreadable: ${String(e?.message ?? e).split("\n")[0]}`);
  }
  if (!json || typeof json !== "object" || !Array.isArray(json.rows ?? [])) throw new Error(`--debt-base ${file}: expected {"rows": [...]}`);
  return json;
}

/**
 * Debt only shrinks (D3): a `fix` row absent from the base, or a `fix` plugin-literal row whose count
 * grew, fails. keep / integration-keep rows, `literalRows` and `hostRootImports` are not compared. A base
 * without a `pluginLiteralRows` key skips the literal comparison (bootstrap).
 */
export function debtGrowth(base, rows, literalRows) {
  const baseEdges = new Set((base.rows ?? []).map(rowKey));
  const edgeLines = rows
    .filter((r) => r.disposition === "fix" && !baseEdges.has(rowKey(r)))
    .map((r) => `DEBT-GROWTH edge row ${fmtEdge(r)} added as fix — remove the edge`);
  // Bootstrap: a base without the key predates the literal check (D3).
  if (!Array.isArray(base.pluginLiteralRows)) return edgeLines;
  const baseLit = new Map(base.pluginLiteralRows.map((r) => [literalKey(r), r]));
  return [...edgeLines, ...literalRows.filter((r) => r.disposition === "fix").flatMap((r) => literalGrowth(r, baseLit.get(literalKey(r))))];
}

/** One `fix` plugin-literal row against its base row (or none) → 0 or 1 DEBT-GROWTH line. */
function literalGrowth(r, prev) {
  const name = `${r.file} ${fmtLiteral(r.literal)}`;
  if (!prev) return [`DEBT-GROWTH plugin-literal row ${name} added as fix — remove the literal or justify keep`];
  const before = prev.count ?? 0;
  return r.count > before ? [`DEBT-GROWTH plugin-literal row ${name} count ${r.count} > base ${before}`] : [];
}

/** Optional `literalRows` (`{ file, literal, reason }`). */
function loadLiteralRows(file) {
  if (!fs.existsSync(file)) return [];
  const rows = readJson(file)?.literalRows;
  if (rows === undefined) return [];
  if (!Array.isArray(rows)) throw new Error(`${file}: "literalRows" must be an array`);
  return rows;
}

const PLACEHOLDER = "TODO";
const ANNOTATIONS = ["reason", "disposition", "removedBy"];
const isUnannotated = (row) => ANNOTATIONS.some((f) => !row[f] || row[f] === PLACEHOLDER);

/** Compare edges with allowlist rows → NEW edges, STALE rows, UNANNOTATED rows. */
export function reconcile(edges, rows) {
  const rowKeys = new Set(rows.map(rowKey));
  const edgeKeys = new Set(edges.map(rowKey));
  return {
    added: edges.filter((e) => !rowKeys.has(rowKey(e))),
    stale: rows.filter((r) => !edgeKeys.has(rowKey(r))),
    unannotated: rows.filter(isUnannotated),
  };
}

/** Rewrite rows from current edges, keeping annotations of rows that still match. */
export function rebaseline(edges, rows) {
  const old = new Map(rows.map((r) => [rowKey(r), r]));
  return edges.map((e) => {
    const prev = old.get(rowKey(e));
    const fresh = { from: e.from, to: e.to, kind: e.kind };
    const notes = Object.fromEntries(ANNOTATIONS.map((f) => [f, PLACEHOLDER]));
    return { ...fresh, ...notes, ...prev, kind: e.kind };
  });
}

function loadRows(file) {
  if (!fs.existsSync(file)) return [];
  const json = readJson(file);
  if (!json || !Array.isArray(json.rows)) throw new Error(`${file}: expected {"rows": [...]}`);
  return json.rows;
}

/** Optional `hostRootImports` rows (`{ file, expires, reason }`). */
function loadHostRows(file) {
  if (!fs.existsSync(file)) return [];
  const rows = readJson(file)?.hostRootImports;
  if (rows === undefined) return [];
  if (!Array.isArray(rows)) throw new Error(`${file}: "hostRootImports" must be an array`);
  return rows;
}

const fmtEdge = (e) => `[${e.kind}] ${e.from} → ${e.to}`;

function report(result) {
  const lines = [];
  for (const e of result.added) lines.push(`NEW ${fmtEdge(e)}`);
  for (const r of result.stale) lines.push(`STALE allowlist entry ${fmtEdge(r)} — no matching edge, delete it`);
  for (const r of result.unannotated) lines.push(`UNANNOTATED allowlist entry ${fmtEdge(r)} — set reason, disposition, removedBy`);
  return lines;
}

function parseArgs(argv) {
  const opts = { root: DEFAULT_ROOT, allowlist: null, noAllowlist: false, writeBaseline: false, strict: false, debtBase: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--root") opts.root = path.resolve(argv[++i]);
    else if (a === "--strict") opts.strict = true;
    else if (a === "--debt-base") opts.debtBase = path.resolve(argv[++i]);
    else if (a === "--allowlist") opts.allowlist = path.resolve(argv[++i]);
    else if (a === "--no-allowlist") opts.noAllowlist = true;
    else if (a === "--write-baseline") opts.writeBaseline = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  opts.allowlist ??= path.join(opts.root, ALLOWLIST_REL);
  return opts;
}

function writeBaseline(file, edges, pluginHits) {
  const rows = rebaseline(edges, loadRows(file));
  const hostRootImports = loadHostRows(file);
  const literalRows = loadLiteralRows(file);
  const roleVocabRows = loadRoleVocabRows(file);
  // Always written, even empty: a base without the key skips the debt comparison (bootstrap only, D3).
  const pluginLiteralRows = rebaselinePluginLiterals(pluginHits, loadPluginLiteralRows(file));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const body = {
    rows,
    ...(hostRootImports.length ? { hostRootImports } : {}),
    ...(literalRows.length ? { literalRows } : {}),
    pluginLiteralRows,
    ...(roleVocabRows.length ? { roleVocabRows } : {}),
  };
  fs.writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`);
  return rows;
}

function main(argv) {
  const opts = parseArgs(argv);
  const debtBase = opts.debtBase ? loadDebtBase(opts.debtBase) : null;
  // Unique ids: every mode, before the baseline write, never allowlistable (D6).
  const duplicates = findDuplicateIds(opts.root);
  if (duplicates.length) {
    console.error(duplicates.join("\n"));
    console.error(`plugin boundary: ${duplicates.length} duplicate plugin id(s).`);
    return 1;
  }
  const edges = findEdges(opts.root);
  const pluginHits = findPluginLiterals(opts.root);
  if (opts.writeBaseline) {
    const rows = writeBaseline(opts.allowlist, edges, pluginHits);
    console.log(`plugin boundary: wrote ${rows.length} row(s) to ${path.relative(opts.root, opts.allowlist)}`);
    return 0;
  }
  const rows = opts.noAllowlist ? [] : loadRows(opts.allowlist);
  const hostRows = opts.noAllowlist ? [] : loadHostRows(opts.allowlist);
  const literalRows = opts.noAllowlist ? [] : loadLiteralRows(opts.allowlist);
  const pluginRows = opts.noAllowlist ? [] : loadPluginLiteralRows(opts.allowlist);
  const roleRows = opts.noAllowlist ? [] : loadRoleVocabRows(opts.allowlist);
  validateEdgeDispositions(rows);
  validatePluginLiteralRows(pluginRows);
  validateRoleVocabRows(roleRows);
  const lines = [
    ...report(reconcile(edges, rows)),
    ...invalidKeeps(edges, rows),
    ...reconcileHostRoot(findHostRootImports(opts.root), hostRows, runtimeVersion(opts.root)),
    ...reconcileLiterals(findFlowLiterals(opts.root), literalRows),
    ...reconcilePluginLiterals(pluginHits, pluginRows),
    ...reconcileRoleVocab(findRoleVocab(opts.root), roleRows),
    ...(debtBase ? debtGrowth(debtBase, rows, pluginRows) : []),
    ...(opts.strict ? strictDebt(edges, rows, pluginHits, pluginRows) : []),
  ];
  if (lines.length === 0) {
    console.log(
      `plugin boundary: OK — ${edges.length} allowlisted edge(s), ${pluginRows.length} plugin literal row(s), ${hostRows.length} host-import row(s)${opts.strict ? " (strict)" : ""}`,
    );
    return 0;
  }
  console.error(lines.join("\n"));
  console.error(`plugin boundary: ${lines.length} violation(s). Fix the import, or (after review) --write-baseline.`);
  return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (err) {
    console.error(`check-plugin-boundary: ${err.message}`);
    process.exitCode = 2;
  }
}
