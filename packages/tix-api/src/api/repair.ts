/** `validate --fix-derived` and `--fix` (design D3 "Crash", D15; specs "Derived-file repair" … "Confirming a key rename"). */
import { join } from "node:path";
import { isMap, isScalar, isSeq, parseDocument, type YAMLMap } from "yaml";
import { ROLES, type Role } from "../format/config.js";
import { CONFIG_FILE } from "../format/config-check.js";
import { regenerate, splitTicketBody } from "../format/derive.js";
import { parseEvents } from "../format/events.js";
import { emitFrontmatter, parseFrontmatter } from "../format/frontmatter.js";
import type { FolderFiles } from "../format/index.js";
import type { Kind } from "../format/schemas.js";
import { MAX_PARSED_BYTES } from "../format/source.js";
import { asIo, TicketError, usage } from "./errors.js";
import type { Lock } from "./lock.js";
import { blockedKeys, renameKeys, renameValues, unconfirmedKeys } from "./normalize.js";
import type { Operation } from "./operation.js";
import { ticketSource } from "./render.js";
import { sharedDirectory } from "./registry.js";
import { loadRules, type Rules, rulesFrom } from "./repo.js";
import { contentHash, type FileChange, type Journal, leftJournals, replaceFile, writeFolders } from "./write.js";

const TEMPORARY_AGE = 2 * 60_000;
const BROKEN_LOCK_AGE = 24 * 3_600_000;

export interface RepairOptions {
  /** Apply former names too. */
  fix: boolean;
  dropTornLine: readonly string[];
  renameKey: Readonly<Record<string, string>>;
}

/** Repair the tree under the lock. Returns the repo-relative paths written. */
export async function repair(op: Operation, lock: Lock, options: RepairOptions): Promise<string[]> {
  const paths = new Set<string>();
  let rules = loadRules(op);
  const confirmed = confirmRenames(rules, options.renameKey);
  op.checkpoint();
  op.writing = true;
  if (confirmed !== undefined) {
    await replaceFile(op, CONFIG_FILE, confirmed).catch((error: unknown) => {
      throw asIo(error, `writing ${CONFIG_FILE}`);
    });
    paths.add(CONFIG_FILE);
    rules = loadRules(op);
  }
  await replayJournals(op, paths);
  pruneBrokenLocks(op);
  const blocked = blockedKeys(rules);
  for (const [i, key] of op.ticketKeys().entries()) {
    if (i % 10 === 9) await op.breathe();
    const changes = repairFolder(op, rules, key, options, blocked);
    if (changes.length === 0) continue;
    await writeFolders(op, lock, [changes]);
    for (const change of changes) paths.add(change.path);
  }
  return [...paths].sort();
}

// ── interrupted writes ───────────────────────────────────────────────────────

async function replayJournals(op: Operation, paths: Set<string>): Promise<void> {
  const { fs } = op.seams;
  for (const { path, journal } of leftJournals(op)) {
    if (isJournal(journal)) for (const folder of journal.folders) await replayFolder(op, folder, paths);
    fs.unlink(path);
  }
}

/** It comes from a file, so its shape is checked before a path is built from it. */
const isJournal = (journal: Journal | undefined): journal is Journal =>
  Array.isArray(journal?.folders) &&
  journal.folders.every(
    (f) => /^[A-Z][A-Z0-9]*-[1-9][0-9]*$/.test(f.key) && Array.isArray(f.lines) && Object.keys(f.files ?? {}).every((n) => ["ticket.md", "comments.md", "attachments.md"].includes(n)),
  );

async function replayFolder(op: Operation, { key, lines, files }: Journal["folders"][number], paths: Set<string>): Promise<void> {
  const directory = `tickets/${key}`;
  try {
    if (!op.entry(directory)) op.seams.fs.makeDirectory(op.path(directory));
    const eventsPath = `${directory}/events.jsonl`;
    const events = op.readText(eventsPath) ?? "";
    // A torn copy of a line of ours is completed by replacing it.
    const cut = events.lastIndexOf("\n") + 1;
    const tail = events.slice(cut);
    const kept = tail !== "" && lines.some((line) => line.startsWith(tail)) ? events.slice(0, cut) : events;
    const known = new Set(parseEvents(kept).events.map((e) => e.id));
    const missing = lines.filter((line) => !known.has((JSON.parse(line) as { id: string }).id));
    if (missing.length > 0) {
      const separator = kept === "" || kept.endsWith("\n") ? "" : "\n";
      await replaceFile(op, eventsPath, `${kept}${separator}${missing.map((l) => `${l}\n`).join("")}`);
      paths.add(eventsPath);
    }
    for (const [name, { text, before }] of Object.entries(files)) {
      const path = `${directory}/${name}`;
      const current = op.readBytes(path);
      // Written already, or changed by hand since: leave it.
      if ((current === undefined ? null : contentHash(current)) !== before) continue;
      await replaceFile(op, path, text);
      paths.add(path);
    }
  } catch (error) {
    throw asIo(error, `completing the interrupted write of ${key}`);
  }
}

