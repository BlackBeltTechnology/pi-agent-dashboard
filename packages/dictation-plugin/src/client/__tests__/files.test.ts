/** Engine files in the browser (design D8). See change: add-dictation-plugin. */
import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
import { tinyasr } from "../../shared/engines/index.js";
import { createAssetCache } from "../files.js";

afterEach(() => vi.unstubAllGlobals());

const vad = tinyasr.assets!.en![1]!;
const serve = (bytes: number) => {
  const fetched = vi.fn(async (_url: string) => new Response(new Uint8Array(bytes)));
  vi.stubGlobal("fetch", fetched);
  return fetched;
};

it("loads a file from the dashboard once, by hash, and refuses a wrong size", async () => {
  const cache = createAssetCache(tinyasr);
  serve(vad.bytes - 1);
  await expect(cache.load(vad.name)).rejects.toThrow("wrong size");
  expect(await cache.has(vad.name)).toBe(false);
  const fetched = serve(vad.bytes);
  expect((await cache.load(vad.name)).byteLength).toBe(vad.bytes);
  expect((await cache.load(vad.name)).byteLength).toBe(vad.bytes);
  expect(fetched.mock.calls.map(([url]) => url)).toEqual([`/api/plugins/dictation/assets/${vad.sha256}/${vad.name}`]);
  expect(await cache.has(vad.name)).toBe(true);
  await expect(cache.load("other")).rejects.toThrow("no file other");
});

it("keeps one built file, the newest, beside the models", async () => {
  const cache = createAssetCache(tinyasr);
  serve(4);
  await cache.loadBuilt("/assets/old.wasm");
  await cache.loadBuilt("/assets/new.wasm");
  expect(await cache.hasBuilt("/assets/old.wasm")).toBe(false);
  expect(await cache.hasBuilt("/assets/new.wasm")).toBe(true);
  expect(await cache.has(vad.name)).toBe(true);
});

it("still loads when the browser keeps nothing", async () => {
  const cache = createAssetCache(tinyasr);
  vi.stubGlobal("indexedDB", { open: () => { throw new Error("denied"); } });
  serve(vad.bytes);
  expect((await cache.load(vad.name)).byteLength).toBe(vad.bytes);
  expect(await cache.has(vad.name)).toBe(false);
});
