/** `resolve`: settle the ticket files of a merge or rebase from the blobs of both sides (design D8). */
import type { AttachmentRow } from "../format/attachments.js";
import type { Comment } from "../format/comments.js";
import { sortedUnique } from "../format/config.js";
import { CONFIG_FILE } from "../format/config-check.js";
import { regenerate } from "../format/derive.js";
import { foldWith, parseEvents, type TicketEvent } from "../format/events.js";
import { emitFrontmatter, type Frontmatter, parseFrontmatter } from "../format/frontmatter.js";
import { compareKeys } from "../format/helpers.js";
import type { FolderFiles } from "../format/index.js";
import { diag } from "../format/rules.js";
import { KINDS } from "../format/schemas.js";
import { keyPrefix, LOCAL_KEY } from "../format/shapes.js";
import { decodeLines, decodeUtf8, MAX_FILE_BYTES, type TreeRef } from "../format/source.js";
import { invalid, usage } from "./errors.js";
import { derivedKeys } from "./folder.js";
import { checkItemId, checkKey, checkOptions } from "./guards.js";
import { resolveWriter, type Writer } from "./identity.js";
import { highest, keyOf } from "./keys.js";
import type { Lock } from "./lock.js";
import { type MergeState, mergeConflict, mergeState } from "./merge-state.js";
import { blockedKeys, renameKeys, renameValues } from "./normalize.js";
import { FOLDER_FILE_NAMES, type Operation } from "./operation.js";
import { Registry, type Reservation } from "./registry.js";
import { appendBlock, appendRow, emptyAttachments, emptyComments, instantOf, newId, ticketSource } from "./render.js";
import { type Rules, rulesFrom } from "./repo.js";
import { classify, type MergedFolder } from "./resolve-check.js";
import { changeDirectories } from "./submodules.js";
import type { EventRef, FollowUp, ResolveConflict, ResolveOptions, ResolveResult, TicketWarningOrDiagnostic } from "./types.js";
import { branchOnly, mergeStatic, parseVersion, type UnionResult, type Version } from "./union.js";
import { type Blob, blobTree, changeFiles, LARGEST_HASHED, listCommit, readBlobs } from "./worktree.js";
import { assertNoJournal, type FileChange, withLock, writeFolders } from "./write.js";

export async function resolve(op: Operation, options: ResolveOptions = {}): Promise<ResolveResult> {
  checkOptions(options, ["base", "dropEvents", "reid"], "resolve");
  const refs = (list: unknown, what: string): EventRef[] => {
    if (!Array.isArray(list)) throw usage(`\`${what}\` must be a list`);
    return list.map((ref: EventRef) => {
      checkOptions(ref, ["key", "id"], what);
      return { key: checkKey(ref.key), id: checkItemId(ref.id) };
    });
  };
  const remedies = { dropEvents: refs(options.dropEvents ?? [], "dropEvents"), reid: refs(options.reid ?? [], "reid") };
  if (!op.isGit) throw usage("resolve needs git; the tree was opened in tree mode");
  return withLock(op, async (lock) => {
    assertNoJournal(op);
    const state = await mergeState(op, options.base);
    return new Resolver(op, lock, state, remedies).run();
  });
}

/** `tickets/` of one commit, its blobs read on demand. */
class Side {
  readonly blobs: Map<string, Blob>;
  readonly keys: ReadonlySet<string>;
  private readonly op: Operation;
  private readonly contents = new Map<string, Buffer>();
  private readonly versions = new Map<string, Version>();

  private constructor(op: Operation, blobs: Map<string, Blob>) {
    this.op = op;
    this.blobs = blobs;
    this.keys = new Set([...blobs.keys()].map((path) => path.split("/")).filter((s) => s.length > 2 && LOCAL_KEY.test(s[1])).map((s) => s[1]));
  }

  static async read(op: Operation, commit: string): Promise<Side> {
    return new Side(op, await listCommit(op, commit));
  }

  pathsOf(key: string): string[] {
    const prefix = `tickets/${key}/`;
    return [...this.blobs.keys()].filter((path) => path.startsWith(prefix));
  }

  /** Read the files of these folders and the ones directly below `tickets/`. */
  async load(keys: ReadonlySet<string>): Promise<void> {
    const wanted = [...this.blobs].filter(([path, { sha, size }]) => {
      const [, first, second] = path.split("/");
      return !this.contents.has(sha) && size <= (path.includes("/attachments/") ? LARGEST_HASHED : MAX_FILE_BYTES) && (second === undefined || first === ".schema" || keys.has(first));
    });
    for (const [sha, content] of await readBlobs(this.op, wanted.map(([, { sha }]) => sha))) this.contents.set(sha, content);
  }

  bytes(path: string): Buffer | undefined {
    return this.contents.get(this.blobs.get(path)?.sha ?? "");
  }

