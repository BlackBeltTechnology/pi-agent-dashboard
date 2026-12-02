#!/usr/bin/env node
/**
 * check-advisory-triage — cross-checks a committed `pnpm audit --json` snapshot
 * against `advisory-triage.md` (change: harden-cors-and-csp-reporting, B26r, D11).
 *
 *   node scripts/check-advisory-triage.mjs [--snapshot <file>] [--triage <file>] [--xlsx]
 *
 * Triage rules (exit 1, one `error:` line per violation, naming the id/row):
 *   - every GHSA id in the snapshot has exactly one triage row (missing / duplicate)
 *   - class ∈ {reachable, build-only, accepted}
 *   - reason non-empty
 *   - the row carries `https://github.com/advisories/<same id>`
 *   - `reachable` rows name an owning change id (empty or `n/a` fails)
 * A triage id absent from the snapshot is STALE: one `warning:` line, still exit 0.
 * Rows under a heading containing "URL-tarball" (packages `pnpm audit` cannot see,
 * e.g. the formerly CDN-pinned xlsx) are not diffed against the snapshot but still need a link.
 *
 * `--xlsx` adds the vendored-xlsx check: every file listed in
 * packages/server/vendor/xlsx/PROVENANCE.json must hash to its recorded sha512, the
 * required files must be listed, and the server must declare no `xlsx` dependency.
 *
 * Relative --snapshot/--triage paths resolve from the repo root.
 * Reads only the files it is given (`io.readBytes` for vendored binaries); never spawns pnpm/npm; no network. Exit 2 on
 * a script failure (unreadable / unparseable input).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const CLASSES = ["reachable", "build-only", "accepted"];
const ADVISORY_BASE = "https://github.com/advisories/";
const GHSA_RE = /GHSA-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}/gi;
const NO_OWNER = new Set(["", "n/a", "na", "none", "-", "—", "tbd"]);

const CHANGE_DIR = "openspec/changes/archive/2026-10-23-harden-cors-and-csp-reporting";
export const DEFAULT_SNAPSHOT = `${CHANGE_DIR}/advisory-audit-snapshot.json`;
export const DEFAULT_TRIAGE = `${CHANGE_DIR}/advisory-triage.md`;
const SERVER_PKG = "packages/server/package.json";

/** `pnpm audit --json` text → Map<GHSA id, { packages: string[], severity: string }>. */
export function parseSnapshot(text) {
  const data = JSON.parse(text);
  const advisories = data && typeof data === "object" ? data.advisories : undefined;
  if (!advisories || typeof advisories !== "object") {
    throw new Error("snapshot has no `advisories` object (is it `pnpm audit --json` output?)");
  }
  const ids = new Map();
  for (const adv of Object.values(advisories)) {
    const id = String(adv?.github_advisory_id ?? "").trim();
    if (!id) continue;
    const entry = ids.get(id) ?? { packages: [], severity: String(adv.severity ?? "") };
    if (adv.module_name && !entry.packages.includes(adv.module_name)) entry.packages.push(adv.module_name);
    ids.set(id, entry);
  }
  return ids;
}

