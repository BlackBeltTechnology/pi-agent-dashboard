/** `checkTree`: every validity rule over one `tickets/` tree, read through an adapter (spec "Tree check API"). */
import { createHash } from "node:crypto";
import { type AttachmentRow, MAX_POINTER_BYTES, parseAttachments, parseLfsPointer } from "./attachments.js";
import { BaseCheck, checkConfigAgainstBase, type FolderSources, type KnownFolder, Usage } from "./base.js";
import { BINDING_FILE, checkBinding, kindOfPath } from "./binding.js";
import { compareDated, parseComments } from "./comments.js";
import { type ConfigModel, configModel, type Names, sortedUnique, strings } from "./config.js";
import { CONFIG_FILE, checkConfig, roleProblems } from "./config-check.js";
import {
  conflictDiagnostic,
  type Derived,
  deriveFolder,
  type Folder,
  MAX_INTEGER,
  SET_ROLES,
  ticketBodyProblems,
  totalBytes,
  totalBytesDiagnostic,
} from "./derive.js";
import { type Fold, foldWith, orderEvents, parseEvents, type TicketEvent } from "./events.js";
import { comparable, type Frontmatter, normalizeItem, type ParsedFrontmatter, parseFrontmatter } from "./frontmatter.js";
import { nfc } from "./helpers.js";
import { type Diagnostic, diag, MAX_FILE_DIAGNOSTICS, type RuleId } from "./rules.js";
import { isObject, type JsonObject, KINDS, type Kind } from "./schemas.js";
import { isSessionId, LOCAL_KEY } from "./shapes.js";
import { decodeLines, decodeUtf8, type FolderEntry, MAX_FILE_BYTES, MAX_PARSED_BYTES, type ReadAdapter, Source, type TreeRef } from "./source.js";
import { toLf } from "./text.js";
import { themeKey } from "./themes.js";
import { checkFrontmatter, type SchemaView, schemaView } from "./validate.js";
import { parseYamlFile } from "./yaml-file.js";

export interface CheckTreeOptions {
  /** Comparison base: the tree the checked one would land on. Turns on the rules about what is new or changed. */
  base?: TreeRef;
  /** Where the checked branch left the base; entries unchanged since then are not blamed for develop-only changes. */
  mergeBase?: TreeRef;
  /** Accept new imported folders. The tree may then change no folder of the base. */
  allowImport?: boolean;
  /** Largest downloaded attachment that is hashed; `0` hashes none. Default 64 MiB. */
  hashBudgetBytes?: number;
}

const DEFAULT_HASH_BUDGET = 64 * 1024 * 1024;

const SYMLINK = "a symlink under tickets/ is not followed";

const FOLDER_FILES = new Set(["ticket.md", "events.jsonl", "relations.md", "comments.md", "attachments.md"]);
const ROOT_FILES = ["AGENTS.md", "config.yaml", ".frontmatter.yaml"];

/**
 * Check a tree. `trackedFiles` are the repo's tracked paths; only those under `tickets/` are read, the others tell
 * whether a linked openspec change exists. Returns an empty array for a valid tree. Never throws.
 */
export function checkTree(
  adapter: ReadAdapter,
  trackedFiles: readonly string[],
  options: CheckTreeOptions = {},
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  new TreeCheck({ adapter, trackedFiles }, options, (d) => diagnostics.push(d)).run();
  const order = (d: Diagnostic) => d.line ?? 0;
  return diagnostics.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : order(a) - order(b)));
}

type ContentHash = { oid: string; size: bigint } | "over-budget" | undefined;

type ReportEvent = (rule: RuleId, event: TicketEvent, message: string, severity?: "error" | "warning") => void;

/** What the cross-folder pass needs to know about a folder. */
interface FolderResult {
  key: string;
  /** Set only when the events are complete and every name resolves. */
  fold?: Fold;
}

class TreeCheck {
  private readonly tree: Source;
  private readonly base?: BaseCheck;
  private readonly changeDirs: ReadonlySet<string>;
  private readonly usage = new Usage();
  private views = {} as Record<Kind, SchemaView>;
  private model?: ConfigModel;
  private people: ReadonlySet<string> = new Set();
  private themes: ReadonlySet<string> = new Set();
  private modules: ReadonlySet<string> = new Set();
  private readonly folders: Map<string, FolderEntry>;

  private readonly options: CheckTreeOptions;
  private readonly push: (d: Diagnostic) => void;
  private readonly hashes = new Map<Source, Map<string, ContentHash>>();
  /** Diagnostics so far, by severity and file. */
  private readonly counts = new Map<string, number>();

