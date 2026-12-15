/**
 * Registry invariants (pure; filesystem facts are injected).
 * See change: add-end-user-docs (spec "Registry is validated").
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { type FeatureNode, isInternalCapability, type Loc, type ShotTarget, type Step } from "./docs-registry.js";

/** Test ids defined in client/plugin source: exact values and template prefixes (design D13). */
export interface SourceIds {
  exact: Set<string>;
  prefixes: string[];
}

/** `capture/fixtures/plugins.json` (design D14). */
export interface PluginsFixture {
  enable: Array<{ package: string; env?: Record<string, string> }>;
  exclude: Record<string, string>;
}

export interface BundledPlugin {
  /** Package directory name, e.g. `goal-plugin`. */
  package: string;
  /** Directory exists in this workspace (a removal tree lacks some). */
  present?: boolean;
  claimsPageOrSettings: boolean;
}

export interface ValidateContext {
  specExists: (spec: string) => boolean;
  /** Content pages relative to src/content/docs, without extension. */
  pages: string[];
  /** Enables the drift check (D13) when present. */
  sourceIds?: SourceIds;
  /** Plugin packages present in the workspace; targets of absent plugins are skipped. */
  presentPlugins?: ReadonlySet<string>;
  /** Enables the plugin enable/exclude rule (D14) together with `plugins`. */
  bundledPlugins?: BundledPlugin[];
  plugins?: PluginsFixture;
}

// ── test-id extraction (registry side) ─────────────────────────────────

const CSS_TESTID = /\[\s*data-testid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\]\s"']+))\s*\]/g;

/** Test-id tokens a `Loc` relies on, recursing through `anyOf`. */
function locTokens(loc: Loc): string[] {
  if ("testid" in loc) return [loc.testid];
  if ("anyOf" in loc) return loc.anyOf.flatMap(locTokens);
  if ("css" in loc) return [...loc.css.matchAll(CSS_TESTID)].map((m) => m[1] ?? m[2] ?? m[3] ?? "");
  return loc.within ? [loc.within] : [];
}

function stepLocs(step: Step): Loc[] {
  if ("goto" in step || "press" in step || "settle" in step || "dirty" in step) return [];
  if ("ensureOpen" in step) return [step.ensureOpen, step.open];
  if ("click" in step) return [step.click];
  if ("fill" in step) return [step.fill];
  if ("type" in step) return [step.type];
  if ("waitFor" in step) return [step.waitFor];
  if ("waitForText" in step) return [step.waitForText];
  return [step.scrollIntoView];
}

const stepsTokens = (steps: Step[] | undefined): string[] => (steps ?? []).flatMap(stepLocs).flatMap(locTokens);

// ── test-id extraction (source side) ───────────────────────────────────

/** Opening of a definition: JSX prop, object property or default parameter whose name carries `testId`. */
const DEF = /(?:"?data-testid"?|\b\w*[Tt]est[Ii]d\w*)\s*(=|:)\s*/g;

function literalsIn(expr: string, into: SourceIds): void {
  for (const m of expr.matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g)) {
    const text = m[1] ?? m[2];
    if (text !== undefined) {
      if (text) into.exact.add(text);
      continue;
    }
    const tpl = m[3] ?? "";
    const at = tpl.indexOf("${");
    if (at === -1) into.exact.add(tpl);
    else if (at > 0) into.prefixes.push(tpl.slice(0, at));
  }
}

function braceBody(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return text.slice(open + 1, i);
  }
  return "";
}

/** Collect the test ids defined by non-test source files. */
export function collectSourceIds(files: Array<{ path: string; text: string }>): SourceIds {
  const ids: SourceIds = { exact: new Set(), prefixes: [] };
  for (const { text } of files) {
    for (const m of text.matchAll(DEF)) {
      const at = (m.index ?? 0) + m[0].length;
      const c = text[at];
      if (c === "{") literalsIn(braceBody(text, at), ids);
      else if (c === '"' || c === "'" || c === "`") literalsIn(text.slice(at, text.indexOf(c, at + 1) + 1), ids);
    }
  }
  ids.prefixes = [...new Set(ids.prefixes)];
  return ids;
}

const SOURCE_EXT = /\.(?:[cm]?[jt]sx?)$/;
const SKIP_DIR = new Set(["node_modules", "dist", "__tests__", ".test-build", "generated-mocks"]);
const isTestFile = (name: string): boolean => /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(name);

function walkSource(dir: string, out: Array<{ path: string; text: string }>): void {
  for (const entry of readdirSync(dir)) {
    const abs = join(dir, entry);
    const st = statSync(abs);
    if (st.isDirectory()) {
      if (!SKIP_DIR.has(entry)) walkSource(abs, out);
    } else if (SOURCE_EXT.test(entry) && !isTestFile(entry) && !entry.endsWith(".d.ts")) {
      out.push({ path: abs, text: readFileSync(abs, "utf8") });
    }
  }
}

