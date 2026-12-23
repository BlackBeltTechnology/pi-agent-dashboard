/** Public types of every ticket operation (design A2, A3). Results are what `tix … --json` prints as `result`. */
import type { Diagnostic } from "../format/index.js";

export type TicketErrorCode =
  | "not-a-ticket-repo"
  | "usage"
  | "unknown-key"
  | "unknown-value"
  | "move-backward"
  | "create-done"
  | "assigned-to-other"
  | "no-identity"
  | "lock-busy"
  | "stale"
  | "conflict"
  | "validation-failed"
  | "external-tool"
  | "io"
  | "not-found"
  | "exists"
  | "cancelled";

/** A diagnostic of the format core, or of one of the checks the core leaves to its caller. */
export type TicketDiagnostic = Omit<Diagnostic, "rule"> & { rule: Diagnostic["rule"] | "event-future" | "key-collision"; /** Set by `resolve`. */ key?: string };

/** The codes an operation gives today; more may follow. */
export type TicketWarningCode =
  // policy (`move`)
  | "move-backward"
  | "reason-missing"
  | "duplicate-target-missing"
  // writes
  | "person-unverified"
  | "base-missing"
  | "module-unknown"
  | "field-missing"
  | "relation-target-missing"
  | "lfs-hook-missing"
  | "lfs-paths-outside"
  // reads
  | "ticket-unreadable"
  | "derived-stale"
  | "filter-renamed"
  | "filter-unknown-value"
  | "index-stale"
  // `validate` and `resolve`
  | "errors-unconfirmed"
  | "lfs-config-changed"
  | "former-key-unset"
  | "assign-concurrent"
  | "ticket-restored"
  | (string & {});

/** A warning of an operation: a stable `code` with its own fields. */
export interface TicketWarning {
  code: TicketWarningCode;
  /** For people. Absent on the policy warnings, whose fields say it all. */
  message?: string;
  key?: string;
  [field: string]: unknown;
}

/** A warning, or a diagnostic of severity `warning`, told apart by `code` and `rule`. */
export type TicketWarningOrDiagnostic = TicketWarning | TicketDiagnostic;

export interface Identity {
  /** A canonical `people` name or a configured bot. Wins over everything else, the session id included. */
  person?: string;
  /** Login name of the user, matched against the aliases in `people`. */
  login?: string;
  /** Lowercase UUID of the agent session; recorded as the actor when no `person` is given. */
  sessionId?: string;
}

export interface OpenOptions {
  /** Absolute directory. In git mode any directory of the repository, or of one of its submodules. */
  root: string;
  /** `git` (default), or `tree`: `<root>/tickets/` without git, for one writer. */
  mode?: "git" | "tree";
  /** Needed by writes only. */
  identity?: Identity;
  /** Ref of the default branch for key allocation and `resolve`. Default: `origin/HEAD`. */
  baseRef?: string;
  /** How long a write waits for the lock. `0` tries once. Default 10000. */
  lockTimeoutMs?: number;
  /** Limit of each `git` call made while the lock is held. Default 60000. */
  lockedGitTimeoutMs?: number;
}

export interface CallOptions {
  /** Cancels the operation until its first write; from then on it completes. */
  signal?: AbortSignal;
}

// ── tickets ──────────────────────────────────────────────────────────────────

/** Current state of a ticket, as `list` and every write return it. */
export interface TicketSummary {
  key: string;
  title: string;
  type: string;
  priority: string;
  status: string;
  statusCategory: string;
  resolution: string;
  assignee: string;
  reporter: string;
  parent: string;
  rank: number | null;
  components: string[];
  modules: string[];
  labels: string[];
  fixVersions: string[];
  created: string;
  updated: string;
  resolved: string;
}

export interface TicketRelation {
  rel: string;
  key: string;
  url?: string;
}

export interface TicketComment {
  id: string;
  author: string;
  /** `YYYY-MM-DDTHH:MM:SSZ`. */
  created: string;
  themes: string[];
  body: string;
}

export interface TicketAttachment {
  id: string;
  file: string;
  location: string;
  size: number | null;
  type: string;
  sha256: string;
  author: string;
  created: string;
}

/** One line of `events.jsonl`, as written. */
export interface TicketEventRecord {
  id: string;
  ts: string;
  actor: string;
  op: "create" | "move" | "assign" | "edit" | "link" | "unlink";
  [field: string]: unknown;
}

