import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error — plain ESM script without type declarations
import { checkShots } from "../check-shots.mjs";

const PKG = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const png = (size: number): Buffer => Buffer.concat([SIG, Buffer.alloc(size - SIG.length, 7)]);
const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");

function tree(files: Record<string, Buffer>) {
  const dir = mkdtempSync(join(tmpdir(), "shots-"));
  const images: Record<string, { width: number; height: number; sha256: string }> = {};
  for (const [rel, buf] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), buf);
    images[rel] = { width: 1, height: 1, sha256: sha(buf) };
  }
  return { dir, manifest: { images } };
}

describe("check-shots budgets (E10)", () => {
  it("passes at the per-image budget and fails one byte above, naming the file", () => {
    const t = tree({ "desktop-dark/a.png": png(100), "desktop-dark/b.png": png(101) });
    const errs: string[] = checkShots({ ...t, perImage: 100, total: 10_000 });
    expect(errs).toEqual(["desktop-dark/b.png: 101 bytes exceeds the per-image budget of 100"]);
  });

  it("passes at the total budget and fails one byte above, naming the total", () => {
    const t = tree({ "a.png": png(60), "b.png": png(40) });
    expect(checkShots({ ...t, perImage: 1000, total: 100 })).toEqual([]);
    const errs: string[] = checkShots({ ...t, perImage: 1000, total: 99 });
    expect(errs).toEqual(["screenshot tree: 100 bytes exceeds the total budget of 99"]);
  });
});

describe("check-shots integrity (E11)", () => {
  it("fails an LFS pointer, a sha mismatch and an unlisted PNG, naming each file", () => {
    const pointer = Buffer.from("version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 123\n");
    const t = tree({ "p.png": pointer, "m.png": png(50) });
    t.manifest.images["m.png"].sha256 = "0".repeat(64);
    writeFileSync(join(t.dir, "extra.png"), png(20));
    const errs: string[] = checkShots({ ...t, perImage: 1000, total: 10_000 });
    expect(errs.some((e) => e.startsWith("p.png: is a Git LFS pointer"))).toBe(true);
    expect(errs.some((e) => e.startsWith("m.png: sha256"))).toBe(true);
    expect(errs).toContain("extra.png: PNG not listed in the shot manifest");
  });
});

describe("committed screenshot tree (P1)", () => {
  it("is within budget (LFS pointers tolerated when not hydrated)", () => {
    const manifest = JSON.parse(readFileSync(join(PKG, "src", "shots-manifest.json"), "utf8"));
    const errs: string[] = checkShots({ dir: join(PKG, "public", "screenshots"), manifest, allowPointers: true });
    expect(errs).toEqual([]);
  });
});
