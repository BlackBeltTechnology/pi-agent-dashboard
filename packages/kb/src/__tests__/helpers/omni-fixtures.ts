// Shared fixtures for the omni (dense/hybrid) L1 tests (change: add-omni-embedding-retrieval).
// `FakeEmbedder` = deterministic bag-of-words hash vectors, no sidecar, no network.
// `FakeSidecar` = a tiny loopback HTTP server speaking the design-D3 contract.
import { createServer, type IncomingMessage, type Server } from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { indexSource } from "../../indexer.js";
import { SqliteFtsStore } from "../../sqlite-store.js";
import type { EmbedItem, EmbedRequest, EmbedResult, Embedder, EmbedderHealth } from "../../embedder.js";
import { EmbedderError } from "../../embedder.js";

const tokens = (s: string): string[] => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];

function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

/** Bag-of-words hashing embedding, L2-normalised: texts sharing tokens are close. */
export function hashVec(text: string, dim: number): Float32Array {
  const v = new Float32Array(dim);
  for (const t of tokens(text)) {
    const h = fnv(t);
    v[h % dim] += (h >>> 16) & 1 ? 1 : -1;
  }
  let s = 0;
  for (const x of v) s += x * x;
  const inv = s > 0 ? 1 / Math.sqrt(s) : 0;
  return v.map((x) => x * inv);
}

export interface FakeEmbedderOpts {
  /** Throw `EmbedderError("error")` on the Nth `embed` call (1-based). */
  failOnCall?: number;
  delayMs?: number;
  validated?: Record<string, boolean>;
  /** Override the vector for an item (e.g. to pin a dense ranking). */
  vectorFor?: (item: EmbedItem, req: EmbedRequest) => Float32Array | undefined;
}

export class FakeEmbedder implements Embedder {
  calls: EmbedRequest[] = [];
  healthCalls = 0;
  readonly model: string;
  readonly dim: number;
  readonly opts: FakeEmbedderOpts;
  constructor(model = "fake-A", dim = 32, opts: FakeEmbedderOpts = {}) {
    this.model = model;
    this.dim = dim;
    this.opts = opts;
  }

  /** Every text item sent so far, in order. */
  get texts(): string[] {
    return this.calls.flatMap((c) => c.items.filter((i): i is { text: string } => "text" in i).map((i) => i.text));
  }

  async embed(req: EmbedRequest, opts: { signal?: AbortSignal } = {}): Promise<EmbedResult> {
    this.calls.push(req);
    if (this.opts.failOnCall === this.calls.length) throw new EmbedderError("error", "fake embedder failure");
    if (this.opts.delayMs) {
      await new Promise<void>((res, rej) => {
        const t = setTimeout(res, this.opts.delayMs);
        opts.signal?.addEventListener("abort", () => { clearTimeout(t); rej(new EmbedderError("timeout", "aborted")); }, { once: true });
      });
    }
    const vectors = req.items.map((it) => this.opts.vectorFor?.(it, req) ?? hashVec("text" in it ? it.text : it.path, this.dim));
    return { model: this.model, dim: this.dim, vectors };
  }

  async health(): Promise<EmbedderHealth> {
    this.healthCalls++;
    return { ok: true, model: this.model, dim: this.dim, loaded: true, validated: this.opts.validated ?? { text: true }, configHash: "fake" };
  }
}

/** A small synthetic corpus: distinct vocabulary per file so BM25 and the hash
 *  embedder both have signal. Returns the relative paths written. */
export function writeCorpus(dir: string, n = 12): string[] {
  mkdirSync(dir, { recursive: true });
  const topics = ["tunnel gateway", "session persistence", "websocket bridge", "extension reload", "terminal pty", "docker harness", "oauth login", "flow editor", "kb index", "theme tokens", "zrok share", "pool server"];
  const files: string[] = [];
  for (let i = 0; i < n; i++) {
    const t = topics[i % topics.length];
    const rel = `topic-${i}.md`;
    writeFileSync(
      join(dir, rel),
      `# ${t} guide ${i}\n\nOverview of the ${t} subsystem number ${i} marker${i}. It explains how the ${t} works in enough detail to clear the merge threshold of the chunker comfortably.\n\n## Details of ${t} ${i}\n\nThe ${t} component handles requests, retries failures and reports metrics about ${t} usage over time, variant ${i} marker${i}.\n`,
    );
    files.push(rel);
  }
  return files;
}