export interface ShowResult extends TicketSummary {
  description: string;
  /** Every key of `ticket.md` the repo defines, by its own name; the roles above included. */
  fields: Record<string, unknown>;
  events: TicketEventRecord[];
  relations: TicketRelation[];
  changes: { change: string; path: string }[];
  prs: string[];
  commits: { commit: string; url: string }[];
  comments: TicketComment[];
  attachments: TicketAttachment[];
  /** Pass it to `edit` as `expect`. Covers events, static fields and description. */
  revision: string;
  /** Only when a derived file does not match the ticket's events. */
  warnings?: TicketWarning[];
}

// ── board, preview ───────────────────────────────────────────────────────────

export interface BoardOptions {
  /** Read these tickets only. Default: all. */
  keys?: readonly string[];
}

/** What `list` says about the ticket, plus counts. */
export interface BoardTicket extends TicketSummary {
  relationCount: number;
  commentCount: number;
}

/** The part of `config.yaml` a board shows. Retired names are left out. */
export interface BoardConfig {
  /** In configured order. */
  states: { name: string; category: string }[];
  initial: string;
  start: string;
  ready: string;
  labels?: Record<string, string>;
  /** A move to a state of a lower rank is backward. */
  stateRank: Record<string, number>;
  /** Highest first. */
  priorities: string[];
  /** Former name → current name. Tickets may still carry a former one. */
  formerNames: Record<"status" | "type" | "priority", Record<string, string>>;
}

export interface BoardResult {
  config: BoardConfig;
  /** In key order. */
  tickets: BoardTicket[];
  /** Tickets without a record. The reason holds nothing the ticket says. */
  unreadable: { key: string; reason: string }[];
  /** Requested keys without a folder. */
  missing: string[];
}

/** Characters are UTF-16 units, as `length` counts them. */
export interface PreviewResult {
  show: {
    description: string;
    /** The parent, the children, then the others by direction. */
    relations: TicketRelation[];
    /** The latest ones, oldest first. */
    comments: (TicketComment & { shortened?: true })[];
  };
  partial: {
    /** Only when the description is cut. */
    description?: { shown: number; total: number };
    comments: { shown: number; total: number };
    /** Sections only `show` gives. */
    omitted: string[];
  };
}

export interface TicketResult {
  ticket: TicketSummary;
  warnings: TicketWarning[];
}

// ── filters, list, search ────────────────────────────────────────────────────

export type FilterField =
  | "status"
  | "status_category"
  | "type"
  | "priority"
  | "assignee"
  | "reporter"
  | "components"
  | "labels"
  | "referenced_modules"
  | "rank"
  | "changes"
  | "created"
  | "updated"
  | "resolved"
  | "parent"
  | "has_comments"
  | "theme";
export type FilterOp = "eq" | "in" | "gte" | "lte" | "exists";
export type FilterValue = string | number | boolean | readonly (string | number | boolean)[];

export interface TicketFilter {
  field: FilterField;
  op: FilterOp;
  value: FilterValue;
}

export interface ListOptions {
  status?: string;
  type?: string;
  parent?: string;
  module?: string;
  component?: string;
  assignee?: string;
  hasComments?: boolean;
  theme?: string;
  filters?: readonly TicketFilter[];
}

export interface ListResult {
  tickets: TicketSummary[];
  warnings: TicketWarning[];
}

export interface SearchOptions {
  filters?: readonly TicketFilter[];
  /** Positive integer, default 10. */
  limit?: number;
}

export interface SearchHit {
  key: string;
  title: string;
  status: string;
  statusCategory: string;
  assignee: string;
  rank: number | null;
  /** Where the best matching text stands. */
  field: "title" | "description" | "comments";
  /** Text of the ticket, so untrusted. */
  snippet: string;
}

export interface SearchResult {
  hits: SearchHit[];
  notices: TicketWarning[];
  warnings: TicketWarning[];
}

// ── writes ───────────────────────────────────────────────────────────────────

export interface NewOptions {
  parent?: string;
  priority?: string;
  components?: readonly string[];
  modules?: readonly string[];
  labels?: readonly string[];
  description?: string;
  /** Overrides the handle's `baseRef`. */
  base?: string;
  /** A `done`-category state; needs `confirmDone`. */
  status?: string;
  resolution?: string;
  confirmDone?: boolean;
}

export interface NewResult extends TicketResult {
  key: string;
}