  constructor(ref: TreeRef, options: CheckTreeOptions, push: (d: Diagnostic) => void) {
    this.options = options;
    this.push = (d) => {
      // Counted per severity, so warnings never crowd out an error.
      const id = `${d.severity} ${d.file}`;
      const count = (this.counts.get(id) ?? 0) + 1;
      this.counts.set(id, count);
      if (count <= MAX_FILE_DIAGNOSTICS) push(d);
    };
    this.tree = new Source(ref, this.push);
    this.folders = this.checkLayout();
    // A merge base alone means nothing.
    if (options.base) this.base = new BaseCheck(options.base, options.mergeBase, this.tree, this.push);
    this.changeDirs = changeDirectories(this.tree.tracked);
  }

  private report(rule: RuleId, file: string, message: string, extra?: Parameters<typeof diag>[3]): void {
    this.push(diag(rule, file, message, extra));
  }

  run(): void {
    if (this.tree.ticketPaths.length > 0) {
      this.loadSchemas();
      this.loadConfig();
      this.checkBindingFile();
      const guide = "tickets/AGENTS.md";
      if (this.tree.tracked.has(guide)) this.readMarkdown(guide, "guide");
    }
    const results = new Map<string, FolderResult>();
    for (const [key, entry] of this.folders) results.set(key, this.checkFolder(key, entry));
    if (this.model) for (const result of results.values()) this.checkRelations(result, results, this.model);
    this.base?.checkFolders(new Set(this.folders.keys()), this.options.allowImport === true);
    if (this.base && this.model) {
      const base = this.base.config();
      if (base) for (const d of checkConfigAgainstBase(base, this.model, this.usage)) this.push(d);
    }
  }

  // ── layout, schemas, config ────────────────────────────────────────────────

  /** Report misplaced entries and symlinks; returns the readable ticket folders. */
  private checkLayout(): Map<string, FolderEntry> {
    const { tree } = this;
    const inFolders: string[] = [];
    const keys = new Set<string>();
    const badKeys = new Set<string>();
    const brokenDirectories = new Map<string, "symlink" | "file">();
    for (const path of tree.malformedPaths) {
      this.report("layout-unexpected-file", path, "the path has an empty, `.` or `..` segment");
    }
    for (const path of tree.ticketPaths) {
      const broken = tree.brokenDirectory(path);
      if (broken) {
        if (broken.type !== "unreadable") brokenDirectories.set(broken.path, broken.type);
        continue;
      }
      const place = this.placeOf(path);
      const key = path.split("/")[1];
      if (tree.entryType(path) === "symlink") this.report("symlink", path, SYMLINK);
      else if (place === "unexpected") this.report("layout-unexpected-file", path, "this file has no place in the tickets/ layout");
      if (path.split("/").length > 2 && LOCAL_KEY.test(key)) keys.add(key);
      if (place === "folder" && !LOCAL_KEY.test(key)) badKeys.add(key);
      else if (place === "folder") inFolders.push(path);
    }
    for (const [path, type] of brokenDirectories) {
      if (type === "symlink") this.report("symlink", path, SYMLINK);
      else this.report("layout-unexpected-file", path, "a file stands where a directory must be");
    }
    for (const key of badKeys) this.report("key-invalid", `tickets/${key}`, `\`${key}\` is no ticket key`);
    for (const name of tree.ticketPaths.length > 0 ? ROOT_FILES : []) {
      const path = `tickets/${name}`;
      if (!tree.tracked.has(path)) this.report("layout-missing-entry", path, `tickets/ needs ${name}`);
    }
    const folders = tree.folders(inFolders);
    // A folder holding only misplaced files still lacks its own.
    for (const key of keys) if (!folders.has(key)) folders.set(key, { files: new Set(), attachments: [] });
    return folders;
  }

  private placeOf(path: string): "root" | "folder" | "unexpected" {
    const [, first, second, third, ...deeper] = path.split("/");
    if (second === undefined) return ROOT_FILES.includes(first) ? "root" : "unexpected";
    if (first === ".schema") {
      const known = third === undefined && KINDS.some((kind) => second === `${kind}.json`);
      return known ? "root" : "unexpected";
    }
    if (!LOCAL_KEY.test(first)) return "folder";
    if (second === "attachments") return third === undefined ? "unexpected" : "folder";
    return third === undefined && deeper.length === 0 && FOLDER_FILES.has(second) ? "folder" : "unexpected";
  }

  /** The file's bytes, unless it is unreadable or over the size limit (both reported). */
  private read(path: string, limit = MAX_FILE_BYTES): Uint8Array | undefined {
    if (!this.tree.tracked.has(path) || !this.tree.isFile(path)) return undefined;
    const size = this.tree.size(path);
    if (this.tree.hasFailed(path)) return undefined;
    const bytes = size !== undefined && size > limit ? undefined : this.tree.bytes(path);
    const length = bytes?.length ?? size;
    if (length !== undefined && length > limit) {
      this.report("size-limit", path, `the file holds ${length} bytes, more than ${limit}`);
      return undefined;
    }
    return bytes;
  }

  private readText(path: string, rule: RuleId): string | undefined {
    const bytes = this.read(path);
    return bytes && this.decode(path, bytes, rule);
  }

