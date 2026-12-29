/**
 * test-plan E1-E6 (fix-electron-updater-packaging): the packaged main bundle is
 * self-contained ESM. Rollup-shaped chunks are checked with `findBundleViolations`;
 * code is parsed by Vite's `parseAst`, the parser `this.parse` uses in the plugin.
 *
 * E8 (upgrade-build-toolchain) runs real builds with `vite.main.config.ts`, without Forge.
 *
 * See change: fix-electron-updater-packaging.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { build, parseAst } from "vite";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error — plain .mjs module, no type declarations by design.
import { findBundleViolations } from "../../scripts/main-bundle-guard.mjs";

const chunk = (fileName: string, code = "", imports: string[] = [], dynamicImports: string[] = []) => ({
  fileName,
  imports,
  dynamicImports,
  ast: parseAst(code),
});

describe("findBundleViolations", () => {
  it("E1: an externalized third-party module is a violation", () => {
    expect(findBundleViolations({ chunks: [chunk("main.js", "", ["electron-updater"])] })).toEqual([
      { chunk: "main.js", kind: "import", specifier: "electron-updater" },
    ]);
  });

  it("E2: a bare require call names the chunk and the required module", () => {
    expect(findBundleViolations({ chunks: [chunk("main.js", 'require("electron")')] })).toEqual([
      { chunk: "main.js", kind: "require", specifier: "electron" },
    ]);
  });

  it.each([
    ["require.resolve", 'require.resolve("x")'],
    ["an alias", 'const r = require; r("x")'],
    ["a parameter named require", 'function f(require){ require("x") }'],
    ["a call inside try", 'try { require("x") } catch {}'],
    ["a shorthand property", "const o = { require }"],
  ])("E3: %s is a require violation", (_name, code) => {
    const found = findBundleViolations({ chunks: [chunk("main.js", code)] });
    expect(found.length).toBeGreaterThanOrEqual(1);
    for (const v of found) expect(v).toMatchObject({ chunk: "main.js", kind: "require" });
  });

  it("E3: a property or method that is merely named require is not a violation", () => {
    const code = "const o = { require: 1, a() { return this.require } }; class C { require() {} } o.require";
    expect(findBundleViolations({ chunks: [chunk("main.js", code)] })).toEqual([]);
  });

  it("E4: builtins, electron and the build's own chunks pass", () => {
    const main = chunk("main.js", "", ["node:fs", "dgram", "node:dns/promises", "electron", "electron/main"], ["x.js"]);
    expect(findBundleViolations({ chunks: [main, chunk("x.js")] })).toEqual([]);
  });

  it("E5: lookalike prefixes and unknown chunks are violations", () => {
    const main = chunk("main.js", "", ["electronx", "electron-updater/out/main"], ["y.js"]);
    expect(findBundleViolations({ chunks: [main] }).map((v: { specifier: string }) => v.specifier)).toEqual([
      "electronx",
      "electron-updater/out/main",
      "y.js",
    ]);
  });

  it("E6: a require exemption covers only its own chunk, whatever the content hash", () => {
    const chunks = [chunk("vendor-AbC12_x9.js", 'require("x")'), chunk("main.js", 'require("y")')];
    expect(findBundleViolations({ chunks, exemptions: [{ chunk: "vendor" }] })).toEqual([
      { chunk: "main.js", kind: "require", specifier: "y" },
    ]);
  });
});

describe("a build with vite.main.config.ts, without Forge (upgrade-build-toolchain, test-plan #E8)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** Bundle an entry that imports `cjsSource`, a CommonJS module; returns the output directory. */
  async function buildMain(cjsSource: string): Promise<string> {
    const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), "main-bundle-")));
    dirs.push(dir);
    writeFileSync(path.join(dir, "optional.cjs"), cjsSource);
    writeFileSync(path.join(dir, "main.ts"), 'import loaded from "./optional.cjs";\nconsole.log(typeof loaded.Readable);\n');
    await build({
      configFile: path.resolve(import.meta.dirname, "../../vite.main.config.ts"),
      logLevel: "silent",
      build: { outDir: path.join(dir, "out"), emptyOutDir: true, lib: { entry: path.join(dir, "main.ts") } },
    });
    writeFileSync(path.join(dir, "out", "package.json"), '{ "type": "module" }');
    return path.join(dir, "out");
  }

  it("a bundled `require` of a Node module works in the ES module output", async () => {
    const out = await buildMain('try { module.exports = require("stream"); } catch { module.exports = {}; }');
    expect(execFileSync(process.execPath, [path.join(out, "main.js")], { encoding: "utf8" }).trim()).toBe("function");
  }, 60_000);

  it("a bundled `require` of a module that is not there fails the build and names it", async () => {
    await expect(buildMain('try { module.exports = require("missing-optional"); } catch { module.exports = {}; }')).rejects.toThrow(/missing-optional/);
  }, 60_000);
});