  /** Bytes of a file that must be written somewhere else. */
  content(path: string): Buffer {
    const bytes = this.bytes(path);
    if (!bytes) throw invalid([diag("size-limit", path, "the file is too large to be moved; track attachments with Git LFS")]);
    return bytes;
  }

  text(path: string): string | undefined {
    const bytes = this.bytes(path);
    if (!bytes) {
      if (this.blobs.has(path)) throw invalid([diag("size-limit", path, `the file is larger than ${MAX_FILE_BYTES} bytes`)]);
      return undefined;
    }
    if (path.endsWith("/events.jsonl")) return decodeLines(bytes);
    const text = decodeUtf8(bytes);
    if (text === undefined) throw invalid([diag("frontmatter-parse", path, "the file is no valid UTF-8")]);
    return text;
  }

  files(key: string): FolderFiles {
    const files: FolderFiles = {};
    for (const name of FOLDER_FILE_NAMES) {
      const text = this.text(`tickets/${key}/${name}`);
      if (text !== undefined) files[name] = text;
    }
    return files;
  }

  version(key: string): Version {
    let version = this.versions.get(key);
    if (!version) {
      const parsed = parseVersion(key, this.keys.has(key) ? this.files(key) : undefined);
      if (parsed.diagnostics.length > 0) throw invalid(parsed.diagnostics);
      version = parsed.version;
      this.versions.set(key, version);
    }
    return version;
  }

  /** The part of the tree that `include` accepts. */
  ref(include: (path: string) => boolean, extra: readonly string[]): TreeRef {
    return blobTree(new Map([...this.blobs].filter(([path]) => include(path))), this.contents, extra);
  }
}

/** A branch ticket on its way into the merged tree. */
interface Working extends MergedFolder {
  /** Key on the branch; differs from `key` after renumbering. */
  branchKey: string;
  defaultVersion: Version;
  branchVersion: Version;
  union: UnionResult;
  /** New lines of this run: link repairs and the removal of a former key. */
  added: string[];
  data: Frontmatter;
  description: string;
  conflicts: ResolveConflict[];
  /** Attachment files of the branch under their new names: new path → path on the branch. */
  moved: Map<string, string>;
  files: Record<string, string | null>;
}

const isRuleFile = (path: string): boolean => path === CONFIG_FILE || path === "tickets/.frontmatter.yaml" || path.startsWith("tickets/.schema/");

class Resolver {
  private readonly op: Operation;
  private readonly lock: Lock;
  private readonly state: MergeState;
  private readonly remedies: { dropEvents: EventRef[]; reid: EventRef[] };
  private base!: Side;
  private defaultSide!: Side;
  private branch!: Side;
  /** Paths changed by each side since the merge base. */
  private changedByDefault!: Set<string>;
  private changedByBranch!: Set<string>;
  private unmerged!: Set<string>;
  /** Rule files as git merged them, from the index. */
  private ruleBlobs!: Map<string, Blob>;
  private ruleContents!: Map<string, Buffer>;
  private rules!: Rules;
  private writer: Writer | undefined;
  private readonly warnings: TicketWarningOrDiagnostic[] = [];
  private readonly renumbered = new Map<string, string>();
  private readonly dropped: EventRef[] = [];
  private readonly reIded: ResolveResult["reIded"] = [];
  /** `<key> <id>` of a branch event → the id `reid` gave it. */
  private readonly newEventIds = new Map<string, string>();
  /** Tickets one side deleted and the other changed. */
  private readonly restored = new Set<string>();

  constructor(op: Operation, lock: Lock, state: MergeState, remedies: Resolver["remedies"]) {
    this.op = op;
    this.lock = lock;
    this.state = state;
    this.remedies = remedies;
  }