/** The 20 fixture queries the lexical-identity tests (E17, E33, E36) replay. */
export const FIXTURE_QUERIES = [
  "tunnel gateway", "session persistence", "websocket bridge", "extension reload", "terminal pty", "docker harness", "oauth login", "flow editor",
  "kb index", "theme tokens", "zrok share", "pool server", "marker3", "guide overview", "metrics usage", "retries failures", "subsystem number",
  "requests component", "variant 5 marker5", "how does the bridge work",
];

/** Corpus + an AGENTS.md DOX table (so the `agents` lane is live), indexed into an in-memory store. */
export async function buildFixtureStore(dir: string, n = 12): Promise<SqliteFtsStore> {
  const files = writeCorpus(join(dir, "docs"), n);
  const rows = files.map((f, i) => `| \`${f}\` | per-file record for ${f}: documents subsystem ${i} and its marker${i} behaviour in detail for retrieval tests |`).join("\n");
  writeFileSync(join(dir, "docs", "AGENTS.md"), `# DOX\n\n| File | Purpose |\n|---|---|\n${rows}\n`);
  const store = new SqliteFtsStore(":memory:");
  store.init();
  await indexSource(store, { root: "docs", dir: join(dir, "docs") }, { indexAgentsFiles: true, includeSourceMarkdown: false });
  return store;
}

// --- fake sidecar ---------------------------------------------------------------------------

export interface FakeSidecarOpts {
  model?: string;
  dim?: number;
  validated?: Record<string, boolean>;
  loaded?: boolean;
  /** Delay before answering /embed (ms); `Infinity` = never answer. */
  embedDelayMs?: number;
  embedStatus?: number;
}

export interface FakeSidecar {
  url: string;
  port: number;
  token: string;
  server: Server;
  embedCalls: number;
  healthCalls: number;
  close(): Promise<void>;
  /** Write a `sidecar.json` for this server into `stateDir`. */
  publish(stateDir: string, extra?: { pid?: number; configHash?: string }): void;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => res(b));
  });
}

export async function startFakeSidecar(opts: FakeSidecarOpts = {}): Promise<FakeSidecar> {
  const model = opts.model ?? "fake-A";
  const dim = opts.dim ?? 32;
  const token = "tok-" + Math.random().toString(36).slice(2);
  const sc = { embedCalls: 0, healthCalls: 0 } as FakeSidecar;
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) { res.statusCode = 401; res.end("{}"); return; }
    if (req.url === "/health") {
      sc.healthCalls++;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ ok: true, model, dim, device: "cpu", loaded: opts.loaded ?? true, validated: opts.validated ?? { text: true }, configHash: "fake" }));
      return;
    }
    if (req.url === "/embed" && req.method === "POST") {
      sc.embedCalls++;
      const body = JSON.parse(await readBody(req));
      if (opts.embedDelayMs === Infinity) return; // never answers
      if (opts.embedDelayMs) await new Promise((r) => setTimeout(r, opts.embedDelayMs));
      if (opts.embedStatus && opts.embedStatus !== 200) { res.statusCode = opts.embedStatus; res.end(JSON.stringify({ error: "boom" })); return; }
      const vectors = (body.items as EmbedItem[]).map((it) => Array.from(hashVec("text" in it ? it.text : it.path, dim)));
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ model, dim, vectors }));
      return;
    }
    res.statusCode = 404;
    res.end("{}");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  Object.assign(sc, {
    url: `http://127.0.0.1:${port}`,
    port,
    token,
    server,
    close: () => new Promise<void>((r) => { server.closeAllConnections?.(); server.close(() => r()); }),
    publish(stateDir: string, extra: { pid?: number; configHash?: string } = {}) {
      mkdirSync(stateDir, { recursive: true });
      writeFileSync(join(stateDir, "sidecar.json"), JSON.stringify({ port, token, pid: extra.pid ?? process.pid, model, configHash: extra.configHash ?? "fake" }), { mode: 0o600 });
    },
  });
  return sc;
}