  private decode(path: string, bytes: Uint8Array, rule: RuleId): string | undefined {
    const text = decodeUtf8(bytes);
    if (text === undefined) this.report(rule, path, "the file is no valid UTF-8");
    return text;
  }

  /** Text of a file whose parser is slow: a repo schema or a YAML file. */
  private readSmallText(path: string, rule: RuleId): string | undefined {
    const bytes = this.read(path, MAX_PARSED_BYTES);
    return bytes && this.decode(path, bytes, rule);
  }

  private loadSchemas(): void {
    for (const kind of KINDS) {
      const path = `tickets/.schema/${kind}.json`;
      if (!this.tree.tracked.has(path)) this.report("schema-file-missing", path, `the repo schema of the kind \`${kind}\` is missing`);
      const text = this.readSmallText(path, "meta-schema");
      const view = text === undefined ? schemaView(kind, undefined) : viewOfText(kind, text);
      this.views[kind] = view;
      for (const d of view.diagnostics) this.push(d);
    }
  }

  private loadConfig(): void {
    const text = this.readSmallText(CONFIG_FILE, "schema-value");
    if (text === undefined) return;
    const { data, diagnostics } = parseYamlFile(text, CONFIG_FILE);
    for (const d of diagnostics) this.push(d);
    if (!data) return;
    for (const d of [...checkConfig(data, this.views), ...roleProblems(data, this.views.ticket)]) this.push(d);
    this.model = configModel(data);
    const people = isObject(data.people) ? data.people : {};
    const aliases = Object.values(people).flatMap(strings);
    this.people = new Set([...Object.keys(people), ...aliases, ...strings(data.bots)].map(comparable));
    const themes = Array.isArray(data.comment_themes) ? data.comment_themes.filter(isObject) : [];
    this.themes = new Set(themes.map((t) => themeKey(String(t.theme))));
    this.modules = new Set(strings(data.modules));
  }

  private checkBindingFile(): void {
    const text = this.readSmallText(BINDING_FILE, "schema-value");
    if (text === undefined) return;
    const { data, diagnostics } = parseYamlFile(text, BINDING_FILE);
    for (const d of diagnostics) this.push(d);
    if (!data) return;
    const paths = this.tree.ticketPaths.map((p) => p.slice("tickets/".length)).filter((p) => kindOfPath(p) && this.placeOf(`tickets/${p}`) !== "unexpected");
    for (const d of checkBinding(data, this.views.binding, paths)) this.push(d);
  }

  // ── one file ───────────────────────────────────────────────────────────────

  /** Parse and schema-check one Markdown file. `undefined` when its content cannot be judged further. */
  private readMarkdown(path: string, kind: Kind): ParsedFrontmatter | undefined {
    const text = this.readText(path, "frontmatter-parse");
    if (text === undefined) return undefined;
    const conflict = conflictDiagnostic(text, path);
    if (conflict) {
      this.push(conflict);
      return undefined;
    }
    const parsed = parseFrontmatter(text, path);
    const view = this.views[kind];
    for (const d of parsed.diagnostics) this.push(d);
    for (const d of checkFrontmatter(kind, parsed, path, { view })) this.push(d);
    return parsed.data ? parsed : undefined;
  }

  // ── one folder ─────────────────────────────────────────────────────────────

  private checkFolder(key: string, entry: FolderEntry): FolderResult {
    const at = (name: string) => `tickets/${key}/${name}`;
    const { model } = this;
    if (model && !model.isLocal(key)) {
      this.report("key-invalid", `tickets/${key}`, `the prefix of \`${key}\` is neither \`prefix\` nor in \`local_prefixes\``);
    }
    this.usage.folder(key);
    for (const name of ["ticket.md", "events.jsonl"]) {
      if (!entry.files.has(name)) this.report("layout-missing-entry", at(name), `tickets/${key} has no ${name}`);
    }
    const parsed: Partial<Record<Kind, ParsedFrontmatter>> = {};
    for (const kind of ["ticket", "relations", "comments", "attachments"] as const) {
      const path = at(`${kind}.md`);
      if (!entry.files.has(`${kind}.md`)) continue;
      const fm = this.readMarkdown(path, kind);
      parsed[kind] = fm;
      const own = fm?.entries.find((e) => e.key === "key");
      if (own && !own.bad && own.value !== key) {
        own.bad = true;
        this.report("key-mismatch", path, `\`key: ${own.value}\` stands in the folder ${key}`, { line: own.line });
      }
    }
    const eventsBytes = this.read(at("events.jsonl"));
    const eventsText = eventsBytes && decodeLines(eventsBytes);
    const events = eventsText === undefined ? undefined : parseEvents(eventsText, at("events.jsonl"));
    for (const d of events?.diagnostics ?? []) this.push(d);
    if (parsed.ticket) this.checkStaticValues(at("ticket.md"), parsed.ticket);

    const folder: Partial<Folder> & { key: string } = { key, ticket: parsed.ticket, relations: parsed.relations, events };
    if (parsed.comments) folder.comments = { fm: parsed.comments, body: this.checkComments(key, parsed.comments) };
    if (parsed.attachments) folder.attachments = { fm: parsed.attachments, body: this.checkAttachments(key, parsed.attachments) };
    this.checkOrphans(key, entry, folder);

    const sources: FolderSources = {
      key,
      events: eventsText,
      comments: folder.comments?.body.comments,
      attachments: folder.attachments?.body.rows,
      hasFile: (name) => entry.files.has(name),
    };
    const known = this.base?.compareFolder(sources, (source, path) => this.contentHash(source, path));
    if (!events || !model) return { key };
    return this.checkState(folder as Folder, entry, model, known);
  }

