#!/usr/bin/env node
/**
 * Mock check (advisory) — every NEW entry under a mock root (`mockups/` or
 * `openspec/changes/<change>/mockups/`, archive excluded) must be a live mock:
 *   - a directory passes with `mock.tsx` under a dated id (yyyy-mm-dd-slug), or a
 *     `STATIC.md` naming the static exception (geometry repro / no buildable
 *     components) — the exemption travels with the dir when it is adopted;
 *   - a loose `.html` file always fails: move it into a dir with STATIC.md;
 *   - a `_`-prefixed dir with no `mock.tsx` and no `.html` is a helper module: skipped.
 * Root support files (AGENTS.md, mock-site.*, tsconfig.json, *.md notes) are not entries.
 * Every live mock whose SOURCE files (*.ts / *.tsx) were added or modified must declare a
 * Locate frame, read statically with the TypeScript compiler API: `NO LOCATE`,
 * `NO PHONE LOCATE`, `LOCATE UNKNOWN` (unsupported shape). A decision.json / notes change
 * alone is not a modification.
 *
 * Standalone: check-conventions.mjs is at its five-rule ceiling. Advisory: exits 0
 * and prints findings; `--strict` exits 1 on a finding (for the follow-up gate wiring).
 *
 *   node scripts/check-mockups.mjs --base <rev> [--strict]
 *
 * See change: add-mock-site-exact-env (design D11), add-mock-locate-frame (D4, D7, D10).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MOCK_ID_RE = /^\d{4}-\d{2}-\d{2}-[a-z0-9-]+$/;
/** `<root>/<entry>[/rest]` for a path under a mock root, else null. */
const ROOT_RE = /^((?:openspec\/changes\/(?!archive\/)[^/]+\/)?mockups)\/([^/]+)(\/.*)?$/;

const SOURCE_RE = /\.(tsx?|mts)$/;

/**
 * @typedef {{ entry: string, dir: boolean, added: boolean, source: boolean }} Entry
 * Mock-root entries touched by added paths (and by modified paths: source files only).
 * `added` = the entry is new (live-ness is judged); `source` = a *.ts / *.tsx under it changed.
 * @param {string[]} files added paths @param {string[]} [modified] modified paths
 * @returns {Entry[]} entry = `<mock root>/<name>`
 */
export function mockEntries(files, modified = []) {
  /** @type {Map<string, Entry>} */
  const out = new Map();
  const add = (/** @type {string} */ f, /** @type {boolean} */ isAdded) => {
    const m = ROOT_RE.exec(f.replace(/\\/g, "/"));
    if (!m) return;
    const [, root, name, rest] = m;
    const dir = rest !== undefined;
    if (!dir && !name.endsWith(".html")) return; // root support files and notes
    const source = dir && SOURCE_RE.test(rest);
    if (!isAdded && !source) return; // decision.json / notes edits do not modify a mock
    const key = `${root}/${name}`;
    const cur = out.get(key);
    out.set(key, { entry: key, dir: dir || cur?.dir === true, added: isAdded || cur?.added === true, source: source || cur?.source === true });
  };
  for (const f of files) add(f, true);
  for (const f of modified) add(f, false);
  return [...out.values()];
}

const SHAPES = "supported: a `locate` property on the default-exported object literal, or on an object literal bound to a const that is default-exported";
/** Unwrap `x as T`, `x satisfies T`, `(x)`, `<T>x`. @param {ts.Expression} e @returns {ts.Expression} */
const unwrap = (e) => (ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isParenthesizedExpression(e) || ts.isTypeAssertionExpression(e) ? unwrap(e.expression) : e);
/** @param {ts.ObjectLiteralExpression} o @param {string} name */
const prop = (o, name) => o.properties.find((p) => (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) && p.name && ts.isIdentifier(p.name) && p.name.text === name);

/** The default export, resolved through a `const` binding. @param {ts.SourceFile} sf @returns {ts.Expression | undefined} */
function defaultExport(sf) {
  const exp = sf.statements.filter(ts.isExportAssignment).find((st) => !st.isExportEquals);
  const def = exp && unwrap(exp.expression);
  if (!def || !ts.isIdentifier(def)) return def;
  const decl = sf.statements.filter(ts.isVariableStatement).filter((st) => st.declarationList.flags & ts.NodeFlags.Const)
    .flatMap((st) => [...st.declarationList.declarations]).find((d) => ts.isIdentifier(d.name) && d.name.text === def.text);
  return decl?.initializer && unwrap(decl.initializer);
}

/** A `phone: true` object literal in the `frames` array. @param {ts.ArrayLiteralExpression} arr */
const hasPhoneFrame = (arr) => arr.elements.some((e) => {
  const o = unwrap(e);
  const p = ts.isObjectLiteralExpression(o) ? prop(o, "phone") : undefined;
  return !!p && ts.isPropertyAssignment(p) && p.initializer.kind === ts.SyntaxKind.TrueKeyword;
});