function pruneBrokenLocks(op: Operation): void {
  if (!op.isGit) return;
  const { fs, clock } = op.seams;
  const directory = sharedDirectory(op);
  for (const name of fs.list(directory)) {
    const path = join(directory, name);
    const stat = name.startsWith("broken-") ? fs.stat(path) : undefined;
    if (stat && clock.now() - stat.mtimeMs > BROKEN_LOCK_AGE) fs.unlink(path);
  }
}

/** Delete temporary files a stopped writer left. A younger one may belong to an `attach` that is still copying. */
function removeTemporaryFiles(op: Operation, key: string): void {
  const { fs, clock } = op.seams;
  for (const directory of [`tickets/${key}`, `tickets/${key}/attachments`]) {
    if (op.entry(directory)?.type !== "directory") continue;
    for (const name of fs.list(op.path(directory))) {
      const path = op.path(`${directory}/${name}`);
      const stat = name.startsWith(".") && name.endsWith(".tix-tmp") ? fs.stat(path) : undefined;
      if (stat?.type === "file" && clock.now() - stat.mtimeMs >= TEMPORARY_AGE) fs.unlink(path);
    }
  }
}

// ── one folder ───────────────────────────────────────────────────────────────

function repairFolder(op: Operation, rules: Rules, key: string, options: RepairOptions, blocked: ReadonlySet<string>): FileChange[] {
  let before: FolderFiles;
  try {
    removeTemporaryFiles(op, key);
    before = op.readFolder(key);
  } catch (error) {
    // A symlink or an unreadable file: the check reports it, and the other folders are still repaired.
    if (error instanceof TicketError && error.code === "validation-failed") return [];
    throw asIo(error, `repairing ${key}`);
  }
  const sources: FolderFiles = { ...before };
  if (before["events.jsonl"] !== undefined) sources["events.jsonl"] = repairEvents(before["events.jsonl"], options.dropTornLine.includes(key));
  for (const kind of ["comments", "attachments"] as const) {
    const name = `${kind}.md`;
    if (sources[name] !== undefined) sources[name] = withHeader(kind, key, sources[name]);
  }
  if (options.fix) applyFormerNames(sources, rules, blocked);
  const { files } = regenerate(sources, rules.config, { schemas: rules.schemas });
  const after: Record<string, string | null> = { ...(sources["events.jsonl"] === undefined ? {} : { "events.jsonl": sources["events.jsonl"] }), ...files };
  return Object.entries(after).flatMap(([name, text]) => {
    const old = before[name];
    if (text === (old ?? null)) return [];
    // A key that waits for its confirmation is unknown to the schema; do not move it to the end meanwhile.
    if (name === "ticket.md" && old && text && sameButOrder(old, text, blocked)) return [];
    return [{ path: `tickets/${key}/${name}`, ...(old === undefined ? {} : { before: Buffer.from(old) }), after: text }];
  });
}

function sameButOrder(old: string, text: string, blocked: ReadonlySet<string>): boolean {
  const [a, b] = [parseFrontmatter(old), parseFrontmatter(text)];
  const sorted = (data: object = {}) => JSON.stringify(Object.entries(data).sort(([x], [y]) => (x < y ? -1 : 1)));
  return Object.keys(a.data ?? {}).some((key) => blocked.has(key)) && a.body === b.body && sorted(a.data) === sorted(b.data);
}

/** Append a missing final newline; drop a torn last line only when asked to. */
function repairEvents(text: string, dropTorn: boolean): string {
  if (text === "" || text.endsWith("\n")) return text;
  const cut = text.lastIndexOf("\n") + 1;
  if (parseEvents(`${text.slice(cut)}\n`).complete) return `${text}\n`;
  return dropTorn ? text.slice(0, cut) : text;
}

/** A producer may write the entries alone (design D3, "Producer input contract"). */
function withHeader(kind: "comments" | "attachments", key: string, text: string): string {
  if (text.startsWith("---\n") || text.startsWith("---\r\n")) return text;
  const title = `# ${kind === "comments" ? "Comments on" : "Attachments of"} ${key}`;
  return `${emitFrontmatter({ schema: kind, key })}${text.startsWith("# ") ? "" : `${title}\n\n`}${text}`;
}