export interface MoveOptions {
  reason?: string;
  resolution?: string;
  /** With the target `duplicate`: the ticket this one duplicates. */
  of?: string;
}

export interface ClaimOptions {
  force?: boolean;
  backward?: boolean;
}

export interface ReleaseOptions {
  force?: boolean;
}

export interface NextOptions {
  component?: string;
  module?: string;
  backward?: boolean;
}

export interface NextResult {
  ticket: TicketSummary | null;
  warnings: TicketWarning[];
}

type Kind = "pr" | "commit" | "change" | "rel";
/** A target of one kind, which excludes the names of the others. */
type Only<K extends Kind, T> = T & { [Other in Exclude<Kind, K>]?: never };

/** Exactly one kind of target. */
export type LinkTarget =
  | Only<"pr", { pr: string }>
  | Only<"commit", { commit: string; url: string }>
  | Only<"change", { change: string; path?: string; archived?: boolean }>
  | Only<"rel", { rel: string; key: string; url?: string }>;

export type UnlinkTarget =
  | Only<"pr", { pr: string }>
  | Only<"commit", { commit: string }>
  | Only<"change", { change: string; path?: string }>
  | Only<"rel", { rel: string; key: string }>;

export interface NoteOptions {
  themes?: readonly string[];
}

export interface NoteResult extends TicketResult {
  id: string;
}

export interface AttachOptions {
  /** MIME type; guessed from the file name when absent. */
  type?: string;
}

export interface AttachResult extends TicketResult {
  attachment: TicketAttachment;
}

export interface FetchResult {
  key: string;
  id: string;
  /** Repo-relative path of the file, now in place. */
  path: string;
  sha256: string;
  size: number;
  warnings: TicketWarning[];
}

export type FieldValue = string | number | boolean | readonly (string | number | boolean)[];

export interface EditChanges {
  title?: string;
  type?: string;
  priority?: string;
  /** `null` clears it. */
  rank?: number | null;
  /** The new parent's key; `null` or `""` clears it. */
  parent?: string | null;
  description?: string;
  components?: readonly string[];
  addComponents?: readonly string[];
  removeComponents?: readonly string[];
  modules?: readonly string[];
  addModules?: readonly string[];
  removeModules?: readonly string[];
  labels?: readonly string[];
  addLabels?: readonly string[];
  removeLabels?: readonly string[];
  fixVersions?: readonly string[];
  addFixVersions?: readonly string[];
  removeFixVersions?: readonly string[];
  /** Any other static key of the repo's `ticket.json`. */
  set?: Readonly<Record<string, FieldValue>>;
  unset?: readonly string[];
}

export interface EditOptions {
  /** Revision from `show`; the edit fails with `stale` when the ticket changed since. */
  expect?: string;
}

// ── validate, resolve, init ──────────────────────────────────────────────────

export interface ValidateOptions {
  key?: string;
  /** Compare with this ref: key collisions, stale moves, changed history. */
  base?: string;
  allowImport?: boolean;
  /** Repair derived files, interrupted writes and missing final newlines. */
  fixDerived?: boolean;
  /** Keys whose unparseable last event line is dropped. Needs `fixDerived` or `fix`. */
  dropTornLine?: readonly string[];
  /** As `fixDerived`, and apply former names of keys and values. */
  fix?: boolean;
  /** Role → new key: confirms a pending key rename. Needs `fix`. */
  renameKey?: Readonly<Record<string, string>>;
}

export interface ValidateResult {
  /** Of severity `warning`; an error rejects with `validation-failed`. */
  diagnostics: TicketDiagnostic[];
  warnings: TicketWarning[];
  /** Files written, with `fix` or `fixDerived`. */
  paths?: string[];
}

export interface EventRef {
  key: string;
  id: string;
}

export interface ResolveOptions {
  base?: string;
  dropEvents?: readonly EventRef[];
  reid?: readonly EventRef[];
}

export interface ResolveConflict {
  key: string;
  file?: string;
  rule?: string;
  field?: string;
  eventId?: string;
  /** Id of a clashing comment or attachment. */
  id?: string;
  message: string;
}

export interface FollowUp {
  kind: "command" | "branch" | "commit" | "pull-request" | "proposal";
  /** The command to run, or the text or path that still names an old key. */
  value: string;
  key?: string;
  message: string;
}

