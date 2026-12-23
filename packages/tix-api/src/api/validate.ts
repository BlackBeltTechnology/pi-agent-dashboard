/** `validate`: the core's tree check over the checkout, its comparison base, and the repairs (specs "Validation entry point" …). */

import { parseEvents } from "../format/events.js";
import type { TreeRef } from "../format/source.js";
import { toLf } from "../format/text.js";
import { checkTree } from "../format/tree.js";
import { invalid, TicketError, usage } from "./errors.js";
import { checkKey, checkOptions } from "./guards.js";
import { commitOf } from "./keys.js";
import type { Operation } from "./operation.js";
import { REREAD_DELAY } from "./read.js";
import { repair } from "./repair.js";
import type { TicketDiagnostic, ValidateOptions, ValidateResult } from "./types.js";
import { commitTree, listCommit, readBlobs, WorkingTree } from "./worktree.js";
import { withLock } from "./write.js";

const OPTIONS = ["key", "base", "allowImport", "fixDerived", "dropTornLine", "fix", "renameKey"];
const DAY = 86_400_000;

export async function validate(op: Operation, options: ValidateOptions = {}): Promise<ValidateResult> {
  checkOptions(options, OPTIONS, "validate");
  const { base, fix = false, fixDerived = false } = options;
  const key = options.key === undefined ? undefined : checkKey(options.key);
  if (options.dropTornLine !== undefined && !Array.isArray(options.dropTornLine)) throw usage("`dropTornLine` must be a list");
  const dropTornLine = (options.dropTornLine ?? []).map(checkKey);
  const repairs = fix || fixDerived;
  if (base !== undefined && !op.isGit) throw usage("a base ref needs git; the tree was opened in tree mode");
  if (options.renameKey !== undefined) checkRenames(options.renameKey);
  if (options.renameKey !== undefined && !fix) throw usage("`renameKey` needs `fix`");
  if (dropTornLine.length > 0 && !repairs) throw usage("`dropTornLine` needs `fixDerived` or `fix`");
  if (key !== undefined && !op.hasTicket(key)) throw new TicketError("unknown-key", `there is no ticket ${key}`, { key });
  const comparison = base === undefined ? undefined : await comparisonBase(op, base);

  let paths: string[] | undefined;
  let diagnostics: TicketDiagnostic[];
  const tree = new WorkingTree(op);
  // One point in time for both looks at the tree.
  const limit = op.seams.clock.now() + DAY;
  const check = () => checkWorkingTree(tree, comparison, options, limit);
  if (repairs) {
    [paths, diagnostics] = await withLock(op, async (lock) => {
      const written = await repair(op, lock, { fix, dropTornLine, renameKey: options.renameKey ?? {} });
      await tree.scan();
      await tree.load();
      return [written, check()];
    });
  } else {
    await tree.scan();
    await tree.load();
    op.checkpoint();
    diagnostics = check();
    if (diagnostics.some((d) => d.severity === "error")) diagnostics = await confirm(op, tree, diagnostics, check);
  }
  const relevant = key === undefined ? diagnostics : diagnostics.filter((d) => d.file === `tickets/${key}` || d.file.startsWith(`tickets/${key}/`));
  const extra = { warnings: op.warnings, ...(paths ? { paths } : {}) };
  if (relevant.some((d) => d.severity === "error")) throw invalid(relevant, undefined, extra);
  return { diagnostics: relevant, ...extra };
}

function checkRenames(renames: unknown): void {
  const isMap = typeof renames === "object" && renames !== null && !Array.isArray(renames);
  if (!isMap || !Object.values(renames).every((key) => typeof key === "string")) throw usage("`renameKey` must map roles to key names");
}

/**
 * The scan took no lock, so what looks like damage may be a write in progress. Read the folders with errors once more
 * while no writer can be active, and judge again.
 */
async function confirm(op: Operation, tree: WorkingTree, before: TicketDiagnostic[], check: () => TicketDiagnostic[]): Promise<TicketDiagnostic[]> {
  const folders = new Set(before.filter((d) => d.severity === "error").map((d) => d.file.split("/")[1]));
  await op.seams.clock.sleep(REREAD_DELAY, op.abortSignal);
  op.checkpoint();
  try {
    await withLock(op, () => tree.refresh(folders));
  } catch (error) {
    if (!(error instanceof TicketError) || error.code !== "lock-busy") throw error;
    op.warn({ code: "errors-unconfirmed", message: "another writer holds the lock, so the errors could not be confirmed; some may come from its write" });
    return before;
  }
  return check();
}