  async run(): Promise<ResolveResult> {
    const { op, state } = this;
    const changed = async (side: string) =>
      new Set(await op.gitList(["diff", "--name-only", "-z", "--no-renames", state.mergeBase, side, "--", "tickets/"]));
    [this.changedByDefault, this.changedByBranch] = [await changed(state.defaultSide), await changed(state.branchSide)];
    this.unmerged = new Set((await op.gitList(["ls-files", "-u", "-z", "--", "tickets/"])).map((entry) => entry.slice(entry.indexOf("\t") + 1)));
    this.refuseUnmergedRules();
    [this.base, this.defaultSide, this.branch] = [
      await Side.read(op, state.mergeBase),
      await Side.read(op, state.defaultSide),
      await Side.read(op, state.branchSide),
    ];
    const keysOf = (paths: Iterable<string>) => new Set([...paths].map((p) => p.split("/")).filter((s) => s.length > 2 && LOCAL_KEY.test(s[1])).map((s) => s[1]));
    const [theirs, ours] = [keysOf(this.changedByDefault), keysOf(this.changedByBranch)];
    const scope = new Set([...new Set([...theirs, ...ours])].filter((key) => !this.isDeletion(key, theirs, ours)));
    for (const side of [this.base, this.defaultSide, this.branch]) await side.load(scope);
    await this.loadRules();

    const folders = await this.mergeFolders([...scope].sort(compareKeys));
    // Before the links are repointed: a dropped link needs no new target.
    this.dropEvents(folders, scope);
    await this.repointLinks(folders);
    for (const folder of folders.values()) this.compose(folder);

    const changes = await changeFiles(op);
    const defaultTree = await this.treeOf(this.defaultSide, folders, changes);
    const merged = this.mergedTree(folders, defaultTree);
    const checked = classify({ folders, merged, defaultTree, rules: this.rules, unionConflicts: [...folders.values()].flatMap((f) => f.conflicts) });
    this.warnings.push(...checked.warnings, ...op.warnings);
    const followUps = [...checked.followUps, ...(await this.renumberingFollowUps())];
    const fieldConflicts = [...folders.values()].flatMap((f) => f.fieldConflicts);
    const conflicts = [...checked.conflicts, ...fieldConflicts];
    // A static field that both sides changed keeps git's conflict file; the other folders are done. Any other
    // conflict means the merged events are not right yet, so nothing is written.
    const paths = checked.conflicts.length > 0 ? [] : await this.write(folders);
    const rest = {
      paths,
      warnings: this.warnings,
      followUps,
      renumbered: [...this.renumbered].map(([from, to]) => ({ from, to })),
      dropped: this.dropped,
      reIded: this.reIded,
    };
    if (conflicts.length > 0) {
      const more = conflicts.length > 1 ? ` (and ${conflicts.length - 1} more)` : "";
      throw mergeConflict(`${conflicts[0].message}${more}`, { ...rest, conflicts });
    }
    return { ...rest, conflicts: [] };
  }

  /** One side deleted the ticket. The other one left it alone, so git's result stands; else the ticket stays. */
  private isDeletion(key: string, theirs: ReadonlySet<string>, ours: ReadonlySet<string>): boolean {
    const onDefault = this.defaultSide.keys.has(key);
    if (!this.base.keys.has(key) || onDefault === this.branch.keys.has(key)) return false;
    if (!(onDefault ? theirs : ours).has(key)) return true;
    this.restored.add(key);
    const [deletes, changes] = onDefault ? ["branch", "default branch"] : ["default branch", "branch"];
    this.warnings.push({ code: "ticket-restored", message: `the ${deletes} deleted ${key} while the ${changes} changed it; it is kept, delete it again after the merge if that was meant`, key });
    return false;
  }

  // ── rules ──────────────────────────────────────────────────────────────────

  private refuseUnmergedRules(): void {
    const files = [...this.unmerged].filter((path) => isRuleFile(path) && this.changedByDefault.has(path) && this.changedByBranch.has(path)).sort();
    if (files.length === 0) return;
    const conflicts = files.map((file): ResolveConflict => ({ key: file, file, message: `both sides changed ${file}; settle it by hand, stage it and run resolve again` }));
    throw mergeConflict(conflicts.map((c) => c.message).join("; "), { conflicts });
  }

  /** The config and schemas git merged, or a human staged. */
  private async loadRules(): Promise<void> {
    const { op } = this;
    const entries = await op.gitList(["ls-files", "-s", "-z", "--", CONFIG_FILE, "tickets/.frontmatter.yaml", "tickets/AGENTS.md", ...KINDS.map((k) => `tickets/.schema/${k}.json`)]);
    this.ruleBlobs = new Map();
    for (const entry of entries) {
      const tab = entry.indexOf("\t");
      const [mode, sha, stage] = entry.slice(0, tab).split(" ");
      // Unmerged with one side unchanged cannot happen for content; an add on both sides was refused above.
      if (stage === "0" || !this.ruleBlobs.has(entry.slice(tab + 1))) this.ruleBlobs.set(entry.slice(tab + 1), { mode, sha, size: 0 });
    }
    this.ruleContents = await readBlobs(op, [...this.ruleBlobs.values()].map((b) => b.sha));
    for (const blob of this.ruleBlobs.values()) blob.size = this.ruleContents.get(blob.sha)?.length ?? 0;
    this.rules = rulesFrom((path) => {
      const blob = this.ruleBlobs.get(path);
      return blob && this.ruleContents.get(blob.sha)?.toString("utf8");
    });
  }

  /** The person who runs the merge, needed only when it adds an event. */
  private async actor(): Promise<string> {
    this.writer ??= await resolveWriter(this.op, this.rules);
    return this.writer.actor;
  }

  // ── union, ids, renumbering ────────────────────────────────────────────────

