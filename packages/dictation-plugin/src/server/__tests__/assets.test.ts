/** Model files: bad hash, interrupted download, unknown and hostile paths (test-plan #X6). See change: add-dictation-plugin. */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AssetStore } from "../assets.js";
import { dictationApp, MODEL, MODEL_BYTES, tmpDir } from "./helpers.js";

const answering = (body: BodyInit) => (async () => new Response(body)) as typeof fetch;
const url = (sha: string, name: string) => `/api/plugins/dictation/assets/${sha}/${name}`;

describe("model files (#X6)", () => {
  it.each([
    ["one changed byte", Buffer.from(MODEL_BYTES).fill(1, 10, 11)],
    ["a short file", MODEL_BYTES.subarray(1)],
    ["a longer file", Buffer.concat([MODEL_BYTES, Buffer.from("x")])],
  ])("%s is deleted, never served and reported", async (_name, bytes) => {
    const dir = tmpDir("dictation-bad-");
    const { app, assets } = await dictationApp({ dir, fetchFile: answering(new Uint8Array(bytes)) });
    await expect(assets.install([MODEL])).rejects.toThrow();
    expect(fs.readdirSync(dir)).toEqual([]);
    expect(assets.status([MODEL])).toEqual({ state: "error", reason: "install-failed" });
    expect((await app.inject({ url: url(MODEL.sha256, MODEL.name) })).statusCode).toBe(404);
    await app.close();
  });

  it("a retry after a failure installs the file", async () => {
    let calls = 0;
    const store = new AssetStore(tmpDir("dictation-retry-"), [MODEL], (async () => new Response(calls++ ? new Uint8Array(MODEL_BYTES) : "nope")) as typeof fetch);
    await expect(store.install([MODEL])).rejects.toThrow();
    await store.install([MODEL]);
    expect(store.status([MODEL])).toEqual({ state: "ready" });
  });

  it("a server stopped at 50 % reports not installed after the restart, and cleans up", async () => {
    const dir = tmpDir("dictation-half-");
    let halfSent!: () => void;
    const half = new Promise<void>((resolve) => {
      halfSent = resolve;
    });
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        c.enqueue(new Uint8Array(MODEL_BYTES.subarray(0, MODEL.bytes / 2)));
        halfSent();
        return new Promise(() => {});
      },
    });
    const first = new AssetStore(dir, [MODEL], answering(body));
    const job = first.install([MODEL]);
    await half;
    expect(first.status([MODEL])).toEqual({ state: "installing" });
    // What a killed process leaves behind: the partial file, no rename.
    fs.writeFileSync(path.join(dir, `${MODEL.sha256}.dead.part`), MODEL_BYTES.subarray(0, 100));
    first.dispose();
    await expect(job).rejects.toThrow();

    const second = new AssetStore(dir, [MODEL]);
    expect(second.status([MODEL])).toEqual({ state: "needs-install" });
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("a regional language installs the files of its base language", async () => {
    const { app, assets } = await dictationApp();
    const r = await app.inject({ method: "POST", url: "/api/plugins/dictation/install", payload: { engine: "local", language: "en-US" } });
    expect(r.statusCode).toBe(202);
    await assets.install([MODEL]);
    expect(assets.status([MODEL])).toEqual({ state: "ready" });
    await app.close();
  });

  it("a language that names an inherited property is unknown, not a crash", async () => {
    const { app, logs } = await dictationApp();
    for (const language of ["valueOf", "toString"]) {
      const r = await app.inject({ method: "POST", url: "/api/plugins/dictation/install", payload: { engine: "local", language } });
      expect(r.statusCode, language).toBe(404);
    }
    expect(logs).toEqual([]);
    await app.close();
  });

  it("two installs at once share one download", async () => {
    let calls = 0;
    const store = new AssetStore(tmpDir("dictation-twice-"), [MODEL], (async () => {
      calls++;
      return new Response(new Uint8Array(MODEL_BYTES));
    }) as typeof fetch);
    await Promise.all([store.install([MODEL]), store.install([MODEL])]);
    expect(calls).toBe(1);
  });

  it("serves only registered files, by hash and name", async () => {
    const dir = tmpDir("dictation-serve-");
    fs.writeFileSync(path.join(path.dirname(dir), "secret.txt"), "secret");
    const { app, assets } = await dictationApp({ dir });
    await assets.install([MODEL]);
    const good = await app.inject({ url: url(MODEL.sha256, MODEL.name) });
    expect(good.statusCode).toBe(200);
    expect(good.rawPayload.equals(MODEL_BYTES)).toBe(true);
    expect(good.headers["cache-control"]).toContain("private");
    for (const [sha, name] of [
      ["f".repeat(64), MODEL.name],
      [MODEL.sha256, "other.gz"],
      ["..%2f", "secret.txt"],
      ["..%2f..%2f", "secret.txt"],
      [MODEL.sha256, "..%2fsecret.txt"],
    ] as const) {
      const r = await app.inject({ url: url(sha, name) });
      expect(r.statusCode, `${sha}/${name}`).toBe(404);
      expect(r.payload).not.toContain("secret\n");
    }
    await app.close();
  });
});
