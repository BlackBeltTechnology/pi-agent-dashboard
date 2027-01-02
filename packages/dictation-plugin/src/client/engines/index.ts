/**
 * Client halves of the engines, in the order settings lists them; the first is the
 * default. Adding one: its files plus a line here and in `server/engines/index.ts`.
 * See change: add-dictation-plugin (design D2).
 */
import type { EngineClient, EngineDescriptor } from "../../shared/contract.js";
import { soniox, tinyasr } from "../../shared/engines/index.js";
import { sonioxClient } from "./soniox/client.js";
import { tinyasrClient } from "./tinyasr/client.js";

export interface ClientEngine {
  descriptor: EngineDescriptor;
  client: EngineClient;
}

export const CLIENT_ENGINES: readonly ClientEngine[] = [
  // A ticket is opaque to the host: only the engine's own server half makes it.
  { descriptor: soniox, client: sonioxClient as EngineClient },
  { descriptor: tinyasr, client: tinyasrClient },
];