  private async mergeFolders(scope: readonly string[]): Promise<Map<string, Working>> {
    const colliding = scope.filter((key) => {
      const [a, b] = [this.defaultSide, this.branch].map((side) => side.version(key).lines.find((l) => l.event.op === "create")?.id);
      return a !== undefined && b !== undefined && a !== b;
    });
    if (colliding.length > 0 && this.state.kind === "rebase") {
      const conflicts = colliding.map((key): ResolveConflict => ({ key, message: `${key} is another ticket on the default branch` }));
      throw mergeConflict(`${colliding.join(", ")} exist on both sides as different tickets, which a rebase cannot renumber; run \`git rebase --abort\` and merge the default branch instead`, { conflicts });
    }
    await this.assignKeys(colliding);

    const folders = new Map<string, Working>();
    const empty = parseVersion("", undefined).version;
    for (const [i, key] of scope.entries()) {
      if (i % 100 === 99) await this.op.breathe();
      const [base, theirs, ours] = [this.base, this.defaultSide, this.branch].map((side) => side.version(key));
      const newKey = this.renumbered.get(key);
      if (newKey === undefined) folders.set(key, await this.mergeFolder(key, key, base, theirs, ours));
      else {
        // Two tickets: the default side keeps the key and its bytes, the branch's gets a new one.
        folders.set(key, await this.mergeFolder(key, key, empty, theirs, empty));
        folders.set(newKey, await this.mergeFolder(newKey, key, empty, empty, ours));
      }
    }
    const unused = this.remedies.reid.find((ref) => !this.reIded.some((r) => r.id === ref.id && [ref.key, this.renumbered.get(ref.key)].includes(r.key)));
    if (unused) throw usage(`\`reid\` ${unused.key} ${unused.id}: the branch has no item of that id that clashes with the default side`, { ...unused });
    return folders;
  }

  /** A new key per colliding branch ticket, the same one when this merge was resolved before. */
  private async assignKeys(colliding: readonly string[]): Promise<void> {
    if (colliding.length === 0) return;
    const { op, state } = this;
    await Registry.use(op, async (registry) => {
      const reservations = registry?.reservations() ?? [];
      const own = reservations.filter((r) => r.mergeHead === state.defaultSide);
      const ownKeys = new Set(own.map((r) => r.key));
      const known = [...this.defaultSide.keys, ...this.branch.keys, ...reservations.map((r) => r.key), ...op.ticketKeys().filter((k) => !ownKeys.has(k))];
      const added: Reservation[] = [];
      const cursor = new Map<string, number>();
      for (const key of colliding) {
        const createId = this.branch.version(key).lines.find((l) => l.event.op === "create")?.id as string;
        const prefix = keyPrefix(key);
        const reserved = own.find((r) => r.createId === createId && keyPrefix(r.key) === prefix)?.key;
        let newKey = reserved;
        if (newKey === undefined) {
          const number = (cursor.get(prefix) ?? highest(known, prefix)) + 1;
          cursor.set(prefix, number);
          newKey = keyOf(prefix, number);
          added.push({ key: newKey, mergeHead: state.defaultSide, createId });
        }
        this.renumbered.set(key, newKey);
      }
      registry?.reserve(added);
    });
  }

  private async mergeFolder(key: string, branchKey: string, base: Version, theirs: Version, ours: Version): Promise<Working> {
    const union = branchOnly(theirs, ours);
    const conflicts: ResolveConflict[] = [];
    const moved = new Map<string, string>();
    for (const row of union.rows) if (row.stored && branchKey !== key) moved.set(`tickets/${key}/${row.location}`, `tickets/${branchKey}/${row.location}`);
    for (const { id, kind } of union.clashes) {
      if (this.remedies.reid.some((ref) => ref.id === id && [key, branchKey].includes(ref.key))) this.reid(key, branchKey, id, kind, union, theirs, moved);
      else if (kind !== "event") {
        conflicts.push({ key, id, rule: "id-duplicate", message: `the ${kind} id ${id} of ${key} is used for different items on both sides; run resolve with \`--reid ${key} ${id}\`` });
        if (kind === "comment") union.comments = union.comments.filter((c) => c.id !== id);
        else union.rows = union.rows.filter((r) => r.id !== id);
      }
    }
    const folder: Working = {
      key,
      branchKey,
      defaultVersion: theirs,
      branchVersion: ours,
      union,
      added: [],
      data: {},
      description: "",
      conflicts,
      fieldConflicts: [],
      moved,
      files: {},
      branchEventIds: new Set(union.lines.map((l) => l.id)),
    };
    await this.mergeFields(folder, base, theirs, ours);
    this.warnAssign(folder, base);
    return folder;
  }

