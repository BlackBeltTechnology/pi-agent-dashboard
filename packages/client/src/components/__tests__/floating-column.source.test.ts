/**
 * Source scan: exactly one component renders the floating banner column.
 * See change: addons-queue-strip-and-result-banners (test-plan #F1).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__" || name === "generated") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (/\.(tsx?|css)$/.test(name) && !/\.test\./.test(name)) yield p;
  }
}

describe("floating banner column", () => {
  it("F1: `fixed top-4 right-4` appears exactly once, in NotificationStackHost", () => {
    const hits = [...walk(root)].filter((f) => readFileSync(f, "utf8").includes("fixed top-4 right-4")).map((f) => relative(root, f));
    expect(hits).toEqual(["components/primitives/NotificationStackHost.tsx"]);
  });
});
