// Ticket data in the add-ticket-boardui API shapes. Default: the public JNG Jira snapshot converted
// by build-jng-fixture.py (jng-cards.json / jng-details.json, design D13 stand-in for the dry-run
// import). The small generated tree below drives edge-case frames (label overflow, unsafe links).
// Shapes follow specs/ticket-board-api: /summary, /board, /ticket, /header.
// See change: add-ticket-boardui (design D2, D4, D5, D6, D8, D13).

export type Category = "todo" | "in-progress" | "done";
/** Severity tone names (`SettingsStatusPill` / `--severity-*`). */
export type Tone = "success" | "info" | "warning" | "error" | "neutral";

export interface Workflow {
  states: string[];
  categories: Record<string, Category>;
  initial: string;
  start: string;
  ready: string;
  /** State -> rank; a move to a lower rank is backward. Every done-category state ranks alike. */
  stateRank: Record<string, number>;
  labels?: Record<string, string>;
}

export interface Card {
  key: string;
  title: string;
  status: string;
  type: string;
  priority: string;
  assignee: string;
  rank: number | null;
  created: string;
  resolved: string;
  components: string[];
  labels: string[];
  referenced_modules: string[];
  parent: string;
  relationCount: number;
  commentCount: number;
}

export interface Diagnostic {
  key: string;
  message: string;
}

export interface BoardResponse {
  workflow?: Workflow;
  /** PROPOSED: config.yaml `priorities` (ordered highest first), so the client can colour by rank. */
  priorities?: string[];
  /** `formerly` name → current name per field, from active `config.yaml` entries; the filter bar maps former URL values with it. */
  formerNames?: {
    status: Record<string, string>;
    type: Record<string, string>;
    priority: Record<string, string>;
  };
  cards: Card[];
  diagnostics: Diagnostic[];
  diagnosticsTotal: number;
  configError?: string;
  removedKeys?: string[];
}

export interface HeaderResponse {
  branch?: string;
  uncommitted?: string[];
  defaultBranchNewer?: boolean;
  liveUpdates: boolean;
}

export interface ShowEvent {
  ts: string;
  kind: "create" | "move" | "assign" | "link" | "unlink" | "note" | "attach";
  by: string;
  from?: string;
  to?: string;
  target?: string;
  direction?: string;
  resolution?: string;
}

export interface ShowResult {
  key: string;
  description?: string;
  events?: ShowEvent[];
  relations?: Record<string, string[]>;
  changes?: string[];
  prs?: string[];
  commits?: { repo: string; sha: string; url: string }[];
  comments?: { id: string; author: string; at: string; themes: string[]; body: string; /** PROPOSED: body cut at the per-comment cap. */ shortened?: boolean }[];
  attachments?: { id: string; name: string; location: string; type: string; size: number }[];
}

export type DetailError = "tix_missing" | "tix_timeout" | "detail_too_large" | "tix_failed";

/** PROPOSED (2026-12-08): what a `detail_too_large` response still carries, read with the format core from
 *  ticket.md, relations.md and comments.md (never events.jsonl), each capped. */
export interface PartialDetail {
  /** Characters shown / in the file when the description was cut. */
  description?: { shown: number; total: number };
  /** Latest comments shown / comments in the file. */
  comments: { shown: number; total: number };
  /** Sections only `tix show` can give. */
  omitted: ("history" | "changes" | "prs" | "commits" | "attachments")[];
}
export const PARTIAL_CAPS = { descriptionChars: 16_000, comments: 20, commentChars: 4_000 };

export interface TicketResponse {
  card: Card;
  show?: ShowResult;
  /** PROPOSED: present with `detailError: "detail_too_large"` when a partial could be read. */
  partial?: PartialDetail;
  schemaValid?: boolean;
  tixVersion?: string;
  detailError?: DetailError;
  tixCode?: string;
}

/** judo-ng `tickets/config.yaml` workflow (incl. the accepted `workflow.labels`). */
export const WORKFLOW: Workflow = {
  states: ["todo", "in-progress", "in-review", "blocked", "done", "cancelled"],
  categories: { todo: "todo", "in-progress": "in-progress", "in-review": "in-progress", blocked: "in-progress", done: "done", cancelled: "done" },
  initial: "todo",
  start: "in-progress",
  ready: "todo",
  stateRank: { todo: 0, "in-progress": 1, "in-review": 2, blocked: 3, done: 4, cancelled: 4 },
  labels: { todo: "To Do", "in-progress": "In Progress", "in-review": "Ready For Test", blocked: "Blocked", done: "Done", cancelled: "Wont fix" },
};

