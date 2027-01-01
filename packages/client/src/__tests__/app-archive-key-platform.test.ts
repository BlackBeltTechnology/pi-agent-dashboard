/**
 * Static scan: App.tsx passes the archive key platform to `SessionList`.
 * See change: fix-archive-fold-key-and-filter-chips.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import * as url from "node:url";
import { describe, expect, it } from "vitest";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.resolve(__dirname, "../App.tsx"), "utf8");

/**
 * @structural-pin the prop is passed inline in App; rendering App needs the full WS + router stack
 */
describe("App passes pathKeyPlatform to SessionList", () => {
  it("passes the platform to SessionList as archiveKeyPlatform", () => {
    expect(src).toMatch(/archiveKeyPlatform=\{pathKeyPlatform\}/);
  });
});
