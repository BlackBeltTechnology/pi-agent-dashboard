/** The real routes, index and workers around a folder, with the ticket API replaceable by the scripted one. */
import Fastify from "fastify";
import type { BoardChangedMessage } from "../../shared/types.js";
import { BoardIndex, type BoardIndexOptions } from "../board-index.js";
import { createWorkerSource } from "../board-source.js";
import { DetailRunner } from "../detail-runner.js";
import { API, mountRoutes, type RouteDeps } from "../routes.js";
import { startWorker, type WorkerLike } from "../worker-host.js";

const open: { close(): Promise<void> }[] = [];
export async function closeBoards(): Promise<void> {
  for (const board of open.splice(0)) await board.close();
}

export interface BoardServerOptions {
  /** Known folders; only these are admitted. */
  known: string[];
  apiUrl?: string;
  source?: BoardIndexOptions["source"];
  startDetail?: () => WorkerLike;
  admitOptions?: RouteDeps["admitOptions"];
}

export function boardServer({ known, apiUrl, source, startDetail, admitOptions }: BoardServerOptions) {
  const fastify = Fastify();
  const messages: BoardChangedMessage[] = [];
  const logs: string[] = [];
  const log = { info: (m: string) => void logs.push(m), warn: (m: string) => void logs.push(m) };
  const workers = { index: 0, detail: 0 };
  const index = new BoardIndex({
    source: source ?? createWorkerSource(() => (workers.index++, startWorker("index-worker.mjs", apiUrl))),
    admit: async (cwd) => known.includes(cwd),
    broadcast: (message) => void messages.push(message),
    log,
  });
  const details = new DetailRunner({ log, start: startDetail ?? (() => (workers.detail++, startWorker("detail-worker.mjs", apiUrl))) });
  mountRoutes(fastify, { index, details, networkGuard: async () => {}, knownCwds: () => known, ...(admitOptions ? { admitOptions } : {}) });
  const board = {
    fastify,
    index,
    details,
    messages,
    logs,
    workers,
    async get(route: string, query: Record<string, string>) {
      const res = await fastify.inject({ method: "GET", url: `${API}/${route}`, query });
      return { status: res.statusCode, body: res.json(), size: res.rawPayload.length };
    },
    async close() {
      index.close();
      details.close();
      await fastify.close();
    },
  };
  open.push(board);
  return board;
}

const realTimeout = setTimeout;
/** Real time, also under fake timers. */
export const sleep = (ms: number): Promise<void> => new Promise((resolve) => realTimeout(resolve, ms));

export async function until(done: () => boolean, ms = 5_000): Promise<void> {
  for (let waited = 0; !done(); waited += 5) {
    if (waited > ms) throw new Error("the condition did not come true in time");
    await sleep(5);
  }
}