  /** Values a person wrote into `ticket.md`: configured names, people, modules, set-valued lists. */
  private checkStaticValues(file: string, ticket: ParsedFrontmatter): void {
    const { model } = this;
    const view = this.views.ticket;
    if (!model) return;
    const entryOf = (key: string) => ticket.entries.find((e) => e.key === key && !e.bad);
    // Role rules follow the bound key, and lapse when the repo schema has no such property.
    const roleEntry = (role: keyof ConfigModel["roles"]) =>
      view.trusted && Object.hasOwn(view.properties, model.roles[role]) ? entryOf(model.roles[role]) : undefined;

    for (const [role, names] of [
      ["type", model.types],
      ["priority", model.priorities],
    ] as const) {
      const entry = roleEntry(role);
      if (typeof entry?.value !== "string") continue;
      this.usage.value(role, entry.value, file);
      this.checkCurrentName(names, entry.value, entry.key, file, entry.line);
    }
    for (const role of SET_ROLES) {
      const entry = roleEntry(role);
      const values = Array.isArray(entry?.value) ? entry.value : [];
      if (!entry || !values.every((v) => typeof v === "string")) continue;
      if (role === "referenced_modules") {
        for (const module of values.map(nfc)) {
          if (!this.modules.has(module)) this.report("module-unknown", file, `\`${module}\` is not in \`modules\``, { line: entry.line });
        }
      }
      if (sortedUnique(values.map(nfc)).join("\0") !== values.map(nfc).join("\0")) {
        entry.bad = true;
        this.report("schema-value", file, `\`${entry.key}\` must be sorted by code unit and hold no value twice`, { line: entry.line });
      }
    }
    const people = this.personChecker(file);
    for (const entry of [roleEntry("reporter"), entryOf("assignee")]) {
      if (typeof entry?.value === "string") people(entry.value, { line: entry.line });
    }
  }

  private checkCurrentName(names: Names<{ name: string; formerly: string[]; retired: boolean }>, value: string, key: string, file: string, line: number): void {
    const found = names.resolve(value);
    if (!found) this.report("name-unknown", file, `\`${key}: ${value}\` is not configured in config.yaml`, { line });
    else if (found.entry.retired) this.report("name-retired", file, `\`${key}: ${value}\` is retired; choose an active value`, { line });
    else if (found.former) this.report("name-former", file, `\`${key}: ${value}\` is now called \`${found.entry.name}\``, { line });
  }

  /** One diagnostic per name and file. */
  private personChecker(file: string) {
    const seen = new Set<string>();
    return (name: string, extra: { line?: number; eventId?: string }): void => {
      if (name === "" || seen.has(name)) return;
      seen.add(name);
      if (name.includes("@")) this.report("person-email", file, `\`${name}\` holds an \`@\`; use the display name`, extra);
      else if (this.model && !this.people.has(comparable(name))) {
        this.report("person-unknown", file, `\`${name}\` is neither in \`people\` nor in \`bots\``, extra);
      }
    };
  }

  private checkComments(key: string, fm: ParsedFrontmatter) {
    const file = `tickets/${key}/comments.md`;
    const parsed = parseComments(fm.body, fm.bodyLine, file);
    for (const d of parsed.diagnostics) this.push(d);
    if (parsed.title !== `# Comments on ${key}`) {
      this.report("derived-mismatch", file, `the first body line must be \`# Comments on ${key}\``, { line: fm.bodyLine });
    }
    if (parsed.strayLine !== undefined) {
      this.report("derived-mismatch", file, "no text may stand between the title and the first comment", { line: parsed.strayLine });
    }
    const people = this.personChecker(file);
    const ids = new Set<string>();
    const themes = new Set<string>();
    parsed.comments.forEach((comment, i) => {
      const { id, line } = comment;
      const previous = parsed.comments[i - 1];
      if (ids.has(id)) this.report("id-duplicate", file, `the comment id ${id} is used twice`, { line });
      else if (previous && compareDated(previous, comment) > 0) {
        this.report("comment-order", file, `the comment ${id} stands after ${previous.id}, which is newer`, { line });
      }
      ids.add(id);
      people(comment.author, { line });
      for (const theme of comment.themes) {
        if (!this.model || themes.has(theme) || this.themes.has(themeKey(theme))) continue;
        themes.add(theme);
        this.report("theme-unconfigured", file, `the theme \`${theme}\` is not in \`comment_themes\``, { line: line + 1 });
      }
    });
    const authors = fm.entries.find((e) => e.key === "authors" && !e.bad);
    for (const author of strings(authors?.value)) if (author.includes("@")) people(author, { line: authors?.line });
    return parsed;
  }

