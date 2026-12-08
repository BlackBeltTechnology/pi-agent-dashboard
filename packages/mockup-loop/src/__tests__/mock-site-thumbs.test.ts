/**
 * L1 — play-placeholder thumbnails (files, index, command) and the check-by-id thumbnail phase.
 * See change: redesign-settings-ux-and-onboarding (test-plan E10-E14, E21, E22, P2, P3, X1, X2; design B6).
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { main } from "../mock-site/headless.mjs";
import { parseRef } from "../mock-site/refs.mjs";
import { createThumbIndex, depsFromUrls, makeThumbs, thumbDir, thumbFileHandler, thumbName } from "../mock-site/thumbs.mjs";

const ID = "2026-12-01-a";
let root: string;
let dir: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ms-thumbs-")));
  dir = thumbDir(root);
  fs.mkdirSync(dir, { recursive: true });
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); vi.useRealTimers(); vi.restoreAllMocks(); });

const dep = (name: string, body = "x") => { const p = path.join(root, name); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); return { path: p, mtimeMs: fs.statSync(p).mtimeMs }; };
const writeThumb = (spec: string, theme: string, w: number, deps: { path: string; mtimeMs: number }[], png = true) => {
  const n = thumbName(spec, theme);
  if (png) fs.writeFileSync(path.join(dir, n), "png");
  fs.writeFileSync(path.join(dir, `${n.slice(0, -4)}.json`), JSON.stringify({ spec, theme, w, h: 300, deps }));
};

type FakeRes = PassThrough & { statusCode: number };
/** Run the file handler like Connect would (url = the tail after the mount path). */
function get(handler: ReturnType<typeof thumbFileHandler>, url: string): Promise<number> {
  return new Promise((resolve) => {
    const res = Object.assign(new PassThrough(), { statusCode: 0, setHeader() {} }) as FakeRes;
    res.resume();
    res.on("finish", () => resolve(res.statusCode));
    handler({ url }, res);
  });
}

describe("thumbnail files", () => {
  it("E10: traversal, encoded separators, malformed % → 404 (no throw, nothing read); query string and plain name → 200", async () => {
    fs.writeFileSync(path.join(dir, "x.png"), "png");
    const lstat = vi.fn((p: string) => fs.lstatSync(p, { throwIfNoEntry: false }) ?? null);
    const createReadStream = vi.fn((p: string) => fs.createReadStream(p));
    const h = thumbFileHandler(() => dir, { lstat, createReadStream });
    for (const bad of ["/a..png", "/..%2Fx.png", "/a%5Cb.png", "/%E0%A4%A"]) expect(await get(h, bad), bad).toBe(404);
    expect(lstat).not.toHaveBeenCalled();
    expect(createReadStream).not.toHaveBeenCalled();
    expect(await get(h, "/x.png?v=1")).toBe(200);
    expect(await get(h, "/x.png")).toBe(200);
  });

  it("E11: a symlink in the thumbs dir (to a file outside) → 404", async () => {
    fs.symlinkSync("/etc/hosts", path.join(dir, "evil.png"));
    expect(await get(thumbFileHandler(() => dir), "/evil.png")).toBe(404);
  });

  it("E12: 'a/1/proposed' vs 'a~1~proposed' (same theme) get different names, both inside the pattern", () => {
    const a = thumbName("a/1/proposed", "dark");
    const b = thumbName("a~1~proposed", "dark");
    expect(a).not.toBe(b);
    for (const n of [a, b]) expect(n).toMatch(/^[A-Za-z0-9_-]+\.png$/);
  });
});