function applyFormerNames(sources: FolderFiles, rules: Rules, blocked: ReadonlySet<string>): void {
  for (const kind of ["ticket", "comments", "attachments"] satisfies Kind[]) {
    const source = sources[`${kind}.md`];
    if (source === undefined) continue;
    const { data, body, diagnostics } = parseFrontmatter(source);
    if (!data || diagnostics.length > 0) continue;
    const renamed = renameKeys(data, rules.views[kind], kind === "ticket" ? blocked : new Set());
    const revalued = kind === "ticket" && renameValues(data, rules);
    if (!renamed && !revalued) continue;
    const { titleLine, description } = splitTicketBody(body);
    sources[`${kind}.md`] = kind === "ticket" ? ticketSource(data, titleLine, description) : `${emitFrontmatter(data)}${body}`;
  }
}

// ── key roles ────────────────────────────────────────────────────────────────

/** The text of `config.yaml` with the given renames confirmed, `undefined` when none is given. */
function confirmRenames(rules: Rules, renames: Readonly<Record<string, string>>): string | undefined {
  const given = Object.entries(renames);
  if (given.length === 0) return undefined;
  const pending = unconfirmedKeys(rules);
  let text = rules.configText;
  for (const [role, key] of given) {
    if (!(ROLES as readonly string[]).includes(role) || pending.get(role) !== key) {
      const waiting = [...pending].map(([r, k]) => `${r}=${k}`).join(", ") || "none";
      throw usage(`\`${role}=${key}\` confirms no pending key rename; pending: ${waiting}`, { pending: Object.fromEntries(pending) });
    }
    text = bindRole(renameConditionKeys(text, rules.model.roles[role as Role], key), role, key);
  }
  // The edits are made in the text, so make sure the result still means what was intended.
  const after = rulesFrom((path) => (path === CONFIG_FILE ? text : JSON.stringify(rules.schemas[path.slice("tickets/.schema/".length, -".json".length) as Kind])));
  if (given.some(([role, key]) => after.model.roles[role as Role] !== key) || Buffer.byteLength(text) > MAX_PARSED_BYTES) {
    throw usage(`${CONFIG_FILE} could not be edited safely; set \`key_roles\` by hand`);
  }
  return text;
}

const documentOf = (text: string) => parseDocument(text, { version: "1.2", keepSourceTokens: true });

/** Replace parts of a text, given by ascending ranges. */
function splice(text: string, edits: readonly { from: number; to: number; text: string }[]): string {
  let out = "";
  let at = 0;
  for (const edit of [...edits].sort((a, b) => a.from - b.from)) {
    out += text.slice(at, edit.from) + edit.text;
    at = edit.to;
  }
  return out + text.slice(at);
}

/** Rename a key in the `when` of every search weight; every other byte stays. */
function renameConditionKeys(text: string, old: string, name: string): string {
  const weights = documentOf(text).get("search_weights", true);
  const edits: { from: number; to: number; text: string }[] = [];
  for (const rule of isSeq(weights) ? weights.items : []) {
    const when = isMap(rule) ? rule.get("when", true) : undefined;
    for (const { key } of isMap(when) ? when.items : []) {
      if (isScalar(key) && key.value === old && key.range) edits.push({ from: key.range[0], to: key.range[1], text: name });
    }
  }
  return splice(text, edits);
}

/** Set `key_roles.<role>` in the text. */
function bindRole(text: string, role: string, key: string): string {
  const roles = documentOf(text).get("key_roles", true) as YAMLMap | undefined;
  if (!isMap(roles)) {
    // Absent, or there without a value.
    const empty = /^key_roles:[ \t]*(?:\{\s*\})?[ \t]*(?=#|\r?\n|$)/m;
    if (empty.test(text)) return text.replace(empty, () => `key_roles: {${role}: ${key}} `).replace(/^(key_roles: \{.*\}) (?=\r?\n|$)/m, "$1");
    return `${text}${text === "" || text.endsWith("\n") ? "" : "\n"}key_roles: {${role}: ${key}}\n`;
  }
  const pair = roles.items.find((item) => isScalar(item.key) && item.key.value === role);
  if (pair && isScalar(pair.value) && pair.value.range) return splice(text, [{ from: pair.value.range[0], to: pair.value.range[1], text: key }]);
  const range = roles.range as [number, number, number];
  if (roles.flow) return splice(text, [{ from: range[0] + 1, to: range[0] + 1, text: `${role}: ${key}${roles.items.length > 0 ? ", " : ""}` }]);
  const indent = text.slice(text.lastIndexOf("\n", range[0] - 1) + 1, range[0]);
  return splice(text, [{ from: range[0], to: range[0], text: `${role}: ${key}\n${indent}` }]);
}