/** Test ids from every `packages/<pkg>/src` tree (tests and `packages/docs-site` excluded). */
export function loadSourceIds(root: string): SourceIds {
  const files: Array<{ path: string; text: string }> = [];
  const packages = join(root, "packages");
  for (const pkg of readdirSync(packages)) {
    if (pkg === "docs-site") continue;
    const src = join(packages, pkg, "src");
    if (existsSync(src)) walkSource(src, files);
  }
  return collectSourceIds(files);
}

// ── plugins ────────────────────────────────────────────────────────────

const PAGE_SLOTS = new Set(["settings-section", "shell-overlay-route", "command-route", "content-view"]);

/** Bundled plugins (server `piDashboard.bundledPlugins`) with their page/settings claim flag. */
export function loadBundledPlugins(root: string): BundledPlugin[] {
  const server = JSON.parse(readFileSync(join(root, "packages", "server", "package.json"), "utf8")) as {
    piDashboard?: { bundledPlugins?: string[] };
  };
  return (server.piDashboard?.bundledPlugins ?? []).map((pkg) => {
    const manifest = join(root, "packages", pkg, "package.json");
    if (!existsSync(manifest)) return { package: pkg, present: false, claimsPageOrSettings: false };
    const json = JSON.parse(readFileSync(manifest, "utf8")) as { "pi-dashboard-plugin"?: { claims?: Array<{ slot?: string }> } };
    const claims = json["pi-dashboard-plugin"]?.claims ?? [];
    return { package: pkg, present: true, claimsPageOrSettings: claims.some((c) => PAGE_SLOTS.has(c.slot ?? "")) };
  });
}

export function loadPluginsFixture(path: string): PluginsFixture {
  return JSON.parse(readFileSync(path, "utf8")) as PluginsFixture;
}

function checkSpecs(node: FeatureNode, ctx: ValidateContext, errors: string[]): void {
  if (node.specs.length === 0) errors.push(`feature ${node.id}: empty specs`);
  for (const spec of node.specs) {
    if (isInternalCapability(spec)) errors.push(`feature ${node.id}: internal capability ${spec}`);
    else if (!ctx.specExists(spec)) errors.push(`feature ${node.id}: unknown capability ${spec}`);
  }
}

function checkTargets(node: FeatureNode, names: Map<string, string>, ctx: ValidateContext, errors: string[]): void {
  for (const t of node.shots) {
    const prev = names.get(t.name);
    if (prev) errors.push(`duplicate target name ${t.name} (features ${prev}, ${node.id})`);
    else names.set(t.name, node.id);
    if (t.kind !== "view" && !t.testid) errors.push(`target ${t.name}: ${t.kind} requires testid`);
    if (t.kind === "dialog" && !t.openVia?.length) errors.push(`target ${t.name}: dialog requires openVia`);
    checkWalk(t, errors);
    checkDrift(t, ctx, errors);
  }
}

function checkWalk(t: ShotTarget, errors: string[]): void {
  const { walk } = t;
  if (!walk) return;
  if (t.kind !== "view") errors.push(`target ${t.name}: a walk is only allowed on a view target (this is a ${t.kind})`);
  if (!walk.outcome?.trim()) errors.push(`target ${t.name}: walk requires a non-empty outcome`);
  if (!walk.steps?.length) errors.push(`target ${t.name}: walk requires at least one step`);
  (walk.steps ?? []).forEach((s, i) => {
    const n = i + 1;
    if (!s.caption?.trim()) errors.push(`target ${t.name}: walk step ${n} has an empty caption`);
    const theme = [...stepsTokens(s.do), ...locTokens(s.target)].find((id) => id.startsWith("theme-"));
    if (theme) errors.push(`target ${t.name}: walk step ${n} touches the theme control (${theme}); themes are recorded as pairs`);
  });
}

function checkPlace(t: ShotTarget, where: string, tokens: string[], ids: SourceIds, errors: string[]): void {
  for (const id of new Set(tokens)) {
    const known = ids.exact.has(id) || ids.prefixes.some((p) => id.length > p.length && id.startsWith(p));
    if (!known) errors.push(`target ${t.name}: ${where}: test id "${id}" is not defined in client or plugin source (drift)`);
  }
}