describe("thumbnail index", () => {
  it("E13: only the thumbnail whose deps, width and theme all match is listed", () => {
    const d1 = dep("src/one.tsx");
    const d2 = dep("src/two.tsx");
    const gone = dep("src/gone.tsx");
    fs.rmSync(gone.path);
    writeThumb(`${ID}/1/proposed`, "dark", 400, [d1, d2]); // current
    writeThumb(`${ID}/2/proposed`, "dark", 400, [{ ...d1, mtimeMs: d1.mtimeMs - 5000 }]); // an mtime changed
    writeThumb(`${ID}/3/proposed`, "dark", 400, [d1, gone]); // a dep deleted
    writeThumb(`${ID}/4/proposed`, "dark", 300, [d1]); // width differs from the page's
    writeThumb(`${ID}/5/proposed`, "sepia", 400, [d1]); // theme not in the site config
    const idx = createThumbIndex({ dir, themes: ["dark", "light"] });
    const widths = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`${ID}/${n}/proposed`, 400]));
    const got = idx.get(ID, widths);
    expect(Object.keys(got)).toEqual([`${ID}/1/proposed`]);
    expect(got[`${ID}/1/proposed`].dark).toMatchObject({ w: 400, h: 300 });
    expect(got[`${ID}/1/proposed`].dark.url).toMatch(/^__mock\/thumb\/[A-Za-z0-9_-]+\.png\?v=\d+$/);
  });

  it("P2: 1000 deps × 4 panes × 2 themes · a second call does no stat until a change; then recomputed once", () => {
    const deps = Array.from({ length: 1000 }, (_, i) => dep(`src/f${i}.ts`));
    for (let p = 1; p <= 4; p++) for (const t of ["dark", "light"]) writeThumb(`${ID}/${p}/proposed`, t, 400, deps);
    const stat = vi.fn((p: string) => fs.statSync(p, { throwIfNoEntry: false }) ?? null);
    const idx = createThumbIndex({ dir, themes: ["dark", "light"], stat });
    const first = idx.get(ID);
    expect(Object.keys(first)).toHaveLength(4);
    const n = stat.mock.calls.length;
    expect(n).toBeGreaterThan(0);
    idx.get(ID);
    expect(stat.mock.calls.length).toBe(n);
    idx.invalidate();
    idx.get(ID);
    expect(stat.mock.calls.length).toBe(2 * n);
    idx.get(ID);
    expect(stat.mock.calls.length).toBe(2 * n);
  });
});

describe("thumbnail dependencies", () => {
  it("E14: request URLs map to project files; base and query stripped; node_modules URLs dropped", () => {
    const urls = ["http://h/mocks/@fs/abs/a.tsx?t=1", "/mocks/src/b.ts", "/mocks/node_modules/.vite-mock-site/deps/x.js", "/mocks/@fs/repo/node_modules/r/i.js", "/mocks/@id/virtual:x", "/other/x.ts"];
    expect(depsFromUrls(urls, { base: "/mocks/", root: "/vite-root" }).sort()).toEqual(["/abs/a.tsx", path.join("/vite-root", "src/b.ts")].sort());
  });
});

describe("reference grammar", () => {
  it("E21: a Phone step reference parses; a Locate 'current' side is an error naming 'current'", () => {
    expect(parseRef(`#${ID}/locate-phone/proposed/step-2`)).toEqual({ id: ID, frame: "locate-phone", side: "proposed", step: 2 });
    expect(() => parseRef(`#${ID}/locate/current`)).toThrow(/current/);
  });
});

describe("mock-thumbs command", () => {
  it("X1: no site at --url → non-zero, the message names the URL", async () => {
    const r = await main("thumbs", [ID, "--url", "http://127.0.0.1:9"], root);
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("http://127.0.0.1:9");
  });

  it("X2: a section that never renders → one line naming 90 s; nothing is written", async () => {
    fs.rmSync(dir, { recursive: true });
    const page = { goto: async () => {}, waitForSelector: async () => null, close: async () => {} };
    const lines = await makeThumbs({ id: ID, url: "http://x", root, browser: { newPage: async () => page } });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/did not render.*90 s/);
    expect(fs.existsSync(dir)).toBe(false);
  });
});

describe("mock-check <mock-id> thumbnails", () => {
  const pane = `${ID}/1/proposed`;
  const base = {
    inspect: async () => ({ checked: ID, problems: [], panes: [pane] }),
    open: async () => ({ health: { completed: 3, failed: 0 }, close: async () => {} }),
  };
  const run = (argv: string[], thumbs: (id: string) => Promise<string>) => main("check", [ID, ...argv], root, { ...base, thumbs });

  it("E22: ok → 0 + thumb lines; fail → 0 + a warning naming the pane; --no-thumbs → no thumb run; --strict-thumbs + fail → 1 naming the pane", async () => {
    const ok = vi.fn(async () => `${pane} (dark): 400x300`);
    const a = await run([], ok);
    expect(a.code).toBe(0);
    expect(a.out).toContain(`${pane} (dark): 400x300`);

    const failing = vi.fn(async () => `warning: ${pane} (dark): no thumbnail (timed out)`);
    const b = await run([], failing);
    expect(b.code).toBe(0);
    expect(b.out).toContain(`warning: ${pane}`);

    const none = vi.fn(async () => "never");
    const c = await run(["--no-thumbs"], none);
    expect(c.code).toBe(0);
    expect(none).not.toHaveBeenCalled();

    const d = await run(["--strict-thumbs"], failing);
    expect(d.code).toBe(1);
    expect(d.out).toContain(pane);
  });

  it("P3: a hanging thumbnail renderer ends within 180 s with a warning; exit 0", async () => {
    vi.useFakeTimers();
    const p = run([], () => new Promise<string>(() => {}));
    await vi.advanceTimersByTimeAsync(180_000);
    const r = await p;
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/warning:.*180 s/);
  });
});