const clean = (cell) => cell.replace(/`/g, "").trim();
const splitRow = (line) => {
  const t = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return t.split(/(?<!\\)\|/).map((c) => c.trim());
};
const isSeparator = (cells) => cells.every((c) => /^:?-{2,}:?$/.test(c));
const idsIn = (text) => [...new Set((text.match(GHSA_RE) ?? []).map(canonId))];
// GHSA ids are `GHSA-` upper + lowercase groups; normalise any case to that form.
const canonId = (id) => `GHSA-${id.slice(5).toLowerCase()}`;

/**
 * Triage markdown → { rows, urlRows }. A row is any table line whose advisory cell
 * (2nd column) cites a GHSA id. Table lines under a heading containing
 * "URL-tarball" go to `urlRows` (link-checked, never diffed against the snapshot).
 */
export function parseTriage(text) {
  const rows = [];
  const urlRows = [];
  let inUrlSection = false;
  text.split("\n").forEach((line, i) => {
    const lineNo = i + 1;
    if (/^#{1,6}\s/.test(line)) {
      inUrlSection = /url-tarball/i.test(line);
      return;
    }
    if (!line.trim().startsWith("|")) return;
    const cells = splitRow(line);
    if (isSeparator(cells)) return;
    const advisoryCell = cells[1] ?? "";
    const ids = idsIn(advisoryCell);
    if (ids.length === 0) return;
    const row = {
      lineNo,
      raw: line.trim(),
      cells,
      ids,
      advisoryCell,
      pkg: clean(cells[0] ?? ""),
      cls: clean(cells[3] ?? ""),
      reason: clean(cells[4] ?? ""),
      owner: clean(cells[5] ?? ""),
    };
    (inUrlSection ? urlRows : rows).push(row);
  });
  return { rows, urlRows };
}

const linkMissing = (row, id) => !row.advisoryCell.includes(`${ADVISORY_BASE}${id}`);

/**
 * Pure cross-check. Returns `{ errors: [{ id, rule, message }], warnings: string[] }`;
 * exit status is `errors.length ? 1 : 0`.
 */
export function checkTriage({ snapshotText, triageText }) {
  const errors = [];
  const warnings = [];
  const snapshot = parseSnapshot(snapshotText);
  const { rows, urlRows } = parseTriage(triageText);
  const err = (id, rule, message) => errors.push({ id, rule, message: `${id}: ${rule} — ${message}` });

  const byId = new Map();
  for (const row of rows) {
    for (const id of row.ids) {
      byId.set(id, [...(byId.get(id) ?? []), row]);
    }
  }

  for (const id of [...snapshot.keys()].sort()) {
    const hits = byId.get(id) ?? [];
    if (hits.length === 0) err(id, "missing", "advisory is in the audit snapshot but has no triage row");
    else if (hits.length > 1) {
      err(id, "duplicate", `${hits.length} triage rows (lines ${hits.map((r) => r.lineNo).join(", ")}); exactly one allowed`);
    }
  }

  for (const row of rows) {
    const where = `line ${row.lineNo}`;
    for (const id of row.ids) {
      if (linkMissing(row, id)) err(id, "link", `${where}: row lacks ${ADVISORY_BASE}${id}`);
    }
    const label = row.ids.join(",");
    if (!CLASSES.includes(row.cls)) {
      err(label, "class", `${where}: class "${row.cls}" not in {${CLASSES.join(", ")}}`);
    }
    if (row.reason === "") err(label, "reason", `${where}: reason is empty`);
    if (row.cls === "reachable" && NO_OWNER.has(row.owner.toLowerCase())) {
      err(label, "owner", `${where}: reachable row must name an owning change id (got "${row.owner}")`);
    }
    for (const id of row.ids) {
      if (!snapshot.has(id)) warnings.push(`warning: stale triage row ${id} (stale: not in the audit snapshot) — ${where}`);
    }
  }

  for (const row of urlRows) {
    for (const id of row.ids) {
      if (linkMissing(row, id)) err(id, "link", `line ${row.lineNo}: URL-tarball row lacks ${ADVISORY_BASE}${id}`);
    }
  }
  return { errors, warnings };
}

const SHA512_RE = /^sha512-[A-Za-z0-9+/]{86}==$/;
const VENDOR_DIR = "packages/server/vendor/xlsx";
const VENDOR_REQUIRED = ["xlsx.mjs", "xlsx.d.mts", "LICENSE"];

/** One error per vendored file that is missing or whose sha512 differs from `files[name]`. */
function vendoredDigestErrors(files, readVendorFile) {
  const errors = [];
  for (const [name, digest] of Object.entries(files)) {
    const bytes = readVendorFile(name);
    if (bytes === undefined) {
      errors.push(`xlsx: vendored file ${name} is missing`);
    } else if (`sha512-${createHash("sha512").update(bytes).digest("base64")}` !== digest) {
      errors.push(`xlsx: vendored file ${name} sha512 digest differs from PROVENANCE.json`);
    }
  }
  return errors;
}

/** One error per dependency field of the server manifest that still declares `xlsx`. */
function serverXlsxDepErrors(serverPackageJsonText) {
  const pkg = JSON.parse(serverPackageJsonText);
  return ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]
    .filter((k) => pkg?.[k]?.xlsx !== undefined)
    .map((k) => `xlsx: packages/server/package.json ${k}.xlsx must not exist — the vendored copy is the only source`);
}

/**
 * Vendored-xlsx check (replaces the CDN-pin check: npm 12 refuses the URL tarball, so
 * SheetJS 0.20.3 is vendored under packages/server/vendor/xlsx — change:
 * fix-npm12-remote-tarball-install). `provenanceText` = PROVENANCE.json (or undefined
 * when absent), `readVendorFile(name)` returns the file's bytes (or undefined),
 * `serverPackageJsonText` = packages/server/package.json. Every file listed in
 * PROVENANCE.json `files` must hash (sha512, SRI base64) to its recorded digest, the
 * required files must be listed, and the server must not also declare `xlsx`.
 * Returns `{ errors: string[], version? }`.
 */
export function checkVendoredXlsx({ provenanceText, readVendorFile, serverPackageJsonText }) {
  const errors = [];
  if (provenanceText === undefined) return { errors: [`xlsx: ${VENDOR_DIR}/PROVENANCE.json is missing`] };
  let prov;
  try {
    prov = JSON.parse(provenanceText);
  } catch {
    return { errors: [`xlsx: ${VENDOR_DIR}/PROVENANCE.json is not valid JSON`] };
  }
  if (typeof prov?.version !== "string" || !prov.version) errors.push("xlsx: PROVENANCE.json has no `version`");
  if (!SHA512_RE.test(String(prov?.tarballIntegrity ?? ""))) {
    errors.push("xlsx: PROVENANCE.json `tarballIntegrity` is not sha512-<88 base64 chars incl. ==>");
  }
  const files = prov?.files && typeof prov.files === "object" ? prov.files : {};
  for (const name of VENDOR_REQUIRED) {
    if (!(name in files)) errors.push(`xlsx: PROVENANCE.json \`files\` does not list ${name}`);
  }
  errors.push(...vendoredDigestErrors(files, readVendorFile));
  errors.push(...serverXlsxDepErrors(serverPackageJsonText));
  return { errors, version: prov?.version };
}