function checkDrift(t: ShotTarget, ctx: Pick<ValidateContext, "sourceIds" | "presentPlugins">, errors: string[]): void {
  if (!ctx.sourceIds) return;
  if (t.plugin && ctx.presentPlugins && !ctx.presentPlugins.has(t.plugin)) return;
  const ids = ctx.sourceIds;
  checkPlace(t, "testid", t.testid ? [t.testid] : [], ids, errors);
  checkPlace(t, "ready", locTokens(t.ready), ids, errors);
  checkPlace(t, "setup", stepsTokens(t.setup), ids, errors);
  checkPlace(t, "openVia", stepsTokens(t.openVia), ids, errors);
  checkPlace(t, "cleanup", stepsTokens(t.cleanup), ids, errors);
  checkPlace(t, "still.crop", t.still?.crop ? locTokens(t.still.crop) : [], ids, errors);
  (t.walk?.steps ?? []).forEach((s, i) => {
    checkPlace(t, `walk step ${i + 1}`, [...locTokens(s.target), ...stepsTokens(s.do)], ids, errors);
  });
}

function checkPlugins(registry: FeatureNode[], ctx: ValidateContext, errors: string[]): void {
  const { bundledPlugins, plugins } = ctx;
  if (!plugins) return;
  const enabled = new Set(plugins.enable.map((e) => e.package));
  for (const p of bundledPlugins ?? []) {
    if (p.present === false || !p.claimsPageOrSettings) continue;
    if (ctx.presentPlugins && !ctx.presentPlugins.has(p.package)) continue;
    if (!enabled.has(p.package) && !(p.package in plugins.exclude)) {
      errors.push(`plugin ${p.package}: has a page or settings claim but is neither enabled nor excluded in plugins.json`);
    }
  }
  const seen = new Set<string>();
  const visit = (node: FeatureNode): void => {
    for (const t of node.shots) {
      if (!t.plugin || enabled.has(t.plugin) || seen.has(t.plugin)) continue;
      if (ctx.presentPlugins && !ctx.presentPlugins.has(t.plugin)) continue;
      seen.add(t.plugin);
      errors.push(`target ${t.name}: plugin ${t.plugin} owns a page but is not enabled in plugins.json`);
    }
    for (const child of node.children ?? []) visit(child);
  };
  for (const node of registry) visit(node);
}

function checkPages(registry: FeatureNode[], pageList: string[], errors: string[]): void {
  const featurePages = new Set(registry.map((n) => `${n.category}/${n.id}`));
  const pages = new Set(pageList);
  for (const slug of featurePages) if (!pages.has(slug)) errors.push(`feature ${slug}: no MDX page`);
  for (const page of pages) {
    if (page !== "index" && !featurePages.has(page)) errors.push(`page ${page}: no main feature`);
  }
}

/** Returns human-readable violations; empty = valid. */
export function validateRegistry(registry: FeatureNode[], ctx: ValidateContext): string[] {
  const errors: string[] = [];
  const names = new Map<string, string>();
  const visit = (node: FeatureNode): void => {
    checkSpecs(node, ctx, errors);
    checkTargets(node, names, ctx, errors);
    for (const child of node.children ?? []) visit(child);
  };
  for (const node of registry) visit(node);
  checkPlugins(registry, ctx, errors);
  checkPages(registry, ctx.pages, errors);
  return errors;
}

/**
 * Shape + drift check of a target set that lives OUTSIDE the registry (the welcome tutorial's stills,
 * `packages/welcome/capture/shots.manifest.ts`): unique names, the same test-id drift rule, and the plugin
 * enablement rule; no feature / spec / page rules. Returns violations; empty = valid.
 */
export function validateTargetSet(targets: ShotTarget[], ctx: Pick<ValidateContext, "sourceIds" | "presentPlugins" | "plugins">): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  const enabled = new Set((ctx.plugins?.enable ?? []).map((e) => e.package));
  for (const t of targets) {
    if (seen.has(t.name)) errors.push(`duplicate target name ${t.name}`);
    seen.add(t.name);
    if (t.kind !== "view" && !t.testid) errors.push(`target ${t.name}: ${t.kind} requires testid`);
    if (t.kind === "dialog" && !t.openVia?.length) errors.push(`target ${t.name}: dialog requires openVia`);
    if (t.plugin && ctx.plugins && !enabled.has(t.plugin)) errors.push(`target ${t.name}: plugin ${t.plugin} is not enabled in plugins.json`);
    checkDrift(t, ctx, errors);
  }
  return errors;
}

/** List .md/.mdx pages under `root`, relative, extension stripped. */
export function listContentPages(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const abs = join(dir, entry);
      if (statSync(abs).isDirectory()) walk(abs);
      else if (/\.mdx?$/.test(entry)) out.push(relative(root, abs).replace(/\\/g, "/").replace(/\.mdx?$/, ""));
    }
  };
  walk(root);
  return out.sort();
}
