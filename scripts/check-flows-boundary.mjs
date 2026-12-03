#!/usr/bin/env node
/**
 * Flows / subagents plugin-identity boundary gate (tree-wide). Everything that
 * knows the flows or subagents plugin lives in `packages/flows-plugin` and
 * `packages/subagents-plugin`; every other package reaches them only through
 * generic seams (manifest fields, `ctx.provide`, bridge channels).
 *
 *   node scripts/check-flows-boundary.mjs [--root <dir>] [--allowlist <file>]
 *
 * Scans production sources `packages/<pkg>/src` of every package except the two
 * plugins. Exempt: tests (`__tests__`, `test-support`, `*.test.*`, `*.spec.*`),
 * `generated/` and `*.generated.*` files, i18n catalogs. Fails on:
 *   - the plugin ids `"flows"` / `"subagents"` as quoted literals in code (table,
 *     list, switch, comparison, argument), comment lines excepted;
 *   - `/api/plugins/flows|subagents` paths (code and comments);
 *   - `"flows.run"` (quoted, code lines);
 *   - `"architect-prompt"` (and the bare token);
 *   - `toolCalls.agent`, `toolAgent`, or an `agent` key inside a `toolCalls` default;
 *   - `flows_control`.
 *
 * Allowlist `scripts/flows-boundary-allowlist.json`: `{ entries: [{ file, pattern, reason }] }`.
 * `file` = repo-relative path; `pattern` = regex a hit LINE must match; `reason` is
 * required. Default allowed class: catalog data (`recommended-extensions.ts`). A row
 * that forgives nothing is reported as STALE on stderr (exit unaffected).
 *
 * Exit: 0 ok, 1 violations (prints `file:line: match`), 2 script error.
 * Sibling of `check-subagent-boundary.mjs` (subagent contract identifiers).
 *
 * See change: externalize-flows-and-subagents (D10, task 7.12).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ALLOWLIST_REL = "scripts/flows-boundary-allowlist.json";
const PLUGIN_PACKAGES = new Set(["flows-plugin", "subagents-plugin"]);
const SKIP_DIRS = new Set(["node_modules", "dist", "build", "coverage", ".git", ".worktrees"]);
const SOURCE_FILE = /\.[cm]?[jt]sx?$/;
const EXEMPT_PATH =
  /(^|\/)(__tests__|__mocks__|test-support|generated|i18n)\/|\.(test|spec)\.[cm]?[jt]sx?$|\.generated\.[cm]?[jt]sx?$|(^|\/)i18n[\w.-]*\.[cm]?[jt]s$/;
export const isExempt = (rel) => EXEMPT_PATH.test(rel);

const Q = String.raw`["'\x60]`;
/** Checked on every line. */
const ANY_LINE = [
  /\/api\/plugins\/(?:flows|subagents)\b/,
  /architect-prompt/,
  /\btoolCalls\??\.agent\b/,
  new RegExp(String.raw`\btoolCalls\[${Q}agent${Q}\]`),
  /\btoolAgent\b/,
  /\bflows_control\b/,
];
/** Checked on code lines only (comment lines may name the plugin in prose). */
const CODE_LINE = [new RegExp(`${Q}(?:flows|subagents)${Q}`), new RegExp(String.raw`${Q}flows\.run${Q}`)];

const isCommentLine = (text) => /^\s*(?:\/\/|\/\*|\*)/.test(text);

function* walk(dir, base) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* walk(path.join(dir, entry.name), base);
    } else if (entry.isFile()) {
      yield path.relative(base, path.join(dir, entry.name)).split(path.sep).join("/");
    }
  }
}