/**
 * Static Locate read of a mock source (comments never count).
 * @param {string} src @returns {string | null} `NO LOCATE`, `NO PHONE LOCATE`, `LOCATE UNKNOWN (…)`, or null (ok)
 */
export function locateFinding(src) {
  const sf = ts.createSourceFile("mock.tsx", src, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
  const unknown = `LOCATE UNKNOWN (${SHAPES})`;
  const def = defaultExport(sf);
  if (!def || !ts.isObjectLiteralExpression(def)) return unknown;
  const loc = prop(def, "locate");
  if (!loc) return def.properties.some(ts.isSpreadAssignment) ? unknown : "NO LOCATE";
  return phoneFinding(def, loc, unknown);
}

/**
 * `NO PHONE LOCATE` when a literal `frames` array holds a phone frame and `locate` has no `phone`.
 * @param {ts.ObjectLiteralExpression} def @param {ts.ObjectLiteralElementLike} loc @param {string} unknown
 */
function phoneFinding(def, loc, unknown) {
  const frames = prop(def, "frames");
  const arr = frames && ts.isPropertyAssignment(frames) ? unwrap(frames.initializer) : undefined;
  if (!arr || !ts.isArrayLiteralExpression(arr)) return frames ? unknown : null;
  if (!hasPhoneFrame(arr)) return null;
  const lv = ts.isPropertyAssignment(loc) ? unwrap(loc.initializer) : undefined;
  if (!lv || !ts.isObjectLiteralExpression(lv)) return unknown;
  return prop(lv, "phone") ? null : "NO PHONE LOCATE";
}

/**
 * One entry's finding (null = passes), judged on the CURRENT tree under `root`.
 * @param {{ entry: string, dir: boolean, added?: boolean, source?: boolean }} e @param {string} root @returns {string | null}
 */
function entryFinding({ entry, dir, added = true, source = dir }, root) {
  const abs = path.join(root, entry);
  if (!dir) return "loose static file: move it into a dir with STATIC.md naming the exception, or make it a live mock (<yyyy-mm-dd-slug>/mock.tsx)";
  if (!fs.existsSync(abs) || fs.existsSync(path.join(abs, "STATIC.md"))) return null; // added then removed / moved away; static exception
  const live = fs.existsSync(path.join(abs, "mock.tsx"));
  if (!live && path.basename(entry).startsWith("_") && !fs.readdirSync(abs, { recursive: true }).some((f) => String(f).endsWith(".html"))) return null; // helper module
  if (live && MOCK_ID_RE.test(path.basename(entry))) return source ? locateFinding(fs.readFileSync(path.join(abs, "mock.tsx"), "utf8")) : null;
  if (!added) return null; // live-ness is judged for new entries only
  return live ? "live mock needs a dated id (yyyy-mm-dd-slug)" : "not a live mock: add <yyyy-mm-dd-slug>/mock.tsx, or a STATIC.md naming the static exception";
}

/**
 * Findings for entries, judged on the CURRENT tree under `root`.
 * @param {{ entry: string, dir: boolean }[]} entries @param {string} root
 * @returns {{ entry: string, reason: string }[]}
 */
export function mockFindings(entries, root) {
  return entries.flatMap((e) => { const reason = entryFinding(e, root); return reason ? [{ entry: e.entry, reason }] : []; });
}

/**
 * Paths added / modified since `base` (committed, staged, untracked). Renames count as adds.
 * @param {string} base @param {string} cwd @returns {{ added: string[], modified: string[] }}
 */
export function changedMockFiles(base, cwd) {
  const git = (/** @type {string[]} */ a) => execFileSync("git", a, { cwd, encoding: "utf8" }).split("\n").filter(Boolean);
  const diff = (/** @type {string} */ f) => [
    ...git(["diff", "--name-only", "--no-renames", `--diff-filter=${f}`, `${base}...HEAD`]),
    ...git(["diff", "--name-only", "--no-renames", `--diff-filter=${f}`, "HEAD"]),
  ];
  const added = [...new Set([...diff("A"), ...git(["ls-files", "--others", "--exclude-standard"])])];
  return { added, modified: [...new Set(diff("M"))].filter((f) => !added.includes(f)) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const i = args.indexOf("--base");
  if (i < 0 || !args[i + 1]) {
    process.stderr.write("usage: check-mockups.mjs --base <rev> [--strict]\n");
    process.exit(2);
  }
  const { added, modified } = changedMockFiles(args[i + 1], ROOT);
  const findings = mockFindings(mockEntries(added, modified), ROOT);
  for (const f of findings) process.stdout.write(`check-mockups: ${f.entry}: ${f.reason}\n`);
  process.stdout.write(findings.length ? `check-mockups: ${findings.length} mock finding${findings.length === 1 ? "" : "s"} (advisory)\n` : "check-mockups: ok\n");
  process.exit(findings.length && args.includes("--strict") ? 1 : 0);
}
