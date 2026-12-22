/** The rules that need a comparison base: what is new, what changed, what a config edit breaks. */
import { type AttachmentRow, parseAttachments } from "./attachments.js";
import { type Comment, parseComments } from "./comments.js";
import { type ConfigModel, configModel, type Entry, type Names } from "./config.js";
import { CONFIG_FILE } from "./config-check.js";
import { parseEvents, type TicketEvent } from "./events.js";
import { parseFrontmatter } from "./frontmatter.js";
import { type Diagnostic, diag } from "./rules.js";
import { keyPrefix } from "./shapes.js";
import { decodeLines, decodeUtf8, type FolderEntry, MAX_FILE_BYTES, MAX_PARSED_BYTES, Source, type TreeRef } from "./source.js";
import { toLf } from "./text.js";
import { parseYamlFile } from "./yaml-file.js";

/** The checked folder, as far as it could be read. */
export interface FolderSources {
  key: string;
  events?: string;
  comments?: readonly Comment[];
  attachments?: readonly AttachmentRow[];
  hasFile(name: string): boolean;
}

export interface KnownFolder {
  onBase: boolean;
  /** Is the event absent from the base? `false` when the base could not be read. */
  isNew(eventId: string): boolean;
}

type ContentHash = (source: Source, path: string) => { oid: string } | "over-budget" | undefined;

const EVENT_LINE_ID = /"id"\s*:\s*"([0-9A-Z]{6})"/;

export class BaseCheck {
  private readonly source: Source;
  private readonly folders: Map<string, FolderEntry>;
  private readonly merge?: { source: Source; folders: Map<string, FolderEntry> };
  private readonly tree: Source;
  private readonly push: (d: Diagnostic) => void;
  private model: ConfigModel | undefined | null = null;

  constructor(base: TreeRef, mergeBase: TreeRef | undefined, tree: Source, push: (d: Diagnostic) => void) {
    this.tree = tree;
    this.push = push;
    this.source = new Source(base, push);
    this.folders = this.source.ticketFolders();
    if (mergeBase) {
      const source = new Source(mergeBase, push);
      this.merge = { source, folders: source.ticketFolders() };
    }
  }

  /** The base's `config.yaml`, when it has a readable one. */
  config(): ConfigModel | undefined {
    if (this.model === null) {
      const bytes = this.source.tracked.has(CONFIG_FILE) ? this.source.boundedBytes(CONFIG_FILE, MAX_PARSED_BYTES) : undefined;
      const text = bytes && decodeUtf8(bytes);
      const data = text === undefined ? undefined : parseYamlFile(text, CONFIG_FILE).data;
      this.model = data && configModel(data);
    }
    return this.model ?? undefined;
  }

  private textOf(source: Source, path: string): string | undefined {
    const bytes = source.tracked.has(path) ? source.boundedBytes(path, MAX_FILE_BYTES) : undefined;
    return bytes && decodeUtf8(bytes);
  }

  private bodyOf(source: Source, path: string): string | undefined {
    const text = this.textOf(source, path);
    return text === undefined ? undefined : parseFrontmatter(text).body;
  }

  compareFolder(folder: FolderSources, hash: ContentHash): KnownFolder {
    if (!this.folders.has(folder.key)) return { onBase: false, isNew: () => true };
    this.compareComments(folder);
    this.compareAttachments(folder, hash);
    return { onBase: true, isNew: this.compareEvents(folder) };
  }

  /** Every base line must stand in the file, byte for byte and in the same order. */
  private compareEvents({ key, events }: FolderSources): KnownFolder["isNew"] {
    const path = `tickets/${key}/events.jsonl`;
    const read = (source: Source) => {
      const bytes = source.tracked.has(path) ? source.boundedBytes(path, MAX_FILE_BYTES) : undefined;
      return bytes && toLf(decodeLines(bytes));
    };
    const baseText = read(this.source);
    if (baseText === undefined) return () => !this.source.hasFailed(path);
    const ids = new Set(parseEvents(baseText).events.map((e) => e.id));
    const isNew = (id: string) => !ids.has(id);
    const text = events === undefined ? undefined : toLf(events);
    if (text === undefined || text === baseText) return isNew;

    const lines = text.split("\n");
    const positions = new Map(lines.map((line, i) => [line, i] as const).reverse());
    const treeIds = new Map(lines.map((line, i) => [EVENT_LINE_ID.exec(line)?.[1], i]));
    const mergeText = this.merge && read(this.merge.source);
    const mergeLines = this.merge && new Set((mergeText ?? "").split("\n"));
    let last = -1;
    // Equal lines are one event, so each counts once, at its first place.
    for (const line of new Set(baseText.split("\n"))) {
      // A line the merge base lacks arrived on the base later; the branch is merely behind.
      if (line === "" || (mergeLines && !mergeLines.has(line))) continue;
      const id = EVENT_LINE_ID.exec(line)?.[1];
      const at = positions.get(line);
      const extra = id === undefined ? {} : { eventId: id };
      if (at !== undefined && at >= last) last = at;
      else if (at !== undefined) {
        this.push(diag("base-event-changed", path, `the base event ${id ?? line} changed its place`, { line: at + 1, ...extra }));
      } else if (treeIds.has(id)) {
        const message = `the line of the base event ${id ?? line} was changed; event lines are never rewritten`;
        this.push(diag("base-event-changed", path, message, { line: (treeIds.get(id) as number) + 1, ...extra }));
      } else this.push(diag("base-event-missing", path, `the base event ${id ?? line} was removed`, extra));
    }
    return isNew;
  }