/** `read(path)`, or undefined when it throws (absent file). */
function tryRead(read, p) {
  try {
    return read(p);
  } catch {
    return undefined;
  }
}

/**
 * CLI body. `io` is injectable for tests: `readFile(path)` (utf-8 text), `stdout`, `stderr`.
 * Returns the exit code (0 ok, 1 violations, 2 script failure).
 */
export function runCli(argv, io = {}) {
  const readFile = io.readFile ?? ((p) => readFileSync(p, "utf-8"));
  const readBytes = io.readBytes ?? ((p) => tryRead(readFileSync, p));
  const out = io.stdout ?? ((s) => process.stdout.write(`${s}\n`));
  const errOut = io.stderr ?? ((s) => process.stderr.write(`${s}\n`));
  const root = io.root ?? "";
  const abs = (p) => (root ? resolve(root, p) : p);
  let snapshot = DEFAULT_SNAPSHOT;
  let triage = DEFAULT_TRIAGE;
  let xlsx = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--snapshot") snapshot = argv[++i];
    else if (argv[i] === "--triage") triage = argv[++i];
    else if (argv[i] === "--xlsx") xlsx = true;
    else {
      errOut(`error: unknown argument ${argv[i]}`);
      return 2;
    }
  }
  try {
    const { errors, warnings } = checkTriage({
      snapshotText: readFile(abs(snapshot)),
      triageText: readFile(abs(triage)),
    });
    for (const w of warnings) errOut(w);
    for (const e of errors) errOut(`error: ${e.message}`);
    let failed = errors.length > 0;
    if (xlsx) {
      const pin = checkVendoredXlsx({
        provenanceText: tryRead(readFile, abs(`${VENDOR_DIR}/PROVENANCE.json`)),
        readVendorFile: (name) => readBytes(abs(`${VENDOR_DIR}/${name}`)),
        serverPackageJsonText: readFile(abs(SERVER_PKG)),
      });
      for (const e of pin.errors) errOut(`error: ${e}`);
      failed ||= pin.errors.length > 0;
    }
    if (!failed) out(`advisory triage OK (${warnings.length} stale warning(s))`);
    return failed ? 1 : 0;
  } catch (e) {
    errOut(`error: ${e instanceof Error ? e.message : String(e)}`);
    return 2;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const here = dirname(fileURLToPath(import.meta.url));
  process.exitCode = runCli(process.argv.slice(2), { root: resolve(here, "..") });
}
