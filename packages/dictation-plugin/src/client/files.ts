/**
 * Engine files kept in the browser (design D8). IndexedDB, because Cache Storage needs
 * a secure context. The server verified the hashes; here only the size is checked.
 * See change: add-dictation-plugin.
 */
import type { AssetCache, EngineAsset, EngineDescriptor } from "../shared/contract.js";
import { allAssets } from "../shared/engines/index.js";
import { CLIENT_ENGINES } from "./engines/index.js";

const DB = "pi-dictation";
const STORE = "files";
const BUILT = "built:";

const settled = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function withStore<T>(mode: IDBTransactionMode, use: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const opening = indexedDB.open(DB, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
  const db = await settled(opening);
  try {
    return await settled(use(db.transaction(STORE, mode).objectStore(STORE)));
  } finally {
    db.close();
  }
}

/** Keep `data`, and drop files no engine of this build asks for. The browser may refuse: the file is then loaded again next time. */
async function keep(key: string, data: ArrayBuffer): Promise<void> {
  try {
    await withStore("readwrite", (s) => s.put(data, key));
    const wanted = new Set(allAssets(CLIENT_ENGINES.map((e) => e.descriptor)).map((a) => a.sha256));
    for (const old of await withStore("readonly", (s) => s.getAllKeys())) {
      const stale = String(old).startsWith(BUILT) ? key.startsWith(BUILT) && old !== key : !wanted.has(String(old)) && old !== key;
      if (stale) await withStore("readwrite", (s) => s.delete(old));
    }
  } catch {
    /* private window or full disk */
  }
}

const kept = (key: string): Promise<ArrayBuffer | undefined> =>
  withStore<ArrayBuffer | undefined>("readonly", (s) => s.get(key)).catch(() => undefined);
const isKept = (key: string): Promise<boolean> => withStore("readonly", (s) => s.count(key)).then(
  (n) => n > 0,
  () => false,
);

/** A stalled download must not hold an engine for ever. */
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

async function download(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const timeout = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS);
  const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.arrayBuffer();
}

export function createAssetCache(descriptor: EngineDescriptor): AssetCache {
  const find = (name: string): EngineAsset => {
    const asset = allAssets([descriptor]).find((a) => a.name === name);
    if (!asset) throw new Error(`${descriptor.id} has no file ${name}`);
    return asset;
  };
  return {
    async load(name, signal) {
      const asset = find(name);
      const local = await kept(asset.sha256);
      if (local?.byteLength === asset.bytes) return local;
      const data = await download(`/api/plugins/dictation/assets/${asset.sha256}/${encodeURIComponent(name)}`, signal);
      if (data.byteLength !== asset.bytes) throw new Error(`${name} has the wrong size`);
      await keep(asset.sha256, data);
      return data;
    },
    has: async (name) => isKept(find(name).sha256),
    async loadBuilt(url, signal) {
      const key = BUILT + url;
      const local = await kept(key);
      if (local) return local;
      const data = await download(url, signal);
      await keep(key, data);
      return data;
    },
    hasBuilt: (url) => isKept(BUILT + url),
  };
}
