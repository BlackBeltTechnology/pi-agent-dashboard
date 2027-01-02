/** Server halves of the engines. Adding one: its file plus a line here. See change: add-dictation-plugin (design D2). */
import type { EngineDescriptor, EngineServer, EngineServerHost } from "../../shared/contract.js";
import { soniox, tinyasr } from "../../shared/engines/index.js";
import { createSonioxServer } from "./soniox.js";
import { createTinyasrServer } from "./tinyasr.js";

export interface ServerEngine {
  descriptor: EngineDescriptor;
  create(host: EngineServerHost): EngineServer;
}

export const SERVER_ENGINES: readonly ServerEngine[] = [
  { descriptor: soniox, create: createSonioxServer },
  { descriptor: tinyasr, create: createTinyasrServer },
];
