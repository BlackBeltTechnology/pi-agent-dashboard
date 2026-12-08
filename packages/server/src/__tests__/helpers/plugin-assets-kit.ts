/**
 * Shared fixtures of `plugin-assets-integration.test.ts` and its `plugin-assets-integration.budget.test.ts`
 * sibling: the per-file HOME override and the runtime-eligible plugin writer `mk`. Each file owns its
 * `repoRoot`/`originalHome`/`app` module state (reassigned in its own `beforeEach`); `mk` reads `repoRoot` lazily.
 *
 * See change: migrate-budget-assertions (B-srv-80..82; design D3).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getPluginStatusStore } from "@blackbelt-technology/dashboard-plugin-runtime/server";

export const HOME_OVERRIDE = path.join(os.tmpdir(), `pi-plugin-assets-int-${process.pid}`);

/** Build `mk(id, files)` writing a plugin under `<repoRoot>/packages/<id>` (repoRoot read at call time). */
export function makeMk(getRepoRoot: () => string): (id: string, files?: number) => void {
  return function mk(id: string, files = 50): void {
    const repoRoot = getRepoRoot();
    const dir = path.join(repoRoot, "packages", id);
    fs.mkdirSync(path.join(dir, "dist", "client"), { recursive: true });
    fs.writeFileSync(path.join(dir, "dist", "client", "index.js"), `export default "${id}";\n`);
    for (let i = 1; i < files; i++) fs.writeFileSync(path.join(dir, "dist", "client", `chunk-${i}.js`), `export const n = ${i};\n`);
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: id, version: "1.0.0", "pi-dashboard-plugin": { id, displayName: id, claims: [], client: "./src/c.tsx", clientBundle: "./dist/client/index.js", hostApi: "^2.0.0" } }),
    );
    getPluginStatusStore().setStatus({ id, displayName: id, enabled: true, loaded: true, claims: 0 });
  };
}
