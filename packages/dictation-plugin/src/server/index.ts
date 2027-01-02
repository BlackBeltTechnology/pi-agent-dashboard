/**
 * Dictation plugin server entry. Audio never comes here (design D1): the server
 * only issues short-lived keys and keeps the files of on-device engines.
 * See change: add-dictation-plugin.
 */
import path from "node:path";
import type { ServerPluginContext } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { parseDictationConfig } from "../shared/config.js";
import { assetsFor } from "../shared/contract.js";
import { allAssets } from "../shared/engines/index.js";
import { AssetStore } from "./assets.js";
import { SERVER_ENGINES } from "./engines/index.js";
import { mountDictationRoutes } from "./routes.js";
import { createSecretReader, createSecretStore } from "./secrets.js";

export default async function registerPlugin(ctx: ServerPluginContext): Promise<void> {
  const assets = new AssetStore(path.join(ctx.dataDir, "assets"), allAssets(SERVER_ENGINES.map((e) => e.descriptor)));
  ctx.onShutdown(() => assets.dispose());

  const engines = new Map(
    SERVER_ENGINES.map(({ descriptor, create }) => [
      descriptor.id,
      {
        descriptor,
        server: create({
          secret: createSecretReader(ctx.credentials, descriptor, process.env),
          assets: (language) => {
            const files = assetsFor(descriptor, language);
            return files ? assets.status(files) : { state: "needs-install" };
          },
          fetch,
          now: Date.now,
        }),
      },
    ]),
  );

  const { identity } = ctx;
  await mountDictationRoutes(ctx.fastify, {
    engines,
    assets,
    secrets: createSecretStore(ctx.credentials),
    settingsOf: (id) => parseDictationConfig(ctx.getPluginConfig(), id).engines[id] ?? {},
    hasOperateAuthority: identity?.hasOperateAuthority ? (request) => identity.hasOperateAuthority?.(request) === true : undefined,
    userOf: (request) => {
      const principal = identity?.principalOf(request);
      return principal ? JSON.stringify([principal.iss, principal.sub]) : undefined;
    },
    networkGuard: ctx.networkGuard,
    logger: ctx.logger,
    now: Date.now,
  });
}
