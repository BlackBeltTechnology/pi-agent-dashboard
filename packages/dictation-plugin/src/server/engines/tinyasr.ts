/** tinyasr server half: only its files live on the server. See change: add-dictation-plugin (design D8). */
import type { EngineServer, EngineServerHost } from "../../shared/contract.js";
import { tinyasr } from "../../shared/engines/index.js";

export function createTinyasrServer(host: EngineServerHost): EngineServer {
  return { id: tinyasr.id, status: async ({ languages }) => host.assets(languages[0] ?? "") };
}
