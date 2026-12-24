import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditSvg, overlapPercent, run, toMask, wordmark } from "../logo.ts";

const PKG = join(dirname(fileURLToPath(import.meta.url)), "../..");
const LAUNCHER = join(PKG, ".pi/skills/anti-slop-logo-identity/scripts/logo.mjs");
const FONT = join(PKG, "../deck3d/assets/Poppins-Bold.ttf");
const svg = (body: string, attrs = 'viewBox="0 0 9 9"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}><title>x</title>${body}</svg>`;

let tmp: string;
beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), "logo-test-"));
});
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe("auditSvg", () => {
  it("accepts a clean file", () => {
    expect(auditSvg(svg('<path d="M0 0h9v9z"/>'))).toEqual({ errors: [], warnings: [] });
  });
  it("rejects live text, also behind a namespace prefix", () => {
    expect(auditSvg(svg("<text>it</text>")).errors).toEqual(["forbidden element: <text>"]);
    const prefixed = '<s:svg xmlns:s="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><s:title>x</s:title><s:text>a</s:text></s:svg>';
    expect(auditSvg(prefixed).errors).toEqual(["forbidden element: <text>"]);
  });
  it("rejects a missing viewBox", () => {
    expect(auditSvg(svg("", "")).errors).toEqual(["no viewBox"]);
  });
  it.each(["<g>", "</g>", "a & b"])("rejects broken XML: %s", (body) => {
    expect(auditSvg(svg(body)).errors[0]).toMatch(/^invalid XML/);
  });
  it("only warns about strokes, many colours and gradients", () => {
    const { errors, warnings } = auditSvg(
      svg('<linearGradient id="g"/><path d="M0 0h9" stroke="#000"/><path stroke="none" fill="#111"/><path fill="#222"/><path fill="#333"/>'),
    );
    expect(errors).toEqual([]);
    expect(warnings).toHaveLength(3);
    expect(warnings[0]).toMatch(/^1 stroke/);
  });
});

describe("wordmark", () => {
  it("draws one path per letter, and tracking widens the gaps only", () => {
    const plain = wordmark(FONT, "Abc").metrics;
    const wide = wordmark(FONT, "Abc", undefined, 20).metrics;
    expect(plain.glyphs.map((g) => g.char)).toEqual(["A", "b", "c"]);
    expect(wide.width - plain.width).toBeCloseTo(40, 0);
    expect(wide.glyphs.map((g) => g.advance)).toEqual(plain.glyphs.map((g) => g.advance));
  });
  it("stays valid XML for names such as A&B", () => {
    const { svg: out } = wordmark(FONT, "A&B");
    expect(out).toContain('data-char="&amp;"');
    expect(auditSvg(out)).toEqual({ errors: [], warnings: [] });
  });
  it("names characters the font lacks", () => {
    expect(() => wordmark(FONT, "A\u6f22")).toThrow(/missing from the font: \u6f22/);
  });
});

describe("overlap maths", () => {
  /** 512x512 image, black where `drawn`; the extra width checks the row stride. */
  const image = (drawn: (x: number, y: number) => boolean, width = 520) => {
    const data = new Uint8Array(width * 512 * 4).fill(255);
    for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) if (drawn(x, y)) data[(y * width + x) * 4] = 0;
    return toMask({ width, data });
  };
  it("is 100 for equal, 0 for separate and about 50 for half shapes", () => {
    const full = image((x) => x >= 64 && x < 448);
    const left = image((x) => x >= 64 && x < 256);
    const right = image((x) => x >= 300 && x < 448);
    expect(overlapPercent(full, full)).toBe(100);
    expect(overlapPercent(left, right)).toBe(0);
    expect(Math.abs(overlapPercent(full, left) - 50)).toBeLessThan(3);
  });
  it("finds nothing in a blank image", () => {
    expect(image(() => false)).not.toContain(true);
  });
});

describe("command line", () => {
  it.each([
    [[]],
    [["nope"]],
    [["toString"]],
    [["word", FONT]],
    [["word", FONT, "A", "--wght", "bold"]],
    [["sheet", FONT]],
    [["audit"]],
    [["audit", FONT, "--nope"]],
  ])("usage error exits 2: %j", async (argv) => {
    await expect(run(argv)).rejects.toMatchObject({ exitCode: 2 });
  });
  it("reports a missing file without a stack trace", async () => {
    await expect(run(["audit", join(tmp, "none.svg")])).rejects.toThrow(/File not found/);
  });
});

describe("launcher", () => {
  const node = (script: string, ...args: string[]) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });

  it("runs the source in a checkout, accepts a negative tracking and passes the exit code on", () => {
    const out = join(tmp, "w.svg");
    const made = node(LAUNCHER, "word", FONT, "Abc", "--tracking", "-10", "-o", out);
    expect(made.stderr).toBe("");
    expect(made.status).toBe(0);
    expect(node(LAUNCHER, "audit", out).status).toBe(0);
    writeFileSync(join(tmp, "bad.svg"), svg("<text>a</text>"));
    expect(node(LAUNCHER, "audit", join(tmp, "bad.svg")).status).toBe(1);
  });
  it("uses dist when there is no src, and says what to do when both are missing", () => {
    const dir = join(tmp, "pkg/.pi/skills/x/scripts");
    mkdirSync(dir, { recursive: true });
    const copy = join(dir, "logo.mjs");
    copyFileSync(LAUNCHER, copy);
    const missing = node(copy);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toMatch(/dist\/logo\.mjs is missing/);
    mkdirSync(join(tmp, "pkg/dist"));
    writeFileSync(join(tmp, "pkg/dist/logo.mjs"), 'console.log("bundle");');
    expect(node(copy).stdout).toBe("bundle\n");
  });
});
