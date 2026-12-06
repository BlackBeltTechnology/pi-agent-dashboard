// Network fixtures for the proposed ticket board: the four read-only GET routes of
// specs/ticket-board-api plus the host's `GET /api/folder/project` (EmbeddedApp projectScope).
// A factory per pane (mock-site contract): state never leaks between panes or loops.
// See change: add-ticket-boardui (design D4, D7, D11, D13).
import type { Fixtures } from "mock-site/kit";
import {
  type BoardResponse,
  type Card,
  CWD,
  type DetailError,
  type Diagnostic,
  diagnostics,
  type HeaderResponse,
  jngCards,
  jngShow,
  type ShowResult,
  TIX_VERSION,
  type TicketResponse,
  WORKFLOW,
  type Workflow,
  boardWindow,
} from "./data.ts";

export interface TicketFixtureOptions {
  /** Folder project types (`[]` = folder without the `tickets` marker). */
  types?: string[];
  /** `/summary` `isTicketRepo` (false = `tickets/` without `config.yaml`). */
  isTicketRepo?: boolean;
  /** `/summary` `openCount`; omitted = board not opened since server start. */
  openCount?: number;
  /** Board cards (default: the JNG snapshot). */
  cards?: () => Card[];
  /** `tix show` result per card (default: converted JNG detail). */
  show?: (c: Card) => ShowResult;
  workflow?: Workflow;
  diagnostics?: Diagnostic[];
  diagnosticsTotal?: number;
  /** Newer format: `config` (no cards) or `tickets` (supported tickets still shown). */
  formatTooNew?: "config" | "tickets";
  configError?: string;
  header?: HeaderResponse;
  /** `/board` never answers (loading state). */
  boardPending?: boolean;
  /** `/ticket` outcome: a detail error, 503 busy, 404 unreadable, or a show result without comments. */
  detail?: { error?: DetailError; tixCode?: string; busy?: boolean; unreadable?: string; noComments?: boolean };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export function ticketFixtures(o: TicketFixtureOptions = {}): () => Fixtures {
  return () => {
    const wf = o.workflow ?? WORKFLOW;
    const all = (o.cards ?? jngCards)();
    let busyOnce = o.detail?.busy ?? false;
    const repo = o.isTicketRepo ?? true;
    return {
      http: {
        // Only the judo-ng folder is a ticket folder; every other folder has no marker.
        "GET /api/folder/project": (r) => ({ id: null, types: r.url.searchParams.get("cwd") === CWD ? (o.types ?? ["tix-tickets"]) : [] }),
        "GET /api/plugins/ticket-boardui/summary": (r) =>
          r.url.searchParams.get("cwd") !== CWD ? { isTicketRepo: false } : { isTicketRepo: repo, ...(o.openCount === undefined ? {} : { openCount: o.openCount }) },
        "GET /api/plugins/ticket-boardui/board": (r) => {
          if (o.boardPending) return new Promise<never>(() => {});
          if (!repo) return json(404, { code: "not_a_ticket_repo" });
          if (o.configError) return { cards: [], diagnostics: [], diagnosticsTotal: 0, configError: o.configError } satisfies BoardResponse;
          const closed = r.url.searchParams.get("closed") === "1";
          const diags = o.diagnostics ?? [];
          return {
            workflow: wf,
            cards: o.formatTooNew === "config" ? [] : boardWindow(all, wf, closed),
            diagnostics: diags,
            diagnosticsTotal: o.diagnosticsTotal ?? diags.length,
            ...(o.formatTooNew ? { formatTooNew: true } : {}),
          } satisfies BoardResponse;
        },
        "GET /api/plugins/ticket-boardui/ticket": (r) => {
          const key = r.url.searchParams.get("key") ?? "";
          if (!/^[A-Z][A-Z0-9]*-[0-9]+$/.test(key)) return json(400, { code: "invalid_key" });
          if (o.detail?.unreadable) return json(404, { code: "unreadable_ticket", message: o.detail.unreadable });
          const card = all.find((c) => c.key === key);
          if (!card) return json(404, { code: "unknown-key" });
          if (busyOnce) {
            busyOnce = false;
            return json(503, { code: "busy" });
          }
          if (o.detail?.error) return { card, detailError: o.detail.error, ...(o.detail.tixCode ? { tixCode: o.detail.tixCode } : {}) } satisfies TicketResponse;
          const show = { ...(o.show ?? jngShow)(card) };
          if (o.detail?.noComments) delete show.comments;
          return { card, show, schemaValid: true, tixVersion: TIX_VERSION } satisfies TicketResponse;
        },
        "GET /api/plugins/ticket-boardui/header": () =>
          o.header ?? ({ branch: "feature/JNG-6430-ui-model-scans", uncommitted: ["JNG-6430", "JNG-6454"], defaultBranchNewer: true, liveUpdates: true } satisfies HeaderResponse),
      },
    };
  };
}

export { CWD, diagnostics };
