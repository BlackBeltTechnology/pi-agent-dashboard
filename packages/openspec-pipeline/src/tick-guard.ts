/**
 * Task tick guard, pi-independent part: which `tasks.md` files are watched, what counts as a tick,
 * and whether a tool call would tick more than one task (or tick and commit) before it runs.
 * `extension.ts` wires it to pi. See change: guard-task-ticks (design D2–D5).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { findProjectRoot, resolveConfig } from "./config.ts";
import { only, program, readTicks, type TickSub } from "./sed-ticks.ts";
import { readCommands, type ShellCommand } from "./shell-reader.ts";
import { parseTaskLines, type TaskLine } from "./task-lines.ts";

// ---------------------------------------------------------------- ticks (D2)

/** Remove and return pairs of `from` × `to`: same id first, then in order. */
function pair(from: TaskLine[], to: TaskLine[]): [TaskLine, TaskLine][] {
  const out: [TaskLine, TaskLine][] = [];
  const take = (same: (a: TaskLine, b: TaskLine) => boolean): void => {
    for (const a of [...from]) {
      const j = to.findIndex((b) => same(a, b));
      if (j < 0) continue;
      out.push([a, ...to.splice(j, 1)] as [TaskLine, TaskLine]);
      from.splice(from.indexOf(a), 1);
    }
  };
  take((a, b) => a.id === b.id);
  take(() => true);
  return out;
}

const label = (t: TaskLine): string => t.id ?? JSON.stringify(t.text.length > 60 ? `${t.text.slice(0, 60)}…` : t.text);

function byText(tasks: TaskLine[]): Map<string, { open: TaskLine[]; done: TaskLine[] }> {
  const out = new Map<string, { open: TaskLine[]; done: TaskLine[] }>();
  for (const t of tasks) {
    const g = out.get(t.text) ?? { open: [], done: [] };
    g[t.done ? "done" : "open"].push(t);
    out.set(t.text, g);
  }
  return out;
}

/**
 * Tasks that were open in `before` and are done in `after`, by label. Tasks are matched by text
 * first (so renumbering, reordering and deleting are not ticks), then by id when the old text is
 * the start of the new one (so a tick with an added note is).
 */
export function countTicks(before: string, after: string): string[] {
  const was = byText(parseTaskLines(before));
  const now = byText(parseTaskLines(after));
  const ticked: TaskLine[] = [];
  const restOpen: TaskLine[] = [];
  for (const [text, a] of was) {
    const b = now.get(text) ?? { open: [], done: [] };
    pair(a.open, b.open);
    pair(a.done, b.done);
    ticked.push(...pair(a.open, b.done).map(([t]) => t));
    pair(a.done, b.open);
    restOpen.push(...a.open);
  }
  const restDone = [...now.values()].flatMap((g) => g.done);
  for (const t of restOpen) {
    const j = t.id === null ? -1 : restDone.findIndex((d) => d.id === t.id && d.text.startsWith(t.text));
    if (j < 0) continue;
    restDone.splice(j, 1);
    ticked.push(t);
  }
  return ticked.sort((a, b) => a.line - b.line).map(label);
}

// ---------------------------------------------------------------- watched files (D3)

interface Watched {
  file: string;
  mode: "block" | "warn";
}

/** Absolute path as pi's file tools read it (`@` prefix, `~`); `null` for a relative path without a directory. */
function resolvePath(raw: string, dir: string | null): string | null {
  let p = raw.replace(/^@/, "");
  if (p === "~" || p.startsWith("~/")) p = path.join(os.homedir(), p.slice(1));
  if (path.isAbsolute(p)) return path.normalize(p);
  return dir === null ? null : path.resolve(dir, p);
}

/** One spelling per directory, so two paths to the same file compare equal. */
function canonical(file: string): string {
  try {
    return path.join(fs.realpathSync(path.dirname(file)), path.basename(file));
  } catch {
    return file;
  }
}

/**
 * The file when it is the `tasks.md` of an active change in a checkout whose own config is valid
 * and keeps the guard on. The governing checkout is the one holding the file, not the session's.
 */
function watchedFile(raw: string, dir: string | null): Watched | null {
  const abs = resolvePath(raw, dir);
  if (abs === null || path.basename(abs) !== "tasks.md") return null;
  const file = canonical(abs);
  const root = findProjectRoot(path.dirname(file));
  if (root === null) return null;
  try {
    const { openspec, tasks } = resolveConfig({ cwd: root });
    const changeDir = path.dirname(file);
    if (tasks.tickGuard === "off" || changeDir === path.resolve(root, openspec.archiveDir)) return null;
    if (path.dirname(changeDir) !== path.resolve(root, openspec.changesDir)) return null;
    if (path.dirname(changeDir) === path.resolve(root, openspec.archiveDir)) return null;
    return { file, mode: tasks.tickGuard };
  } catch {
    return null; // invalid config: the guard stays out of the way (D9)
  }
}

