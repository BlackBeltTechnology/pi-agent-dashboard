/**
 * Files of on-device engines: downloaded once from their pinned source, accepted
 * only when size and SHA-256 match the descriptor, stored under their hash. A file
 * appears by atomic rename, so an interrupted download is never mistaken for an
 * installed one. Engine-independent. See change: add-dictation-plugin (design D8).
 */
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { EngineAsset, EngineStatus } from "../shared/contract.js";

const DOWNLOAD_TIMEOUT_MS = 15 * 60_000;
const PART = ".part";

export class AssetStore {
  private readonly known: ReadonlyMap<string, EngineAsset>;
  private readonly running = new Map<string, Promise<void>>();
  private readonly failed = new Set<string>();
  private readonly shutdown = new AbortController();

  private readonly dir: string;
  private readonly fetchFile: typeof fetch;

  constructor(dir: string, assets: readonly EngineAsset[], fetchFile: typeof fetch = fetch) {
    this.dir = dir;
    this.fetchFile = fetchFile;
    this.known = new Map(assets.map((a) => [a.sha256, a]));
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (const name of fs.readdirSync(dir)) if (name.endsWith(PART)) fs.rmSync(path.join(dir, name), { force: true });
  }

  private file(asset: EngineAsset): string {
    return path.join(this.dir, asset.sha256);
  }

  private installed(asset: EngineAsset): boolean {
    return fs.statSync(this.file(asset), { throwIfNoEntry: false })?.size === asset.bytes;
  }

  status(assets: readonly EngineAsset[]): EngineStatus {
    if (assets.every((a) => this.installed(a))) return { state: "ready" };
    if (assets.some((a) => this.running.has(a.sha256))) return { state: "installing" };
    if (assets.some((a) => this.failed.has(a.sha256))) return { state: "error", reason: "install-failed" };
    return { state: "needs-install" };
  }

  /** Resolves when every file is installed; rejects when one could not be. Concurrent calls share a download. */
  async install(assets: readonly EngineAsset[]): Promise<void> {
    const results = await Promise.allSettled(assets.map((a) => this.installOne(a)));
    const bad = results.find((r) => r.status === "rejected");
    if (bad) throw bad.reason;
  }

  private installOne(asset: EngineAsset): Promise<void> {
    if (this.installed(asset)) return Promise.resolve();
    const already = this.running.get(asset.sha256);
    if (already) return already;
    this.failed.delete(asset.sha256);
    const job = this.download(asset)
      .catch((err) => {
        this.failed.add(asset.sha256);
        throw err;
      })
      .finally(() => this.running.delete(asset.sha256));
    this.running.set(asset.sha256, job);
    return job;
  }

  private async download(asset: EngineAsset): Promise<void> {
    const part = path.join(this.dir, `${asset.sha256}.${randomUUID()}${PART}`);
    try {
      const signal = AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)]);
      const res = await this.fetchFile(asset.url, { redirect: "error", signal });
      if (!res.ok || !res.body) throw new Error(`download answered ${res.status}`);
      const hash = createHash("sha256");
      let size = 0;
      const check = new Transform({
        transform(chunk: Buffer, _enc, done) {
          size += chunk.length;
          if (size > asset.bytes) return done(new Error("file is larger than expected"));
          hash.update(chunk);
          done(null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), check, fs.createWriteStream(part, { flags: "wx", mode: 0o600 }), { signal });
      if (size !== asset.bytes || hash.digest("hex") !== asset.sha256) throw new Error("file does not match its hash");
      await fs.promises.rename(part, this.file(asset));
    } finally {
      await fs.promises.rm(part, { force: true });
    }
  }

  /** The stored file of a registered asset, or undefined. The path comes from the registry, never from the caller. */
  open(sha: string, name: string): { stream: fs.ReadStream; bytes: number } | undefined {
    const asset = this.known.get(sha);
    if (!asset || asset.name !== name || !this.installed(asset)) return undefined;
    return { stream: fs.createReadStream(this.file(asset)), bytes: asset.bytes };
  }

  /** Abort running downloads. */
  dispose(): void {
    this.shutdown.abort();
  }
}
