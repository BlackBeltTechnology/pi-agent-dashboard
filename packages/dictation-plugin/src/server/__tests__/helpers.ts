/** Fastify app with the dictation routes, a fake engine pair and recorded calls. See change: add-dictation-plugin. */
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import type { EngineAsset, EngineDescriptor, EngineServer } from "../../shared/contract.js";
import { PrepareError } from "../../shared/contract.js";
import { AssetStore } from "../assets.js";
import { type DictationRouteDeps, mountDictationRoutes } from "../routes.js";

export const MODEL_BYTES = Buffer.from("pretend this is a speech model ".repeat(200));

export function assetOf(name: string, bytes: Buffer): EngineAsset {
  return { name, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), url: `https://models.test/${name}` };
}
export const MODEL = assetOf("model.gz", MODEL_BYTES);

const base = { mixesLanguages: true, acceptsHints: true, notes: [] as string[], languages: ["en", "hu"] };
export const CLOUD: EngineDescriptor = { ...base, id: "cloudy", label: "Cloudy", processing: "cloud", settings: [{ kind: "secret", key: "apiKey", label: "Key" }] };
export const LOCAL: EngineDescriptor = { ...base, id: "local", label: "Local", processing: "on-device", settings: [], assets: { en: [MODEL] } };

export const tmpDir = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

export interface AppOptions {
  prepare?: EngineServer["prepare"];
  authority?: ((request: unknown) => boolean) | null;
  networkGuard?: DictationRouteDeps["networkGuard"];
  userOf?: DictationRouteDeps["userOf"];
  fetchFile?: typeof fetch;
  dir?: string;
  before?: (app: FastifyInstance) => void;
}

export async function dictationApp(o: AppOptions = {}) {
  const app = Fastify();
  o.before?.(app);
  const prepared: unknown[] = [];
  const logs: string[] = [];
  const stored = new Map<string, string>([["cloudy.apiKey", "sk-original"]]);
  const assets = new AssetStore(o.dir ?? tmpDir("dictation-assets-"), [MODEL], o.fetchFile ?? (async () => new Response(new Uint8Array(MODEL_BYTES))));
  const cloud: EngineServer = {
    id: CLOUD.id,
    status: async () => (stored.has("cloudy.apiKey") ? { state: "ready", keySource: "store" } : { state: "needs-key" }),
    prepare: async (request) => {
      prepared.push(request);
      if (o.prepare) return o.prepare(request);
      return { key: "short-lived" };
    },
  };
  const local: EngineServer = { id: LOCAL.id, status: async () => assets.status([MODEL]) };
  await mountDictationRoutes(app, {
    engines: new Map([
      [CLOUD.id, { descriptor: CLOUD, server: cloud }],
      [LOCAL.id, { descriptor: LOCAL, server: local }],
    ]),
    assets,
    secrets: {
      set: async (engine, key, value) => void stored.set(`${engine}.${key}`, value),
      remove: async (engine, key) => void stored.delete(`${engine}.${key}`),
    },
    settingsOf: () => ({}),
    hasOperateAuthority: o.authority === null ? undefined : (o.authority ?? (() => true)),
    userOf: o.userOf ?? (() => undefined),
    networkGuard: o.networkGuard ?? (async () => {}),
    logger: { info: (m) => logs.push(m), warn: (m) => logs.push(m) },
    now: Date.now,
  });
  await app.ready();
  return { app, prepared, logs, stored, assets };
}

export const PREPARE = { method: "POST", url: "/api/plugins/dictation/prepare", payload: { engine: "cloudy", languages: ["hu", "en"] } } as const;
export const refuse = (reason: PrepareError["reason"]) => async () => {
  throw new PrepareError(reason);
};