  // ── attachments ────────────────────────────────────────────────────────────

  private checkAttachments(key: string, fm: ParsedFrontmatter) {
    const file = `tickets/${key}/attachments.md`;
    const parsed = parseAttachments(fm.body, fm.bodyLine, file);
    for (const d of parsed.diagnostics) this.push(d);
    parsed.rows.forEach((row, i) => {
      const previous = parsed.rows[i - 1];
      if (previous && compareDated(previous, row) > 0) {
        this.report("attachment-row", file, `the attachment ${row.id} stands after ${previous.id}, which is newer`, { line: row.line });
      }
      if (row.stored) this.checkStoredFile(`tickets/${key}/${row.location}`, row, file);
    });
    if (totalBytes(parsed.rows) > MAX_INTEGER) this.push(totalBytesDiagnostic(parsed.rows, file));
    return parsed;
  }

  private checkStoredFile(path: string, row: AttachmentRow, file: string): void {
    const at = { line: row.line };
    if (!this.tree.tracked.has(path)) {
      const exists = this.tree.entryType(path) !== undefined;
      const [rule, what] = exists ? (["attachment-location", "is not tracked"] as const) : (["attachment-file-missing", "does not exist"] as const);
      return this.report(rule, file, `the file of attachment ${row.id}, ${path}, ${what}`, at);
    }
    const actual = this.contentHash(this.tree, path);
    if (actual === undefined) return;
    if (actual === "over-budget") {
      return this.report("attachment-not-verified", file, `attachment ${row.id} is not verified: its downloaded file is above the hash budget`, at);
    }
    if (actual.oid !== row.sha256 || actual.size !== row.size) {
      const message = `attachment ${row.id}: the row says sha256 ${row.sha256}, size ${row.size}; the file has sha256 ${actual.oid}, size ${actual.size}`;
      this.report("attachment-pointer-mismatch", file, message, at);
    }
  }

  /** As `readHash`, once per file however many rows name it. */
  private contentHash(source: Source, path: string): ContentHash {
    const known = this.hashes.get(source) ?? new Map<string, ContentHash>();
    this.hashes.set(source, known);
    if (!known.has(path)) known.set(path, this.readHash(source, path));
    return known.get(path);
  }

  /** Oid and size of an attachment, from its LFS pointer or by hashing. `undefined` when it could not be read. */
  private readHash(source: Source, path: string): ContentHash {
    const budget = this.options.hashBudgetBytes ?? DEFAULT_HASH_BUDGET;
    const size = source.size(path);
    if (source.hasFailed(path)) return undefined;
    if (size !== undefined && size > MAX_POINTER_BYTES && size > budget) return "over-budget";
    const hash = createHash("sha256");
    const head: Uint8Array[] = [];
    let total = 0;
    const read = source.stream(path, (chunk) => {
      total += chunk.length;
      if (total <= MAX_POINTER_BYTES) head.push(chunk);
      else if (total > budget) return false;
      hash.update(chunk);
      return true;
    });
    if (!read) return undefined;
    if (total <= MAX_POINTER_BYTES) {
      const text = decodeUtf8(Buffer.concat(head));
      const pointer = text === undefined ? undefined : parseLfsPointer(text);
      if (pointer) return pointer;
    }
    return total > budget ? "over-budget" : { oid: hash.digest("hex"), size: BigInt(total) };
  }

  private checkOrphans(key: string, entry: FolderEntry, folder: Partial<Folder>): void {
    // A malformed row may be the one that names the file; its own diagnostic comes first.
    if (folder.attachments?.body.diagnostics.length) return;
    if (entry.files.has("attachments.md") && !folder.attachments) return;
    const referenced = new Set(folder.attachments?.body.rows.map((r) => r.location));
    for (const path of entry.attachments) {
      if (!referenced.has(path)) this.report("attachment-orphan", `tickets/${key}/${path}`, "no attachments.md row references this file");
    }
  }

  // ── events and derived state ───────────────────────────────────────────────