/** Violations in one file's lines: `[{ line (1-based), text, match }]`. */
export function scanLines(lines) {
  const hits = [];
  let depth = 0; // brace depth inside a `toolCalls` default, 0 = outside
  lines.forEach((text, i) => {
    const comment = isCommentLine(text);
    let match = null;
    for (const re of ANY_LINE) {
      const m = re.exec(text);
      if (m) {
        match = m[0];
        break;
      }
    }
    if (!match && !comment) {
      for (const re of CODE_LINE) {
        const m = re.exec(text);
        if (m) {
          match = m[0];
          break;
        }
      }
    }
    if (!comment) {
      // An `agent` key inside a `toolCalls: { ... }` default / preset block.
      const open = depth === 0 ? /\btoolCalls\s*[:=]\s*(?:[\w<>[\], ]+=\s*)?\{/.exec(text) : null;
      if (depth > 0 || open) {
        const seg = depth > 0 ? text : text.slice(open.index);
        const a = /(?:^|[{,\s])agent\s*:/.exec(seg);
        if (a && !match) match = `${a[0].trim()} (toolCalls default)`;
        for (const ch of seg) {
          if (ch === "{") depth++;
          else if (ch === "}") depth = Math.max(0, depth - 1);
        }
      }
    }
    if (match) hits.push({ line: i + 1, text, match });
  });
  return hits;
}

export function loadAllowlist(file) {
  if (!fs.existsSync(file)) return [];
  const json = JSON.parse(fs.readFileSync(file, "utf8"));
  const rows = Array.isArray(json) ? json : json.entries;
  if (!Array.isArray(rows)) throw new Error(`${file}: expected { entries: [{ file, pattern, reason }] }`);
  return rows.map((r, i) => {
    if (
      !r ||
      typeof r.file !== "string" ||
      typeof r.pattern !== "string" ||
      typeof r.reason !== "string" ||
      r.reason.trim() === ""
    ) {
      throw new Error(`${file}: entry ${i} needs string file, pattern and a non-empty reason`);
    }
    return { file: r.file, re: new RegExp(r.pattern, "i"), pattern: r.pattern };
  });
}

/** Scan the tree; returns `{ hits: [{file,line,match}], stale: [row] }`. */
export function scan(root, allowlist) {
  const used = new Set();
  const hits = [];
  const pkgsDir = path.join(root, "packages");
  if (!fs.existsSync(pkgsDir)) return { hits, stale: allowlist };
  for (const pkg of fs.readdirSync(pkgsDir, { withFileTypes: true })) {
    if (!pkg.isDirectory() || PLUGIN_PACKAGES.has(pkg.name)) continue;
    const src = path.join(pkgsDir, pkg.name, "src");
    if (!fs.existsSync(src)) continue;
    for (const inner of walk(src, src)) {
      const rel = `packages/${pkg.name}/src/${inner}`;
      if (!SOURCE_FILE.test(rel) || isExempt(rel)) continue;
      const lines = fs.readFileSync(path.join(root, rel), "utf8").split(/\r?\n/);
      for (const h of scanLines(lines)) {
        const row = allowlist.find((r) => r.file === rel && r.re.test(h.text));
        if (row) {
          used.add(row);
          continue;
        }
        hits.push({ file: rel, line: h.line, match: h.match });
      }
    }
  }
  return { hits, stale: allowlist.filter((r) => !used.has(r)) };
}

function main(argv) {
  let root = DEFAULT_ROOT;
  let allowlistPath;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--root") root = path.resolve(argv[++i]);
    else if (argv[i] === "--allowlist") allowlistPath = path.resolve(argv[++i]);
  }
  const { hits, stale } = scan(root, loadAllowlist(allowlistPath ?? path.join(root, ALLOWLIST_REL)));
  for (const h of hits) console.error(`${h.file}:${h.line}: flows/subagents plugin identifier ${h.match} outside the plugin packages`);
  for (const r of stale) console.warn(`${ALLOWLIST_REL}: STALE row (${r.file} /${r.pattern}/ matches nothing)`);
  if (hits.length) {
    console.error(
      `\ncheck-flows-boundary: ${hits.length} violation(s). ` +
        "Move the code into packages/flows-plugin / packages/subagents-plugin and reach it through a generic seam " +
        "(openspec change externalize-flows-and-subagents, D10).",
    );
    return 1;
  }
  console.log("check-flows-boundary: ok");
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (err) {
    console.error(`check-flows-boundary: ${err instanceof Error ? err.message : err}`);
    process.exit(2);
  }
}