/** The workflow of the ticket format's template `config.yaml`. */
export const TEMPLATE_WORKFLOW: Workflow = {
  states: ["backlog", "todo", "in-progress", "in-review", "done", "not-planned", "duplicate"],
  categories: { backlog: "todo", todo: "todo", "in-progress": "in-progress", "in-review": "in-progress", done: "done", "not-planned": "done", duplicate: "done" },
  initial: "backlog",
  start: "in-progress",
  ready: "todo",
  stateRank: { backlog: 0, todo: 1, "in-progress": 2, "in-review": 3, done: 4, "not-planned": 4, duplicate: 4 },
  labels: { backlog: "Backlog", todo: "Todo", "in-progress": "In progress", "in-review": "In review", done: "Done", "not-planned": "Not planned", duplicate: "Duplicate" },
};

/** One unassigned ticket per template state (`JNG-9001` backlog … `JNG-9007` duplicate) and one assigned (`JNG-9008` todo). */
export function templateCards(): Card[] {
  const base = (i: number, status: string): Card => ({ ...card(i, 9001 + i, pick(TITLES, i)[1], status), assignee: "", resolved: TEMPLATE_WORKFLOW.categories[status] === "done" ? NOW : "" });
  return [...TEMPLATE_WORKFLOW.states.map((s, i) => base(i, s)), { ...base(7, "todo"), assignee: "Dóra Horváth" }];
}

export const CWD = "/home/dev/work/judo-ng";
/** Snapshot day of the JNG data = the mocks' "today". */
export const NOW = "2026-12-03";

const PEOPLE = ["Bence Tóth", "Réka Szabó", "Gergő Nagy", "Lilla Varga", "Márton Kiss", "Dóra Horváth", "Ádám Fekete"];
const COMPONENTS = ["Frontend", "React", "JSL", "Designer", "ESM", "Framework", "Tatami", "Runtime", "SDK", "DSL"];
const MODULES = ["judo-tatami", "judo-runtime-core", "judo-meta-psm", "judo-rdbms-schema", "judo-ui-react", "judo-designer", "judo-meta-jsl", "judo-epsilon-maven-plugin"];
const LABELS = ["rail-cargo", "tatami", "beginner-friendly", "meta-psm", "testing", "to-be-revised", "ux", "backend", "infra", "legacy-pr"];
const TYPES = ["bug", "story", "task", "sub-task", "epic", "idea"];
export const PRIORITIES = ["blocker", "critical", "major", "moderate", "minor", "trivial"];

const TITLES: [number, string][] = [
  [6195, "Add actor tests to runtime-core-jsl SDK"],
  [3718, "[TBD] Default values handling in Entity Layer"],
  [3552, "Refactor Dispatcher"],
  [6090, "Configurable loginRedirect for apps with principals set"],
  [3372, "Mime Types can only be edited through the Semantic tab in Designer"],
  [5379, "Update flag of relations is true by default"],
  [3450, "Filestore Service does not pick up default database dialect"],
  [6350, "Add meta field support to JQL"],
  [3004, "Validate that no JQL with a variable (incl. current date/timestamp) is used by order by"],
  [1900, "Operation parameter input shall be declared as mutable/immutable"],
  [3871, "Wrong code completion after primitive fields"],
  [6391, "Test Data-TestId"],
  [6217, "Missing action container option for ui action declaration"],
  [1655, "Add static flag to expressions in ESM/PSM/ASM model"],
  [3388, "[TBD] Optional return type status code"],
  [1980, "Support Custom datatypes in script"],
  [4802, "Scroll issues on pages where DataGrids are present in Tabs"],
  [6196, "Remove useCache parameter from templates and documentation"],
  [1149, "Arrow-down stops working after one key press in the attribute type selector"],
  [5458, "[TBD][IDEA] Representation selector for binary fields"],
  [2887, "Classes ending in Table should be corrected to DataInfo"],
  [2016, "Add transfer object to entity should consider inheritance"],
  [6456, "judo-rdbms-schema-cli executable jar fails with NoClassDefFoundError: TransformationMode"],
  [4919, "Implement setSelected for React ESM preview"],
  [6038, "Inject Cxf / Rest to Guice / Spring"],
  [2348, "Exceptions during script execution should report the script line source"],
  [3955, "Add support for demo users"],
  [6234, "Add support for optional values in input parameters"],
  [5986, "Replace UUID type with Serializable in all of the API"],
  [1711, "Resolve RDBMS element names in custom SQL"],
  [3691, "Refreshing resources in Designer"],
  [3261, "Add critiques to ESM when readonly features are on create / input forms"],
  [6402, "Tatami pipeline drops enum literal documentation"],
  [6411, "DataGrid column filter loses value after page refresh"],
  [6417, "Upgrade Epsilon to 2.5 in the model validation chain"],
  [6420, "Designer crashes when a derived attribute references itself"],
  [6425, "Document the JSL import resolution order"],
  [6428, "RDBMS schema diff ignores column comment changes"],
  [6433, "React app generator emits unused imports for actions"],
  [6440, "Flaky ModelLoaderTest on Windows CI"],
];

