/**
 * PackageSharedModelsStore (D1): package ids share pi's `models-store.json`,
 * every other id stays in memory. See change: refresh-session-models-on-provider-change.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolvePiPackageDir } from "../../pi/pi-package-dir.js";
import { PackageSharedModelsStore } from "../shared-models-store.js";

const lockfile = createRequire(import.meta.url)("proper-lockfile") as typeof import("proper-lockfile");

let tmp: string;
let file: string;
const isShared = (id: string) => id === "keyconnect" || id === "zai";
const entry = (ids: string[], checkedAt = 1) => ({ models: ids.map((id) => ({ id })) as never[], checkedAt });

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sms-"));
  file = path.join(tmp, "models-store.json");
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("PackageSharedModelsStore", () => {
  it("#E1 a shared write keeps other providers byte-identical, 2-space JSON", async () => {
    const before = { anthropic: entry(["a"]), google: entry(["g"]) };
    fs.writeFileSync(file, JSON.stringify(before, null, 2));
    const store = new PackageSharedModelsStore({ isShared, path: file });
    const e = entry(["k1", "k2"], 7);
    await store.write("keyconnect", e);
    const raw = fs.readFileSync(file, "utf8");
    const data = JSON.parse(raw);
    expect(data.keyconnect).toEqual(e);
    expect(data.anthropic).toEqual(before.anthropic);
    expect(data.google).toEqual(before.google);
    expect(raw).toBe(JSON.stringify({ ...before, keyconnect: e }, null, 2));
  });

  it("#E2 a non-shared id stays in memory", async () => {
    const original = JSON.stringify({ anthropic: entry(["a"]) }, null, 2);
    fs.writeFileSync(file, original);
    const store = new PackageSharedModelsStore({ isShared, path: file });
    expect(await store.read("anthropic")).toBeUndefined();
    const x = entry(["x"]);
    await store.write("anthropic", x);
    expect(fs.readFileSync(file, "utf8")).toBe(original);
    expect(await store.read("anthropic")).toEqual(x);
  });

  it("#E3 a missing file reads empty, then a write creates it", async () => {
    const store = new PackageSharedModelsStore({ isShared, path: file });
    expect(await store.read("keyconnect")).toBeUndefined();
    const e = entry(["k"]);
    await store.write("keyconnect", e);
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual({ keyconnect: e });
  });

  it("#E4 reflects another writer between calls and keeps its key", async () => {
    const store = new PackageSharedModelsStore({ isShared, path: file });
    await store.write("keyconnect", entry(["k"]));
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    data.zai = entry(["z"]);
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
    expect(await store.read("zai")).toEqual(entry(["z"]));
    await store.write("keyconnect", entry(["k2"]));
    const after = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(after.zai).toEqual(entry(["z"]));
    expect(after.keyconnect).toEqual(entry(["k2"]));
  });

  it("#X2 a corrupt store: read undefined, write rejects, bytes unchanged, one log line", async () => {
    fs.writeFileSync(file, "{not json");
    const log = vi.fn();
    const store = new PackageSharedModelsStore({ isShared, path: file, log });
    expect(await store.read("keyconnect")).toBeUndefined();
    await expect(store.write("keyconnect", entry(["k"]))).rejects.toThrow();
    expect(fs.readFileSync(file, "utf8")).toBe("{not json");
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain("models-store.json");
  });

  it("#X3 waits for an external lock, then writes both keys", async () => {
    fs.writeFileSync(file, JSON.stringify({ zai: entry(["z"]) }, null, 2));
    const release = await lockfile.lock(file, { realpath: true });
    const store = new PackageSharedModelsStore({ isShared, path: file });
    let done = false;
    const p = store.write("keyconnect", entry(["k"])).then(() => { done = true; });
    await new Promise((r) => setTimeout(r, 300));
    expect(done).toBe(false);
    await release();
    await p;
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(Object.keys(data).sort()).toEqual(["keyconnect", "zai"]);
  });

  it("#X4 a symlinked agent dir shares the realpath lock", async () => {
    const real = path.join(tmp, "real");
    fs.mkdirSync(real);
    const realFile = path.join(real, "models-store.json");
    fs.writeFileSync(realFile, "{}");
    const link = path.join(tmp, "link");
    fs.symlinkSync(real, link);
    const release = await lockfile.lock(realFile, { realpath: true });
    const store = new PackageSharedModelsStore({ isShared, path: path.join(link, "models-store.json") });
    let done = false;
    const p = store.write("keyconnect", entry(["k"])).then(() => { done = true; });
    await new Promise((r) => setTimeout(r, 200));
    expect(done).toBe(false);
    await release();
    await p;
    expect(JSON.parse(fs.readFileSync(realFile, "utf8")).keyconnect).toEqual(entry(["k"]));
  });

  it("a dangling symlinked store gets its target created", async () => {
    const target = path.join(tmp, "elsewhere", "store.json");
    fs.mkdirSync(path.dirname(target));
    fs.symlinkSync(target, file);
    const store = new PackageSharedModelsStore({ isShared, path: file });
    await store.write("keyconnect", entry(["k"]));
    expect(fs.lstatSync(file).isSymbolicLink()).toBe(true);
    expect(JSON.parse(fs.readFileSync(target, "utf8")).keyconnect).toEqual(entry(["k"]));
  });

  it("a dangling chain through a symlinked dir gets its final target created", async () => {
    const deep = path.join(tmp, "real", "deep");
    fs.mkdirSync(deep, { recursive: true });
    const agent = path.join(tmp, "agent");
    fs.symlinkSync(deep, agent);
    fs.symlinkSync("mid.json", path.join(deep, "store-link.json")); // second hop, relative
    fs.symlinkSync("../store.json", path.join(deep, "mid.json")); // relative to the REAL parent
    const p = path.join(agent, "store-link.json");
    const store = new PackageSharedModelsStore({ isShared, path: p });
    await store.write("keyconnect", entry(["k"]));
    expect(JSON.parse(fs.readFileSync(path.join(tmp, "real", "store.json"), "utf8")).keyconnect).toEqual(entry(["k"]));
  });

  it("#E5 pi reads what the adapter wrote", async () => {
    const store = new PackageSharedModelsStore({ isShared, path: file });
    const models = [
      { id: "kc-1", name: "KC 1", api: "openai-completions", provider: "keyconnect", baseUrl: "https://kc.test/v1",
        reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 1000, maxTokens: 100 },
    ];
    await store.write("keyconnect", { models: models as never[], checkedAt: Date.now() });
    // pi's own file store (what every session's runtime reads) sees the entry.
    const { FileModelsStore } = (await import(
      pathToFileURL(path.join(resolvePiPackageDir() ?? "", "dist", "core", "models-store.js")).href
    )) as { FileModelsStore: new (p: string) => { read(id: string): Promise<{ models: { id: string }[] } | undefined> } };
    const piStore = new FileModelsStore(file);
    expect((await piStore.read("keyconnect"))?.models.map((m) => m.id)).toEqual(["kc-1"]);
  });
});