/** File text, or `null` when it cannot be read (missing, a directory, no permission). */
export function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- edit / write (D4)

const toLf = (s: string): string => s.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");

/**
 * `text` after pi's `edit` input, every edit matched against the original; `null` when an edit does
 * not match exactly once. pi's fuzzy fallback is not copied: the comparison after the call covers it.
 */
function applyEdits(text: string, edits: unknown): string | null {
  if (!Array.isArray(edits)) return null;
  const spans: { at: number; end: number; to: string }[] = [];
  for (const e of edits as ({ oldText?: unknown; newText?: unknown } | null)[]) {
    if (typeof e?.oldText !== "string" || typeof e.newText !== "string" || e.oldText === "") return null;
    const from = toLf(e.oldText);
    const at = text.indexOf(from);
    if (at < 0 || text.indexOf(from, at + 1) >= 0) return null;
    spans.push({ at, end: at + from.length, to: toLf(e.newText) });
  }
  spans.sort((a, b) => a.at - b.at);
  let out = "";
  let pos = 0;
  for (const s of spans) {
    if (s.at < pos) return null;
    out += text.slice(pos, s.at) + s.to;
    pos = s.end;
  }
  return out + text.slice(pos);
}

// ---------------------------------------------------------------- one tool call

export interface Inspection {
  /** Watched files the call names. */
  files: string[];
  /** Why the call must not run, or `null`. */
  refuse: string | null;
  /** The call runs `git commit`. */
  commits: boolean;
  /** Ticks seen during the call are not the agent's own work (git brings them in, or `manifest defer --write`). */
  foreign: boolean;
}

const HOW =
  "The checklist is the user's live progress view: tick each task in its own call, right after it is verified. " +
  "To close deferred tasks when shipping, use `openspec-pipeline manifest defer --write`.";

function fileEdit(tool: string, input: Record<string, unknown>, cwd: string): Inspection | null {
  const w = typeof input.path === "string" ? watchedFile(input.path, cwd) : null;
  if (!w) return null;
  const raw = readText(w.file);
  const before = raw === null ? null : toLf(raw);
  const after = tool === "write" ? input.content : before === null ? null : applyEdits(before, input.edits);
  const ticks = before !== null && typeof after === "string" ? countTicks(before, after) : [];
  const refuse =
    ticks.length > 1 && w.mode === "block" ? `Blocked: this call would tick ${ticks.length} tasks at once (${ticks.join(", ")}). ${HOW}` : null;
  return { files: [w.file], refuse, commits: false, foreign: false };
}

// ---------------------------------------------------------------- shell calls (D3, D5, D6)

const LIST = "tasks.md";