const pick = <T,>(arr: T[], i: number): T => arr[i % arr.length] as T;
const daysBefore = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/** Column per ticket for the standard tree: mostly open, a few done/cancelled. */
const STATUS_PLAN = ["todo", "todo", "in-progress", "todo", "in-review", "todo", "blocked", "in-progress", "done", "todo", "done", "cancelled"];

function card(i: number, num: number, title: string, status: string): Card {
  const resolvedAgo = status === "done" ? (i % 3 === 0 ? 30 : 2 + (i % 9)) : status === "cancelled" ? 40 : -1;
  const labelCount = i % 7 === 0 ? 4 : i % 3;
  return {
    key: `JNG-${num}`,
    title,
    status,
    type: pick(TYPES, i * 5 + 1),
    priority: pick(PRIORITIES, (i * 7 + 3) % 4 === 0 ? 2 : 3 + (i % 3) - 1),
    assignee: status === "todo" && i % 4 === 0 ? "" : pick(PEOPLE, i * 3),
    rank: i % 5 === 4 ? null : 1000 * ((i * 37) % 40 + 1),
    created: daysBefore(NOW, 400 - i * 7),
    resolved: resolvedAgo >= 0 ? daysBefore(NOW, resolvedAgo) : "",
    components: [pick(COMPONENTS, i)],
    labels: Array.from({ length: labelCount }, (_, k) => pick(LABELS, i + k * 3)),
    referenced_modules: Array.from({ length: i % 6 === 0 ? 5 : 1 + (i % 3) }, (_, k) => pick(MODULES, i + k * 2)),
    parent: i % 4 === 1 ? "JNG-582" : i % 9 === 2 ? "JNG-6038" : "",
    relationCount: i % 5,
    commentCount: (i * 3) % 7,
  };
}

/** The standard tree (≈ 40 tickets, every column populated, 2 done older than 14 days). */
export function standardCards(): Card[] {
  return TITLES.map(([num, title], i) => (num === DETAIL_NUM ? detailCard(i) : card(i, num, title, pick(STATUS_PLAN, i))));
}

/** The ticket the detail mocks open (its card agrees with `showResult`). */
export const DETAIL_KEY = "JNG-6402";
const DETAIL_NUM = 6402;
function detailCard(i: number): Card {
  return {
    ...card(i, DETAIL_NUM, "Tatami pipeline drops enum literal documentation", "in-review"),
    type: "bug", priority: "major", assignee: "Gergő Nagy", parent: "JNG-6038", rank: 2000,
    labels: ["tatami", "meta-psm", "backend", "testing"],
    referenced_modules: ["judo-tatami", "judo-meta-psm", "judo-meta-jsl", "judo-ui-react", "judo-rdbms-schema"],
    relationCount: 4, commentCount: 2,
  };
}

/** A `todo` column of `n` tickets (test-plan F18: 1,000-card column). */
export function longColumnCards(n = 1000): Card[] {
  return Array.from({ length: n }, (_, i) => {
    const [, title] = pick(TITLES, i);
    return { ...card(i, 7000 + i, title, "todo"), rank: 1000 * (i + 1) };
  });
}

/** Default window: open + first done-category state resolved within 14 days (D4); `closed` adds the rest. */
export function boardWindow(cards: Card[], wf: Workflow, closed: boolean): Card[] {
  if (closed) return cards;
  const firstDone = wf.states.find((s) => wf.categories[s] === "done");
  const cutoff = daysBefore(NOW, 14);
  return cards.filter((c) => {
    if (wf.categories[c.status] !== "done") return true;
    return c.status === firstDone && c.resolved !== "" && c.resolved >= cutoff;
  });
}