  private checkState(folder: Folder, entry: FolderEntry, model: ConfigModel, known: KnownFolder | undefined): FolderResult {
    const { key } = folder;
    const file = `tickets/${key}/events.jsonl`;
    const events = orderEvents(folder.events.events);
    const report: ReportEvent = (rule, event, message, severity) =>
      this.report(rule, file, message, { line: event.line, eventId: event.id, ...(severity ? { severity } : {}) });

    const creates = events.filter((e) => e.op === "create");
    const imported = creates.every((e) => e.src !== undefined);
    const isNew = (event: TicketEvent) => known?.isNew(event.id) ?? false;
    if (creates.length > 1) report("create-duplicate", creates[1], `the folder has ${creates.length} \`create\` events`);
    // A line that failed to parse may have been the `create`, so judge the origin of complete files only.
    if (folder.events.complete) this.checkOrigin(folder, creates, imported, known?.onBase);

    let resolved = folder.events.complete;
    const people = this.personChecker(file);
    for (const event of events) {
      const where = { line: event.line, eventId: event.id };
      this.usage.event(event, key);
      if (!this.checkEventNames(event, model, report)) resolved = false;
      // An address is reported by the parser.
      const names = [isSessionId(event.actor) ? "" : event.actor, event.assignee ?? ""];
      for (const name of names) if (!name.includes("@")) people(name, where);
      if (creates[0] && event.instant < creates[0].instant) {
        report("event-before-create", event, "the event is dated before the `create` of its folder");
      }
      this.checkEventSource(event, imported, known?.onBase === true && isNew(event), report);
    }
    if (creates.length === 1) this.checkCreateStatus(creates[0], model, isNew(creates[0]), report);
    if (!resolved) return { key };

    const fold = foldWith(events, model, (move, before) => {
      if (!isNew(move) || (move.src && imported)) return;
      this.checkMoveStart(move, before, model, report);
    });
    this.checkRetiredState(key, fold, model);
    if (folder.ticket) this.checkDerived(folder, entry, fold, model);
    if (imported && !events.some((e) => e.op === "create" || e.op === "move")) this.usage.foldsFromInitial.push(key);
    return { key, fold };
  }

  /** Imported history is written once, by the import that adds the folder. */
  private checkEventSource(event: TicketEvent, imported: boolean, addedToBase: boolean, report: ReportEvent): void {
    if (event.op === "move" && event.src && !imported) {
      report("src-move-not-imported", event, "a move with `src` stands in a folder that is not imported");
    }
    if (!addedToBase) return;
    if (event.op === "create") report("create-in-base-folder", event, "a `create` is added to a folder that is on the base");
    if (event.src) report("src-in-base-folder", event, "an event with `src` is added to a folder that is on the base");
  }

  /** Where the folder comes from: created here, or imported. */
  private checkOrigin(folder: Folder, creates: readonly TicketEvent[], imported: boolean, onBase: boolean | undefined): void {
    const file = `tickets/${folder.key}/ticket.md`;
    if (creates.length === 0 && folder.ticket && !folder.ticket.entries.some((e) => e.key === "imported_from")) {
      this.report("schema-missing-key", file, "`imported_from` is required in a folder without a `create` event");
    }
    if (imported && onBase === false && !this.options.allowImport) {
      this.report("import-not-allowed", `tickets/${folder.key}`, `${folder.key} is a new imported folder; only an import may add one`);
    }
  }

  private checkCreateStatus(create: TicketEvent, model: ConfigModel, isNew: boolean, report: ReportEvent): void {
    const state = model.states.resolve(create.status as string)?.entry.name;
    if (create.src || state === undefined) return;
    if (model.categoryOf(state) === "done") {
      return report("create-status", create, `a ticket cannot be created in the \`done\`-category state \`${state}\`; create it in \`${model.initial}\` and move it`);
    }
    const baseInitial = this.base?.config()?.initial;
    const allowed = [model.initial, ...(baseInitial === undefined ? [] : [model.states.currentName(baseInitial)])];
    if (!allowed.includes(state)) {
      report("create-status", create, `a ticket is created in \`${model.initial}\`, not in \`${state}\``, isNew ? "error" : "warning");
    }
  }

  private checkMoveStart(move: TicketEvent, before: { status: string; resolution: string }, model: ConfigModel, report: ReportEvent): void {
    if (model.states.currentName(move.from as string) === before.status) return;
    const to = model.states.currentName(move.to as string);
    const resolution = move.resolution && model.categoryOf(to) === "done" ? model.resolutions.currentName(move.resolution) : "";
    if (to === before.status && resolution === before.resolution) return;
    report("move-from-stale", move, `the move starts from \`${move.from}\`, but the ticket is in \`${before.status}\` at that point`);
  }