/** Path-like pieces of `text` that end in `tasks.md`, wherever they stand (also in script text). */
function mentions(text: string): string[] {
  const out: string[] = [];
  for (let at = text.indexOf(LIST); at >= 0; at = text.indexOf(LIST, at + 1)) {
    let start = at;
    while (start > 0 && at - start < 1000 && !/[\s'"`=<>|;&(),]/.test(text[start - 1] as string)) start--;
    out.push(text.slice(start, at + LIST.length));
  }
  return out;
}

/**
 * Watched files that `text` or an argument of `commands` names. Generous on purpose: a plain path is
 * tried in every directory the commands use, because these files are only compared, never refused.
 */
function namedFiles(text: string, commands: ShellCommand[], cwd: string): string[] {
  const dirs = new Set([cwd, ...commands.flatMap((c) => c.dir ?? [])]);
  const found = mentions(text).flatMap((p) => [...dirs].map((d) => watchedFile(p, d)));
  for (const c of commands) {
    for (const v of c.argv.flatMap((a) => a ?? [])) if (v.endsWith(LIST)) found.push(watchedFile(v, c.dir));
  }
  return [...new Set(found.flatMap((w) => (w ? [w.file] : [])))];
}

/** git subcommands that bring in content written elsewhere (D7). */
const IMPORTS = new Set("merge pull rebase checkout switch restore stash cherry-pick revert reset am apply".split(" "));

/** Subcommand of a `git` command, past global options such as `-C dir` and `-c k=v`. */
function gitSubcommand(c: ShellCommand): string | null {
  if (program(c.argv) !== "git") return null;
  for (let i = 1; i < c.argv.length; i++) {
    const a = only(c.argv[i]);
    if (a === null || !a.startsWith("-")) return a;
    if (/^(?:-C|-c|--git-dir|--work-tree|--namespace|--config-env)$/.test(a)) i++;
  }
  return null;
}

function runsDefer(c: ShellCommand): boolean {
  const args = c.argv.map(only);
  return args.some((a, i) => a === "manifest" && args[i + 1] === "defer") && args.includes("--write");
}

interface VisibleTicks {
  /** Distinct tasks, by file and label. */
  tasks: Map<string, string>;
  /** Some substitution ticks, even if its task cannot be named. */
  any: boolean;
  block: boolean;
}

/** The open tasks a substitution selects, or `null` when that cannot be told from its text. */
function selected(sub: TickSub, open: TaskLine[]): TaskLine[] | null {
  if (sub.every) return open.filter((t) => sub.every === "all" || !t.nested);
  return sub.ids.length ? open.filter((t) => t.id !== null && sub.ids.includes(t.id)) : null;
}

function addTicks(seen: VisibleTicks, w: Watched, subs: TickSub[]): void {
  const open = parseTaskLines(readText(w.file) ?? "").filter((t) => !t.done);
  for (const sub of subs) {
    const tasks = selected(sub, open);
    if (!(tasks ?? open).length) continue;
    seen.any = true;
    seen.block ||= w.mode === "block";
    for (const t of tasks ?? []) seen.tasks.set(`${w.file}\0${t.line}`, label(t));
  }
}

/** Ticks that in-place `sed` / `perl` commands show before they run. */
function visibleTicks(commands: ShellCommand[]): VisibleTicks {
  const seen: VisibleTicks = { tasks: new Map(), any: false, block: false };
  for (const c of commands) {
    const { subs, files } = readTicks(c.argv);
    if (!subs.length) continue;
    for (const f of files.flatMap((a) => a ?? [])) {
      const w = watchedFile(f, c.dir);
      if (w) addTicks(seen, w, subs);
    }
  }
  return seen;
}

function refuseShell(ticks: VisibleTicks, commits: boolean): string | null {
  const names = [...ticks.tasks.values()];
  if (!ticks.block) return null;
  if (names.length < 2) {
    if (!commits || !ticks.any) return null;
    return `Blocked: this command ticks ${names[0] ?? "a task"} and also runs \`git commit\`. Tick in one call, commit in the next. ${HOW}`;
  }
  return `Blocked: this command would tick ${names.length} tasks at once (${names.join(", ")}). ${HOW}`;
}

/** `file` is a path the call names outside its scripts. */
function shellCall(scripts: string[], cwd: string, file = ""): Inspection | null {
  const text = `${scripts.join("\n")}\n${file}`;
  if (!text.includes(LIST)) return null;
  const commands = scripts.flatMap((s) => readCommands(s, cwd));
  const files = namedFiles(text, commands, cwd);
  if (!files.length) return null;
  const git = commands.map(gitSubcommand);
  const commits = git.includes("commit");
  const foreign = git.some((g) => g !== null && IMPORTS.has(g)) || (commands.some(runsDefer) && !commits);
  return { files, refuse: refuseShell(visibleTicks(commands), commits), commits, foreign };
}

/** Entries are strings, or `{label, command}` in older context-mode versions (`ctx_batch_execute`). */
const batchScripts = (entries: unknown[]): string[] =>
  entries.map((e) => (typeof e === "object" && e !== null ? (e as { command?: unknown }).command : e)).filter((c) => typeof c === "string");

/** `ctx_execute`: shell code is read like a `bash` command, other languages are only compared afterwards. */
function codeCall(code: string, args: Record<string, unknown>, cwd: string): Inspection | null {
  const file = typeof args.file === "string" ? args.file : "";
  if (/^(?:shell|bash|sh)$/.test(String(args.language))) return shellCall([code], cwd, file);
  const files = namedFiles(`${code}\n${file}`, [], cwd);
  return files.length ? { files, refuse: null, commits: false, foreign: false } : null;
}

/** Judge a tool call before it runs; `null` when it does not concern a watched task list. */
export function inspectCall(tool: string, input: unknown, cwd: string): Inspection | null {
  if (typeof input !== "object" || input === null) return null;
  const args = input as Record<string, unknown>;
  if (tool === "edit" || tool === "write") return fileEdit(tool, args, cwd);
  if (tool === "bash" && typeof args.command === "string") return shellCall([args.command], cwd);
  if ((tool === "ctx_batch" || tool === "ctx_batch_execute") && Array.isArray(args.commands)) return shellCall(batchScripts(args.commands), cwd);
  if (tool === "ctx_execute" && typeof args.code === "string") return codeCall(args.code, args, cwd);
  return null;
}