  /**
   * Report the base entries that the tree lacks or holds differently, unless the tree still holds what the merge base
   * had.
   */
  private changedEntries<T>(
    base: ReadonlyMap<string, T>,
    tree: ReadonlyMap<string, T>,
    merge: ReadonlyMap<string, T> | undefined,
  ): string[] {
    return [...base.keys()].filter(
      (id) => tree.get(id) !== base.get(id) && !(merge && tree.get(id) === merge.get(id)),
    );
  }

  private compareComments({ key, comments, hasFile }: FolderSources): void {
    if (!comments && hasFile("comments.md")) return;
    const path = `tickets/${key}/comments.md`;
    const blocks = (list: readonly Comment[]) => new Map(list.map((c) => [c.id, c.block]));
    const read = (source: Source) => blocks(parseComments(this.bodyOf(source, path) ?? "").comments);
    const base = read(this.source);
    if (base.size === 0) return;
    const tree = blocks(comments ?? []);
    const lines = new Map(comments?.map((c) => [c.id, c.line]));
    for (const id of this.changedEntries(base, tree, this.merge && read(this.merge.source))) {
      const line = lines.get(id);
      const message = `the comment ${id} was ${tree.has(id) ? "changed" : "removed"}; comments are append-only`;
      this.push(diag("comment-changed", path, message, line === undefined ? {} : { line }));
    }
  }

  private compareAttachments({ key, attachments, hasFile }: FolderSources, hash: ContentHash): void {
    if (!attachments && hasFile("attachments.md")) return;
    const path = `tickets/${key}/attachments.md`;
    const raws = (list: readonly AttachmentRow[]) => new Map(list.map((r) => [r.id, r.raw]));
    const read = (source: Source) => parseAttachments(this.bodyOf(source, path) ?? "").rows;
    const baseRows = read(this.source);
    if (baseRows.length === 0) return;
    const tree = raws(attachments ?? []);
    const changed = new Set(this.changedEntries(raws(baseRows), tree, this.merge && raws(read(this.merge.source))));
    for (const row of baseRows) {
      const file = `tickets/${key}/${row.location}`;
      const comparable = row.stored && !changed.has(row.id) && this.tree.tracked.has(file) && this.source.tracked.has(file);
      if (!comparable) continue;
      const [before, after] = [hash(this.source, file), hash(this.tree, file)];
      if (typeof before === "object" && typeof after === "object" && before.oid !== after.oid) changed.add(row.id);
    }
    const lines = new Map(attachments?.map((r) => [r.id, r.line]));
    for (const id of changed) {
      const line = lines.get(id);
      const message = `the attachment ${id} was ${tree.has(id) ? "changed" : "removed"}; a stored attachment is never overwritten`;
      this.push(diag("attachment-overwritten", path, message, line === undefined ? {} : { line }));
    }
  }

  /** Folders of the base must stay; an import changes none of them. */
  checkFolders(present: ReadonlySet<string>, allowImport: boolean): void {
    for (const key of this.folders.keys()) {
      if (!present.has(key)) {
        if (this.merge && !this.merge.folders.has(key)) continue;
        this.push(diag("base-folder-removed", `tickets/${key}`, `the folder ${key} of the base was renamed or deleted`));
      } else if (allowImport && this.differs(this.source, key) && !(this.merge && !this.differs(this.merge.source, key))) {
        this.push(diag("import-not-allowed", `tickets/${key}`, `an import adds new folders only, but this tree also changes ${key}`));
      }
    }
  }

  private differs(other: Source, key: string): boolean {
    const [ours, theirs] = [this.tree.pathsOf(key), other.pathsOf(key)];
    if (ours.join("\n") !== theirs.join("\n")) return true;
    return ours.some((path) => {
      const [a, b] = [this.tree.bytes(path), other.bytes(path)];
      return a !== undefined && b !== undefined && Buffer.compare(a, b) !== 0;
    });
  }
}