  /** Do all names of an event resolve? Each one that does not is reported once. */
  private checkEventNames(event: TicketEvent, model: ConfigModel, report: ReportEvent): boolean {
    const base = this.base?.config();
    const checks: [what: string, names: "states" | "resolutions" | "directions", name: string | undefined][] = [
      ["state", "states", event.status],
      ["state", "states", event.from],
      ["state", "states", event.to === event.from ? undefined : event.to],
      ["resolution", "resolutions", event.resolution],
      ["relation", "directions", event.rel],
    ];
    let ok = true;
    for (const [what, names, name] of checks) {
      if (name === undefined || model[names].resolve(name)) continue;
      ok = false;
      const remedy = "keep it with `retired: true`, or list it in the `formerly` of the entry that replaces it";
      if (base?.[names].resolve(name)) report("config-name-removed", event, `the ${what} \`${name}\` was removed from config.yaml while this event uses it; ${remedy}`);
      else report("name-unknown", event, `the ${what} \`${name}\` is not configured in config.yaml; ${remedy}`);
    }
    return ok;
  }

  private checkRetiredState(key: string, fold: Fold, model: ConfigModel): void {
    const ticket = `tickets/${key}/ticket.md`;
    if (model.states.resolve(fold.status)?.entry.retired) {
      this.report("name-retired", ticket, `the ticket is in the retired state \`${fold.status}\`; move it to an active one`);
    }
    if (fold.resolution && model.resolutions.resolve(fold.resolution)?.entry.retired) {
      this.report("name-retired", ticket, `the resolution \`${fold.resolution}\` is retired; move the ticket with another one`);
    }
    for (const rel of new Set(fold.relations.map((r) => r.rel))) {
      if (!model.directions.resolve(rel)?.entry.retired) continue;
      this.report("name-retired", `tickets/${key}/relations.md`, `the relation \`${rel}\` is retired; unlink it on both sides`);
    }
  }

  private checkDerived(folder: Folder, entry: FolderEntry, fold: Fold, model: ConfigModel): void {
    const at = (name: string) => `tickets/${folder.key}/${name}`;
    const derived = deriveFolder(folder, fold, model);
    const ticket = { ...derived.ticket.frontmatter };
    const { roles } = model;
    const { ticket: view } = this.views;
    if (!view.trusted || !Object.hasOwn(view.properties, roles.tags)) delete ticket[roles.tags];
    // With an unreadable comment or attachment the latest date is unknown.
    const dated = (["comments", "attachments"] as const).every(
      (kind) => !entry.files.has(`${kind}.md`) || folder[kind]?.body.diagnostics.length === 0,
    );
    if (!dated) delete ticket.updated;
    this.compareValues(at("ticket.md"), folder.ticket, ticket);
    const title = folder.ticket.entries.find((e) => e.key === "title" && !e.bad)?.value;
    for (const problem of !dated ? [] : ticketBodyProblems(folder.ticket.body, title, derived.ticket)) {
      this.report("derived-mismatch", at("ticket.md"), problem, { line: folder.ticket.bodyLine });
    }
    this.checkPresence(at("relations.md"), entry, derived.relations !== undefined, "an active link");
    // Without a readable file its content is unknown; the file already has a diagnostic.
    if (folder.comments) this.checkPresence(at("comments.md"), entry, derived.comments !== undefined, "a comment");
    if (folder.attachments && !folder.attachments.body.diagnostics.length) {
      this.checkPresence(at("attachments.md"), entry, derived.attachments !== undefined, "an attachment");
    }
    if (derived.relations && folder.relations) this.checkRelationsFile(at("relations.md"), folder.relations, derived.relations, model);
    if (derived.comments && folder.comments) this.compareValues(at("comments.md"), folder.comments.fm, derived.comments.frontmatter);
    if (derived.attachments && folder.attachments) {
      const { fm, body } = folder.attachments;
      const expected = { ...derived.attachments.frontmatter };
      if (totalBytes(body.rows) > MAX_INTEGER) delete expected.total_bytes;
      if (!body.diagnostics.length) this.compareValues(at("attachments.md"), fm, expected);
    }
  }

  private checkPresence(path: string, entry: FolderEntry, wanted: boolean, reason: string): void {
    const present = entry.files.has(path.split("/")[2]);
    if (present === wanted) return;
    this.report("derived-mismatch", path, wanted ? `the file is missing although the ticket has ${reason}` : `the file must not exist without ${reason}`);
  }

  private checkRelationsFile(path: string, parsed: ParsedFrontmatter, derived: NonNullable<Derived["relations"]>, model: ConfigModel): void {
    this.compareValues(path, parsed, derived.frontmatter);
    for (const { key, bad, line } of parsed.entries) {
      if (bad || Object.hasOwn(derived.frontmatter, key) || Object.hasOwn(this.views.relations.properties, key)) continue;
      if (model.directions.resolve(key)) this.report("derived-mismatch", path, `the events fold to no \`${key}\` relation`, { line });
      else this.report("name-unknown", path, `the relation \`${key}\` is not configured in config.yaml`, { line });
    }
    const body = parsed.body.endsWith("\n") ? parsed.body : `${parsed.body}\n`;
    if (body !== derived.body) {
      const expected = derived.body.split("\n");
      const at = body.split("\n").findIndex((l, i) => l !== expected[i]);
      const offset = at < 0 ? expected.length - 1 : at;
      const message = `the body differs from the fold of the events; expected ${JSON.stringify(expected[offset] ?? "the end of the file")}`;
      this.report("derived-mismatch", path, message, { line: parsed.bodyLine + offset });
    }
  }

