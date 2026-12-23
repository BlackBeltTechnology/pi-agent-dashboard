/** What the index needs from a folder's tickets. The real one runs in the index worker; tests script their own. */
import type { Card, FormerNames } from "../shared/types.js";
import { startWorker, WorkerHost, type WorkerLike } from "./worker-host.js";

/** Metadata of the files, to find changed ones without opening any. */
export interface Prints {
  tickets: [key: string, print: string][];
  /** The files outside ticket folders. Absent when only some tickets were asked for. */
  other?: string;
}

/** `BoardConfig` of the ticket API. */
export interface BoardConfig {
  states: { name: string; category: string }[];
  initial: string;
  start: string;
  ready: string;
  labels?: Record<string, string>;
  stateRank: Record<string, number>;
  priorities: string[];
  formerNames: FormerNames;
}

export interface BoardRead {
  /** Taken before the files were read. */
  prints: Prints;
  config: BoardConfig;
  cards: Card[];
  unreadable: { key: string; reason: string }[];
  /** Requested keys without a folder. */
  missing: string[];
}

export interface WatchHandlers {
  /** Path below `tickets/`, or `null` when the system does not name it. */
  onChange(file: string | null): void;
  /** The watch is gone. `retry`: it was no fault of the watch itself. */
  onDown(reason: string, retry: boolean): void;
}

export interface BoardSource {
  scan(root: string): Promise<Prints>;
  read(root: string, keys?: readonly string[]): Promise<BoardRead>;
  /** Rejects when the watch cannot be attached. */
  watch(root: string, handlers: WatchHandlers): Promise<void>;
  unwatch(root: string): void;
  close(): void;
}

/** A recursive watch attaches directory by directory (160 to 210 ms for 6,300 of them), so it lives in the worker too. */
export function createWorkerSource(start: () => WorkerLike = () => startWorker("index-worker.mjs")): BoardSource {
  const watches = new Map<string, WatchHandlers>();
  const down = (root: string, reason: string, retry: boolean) => {
    const handlers = watches.get(root);
    watches.delete(root);
    handlers?.onDown(reason, retry);
  };
  const host = new WorkerHost({
    start,
    onEvent: (event) => {
      const { root, file, error } = event as { root: string; file?: string | null; error?: string };
      if (error !== undefined) down(root, error, false);
      else watches.get(root)?.onChange(file ?? null);
    },
    onLost: (reason) => {
      for (const root of [...watches.keys()]) down(root, reason, true);
    },
  });
  return {
    scan: (root) => host.call<Prints>({ op: "scan", root }).result,
    read: (root, keys) => host.call<BoardRead>({ op: "read", root, ...(keys ? { keys: [...keys] } : {}) }).result,
    async watch(root, handlers) {
      watches.set(root, handlers);
      try {
        await host.call({ op: "watch", root }).result;
      } catch (error) {
        if (watches.get(root) === handlers) watches.delete(root);
        throw error;
      }
    },
    unwatch(root) {
      watches.delete(root);
      host.tell({ op: "unwatch", root });
    },
    close: () => host.end("the server is shutting down"),
  };
}
