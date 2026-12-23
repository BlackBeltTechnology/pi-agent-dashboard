/** Bodies of the four read-only routes, shared by server and client. */

export type Category = "todo" | "in-progress" | "done";

export interface Workflow {
  /** Active states in configured order. */
  states: string[];
  categories: Record<string, Category>;
  initial: string;
  start: string;
  ready: string;
  labels?: Record<string, string>;
  /** A move to a state of a lower rank is backward. */
  stateRank: Record<string, number>;
}

export interface Card {
  key: string;
  title: string;
  /** As written in `ticket.md`; may be a former name. */
  status: string;
  type: string;
  priority: string;
  assignee: string;
  rank: number | null;
  /** `YYYY-MM-DD`, or empty. */
  created: string;
  resolved: string;
  components: string[];
  labels: string[];
  referenced_modules: string[];
  parent: string;
  relationCount: number;
  commentCount: number;
}

/** A ticket without a card. The message quotes nothing of the ticket's text. */
export interface Diagnostic {
  key: string;
  message: string;
}

/** Former name → current name, per field. */
export type FormerNames = Record<"status" | "type" | "priority", Record<string, string>>;

export interface SummaryResponse {
  isTicketRepo: boolean;
  /** Tickets not in a `done`-category state; known once the board was built since the server started. */
  openCount?: number;
  /** Canonical path of the folder, as `ticket_board_changed` names it. */
  root?: string;
}

export interface BoardResponse {
  /** Canonical path of the folder, as `ticket_board_changed` names it. */
  root: string;
  workflow?: Workflow;
  /** Active priorities, highest first. */
  priorities?: string[];
  formerNames?: FormerNames;
  cards: Card[];
  /** At most 200; `diagnosticsTotal` is the full count. */
  diagnostics: Diagnostic[];
  diagnosticsTotal: number;
  configError?: string;
  /** Only with `keys=`: requested keys that no longer exist. */
  removedKeys?: string[];
}

export type DetailError = "detail_timeout" | "detail_too_large" | "detail_failed";

/** What a too-large ticket still shows. */
export interface PartialDetail {
  description?: { shown: number; total: number };
  comments: { shown: number; total: number };
  omitted: string[];
}

export interface TicketResponse {
  card: Card;
  /** Result of the ticket API's `show`, or of its `preview` together with `partial`. The panel checks each section itself. */
  show?: Record<string, unknown>;
  partial?: PartialDetail;
  detailError?: DetailError;
  /** The ticket API's error code, with `detail_failed`. */
  detailCode?: string;
}

export interface HeaderResponse {
  branch?: string;
  uncommitted?: string[];
  defaultBranchNewer?: boolean;
  /** Known once the folder's index exists. */
  liveUpdates?: boolean;
}

export interface ErrorResponse {
  code: string;
  message?: string;
}

export const BOARD_CHANGED = "ticket_board_changed";

export interface BoardChangedMessage {
  type: typeof BOARD_CHANGED;
  /** Canonical path of the folder. */
  cwd: string;
  /** `*`: everything may have changed. */
  keys: string[] | "*";
}
