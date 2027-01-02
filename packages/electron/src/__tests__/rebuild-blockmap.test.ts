/**
 * rebuild-blockmap.mjs rewrites an installer's `.blockmap` after signing changed
 * the installer. It uses an internal electron-builder module, so this test also
 * fails when an upgrade moves it. See change: windows-authenticode-signing (D6).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error — plain .mjs module, no type declarations by design.
import { rebuildBlockmap } from "../../scripts/rebuild-blockmap.mjs";

interface BlockMap {
  version: string;
  files: { name: string; offset: number; checksums: string[]; sizes: number[] }[];
}

let dir: string;
let installer: string;
const readMap = (): BlockMap => JSON.parse(gunzipSync(fs.readFileSync(`${installer}.blockmap`)).toString("utf8"));
const sum = (sizes: number[]) => sizes.reduce((a, b) => a + b, 0);
/** Deterministic, non-repeating bytes. */
const bytes = (n: number) => Buffer.from(Array.from({ length: n }, (_, i) => (i * 31 + (i >> 8) * 17) & 0xff));

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "blockmap-"));
  installer = path.join(dir, "PI-Dashboard-Setup-1.2.3-x64.exe");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("rebuildBlockmap", () => {
  it("describes every byte of the installer and leaves the installer alone", async () => {
    const content = bytes(200_000);
    fs.writeFileSync(installer, content);
    await rebuildBlockmap(installer);
    const [file] = readMap().files;
    expect(sum(file.sizes)).toBe(content.length);
    expect(file.checksums).toHaveLength(file.sizes.length);
    expect(fs.readFileSync(installer).equals(content)).toBe(true);
  });

  it("replaces a stale blockmap after a signature is appended", async () => {
    fs.writeFileSync(installer, bytes(200_000));
    await rebuildBlockmap(installer);
    const before = readMap().files[0];
    fs.appendFileSync(installer, Buffer.alloc(9_000, 0x5a));
    await rebuildBlockmap(installer);
    const after = readMap().files[0];
    expect(sum(after.sizes)).toBe(209_000);
    expect(after.checksums).not.toEqual(before.checksums);
  });

  it("fails on a missing installer", async () => {
    await expect(rebuildBlockmap(path.join(dir, "missing.exe"))).rejects.toThrow();
  });
});
