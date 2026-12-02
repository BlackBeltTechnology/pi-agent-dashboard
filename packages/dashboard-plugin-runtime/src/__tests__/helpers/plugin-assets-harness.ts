/**
 * `/plugin-assets` route harness shared by `app-mount.test.ts` and `app-mount.budget.test.ts`:
 * plugin fixture writer + route boot over a runtime client registry.
 * See change: migrate-budget-assertions (B-dpr-01).
 */
import fs from "node:fs";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { discoverPlugins } from "../../server/loader.js";
import { registerPluginAssetsRoute } from "../../server/plugin-assets-route.js";
import { createRuntimeClientRegistry, type RuntimeClientRegistry } from "../../server/runtime-client-registry.js";

export function mkPlugin(repo: string, id: string, files: Record<string, string | Buffer> = {}): void {
  const dir = path.join(repo, "packages", id);
  fs.mkdirSync(path.join(dir, "dist", "client"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({
      name: id,
      version: "1.0.0",
      "pi-dashboard-plugin": {
        id,
        displayName: id,
        claims: [],
        client: "./src/c.tsx",
        clientBundle: "./dist/client/client.js",
        clientStyles: "./dist/client/s.css",
        hostApi: "^2.0.0",
      },
    }),
  );
  fs.writeFileSync(path.join(dir, "secret.json"), "{}");
  const all: Record<string, string | Buffer> = {
    "client.js": "export default 1;\n",
    "a.mjs": "export const a = 1;\n",
    "s.css": "body{}\n",
    "f.woff2": Buffer.from([0, 1, 2]),
    "i.png": Buffer.from([137, 80]),
    "client.js.gz": "GZIPPED-CLIENT",
    "client.js.map": "{}",
    "package.json": "{}",
    ...files,
  };
  for (const [name, body] of Object.entries(all)) fs.writeFileSync(path.join(dir, "dist", "client", name), body);
}

export type TrustEntry = { id: string; clientSha256: string };

/** Boots the `/plugin-assets` route over a runtime client registry that discovers `repo`; pre-trusts `ext` and `other`. */
export async function bootAssets(
  repo: string,
  trust: TrustEntry[],
  withRegistry = true,
): Promise<{ fastify: FastifyInstance; reg: RuntimeClientRegistry; sha: (id: string) => string }> {
  const reg = createRuntimeClientRegistry({
    discover: () => discoverPlugins(repo),
    declaredIds: () => ["flows"],
    isEnabled: () => true,
    readTrust: () => trust,
    getStoredStatus: (id) => ({ id, displayName: id, enabled: true, loaded: true, claims: 0 }),
  });
  for (const id of ["ext", "other"]) {
    const sha = reg.currentContentHash(id);
    if (sha) trust.push({ id, clientSha256: sha });
  }
  const fastify = Fastify({ logger: false });
  registerPluginAssetsRoute(fastify, { getRegistry: () => (withRegistry ? reg : undefined) });
  await fastify.ready();
  return { fastify, reg, sha: (id) => reg.currentContentHash(id) as string };
}
