// Forked from pi-blackhole v0.5.20 tests/pi-extension-api.test.ts (MIT, © 2026 k0valik).
// @ts-nocheck -- ported upstream test; pi 1.8 / vitest 4 typings are stricter than upstream's pinned pi 1.6.1 (see FORK.md "Test port")
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createExtensionApiDouble } from "./fixtures/pi-extension-api.js";

// Ported: run the repo's typescript against the absolute fixture path from a dir without a
// tsconfig (replaces upstream's `--ignoreConfig`, unknown to the repo's TypeScript 5.9).
const HERE = dirname(fileURLToPath(import.meta.url));
const TSC_BIN = join(
  dirname(createRequire(import.meta.url).resolve("typescript/package.json")),
  "bin",
  "tsc",
);

describe("extension API double", () => {
  it("preserves callback argument types through capture and replay", () => {
    expect(() =>
      execFileSync(
        process.execPath,
        [
          TSC_BIN,
          "--noEmit",
          "--strict",
          "--skipLibCheck",
          "--target",
          "es2022",
          "--module",
          "esnext",
          "--moduleResolution",
          "bundler",
          join(HERE, "fixtures", "pi-extension-api.typecheck.ts"),
        ],
        { cwd: tmpdir(), encoding: "utf8", stdio: "pipe" },
      ),
    ).not.toThrow();
  });

  it("fails loudly for an unused host member", () => {
    expect(() => createExtensionApiDouble().getFlag("unused")).toThrow(
      "createExtensionApiDouble: getFlag is not implemented",
    );
  });
});