function checkWorkingTree(tree: WorkingTree, comparison: Comparison | undefined, options: ValidateOptions, limit: number): TicketDiagnostic[] {
  const { adapter, trackedFiles } = tree.ref();
  const diagnostics: TicketDiagnostic[] = checkTree(adapter, trackedFiles, {
    ...(comparison ? { base: comparison.base } : {}),
    allowImport: options.allowImport === true,
  });
  const tracked = new Set(trackedFiles);
  const readText = (path: string): string | undefined => {
    if (!tracked.has(path)) return undefined;
    try {
      return new TextDecoder().decode(adapter.read(path));
    } catch {
      return undefined;
    }
  };
  const eventFiles = trackedFiles.filter((path) => /^tickets\/[^/]+\/events\.jsonl$/.test(path) && adapter.type(path) === "file");
  for (const path of eventFiles) {
    try {
      diagnostics.push(...futureEvents(path, new TextDecoder().decode(adapter.read(path)), limit));
    } catch {
      // Reported by the check.
    }
  }
  for (const [key, createId] of comparison?.creates ?? []) {
    const file = `tickets/${key}/events.jsonl`;
    const own = createIdOf(readText(file));
    if (own === undefined || own === createId) continue;
    const message = `${key} is another ticket on the base; merge the base and run \`tix resolve\` to renumber this one`;
    diagnostics.push({ severity: "error", file, rule: "key-collision", eventId: own, message });
  }
  return diagnostics;
}

/** Events of a machine whose clock runs ahead: they would win over everything written later. */
function futureEvents(file: string, text: string, limit: number): TicketDiagnostic[] {
  const day = new Date(limit).toISOString().slice(0, 10);
  // Cheap first look; almost no file has such an event.
  let suspicious = false;
  for (const [, date] of text.matchAll(/"ts"\s*:\s*"(\d{4}-\d{2}-\d{2})/g)) suspicious ||= date >= day;
  if (!suspicious) return [];
  return parseEvents(text)
    .events.filter((e) => e.instant > limit)
    .map((e) => ({
      severity: "error",
      file,
      line: e.line,
      eventId: e.id,
      rule: "event-future",
      message: `the event ${e.id} is dated ${e.ts}, more than one day ahead of now; check the clock of the machine that wrote it and revert that commit`,
    }));
}

const createIdOf = (text: string | undefined): string | undefined =>
  text === undefined || !text.includes('"create"') ? undefined : parseEvents(text).events.find((e) => e.op === "create")?.id;

// ── comparison base ──────────────────────────────────────────────────────────

interface Comparison {
  base: TreeRef;
  /** `create` id of every ticket on the tip of the base ref. */
  creates: Map<string, string>;
}

/**
 * The tree this one would land on (`ticket-handler-cli` D13): the point where the branch left the ref, which is its tip
 * once that was merged in; the tip also while it is being merged.
 */
async function comparisonBase(op: Operation, ref: string): Promise<Comparison> {
  const tip = await commitOf(op, ref);
  const mergeBase = await op.gitValue(["merge-base", "HEAD", tip]);
  if (!mergeBase) throw usage(`the base ref \`${ref}\` has no common history with HEAD; is the clone shallow?`, { ref });
  const merging = await op.gitValue(["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]);
  const commit = tip === merging ? tip : mergeBase;
  await warnLfsChanges(op, commit);
  return { base: await commitTree(op, commit), creates: await createsOf(op, tip) };
}

async function createsOf(op: Operation, commit: string): Promise<Map<string, string>> {
  const creates = new Map<string, string>();
  const files = [...(await listCommit(op, commit))].filter(([path]) => /^tickets\/[^/]+\/events\.jsonl$/.test(path));
  const contents = await readBlobs(op, files.map(([, { sha }]) => sha));
  for (const [path, { sha }] of files) {
    const id = createIdOf(contents.get(sha)?.toString("utf8"));
    if (id !== undefined) creates.set(path.split("/")[1], id);
  }
  return creates;
}

/** A changed server or filter redirects or exposes the bytes of attachments, so a reviewer should see it. */
async function warnLfsChanges(op: Operation, commit: string): Promise<void> {
  const changed = (file: string, what: string): void => op.warn({ code: "lfs-config-changed", message: `${file} changes ${what} compared with the base`, file, setting: what });
  const hasBase = (await op.git(["cat-file", "-e", `${commit}:.lfsconfig`])).code === 0;
  for (const name of ["url", "fetchexclude"]) {
    const before = hasBase ? await op.gitValue(["config", "--blob", `${commit}:.lfsconfig`, "--get", `lfs.${name}`]) : undefined;
    const after = await op.gitValue(["config", "-f", op.path(".lfsconfig"), "--get", `lfs.${name}`]);
    if (before !== after) changed(".lfsconfig", name);
  }
  const ticketLines = (text: string) => toLf(text).split("\n").map((l) => l.trim()).filter((l) => /^\/?tickets\//.test(l)).join("\n");
  const before = await op.gitValue(["cat-file", "blob", `${commit}:.gitattributes`]);
  const after = op.readText(".gitattributes");
  if (ticketLines(before ?? "") !== ticketLines(after ?? "")) changed(".gitattributes", "the lines for tickets/");
}
