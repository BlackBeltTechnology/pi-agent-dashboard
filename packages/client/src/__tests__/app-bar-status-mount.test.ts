/**
 * Static scan: the client declares exactly one `<AppBarStatusSlot/>` mount, in
 * App.tsx, as a module constant — so the element App hands to the memoized
 * sidebar list is the same reference on every render (test-plan #E5, #P5).
 * See change: add-app-bar-status-slot.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import * as url from "node:url";
import { describe, expect, it } from "vitest";

const srcDir = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), "..");

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === "__tests__") return [];
    const file = path.join(dir, e.name);
    return e.isDirectory() ? sources(file) : /\.tsx?$/.test(e.name) ? [file] : [];
  });
}

/**
 * @structural-pin mount-site contract: one app-bar-status mount in the whole client, outside any component so its identity never changes; a rendered App test cannot see other mount sites
 */
describe("AppBarStatusSlot mount", () => {
  it("is declared exactly once, in App.tsx (#E5)", () => {
    const hits = sources(srcDir).flatMap((file) =>
      [...fs.readFileSync(file, "utf8").matchAll(/<AppBarStatusSlot\b/g)].map(() => path.relative(srcDir, file)),
    );
    expect(hits).toEqual(["App.tsx"]);
  });

  it("is a module constant passed to the sidebar list (#P5)", () => {
    const app = fs.readFileSync(path.join(srcDir, "App.tsx"), "utf8");
    expect(app).toMatch(/^const APP_BAR_STATUS = <AppBarStatusSlot \/>;$/m);
    expect(app).toMatch(/appBarStatus=\{APP_BAR_STATUS\}/);
  });
});
