// Network fixtures for the proposed ticket board: the four read-only GET routes of
// specs/ticket-board-api plus the host's `GET /api/folder/project` (EmbeddedApp projectScope);
// everything else (real sidebar + plugin tiles) answers from the shared `@locate/settings.har.json`.
// A factory per pane (mock-site contract): state never leaks between panes or loops.
// See change: add-ticket-boardui (design D4, D7, D11, D13).
import har from "@locate/settings.har.json";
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
  PARTIAL_CAPS,
  type PartialDetail,
  PRIORITIES,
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
  /** Config without the proposed `workflow.tones` (columns fall back to category tones). */
  noTones?: boolean;
  /** `/ticket` outcome: a detail error, 503 busy, 404 unreadable, or a show result without comments. */
  detail?: { error?: DetailError; tixCode?: string; busy?: boolean; unreadable?: string; noComments?: boolean; partial?: boolean };
}

const FENCE = "```";
const closeFence = (md: string) => ((md.match(/^```/gm)?.length ?? 0) % 2 ? md + "\n" + FENCE : md);

/** PROPOSED server fallback for `detail_too_large`: the format-core sections, each capped (PARTIAL_CAPS). */
function partialShow(full: ShowResult): { show: ShowResult; partial: PartialDetail } {
  const desc = full.description ?? "";
  const cut = desc.length > PARTIAL_CAPS.descriptionChars ? desc.lastIndexOf("\n", PARTIAL_CAPS.descriptionChars) : -1;
  const all = full.comments ?? [];
  const latest = all.slice(-PARTIAL_CAPS.comments).map((cm) =>
    cm.body.length > PARTIAL_CAPS.commentChars ? { ...cm, body: cm.body.slice(0, cm.body.lastIndexOf("\n", PARTIAL_CAPS.commentChars)), shortened: true } : cm,
  );
  return {
    // A cut inside a ``` block is closed, so the rest of the panel never renders as code.
    show: { key: full.key, description: cut > 0 ? closeFence(desc.slice(0, cut)) : desc, relations: full.relations, comments: latest },
    partial: {
      ...(cut > 0 ? { description: { shown: cut, total: desc.length } } : {}),
      comments: { shown: latest.length, total: all.length },
      omitted: ["history", "changes", "prs", "commits", "attachments"],
    },
  };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export function ticketFixtures(o: TicketFixtureOptions = {}): () => Fixtures {
  return () => {
    const base = o.workflow ?? WORKFLOW;
    const wf = o.noTones ? { ...base, tones: undefined } : base;
    const all = (o.cards ?? jngCards)();
    let busyOnce = o.detail?.busy ?? false;
    const repo = o.isTicketRepo ?? true;
    return {
      // Host + bundled-plugin traffic of the real sidebar (FullSite), captured like the other Locate mocks.
      har,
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
            priorities: PRIORITIES,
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
          if (o.detail?.error === "detail_too_large" && o.detail.partial)
            return { card, detailError: "detail_too_large", ...partialShow((o.show ?? jngShow)(card)) } satisfies TicketResponse;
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
