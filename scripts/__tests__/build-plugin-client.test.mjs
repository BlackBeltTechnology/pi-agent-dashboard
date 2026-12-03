/**
 * Pure parts of `scripts/build-plugin-client.mjs` + the first-party runtime manifests (task 6.1): the packed
 * manifest points claim `module` at `dist/client`, the workspace manifest keeps source paths.
 * See change: externalize-flows-and-subagents.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { lazyModulesOf, rewriteManifest } from "../build-plugin-client.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

describe("build-plugin-client", () => {
  it("rewriteManifest maps module claims to dist/client chunks, leaving others untouched", () => {
    const pkg = { name: "p", "pi-dashboard-plugin": { id: "x", claims: [{ slot: "a", component: "A" }, { slot: "b", component: "B", module: "./src/client/B.tsx" }] } };
    const out = rewriteManifest(pkg);
    expect(out["pi-dashboard-plugin"].claims).toEqual([{ slot: "a", component: "A" }, { slot: "b", component: "B", module: "./dist/client/B.js" }]);
    expect(pkg["pi-dashboard-plugin"].claims[1].module).toBe("./src/client/B.tsx");
  });

  it("lazyModulesOf dedupes the same source and rejects a name collision", () => {
    expect(lazyModulesOf({ claims: [{ module: "./src/client/A.tsx" }, { module: "./src/client/A.tsx" }] })).toEqual({ A: "src/client/A.tsx" });
    expect(() => lazyModulesOf({ claims: [{ module: "./src/a/A.tsx" }, { module: "./src/b/A.tsx" }] })).toThrow(/collision/);
  });

  for (const pkg of ["flows-plugin", "subagents-plugin"]) {
    it(`${pkg}: manifest declares hostApi + dedicated client bundle; workspace claim modules stay source paths`, () => {
      const json = JSON.parse(fs.readFileSync(path.join(root, "packages", pkg, "package.json"), "utf8"));
      const m = json["pi-dashboard-plugin"];
      expect(m.hostApi).toBe("^2.9.0");
      expect(m.clientBundle).toBe("./dist/client/index.js");
      expect(m.clientStyles).toBe("./dist/client/client.css");
      expect(json.files).toContain("dist/client/");
      expect(m.claims.filter((c) => c.module).every((c) => c.module.startsWith("./src/client/"))).toBe(true);
    });
  }
});