  /** Give a clashing branch item a fresh id. */
  private reid(key: string, branchKey: string, id: string, kind: "event" | "comment" | "attachment", union: UnionResult, theirs: Version, moved: Map<string, string>): void {
    const taken = new Set([...theirs.lines, ...theirs.comments, ...theirs.rows, ...union.lines, ...union.comments, ...union.rows].map((item) => item.id));
    const prefix = kind === "event" ? "" : kind === "comment" ? "n-" : "a-";
    const newItemId = `${prefix}${newId(this.op.seams, (candidate) => taken.has(`${prefix}${candidate}`))}`;
    if (kind === "event") {
      union.lines = union.lines.map((line) =>
        line.id === id ? { id: newItemId, raw: line.raw.replace(/("id"\s*:\s*")[^"]*(")/, `$1${newItemId}$2`), event: { ...line.event, id: newItemId } } : line,
      );
    } else if (kind === "comment") {
      union.comments = union.comments.map((c): Comment => {
        if (c.id !== id) return c;
        const [heading, ...rest] = c.block.split("\n");
        return { ...c, id: newItemId, block: [`${heading.slice(0, -id.length)}${newItemId}`, ...rest].join("\n") };
      });
    } else {
      union.rows = union.rows.map((row): AttachmentRow => {
        if (row.id !== id) return row;
        const location = row.stored ? `attachments/${newItemId}-${row.location.slice(`attachments/${id}-`.length)}` : row.location;
        if (row.stored) {
          moved.delete(`tickets/${key}/${row.location}`);
          moved.set(`tickets/${key}/${location}`, `tickets/${branchKey}/${row.location}`);
        }
        const raw = row.raw.replace(/^\|\s*[^|\s]+\s*\|/, `| ${newItemId} |`).replace(row.stored ? row.location : /$^/, () => location);
        return { ...row, id: newItemId, location, raw };
      });
    }
    this.reIded.push({ key, id, newId: newItemId });
    if (kind === "event") this.newEventIds.set(`${key} ${id}`, newItemId);
  }

  /** Static fields and description, after former names were brought up to date on every version. */
  private async mergeFields(folder: Working, base: Version, theirs: Version, ours: Version): Promise<void> {
    const { key } = folder;
    const { ticket } = this.rules.views;
    const blocked = blockedKeys(this.rules);
    const removed = new Map<string, unknown>();
    const current = (version: Pick<Version, "exists" | "data" | "description">, report: boolean) => {
      const data = { ...version.data };
      for (const [old, name] of ticket.former) {
        // Both names in one file: the current one stays, as `edit --unset <old>` would leave it.
        if (blocked.has(old) || !Object.hasOwn(data, old) || !Object.hasOwn(data, name)) continue;
        if (report) removed.set(old, data[old]);
        delete data[old];
      }
      renameKeys(data, ticket, blocked);
      renameValues(data, this.rules);
      for (const [name, value] of Object.entries(data)) if (isSet(this.rules, name) && isStrings(value)) data[name] = sortedUnique(value);
      return { exists: version.exists, data, description: version.description };
    };
    const path = `tickets/${key}/ticket.md`;
    const versions = { base: current(base, false), defaultSide: current(theirs, true), branch: current(ours, true) };
    const derived = derivedKeys(this.rules);
    let merged = mergeStatic(key, versions, derived, undefined);
    if (merged.conflicts.length > 0 && !this.unmerged.has(path)) {
      const staged = await this.stagedVersion(key);
      if (staged) merged = mergeStatic(key, versions, derived, current(staged, false));
    }
    folder.data = { ...merged.data, key };
    folder.description = merged.description;
    folder.fieldConflicts = merged.conflicts;
    for (const [field, value] of removed) {
      this.warnings.push({
        code: "former-key-unset",
        message: `${key} held \`${field}\` beside \`${ticket.former.get(field)}\`; the former key was removed, \`tix edit ${key} --set\` restores its value`,
        key,
        field,
        value,
      });
      await this.addEvent(folder, { op: "edit", fields: [field] });
    }
  }

  /** `ticket.md` as a human staged it, to settle fields both sides changed. */
  private async stagedVersion(key: string): Promise<Version | undefined> {
    const blob = await this.op.git(["cat-file", "blob", `:tickets/${key}/ticket.md`]);
    if (blob.code !== 0) return undefined;
    const { version, diagnostics } = parseVersion(key, { "ticket.md": blob.stdout.toString("utf8"), "events.jsonl": "" });
    return diagnostics.length > 0 ? undefined : version;
  }

  private warnAssign({ key, union, defaultVersion }: Working, base: Version): void {
    const known = new Set(base.lines.map((l) => l.id));
    const theirs = defaultVersion.lines.filter((l) => l.event.op === "assign" && !known.has(l.id)).at(-1);
    if (!theirs) return;
    for (const { event } of union.lines) {
      if (event.op !== "assign" || event.assignee === theirs.event.assignee) continue;
      const message = `the branch assigned ${key} to \`${event.assignee}\`, the default branch to \`${theirs.event.assignee}\`; the later one wins`;
      this.warnings.push({ code: "assign-concurrent", message, key, eventId: event.id, assignee: event.assignee, defaultAssignee: theirs.event.assignee });
    }
  }

  // ── events of this run ─────────────────────────────────────────────────────

  private eventsOf({ defaultVersion, union, added }: Working): TicketEvent[] {
    return [...defaultVersion.lines, ...union.lines].map((l) => l.event).concat(parseEvents(added.map((l) => `${l}\n`).join("")).events);
  }

  private async addEvent(folder: Working, fields: { op: string; [field: string]: unknown }): Promise<void> {
    const events = this.eventsOf(folder);
    const taken = new Set(events.map((e) => e.id));
    const newest = events.reduce((max, e) => Math.max(max, e.instant), Number.NEGATIVE_INFINITY);
    const id = newId(this.op.seams, (candidate) => taken.has(candidate));
    const { op: name, ...rest } = fields;
    folder.added.push(JSON.stringify({ id, ts: instantOf(Math.max(this.op.seams.clock.now(), newest + 1)), actor: await this.actor(), op: name, ...rest }));
  }

  /** Point the branch's links to renumbered tickets at their new keys, by new events only. */
  private async repointLinks(folders: ReadonlyMap<string, Working>): Promise<void> {
    if (this.renumbered.size === 0) return;
    const { model } = this.rules;
    for (const folder of folders.values()) {
      const branchLinks = new Map(folder.union.lines.filter(({ event }) => event.op === "link" && event.key !== undefined).map(({ event }) => [event.id, event]));
      if (branchLinks.size === 0) continue;
      const theirs = foldWith(folder.defaultVersion.lines.map((l) => l.event), model).relations;
      const ours = foldWith(folder.branchVersion.lines.map((l) => l.event), model).relations;
      for (const { rel, key: target, url, eventId } of ours) {
        const newTarget = this.renumbered.get(target);
        if (newTarget === undefined || !branchLinks.has(this.newEventIds.get(`${folder.key} ${eventId}`) ?? eventId)) continue;
        // The default side's own link to that key means its own ticket, so it stays.
        if (!theirs.some((r) => r.rel === rel && r.key === target)) await this.addEvent(folder, { op: "unlink", rel, key: target });
        await this.addEvent(folder, { op: "link", rel, key: newTarget, ...(url === undefined ? {} : { url }) });
      }
    }
  }

  private dropEvents(folders: ReadonlyMap<string, Working>, scope: ReadonlySet<string>): void {
    for (const { key, id } of this.remedies.dropEvents) {
      const refuse = (why: string) => usage(`\`drop-event\` ${key} ${id}: ${why}`, { key, id });
      const folder = folders.get(this.renumbered.get(key) ?? key);
      if (!folder || !(scope.has(key) || folders.has(key))) throw refuse("neither side changed that ticket");
      const line = folder.union.lines.find((l) => l.id === id);
      if (!line) throw refuse("only an event that the branch alone has can be dropped");
      if (line.event.op === "create") throw refuse("a `create` is never dropped; a key collision is renumbered");
      if (line.event.op === "edit") throw refuse("an `edit` is never dropped: the changed field would stay without its event");
      folder.union.lines = folder.union.lines.filter((l) => l !== line);
      this.dropped.push({ key: folder.key, id });
    }
  }

  // ── merged files ───────────────────────────────────────────────────────────

  /** Compute the files of a folder from its merged sources. */
  private compose(folder: Working): void {
    const { key, defaultVersion, union, added } = folder;
    if (!folder.branchVersion.exists && folder.defaultVersion.exists && this.renumbered.has(key)) {
      // The default side's ticket under a key that collided: exactly its bytes.
      folder.files = { ...Object.fromEntries(FOLDER_FILE_NAMES.map((name) => [name, null])), ...this.defaultSide.files(key) } as Record<string, string | null>;
      return;
    }
    const theirs = this.defaultSide.files(key);
    const text = defaultVersion.exists ? (theirs["events.jsonl"] ?? "") : "";
    const lines = [...union.lines.map((l) => l.raw), ...added];
    const events = `${text}${text === "" || text.endsWith("\n") ? "" : "\n"}${lines.map((l) => `${l}\n`).join("")}`;
    const sources: FolderFiles = { "ticket.md": ticketSource(folder.data, undefined, folder.description === "" ? "" : `\n${folder.description}\n`), "events.jsonl": events };
    const own = defaultVersion.exists ? theirs : {};
    const branchFiles = this.branch.files(folder.branchKey);
    if (own["comments.md"] !== undefined || union.comments.length > 0) {
      const start = own["comments.md"] ?? emptyComments(key);
      sources["comments.md"] = union.comments.reduce((all, c) => appendBlock(all, c.block), start);
    }
    if (own["attachments.md"] !== undefined || union.rows.length > 0) {
      sources["attachments.md"] = union.rows.reduce((all, r) => appendRow(all, r.raw), own["attachments.md"] ?? emptyAttachments(key));
    }
    for (const kind of ["comments", "attachments"] as const) {
      const name = `${kind}.md`;
      // Keys a repo added to these files come from the side that has the file, by their current names.
      const from = own[name] ?? branchFiles[name];
      if (from === undefined || sources[name] === undefined) continue;
      const extra = parseFrontmatter(from).data ?? {};
      const renamed = renameKeys(extra, this.rules.views[kind], new Set());
      if (own[name] !== undefined && !renamed) continue;
      sources[name] = `${emitFrontmatter({ ...extra, schema: kind, key })}${sources[name].slice(sources[name].indexOf("\n---\n") + 5)}`;
    }
    const { files, diagnostics } = regenerate(sources, this.rules.config, { schemas: this.rules.schemas });
    if (Object.keys(files).length === 0) throw invalid(diagnostics.map((d) => ({ ...d, file: `tickets/${key}/${d.file}` })));
    folder.files = { "events.jsonl": events, ...files };
  }

  /** The default side alone, with the neighbours that the relations of the scope lead to. */
  private async treeOf(side: Side, folders: ReadonlyMap<string, Working>, changes: readonly string[]): Promise<TreeRef> {
    const rulesChanged = [...this.changedByDefault, ...this.changedByBranch].some(isRuleFile);
    const wanted = new Set<string>(rulesChanged ? side.keys : []);
    for (const folder of folders.values()) {
      wanted.add(folder.key);
      for (const { key } of foldWith(this.eventsOf(folder), this.rules.model).relations) wanted.add(key);
    }
    await side.load(wanted);
    // Folders that were not loaded are left out: their diagnostics are nobody's here.
    const isLoaded = (path: string) => path.split("/").length === 2 || path.startsWith("tickets/.schema/") || wanted.has(path.split("/")[1]);
    return side.ref(isLoaded, changes);
  }

  /** The default side with the merged rules and folders laid over it. */
  private mergedTree(folders: ReadonlyMap<string, Working>, defaultTree: TreeRef): TreeRef {
    const own = new Map<string, Uint8Array>();
    for (const [path, { sha }] of this.ruleBlobs) own.set(path, this.ruleContents.get(sha) as Buffer);
    for (const folder of folders.values()) {
      for (const [name, text] of Object.entries(folder.files)) if (text !== null) own.set(`tickets/${folder.key}/${name}`, Buffer.from(text));
      const moved = new Set(folder.moved.values());
      for (const path of folder.branchKey === folder.key ? this.branch.pathsOf(folder.key) : []) {
        if (path.includes("/attachments/") && !moved.has(path) && folder.branchVersion.exists) own.set(path, this.branch.content(path));
      }
      for (const [to, from] of folder.moved) own.set(to, this.branch.content(from));
    }
    const replaced = (path: string): boolean => {
      const [, first, second] = path.split("/");
      if (second === undefined || first === ".schema") return true;
      const folder = folders.get(first);
      return folder !== undefined && !path.includes("/attachments/");
    };
    const kept = defaultTree.trackedFiles.filter((path) => !own.has(path) && (!path.startsWith("tickets/") || !replaced(path)));
    const directories = new Set<string>();
    for (const path of own.keys()) for (let i = path.indexOf("/"); i >= 0; i = path.indexOf("/", i + 1)) directories.add(path.slice(0, i));
    const { adapter } = defaultTree;
    return {
      trackedFiles: [...own.keys(), ...kept],
      adapter: {
        type: (path) => (own.has(path) ? "file" : directories.has(path) ? "directory" : adapter.type(path)),
        size: (path) => own.get(path)?.length ?? adapter.size?.(path) ?? 0,
        read: (path) => own.get(path) ?? adapter.read(path),
      },
    };
  }

  // ── writing ────────────────────────────────────────────────────────────────

  private async write(folders: ReadonlyMap<string, Working>): Promise<string[]> {
    const { op } = this;
    const groups: FileChange[][] = [];
    for (const folder of folders.values()) {
      const changes = this.changesOf(folder);
      if (changes.length > 0) groups.push(changes);
    }
    for (const key of await this.strayKeys(folders)) groups.push(this.filesOnDisk(key).map((path) => ({ path, before: op.seams.fs.read(op.path(path)), after: null })));
    op.checkpoint();
    op.writing = true;
    await writeFolders(op, this.lock, groups);
    return [...new Set(groups.flat().map((change) => change.path))].sort();
  }

  private filesOnDisk(key: string): string[] {
    const { op } = this;
    const list = (directory: string): string[] => {
      if (op.entry(directory)?.type !== "directory") return [];
      return op.seams.fs.list(op.path(directory)).flatMap((name) => {
        const path = `${directory}/${name}`;
        return op.seams.fs.stat(op.path(path))?.type === "directory" ? list(path) : [path];
      });
    };
    return list(`tickets/${key}`).filter((path) => !path.endsWith(".tix-tmp"));
  }

  private changesOf(folder: Working): FileChange[] {
    const { op } = this;
    const { key } = folder;
    const changes: FileChange[] = [];
    const change = (path: string, after: string | Uint8Array | null): void => {
      const stat = op.entry(path);
      const before = stat?.type === "file" ? op.seams.fs.read(op.path(path)) : undefined;
      if (after === null ? !stat : before?.equals(Buffer.from(after))) return;
      changes.push({ path, ...(before ? { before } : {}), after });
    };
    for (const [name, text] of Object.entries(folder.files)) {
      if (name === "ticket.md" && folder.fieldConflicts.length > 0) continue;
      change(`tickets/${key}/${name}`, text);
    }
    // Files that moved with a new key or id, taken from where the merge left them, else from the branch.
    for (const [to, from] of folder.moved) {
      const onDefault = this.defaultSide.blobs.has(from);
      const left = op.entry(from)?.type === "file" && !onDefault && !this.unmerged.has(from);
      // An earlier run moved it already, perhaps with its downloaded content.
      const done = !left && !onDefault && op.entry(to)?.type === "file";
      if (!done) change(to, left ? op.seams.fs.read(op.path(from)) : this.branch.content(from));
      if (!onDefault) change(from, null);
      else if (this.unmerged.has(from)) change(from, this.defaultSide.content(from));
    }
    // Git removed the files of a ticket it took for deleted.
    if (this.restored.has(key)) {
      const side = this.defaultSide.keys.has(key) ? this.defaultSide : this.branch;
      for (const path of side.pathsOf(key)) if (path.includes("/attachments/") && !op.entry(path)) change(path, side.content(path));
    }
    // An earlier run that was interrupted may have left more in a folder that is ours alone.
    if (folder.branchKey !== key) {
      const wanted = new Set([...Object.entries(folder.files).flatMap(([name, text]) => (text === null ? [] : [`tickets/${key}/${name}`])), ...folder.moved.keys()]);
      for (const path of this.filesOnDisk(key)) if (!wanted.has(path) && !changes.some((c) => c.path === path)) change(path, null);
    }
    return changes;
  }

  /** Folders an earlier run of this merge wrote under a key that is not used any more. */
  private async strayKeys(folders: ReadonlyMap<string, Working>): Promise<string[]> {
    const { op } = this;
    return Registry.use(op, async (registry) =>
      (registry?.reservations() ?? [])
        .filter((r) => r.mergeHead === this.state.defaultSide && !folders.has(r.key) && !this.defaultSide.keys.has(r.key) && !this.branch.keys.has(r.key))
        .map((r) => r.key)
        .filter((key) => op.hasTicket(key)),
    );
  }

  // ── follow-ups ─────────────────────────────────────────────────────────────

  /** Places outside `tickets/` that still name an old key. */
  private async renumberingFollowUps(): Promise<FollowUp[]> {
    const { op, state } = this;
    if (this.renumbered.size === 0) return [];
    const out: FollowUp[] = [];
    const proposals = (await changeDirectories(op)).active.map((path) => `${path}/proposal.md`).filter((path) => op.seams.fs.stat(op.path(path))?.type === "file");
    const subjects = (await op.gitText(["log", "--format=%s", `${state.mergeBase}..${state.branchSide}`])).split("\n");
    for (const [from, to] of this.renumbered) {
      const names = new RegExp(`(?<![A-Za-z0-9])${from}(?![0-9])`);
      for (const path of proposals) {
        const head = op.seams.fs.read(op.path(path)).toString("utf8").split(/^---\s*$/m)[1] ?? "";
        if (new RegExp(`^ticket:\\s*["']?${from}["']?\\s*$`, "m").test(head)) out.push({ kind: "proposal", value: path, key: to, message: `${path} says \`ticket: ${from}\`; the ticket is now ${to}` });
      }
      if (names.test(state.branchName)) out.push({ kind: "branch", value: state.branchName, key: to, message: `the branch name holds ${from}; the ticket is now ${to}` });
      for (const subject of subjects) if (names.test(subject)) out.push({ kind: "commit", value: subject, key: to, message: `a commit subject names ${from}; the ticket is now ${to}` });
      out.push({ kind: "pull-request", value: from, key: to, message: `use ${to} instead of ${from} in the title of the pull request` });
    }
    return out;
  }
}

const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === "string");
const isSet = ({ model: { roles } }: Rules, name: string): boolean =>
  [roles.components, roles.referenced_modules, roles.labels, roles.fix_versions, roles.aliases].includes(name);