export interface ResolveResult {
  /** Files written or removed; stage exactly these. */
  paths: string[];
  /** Always empty in a result; the conflicts are in `details` of the error. */
  conflicts: ResolveConflict[];
  warnings: TicketWarningOrDiagnostic[];
  followUps: FollowUp[];
  renumbered: { from: string; to: string }[];
  dropped: EventRef[];
  reIded: (EventRef & { newId: string })[];
}

/** `details` of a `TicketError`. Which fields are set depends on the code; every one is optional, so more may follow. */
export interface TicketErrorDetails {
  /** `validation-failed`. */
  diagnostics?: TicketDiagnostic[];
  /**
   * `conflict`: `merge`, `journal`, `lfs-url`. `validation-failed` of the config: `config-unparseable`,
   * `config-schema-unusable`, `config-invalid`.
   */
  cause?: "merge" | "journal" | "lfs-url" | "config-unparseable" | "config-schema-unusable" | "config-invalid";
  /** `validation-failed` of a repair, and `conflict` of `resolve`: files written. */
  paths?: string[];
  conflicts?: ResolveConflict[];
  warnings?: TicketWarningOrDiagnostic[];
  followUps?: FollowUp[];
  key?: string;
  /** `move-backward`. */
  from?: string;
  to?: string;
  /** `create-done`. */
  status?: string;
  resolution?: string;
  /** `assigned-to-other`. */
  assignee?: string;
  worktree?: string;
  /** `unknown-value`: the name given, and the current one when it is a former name. */
  value?: string;
  current?: string;
  /** `usage`: the field or filter concerned. */
  field?: string;
  /** `external-tool`: the command that failed, and for `attach` how to finish by hand. */
  command?: string;
  location?: string;
  retry?: string;
  unstage?: string;
  indexLock?: string;
  [detail: string]: unknown;
}

export interface InitOptions {
  /** Absolute directory inside the repository. */
  root: string;
  prefix: string;
  /** Separate Git LFS server for the whole repository. */
  lfsUrl?: string;
}

export interface InitResult {
  root: string;
  /** Files that did not exist. */
  created: string[];
  /** Files of the repository root that gained entries. */
  updated: string[];
  /** Files under `tickets/` that existed and were left alone. */
  skipped: string[];
  warnings: TicketWarning[];
}

/** An open tickets tree. Holds options only: no lock, no open file, no cached ticket. */
export interface Tickets {
  /** The resolved root: `<root>/tickets/` is the tree. */
  readonly root: string;
  readonly mode: "git" | "tree";
  list(options?: ListOptions, call?: CallOptions): Promise<ListResult>;
  search(query: string, options?: SearchOptions, call?: CallOptions): Promise<SearchResult>;
  show(key: string, call?: CallOptions): Promise<ShowResult>;
  /** Everything a board shows, from one read. */
  board(options?: BoardOptions, call?: CallOptions): Promise<BoardResult>;
  /** A shortened ticket, for one whose `show` result is too large. */
  preview(key: string, call?: CallOptions): Promise<PreviewResult>;
  "new"(type: string, title: string, options?: NewOptions, call?: CallOptions): Promise<NewResult>;
  claim(key: string, options?: ClaimOptions, call?: CallOptions): Promise<TicketResult>;
  next(options?: NextOptions, call?: CallOptions): Promise<NextResult>;
  release(key: string, options?: ReleaseOptions, call?: CallOptions): Promise<TicketResult>;
  move(key: string, status: string, options?: MoveOptions, call?: CallOptions): Promise<TicketResult>;
  link(key: string, target: LinkTarget, call?: CallOptions): Promise<TicketResult>;
  unlink(key: string, target: UnlinkTarget, call?: CallOptions): Promise<TicketResult>;
  note(key: string, text: string, options?: NoteOptions, call?: CallOptions): Promise<NoteResult>;
  /** `source`: an absolute file path, `repo:<path>@<sha>` or an `https:` URL. */
  attach(key: string, source: string, options?: AttachOptions, call?: CallOptions): Promise<AttachResult>;
  fetch(key: string, id: string, call?: CallOptions): Promise<FetchResult>;
  edit(key: string, changes: EditChanges, options?: EditOptions, call?: CallOptions): Promise<TicketResult>;
  validate(options?: ValidateOptions, call?: CallOptions): Promise<ValidateResult>;
  resolve(options?: ResolveOptions, call?: CallOptions): Promise<ResolveResult>;
}
