/**
 * The four read-only routes. Every `cwd` is admitted before anything under it is looked at; a refusal reads nothing.
 * See change: add-ticket-boardui (design D1, D11).
 */
import type { AdmitCwdOptions } from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import { admitRouteCwdParam, sendRouteCwdRefusal } from "@blackbelt-technology/pi-dashboard-shared/plugin-route-cwd.js";
import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify";
import { MAX_KEYS, TICKET_KEY } from "../shared/keys.js";
import type { Card, ErrorResponse, HeaderResponse, SummaryResponse, TicketResponse } from "../shared/types.js";
import { type BoardIndex, IndexUnavailable, NotATicketRepo } from "./board-index.js";
import { boardPayload } from "./board-payload.js";
import type { DetailOutcome, DetailRunner } from "./detail-runner.js";
import { ticketRoot } from "./folder.js";
import { gitHeader } from "./header.js";

export const API = "/api/plugins/ticket-boardui";

export interface RouteDeps {
  index: BoardIndex;
  details: DetailRunner;
  networkGuard: unknown;
  knownCwds: () => string[];
  admitOptions?: AdmitCwdOptions;
}

type Query = Record<string, unknown>;

/** An answer other than 200. */
class Refusal extends Error {
  readonly status: number;
  readonly body: ErrorResponse;
  constructor(status: number, code: string, message?: string) {
    super(code);
    this.status = status;
    this.body = { code, ...(message === undefined ? {} : { message }) };
  }
}

const notATicketRepo = () => new Refusal(404, "not_a_ticket_repo");

/** Aborted when the client goes away before it has its answer. */
function clientSignal(reply: FastifyReply): AbortSignal {
  const controller = new AbortController();
  reply.raw.once("close", () => {
    if (!reply.raw.writableFinished) controller.abort();
  });
  return controller.signal;
}

export function mountRoutes(fastify: FastifyInstance, deps: RouteDeps): void {
  const { index, details } = deps;

  const get = (path: string, handler: (cwd: string, query: Query, reply: FastifyReply) => Promise<unknown>) => {
    fastify.get(`${API}/${path}`, { preHandler: deps.networkGuard as preHandlerHookHandler }, async (request: FastifyRequest, reply) => {
      const query = request.query as Query;
      const admission = await admitRouteCwdParam(query.cwd, { required: true, knownCwds: deps.knownCwds, ...(deps.admitOptions ? { admitOptions: deps.admitOptions } : {}) });
      if (!admission.ok) return sendRouteCwdRefusal(reply, admission);
      try {
        return await handler(admission.cwd as string, query, reply);
      } catch (error) {
        const refusal = asRefusal(error);
        if (!refusal) throw error;
        reply.code(refusal.status);
        return refusal.body;
      } finally {
        admission.release();
      }
    });
  };

  const rootOf = async (cwd: string): Promise<string> => {
    const root = await ticketRoot(cwd);
    if (root === null) throw notATicketRepo();
    return root;
  };

  get("summary", async (cwd): Promise<SummaryResponse> => {
    const root = await ticketRoot(cwd);
    if (root === null) return { isTicketRepo: false };
    const openCount = index.openCount(root);
    return { isTicketRepo: true, root, ...(openCount === undefined ? {} : { openCount }) };
  });

  get("board", async (cwd, query) => {
    const keys = keysOf(query.keys);
    const root = await rootOf(cwd);
    const view = await index.view(root, cwd);
    return boardPayload(root, view, { closed: query.closed === "1", ...(keys ? { keys } : {}), now: Date.now() });
  });

  get("ticket", async (cwd, query, reply): Promise<TicketResponse> => {
    const { key } = query;
    if (typeof key !== "string" || !TICKET_KEY.test(key)) throw new Refusal(400, "invalid_key");
    const signal = clientSignal(reply);
    const root = await rootOf(cwd);
    const { cards, diagnostics } = await index.view(root, cwd);
    const problem = diagnostics.find((d) => d.key === key);
    if (problem) throw new Refusal(404, "unreadable_ticket", problem.message);
    const card = cards.find((c) => c.key === key);
    if (!card) throw new Refusal(404, "unknown-key");
    return ticketAnswer(card, await details.detail(root, key, signal));
  });

  get("header", async (cwd): Promise<HeaderResponse> => {
    const root = await rootOf(cwd);
    const [git, liveUpdates] = await Promise.all([gitHeader(root), index.liveUpdates(root, cwd)]);
    return { ...git, ...(liveUpdates === undefined ? {} : { liveUpdates }) };
  });
}

function ticketAnswer(card: Card, outcome: DetailOutcome): TicketResponse {
  switch (outcome.kind) {
    case "done":
      return { card, show: outcome.show };
    case "error": {
      const { error, code, show, partial } = outcome;
      return { card, detailError: error, ...(code ? { detailCode: code } : {}), ...(show && partial ? { show, partial } : {}) };
    }
    case "unknown-key":
      throw new Refusal(404, "unknown-key");
    case "not-a-ticket-repo":
      throw notATicketRepo();
    default:
      // `cancelled`: nobody is listening any more.
      throw new Refusal(503, "busy");
  }
}

/** `keys=K1,K2`; absent → the whole board. */
function keysOf(raw: unknown): string[] | undefined {
  if (raw === undefined) return undefined;
  const keys = typeof raw === "string" ? raw.split(",") : [];
  if (keys.length === 0 || keys.length > MAX_KEYS || !keys.every((key) => TICKET_KEY.test(key))) throw new Refusal(400, "invalid_key");
  return keys;
}

function asRefusal(error: unknown): Refusal | undefined {
  if (error instanceof Refusal) return error;
  if (error instanceof NotATicketRepo) return notATicketRepo();
  if (error instanceof IndexUnavailable) return new Refusal(503, "index_unavailable");
  return undefined;
}