  /** Compare the derived keys, as parsed values. A key that already has a diagnostic, or is missing, is skipped. */
  private compareValues(path: string, parsed: ParsedFrontmatter, derived: Frontmatter): void {
    const entries = new Map(parsed.entries.map((e) => [e.key, e]));
    for (const [key, expected] of Object.entries(derived)) {
      const entry = entries.get(key);
      if (entry?.bad || (!entry && !Array.isArray(expected))) continue;
      const canonical = (v: unknown): string =>
        JSON.stringify(Array.isArray(v) ? v.map((x) => (typeof x === "string" ? normalizeItem(nfc(x)) : x)) : typeof v === "string" ? comparable(v) : (v ?? ""));
      if (entry && canonical(entry.value) === canonical(expected)) continue;
      // A missing core list is a missing key, reported by the schema; only a relation direction can be absent here.
      if (!entry && Object.hasOwn(this.views.relations.properties, key)) continue;
      if (!entry && !path.endsWith("/relations.md")) continue;
      const message = `\`${key}\` is ${entry ? canonical(entry.value) : "missing"}, but the folder derives ${canonical(expected)}`;
      this.report("derived-mismatch", path, message, entry ? { line: entry.line } : undefined);
    }
  }

  // ── relations across folders ───────────────────────────────────────────────

  /** `<relation>\0<target>` of every relation of a fold, built once per fold. */
  private readonly links = new WeakMap<object, ReadonlySet<string>>();

  private hasLink(fold: NonNullable<FolderResult["fold"]>, rel: string, key: string): boolean {
    let links = this.links.get(fold);
    if (!links) {
      links = new Set(fold.relations.map((r) => `${r.rel}\0${r.key}`));
      this.links.set(fold, links);
    }
    return links.has(`${rel}\0${key}`);
  }

  private checkRelations({ key, fold }: FolderResult, all: ReadonlyMap<string, FolderResult>, model: ConfigModel): void {
    if (!fold) return;
    const file = `tickets/${key}/events.jsonl`;
    for (const { rel, key: target, url, eventId } of fold.relations) {
      const report = (rule: RuleId, message: string, severity?: "warning") =>
        this.report(rule, file, message, { eventId, ...(severity ? { severity } : {}) });
      if (target === key) {
        report("relation-self", `${key} is linked to itself by \`${rel}\``);
        continue;
      }
      if (!model.isLocal(target)) {
        if (!url) report("relation-target-missing", `the external target ${target} of \`${rel}\` needs a \`url\``);
        continue;
      }
      const other = all.get(target);
      if (!other) {
        report("relation-target-missing", `the target ${target} of \`${rel}\` has no folder`, url ? "warning" : undefined);
        continue;
      }
      const inverse = model.directions.resolve(rel)?.entry.inverse;
      if (!other.fold || inverse === undefined) continue;
      if (!this.hasLink(other.fold, inverse, key)) {
        report("relation-asymmetric", `${key} is linked to ${target} by \`${rel}\`, but ${target} has no \`${inverse}\` link to ${key}`);
      }
    }
    for (const { path } of fold.changes) {
      if (!this.changeDirs.has(path)) this.report("change-path-missing", file, `no tracked file under the change ${path}`);
    }
  }
}

/** No system can check out a longer path; every prefix of one costs its length. */
const MAX_PATH = 4096;

/** Every directory of a tracked file that looks like an openspec change. */
function changeDirectories(tracked: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  for (const path of tracked) {
    const at = path.indexOf("openspec/changes/");
    if (at < 0) continue;
    const from = at + "openspec/changes/".length;
    for (let i = path.indexOf("/", from); i >= 0 && i <= MAX_PATH; i = path.indexOf("/", i + 1)) out.add(path.slice(0, i));
  }
  return out;
}

/** Compiling eight schemas costs more than checking a small tree, and a server checks the same repo again and again. */
const viewCache = new Map<string, SchemaView>();
const VIEW_CACHE_SIZE = 64;

function viewOfText(kind: Kind, text: string): SchemaView {
  const id = `${kind}\0${text}`;
  let view = viewCache.get(id);
  if (!view) {
    let schema: JsonObject | undefined;
    try {
      schema = JSON.parse(text);
    } catch {
      const failed = schemaView(kind, undefined);
      return { ...failed, diagnostics: [diag("meta-schema", `tickets/.schema/${kind}.json`, "the schema is no valid JSON")] };
    }
    view = schemaView(kind, schema ?? null);
    if (viewCache.size >= VIEW_CACHE_SIZE) viewCache.clear();
    if (text.length < 64 * 1024) viewCache.set(id, view);
  }
  return view;
}