export function diagnostics(n: number): Diagnostic[] {
  const msgs = ["invalid frontmatter: line 4: unexpected ':'", "status `triage` is not a workflow state", "ticket.md: EACCES (permission denied)", "relations.md: unknown relation key `blcoks`"];
  return Array.from({ length: n }, (_, i) => ({ key: `JNG-${5000 + i * 3}`, message: pick(msgs, i) }));
}

/** `tix show JNG-6402 --json` result in the requested show@1 shape (ticket-handler-cli follow-up). */
export function showResult(c: Card): ShowResult {
  return {
    key: c.key,
    description: [
      `When a model enum literal has a \`documentation\` annotation, the Tatami pipeline drops it before the PSM step.`,
      "",
      "**Steps**",
      "1. Add `@documentation(\"Paid on delivery\")` to `PaymentMode.COD`.",
      "2. Run `mvn -pl judo-tatami-psm2asm install`.",
      "3. Inspect the generated ASM: the annotation is missing.",
      "",
      "<script>alert('x')</script><img src=x onerror=alert(1)>",
      "See the [PSM metamodel docs](https://judo.technology/docs/psm) for the expected mapping.",
    ].join("\n"),
    events: [
      { ts: "2026-11-02T09:14:00Z", kind: "create", by: "Réka Szabó", to: "todo" },
      { ts: "2026-11-02T09:15:00Z", kind: "assign", by: "Réka Szabó", to: "Gergő Nagy" },
      { ts: "2026-11-20T13:02:00Z", kind: "link", by: "Gergő Nagy", direction: "is_blocked_by", target: "JNG-6417" },
      { ts: "2026-12-09T08:40:00Z", kind: "move", by: "Gergő Nagy", from: "todo", to: "in-progress" },
      { ts: "2026-12-15T16:21:00Z", kind: "move", by: "Gergő Nagy", from: "in-progress", to: "in-review" },
    ],
    relations: { is_blocked_by: ["JNG-6417"], relates_to: ["JNG-1655", "JNG-3261"], clones: ["CLM-212"] },
    changes: ["openspec/changes/fix-enum-literal-docs"],
    prs: ["https://github.com/BlackBeltTechnology/judo-tatami/pull/1184"],
    commits: [{ repo: "judo-tatami", sha: "3f9c2e1", url: "https://github.com/BlackBeltTechnology/judo-tatami/commit/3f9c2e1" }],
    comments: [
      { id: "n-7HM2QX", author: "Gergő Nagy", at: "2026-12-09 08:41", themes: ["decision"], body: "Root cause is in `Psm2AsmEnumeration.etl`: the rule copies literals but not their annotations. Fix goes there, not in the importer." },
      { id: "n-K3D9PL", author: "Lilla Varga", at: "2026-12-15 16:30", themes: ["test"], body: "Verified on `rail-cargo` model: annotations survive. Please also check the **React** generator output." },
    ],
    attachments: [
      { id: "a-58Q2ZC", name: "asm-diff.png", location: "attachments/a-58Q2ZC-asm-diff.png", type: "image/png", size: 182_344 },
      { id: "a-91LKD0", name: "model.jsl", location: "repo:models/rail-cargo/model.jsl@3f9c2e1", type: "text/plain", size: 9_120 },
      { id: "a-0XW4TT", name: "repro", location: "javascript:alert(1)", type: "text/uri-list", size: 0 },
    ],
  };
}

import jngCardsJson from "./jng-cards.json";
import jngDetailsJson from "./jng-details.json";

/** Every open JNG ticket, done of the last 14 days, recent older done / won't fix (1,249 cards). */
export const jngCards = (): Card[] => (jngCardsJson as Card[]).map((c) => ({ ...c, labels: [...c.labels] }));
const JNG_DETAILS = jngDetailsJson as unknown as Record<string, ShowResult>;
/** `tix show` result for a JNG ticket: converted detail when present, else the card-only minimum. */
export function jngShow(c: Card): ShowResult {
  return JNG_DETAILS[c.key] ?? { key: c.key, description: "", events: [], relations: {}, changes: [], prs: [], commits: [], attachments: [] , comments: [] };
}
/** Rich real ticket for the detail mocks (in progress, long description, 8 comments, relations). */
export const JNG_DETAIL_KEY = "JNG-6430";

export const TIX_VERSION = "tix 0.4.0";