/** Which configured names, prefixes and pairs the tree uses, each with one place that uses it. */
export class Usage {
  readonly states = new Map<string, string>();
  readonly resolutions = new Map<string, string>();
  readonly directions = new Map<string, string>();
  readonly types = new Map<string, string>();
  readonly priorities = new Map<string, string>();
  /** Prefixes of folders and of link targets without `url`, which must stay local. */
  readonly localPrefixes = new Map<string, string>();
  /** Imported folders whose status is `workflow.initial` for want of any `create` or `move`. */
  readonly foldsFromInitial: string[] = [];

  folder(key: string): void {
    this.note(this.localPrefixes, keyPrefix(key), key);
  }

  value(role: "type" | "priority", value: string, file: string): void {
    this.note(role === "type" ? this.types : this.priorities, value, file);
  }

  event(event: TicketEvent, key: string): void {
    this.note(this.states, event.status, key);
    this.note(this.states, event.from, key);
    this.note(this.states, event.to, key);
    this.note(this.resolutions, event.resolution, key);
    this.note(this.directions, event.rel, key);
    if (event.key && !event.url) this.note(this.localPrefixes, keyPrefix(event.key), key);
  }

  private note(map: Map<string, string>, name: string | undefined, where: string): void {
    if (name !== undefined && !map.has(name)) map.set(name, where);
  }
}

/** Compare the tree's config with the base's, for the edits that would change or break existing history. */
export function checkConfigAgainstBase(base: ConfigModel, model: ConfigModel, usage: Usage): Diagnostic[] {
  const out: Diagnostic[] = [];
  if (base === model) return out;
  const report = (rule: "config-edit-dependent" | "config-name-removed" | "name-reused", message: string) =>
    out.push(diag(rule, CONFIG_FILE, message));

  const compareNames = <E extends Entry>(what: string, before: Names<E>, after: Names<E>, used: Map<string, string>) => {
    const reused = new Set<string>();
    const targets = new Map<E, string>();
    for (const { name } of before.entries) {
      const entry = after.resolve(name)?.entry;
      if (!entry) continue;
      const other = targets.get(entry);
      if (other === undefined) targets.set(entry, name);
      else reused.add(name === entry.name ? other : name);
    }
    for (const name of used.keys()) {
      const was = before.resolve(name)?.entry;
      const now = after.resolve(name)?.entry;
      if (was && now && after.resolve(was.name)?.entry !== now && !reused.has(was.name)) reused.add(name);
    }
    for (const name of reused) {
      report("name-reused", `the ${what} name \`${name}\` now means another entry than on the base; \`formerly\` records a rename, never a merge or a reuse`);
    }
  };
  compareNames("state", base.states, model.states, usage.states);
  compareNames("resolution", base.resolutions, model.resolutions, usage.resolutions);
  compareNames("relation", base.directions, model.directions, usage.directions);
  compareNames("type", base.types, model.types, usage.types);
  compareNames("priority", base.priorities, model.priorities, usage.priorities);

  for (const [name, key] of usage.states) {
    const [was, now] = [base.states.resolve(name), model.states.resolve(name)];
    if (!was || !now) continue;
    const [before, after] = [base.categoryOf(was.entry.name), model.categoryOf(now.entry.name)];
    if ((before === "done") === (after === "done")) continue;
    report("config-edit-dependent", `the category of \`${name}\` changes from \`${before}\` to \`${after}\`, but events use it (${key})`);
  }
  for (const [name, key] of usage.directions) {
    const [was, now] = [base.directions.resolve(name)?.entry, model.directions.resolve(name)?.entry];
    if (!was || !now || model.directions.currentName(was.inverse) === now.inverse) continue;
    report("config-edit-dependent", `the inverse of \`${name}\` changes from \`${was.inverse}\` to \`${now.inverse}\`, but links use it (${key})`);
  }
  for (const prefix of base.localPrefixes) {
    const key = usage.localPrefixes.get(prefix);
    if (key && !model.localPrefixes.has(prefix)) {
      report("config-edit-dependent", `the prefix \`${prefix}\` is no longer local, but ${key} uses it`);
    }
  }
  if (usage.foldsFromInitial.length > 0 && model.states.currentName(base.initial) !== model.initial) {
    const keys = usage.foldsFromInitial.join(", ");
    report("config-edit-dependent", `\`workflow.initial\` changes from \`${base.initial}\` to \`${model.initial}\`, but the status of ${keys} folds from it`);
  }
  for (const [what, before, after, used] of [
    ["type", base.types, model.types, usage.types],
    ["priority", base.priorities, model.priorities, usage.priorities],
  ] as const) {
    for (const [name, file] of used) {
      if (before.resolve(name) && !after.resolve(name)) {
        report("config-name-removed", `the ${what} \`${name}\` was removed while ${file} uses it; keep it with \`retired: true\``);
      }
    }
  }
  return out;
}
