/** Secret fields of engines: the encrypted credential store, else the server environment. See change: add-dictation-plugin. */
import type { PluginCredentials } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { type EngineDescriptor, type EngineServerHost, PrepareError } from "../shared/contract.js";
import type { SecretStore } from "./routes.js";

const recordKey = (engine: string, key: string) => `${engine}.${key}`;

/** Any store failure means the same to the user: the key cannot be read or saved. Never carries the store's message. */
async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch {
    throw new PrepareError("store-locked");
  }
}

export function createSecretStore(credentials: PluginCredentials | undefined): SecretStore {
  const store = () => {
    if (!credentials) throw new PrepareError("store-locked");
    return credentials;
  };
  return {
    set: (engine, key, value) => guarded(async () => store().set(recordKey(engine, key), { value })),
    remove: (engine, key) => guarded(async () => store().remove(recordKey(engine, key))),
  };
}

export function createSecretReader(
  credentials: PluginCredentials | undefined,
  descriptor: EngineDescriptor,
  env: NodeJS.ProcessEnv,
): EngineServerHost["secret"] {
  return async (key) => {
    const field = descriptor.settings.find((f) => f.kind === "secret" && f.key === key);
    if (field?.kind !== "secret") return undefined;
    const fromEnv = (field.env && env[field.env]?.trim()) || undefined;
    let stored: unknown;
    try {
      stored = (await guarded(async () => credentials?.get(recordKey(descriptor.id, key))))?.value;
    } catch (err) {
      if (!fromEnv) throw err;
    }
    if (typeof stored === "string" && stored) return { value: stored, source: "store" };
    return fromEnv ? { value: fromEnv, source: "environment" } : undefined;
  };
}
