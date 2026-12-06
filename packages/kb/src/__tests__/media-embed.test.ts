// `kb embed --media` ingestion (in-process) — change: add-omni-embedding-retrieval, design D7.
// test-plan #E38/#E40 (windows reach the sidecar), #E41 (PDF pages @150 DPI), #E42 (unchanged rerun),
// #E43 (unvalidated modality), #E44 (media roots), #E47 (private-content canary), #X10 (ffmpeg absent, probe level).
// The probe (duration / PDF page count) and the embedder are injected: no ffmpeg, no sidecar, no model.
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EmbedItem } from "../embedder.js";
import { embedMedia, MediaRootError, MediaToolMissingError, type MediaProbe } from "../media.js";
import { SqliteVectorStore } from "../vector-store.js";
import { FakeEmbedder } from "./helpers/omni-fixtures.js";

const ALL = { text: true, image: true, audio: true, video: true };
const CANARY = "ZX-CANARY-7731";

let dir: string;
let media: string;
let vec: SqliteVectorStore;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "kb-media-"));
  media = join(dir, "media");
  mkdirSync(media, { recursive: true });
  vec = new SqliteVectorStore(join(dir, "kb.db.vec.db"));
});
afterEach(() => {
  vec.close();
  rmSync(dir, { recursive: true, force: true });
});

const touch = (name: string, body = "x") => {
  const p = join(media, name);
  mkdirSync(join(p, ".."), { recursive: true });
  writeFileSync(p, body);
  return p;
};
/** Probe with fixed answers keyed by file basename. */
const probe = (durations: Record<string, number> = {}, pages = 3): MediaProbe & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    duration: async (p) => { calls.push(basename(p)); return durations[basename(p)] ?? 10; },
    pdfPages: async (p) => { calls.push(basename(p)); return pages; },
  };
};
const fileItems = (e: FakeEmbedder) => e.calls.flatMap((c) => c.items).filter((i): i is Extract<EmbedItem, { path: string }> => "path" in i);
const run = (e: FakeEmbedder, p: MediaProbe, extra: Partial<Parameters<typeof embedMedia>[2]> = {}) =>
  embedMedia(vec, e, { dir: media, set: "s1", mediaRoots: [dir], probe: p, ...extra });

describe("windows reach the sidecar (E38, E40)", () => {
  it("audio with a sibling SRT: cue-aligned windows are sent and stored with their start/end seconds", async () => {
    touch("talk.mp3");
    touch("talk.srt", "1\n00:00:00,000 --> 00:00:31,000\nhello\n\n2\n00:00:31,000 --> 00:00:58,000\nthere\n\n3\n00:00:58,000 --> 00:01:35,000\nbye\n");
    const e = new FakeEmbedder("A", 16, { validated: ALL });
    await run(e, probe({ "talk.mp3": 95 }));
    const items = fileItems(e);
    expect(items.map((i) => i.window)).toEqual([{ start: 0, end: 31 }, { start: 31, end: 58 }, { start: 58, end: 95 }]);
    expect(items.every((i) => i.modality === "audio")).toBe(true);
    const metas = vec.list("A", "media").sort((a, b) => a.startS! - b.startS!);
    expect(metas.map((m) => [m.startS, m.endS, m.unitId, m.modality])).toEqual([
      [0, 31, "w:0-31", "audio"], [31, 58, "w:31-58", "audio"], [58, 95, "w:58-95", "audio"],
    ]);
    expect(metas.every((m) => m.root === "s1" && m.mediaSet === "s1")).toBe(true);
  });

  it("audio without SRT uses fixed 30 s windows", async () => {
    touch("a.wav");
    const e = new FakeEmbedder("A", 16, { validated: ALL });
    await run(e, probe({ "a.wav": 95 }));
    expect(fileItems(e).map((i) => i.window)).toEqual([{ start: 0, end: 30 }, { start: 30, end: 60 }, { start: 60, end: 90 }, { start: 90, end: 95 }]);
  });

  it("E40: a 50 s video becomes 4 windows of ≤16 s, each sent with fps 2", async () => {
    touch("clip.mp4");
    const e = new FakeEmbedder("A", 16, { validated: ALL });
    await run(e, probe({ "clip.mp4": 50 }));
    const items = fileItems(e);
    expect(items).toHaveLength(4);
    expect(items.every((i) => i.modality === "video" && i.fps === 2 && i.window!.end - i.window!.start <= 16)).toBe(true);
    expect(items[0].window!.start).toBe(0);
    expect(items[3].window!.end).toBe(50);
  });
});

describe("images and PDFs (E41)", () => {
  it("an image becomes one `img` item labelled with its file name", async () => {
    touch("shots/logo.png");
    const e = new FakeEmbedder("A", 16, { validated: ALL });
    const rep = await run(e, probe());
    const [m] = vec.list("A", "media");
    expect(m).toMatchObject({ unitId: "img", modality: "image", root: "s1", mediaSet: "s1", startS: null, endS: null });
    expect(m.label).toContain("logo.png");
    expect(m.path).toBe(join(media, "shots", "logo.png"));
    expect(rep.items.embedded).toBe(1);
  });

  it("E41: a 3-page PDF becomes 3 items p:1..p:3, labels carry page numbers, raster DPI 150 is passed", async () => {
    touch("doc.pdf");
    const e = new FakeEmbedder("A", 16, { validated: ALL });
    await run(e, probe({}, 3));
    const metas = vec.list("A", "media").sort((a, b) => a.unitId.localeCompare(b.unitId));
    expect(metas.map((m) => m.unitId)).toEqual(["p:1", "p:2", "p:3"]);
    metas.forEach((m, i) => { expect(m.label).toContain(String(i + 1)); expect(m.modality).toBe("pdf-page"); });
    const items = fileItems(e);
    expect(items.map((i) => i.page)).toEqual([1, 2, 3]);
    expect(items.every((i) => i.modality === "pdf-page" && i.dpi === 150)).toBe(true);
  });
});

describe("incremental (E42)", () => {
  it("E42: a rerun over an unchanged directory embeds 0 items (no embed call at all)", async () => {
    touch("a.png"); touch("b.mp3");
    const e = new FakeEmbedder("A", 16, { validated: ALL });
    await run(e, probe());
    const calls = e.calls.length;
    const rep = await run(e, probe());
    expect(e.calls.length).toBe(calls);
    expect(rep.items.embedded).toBe(0);
    expect(rep.files.unchanged).toBe(2);
  });

  it("a changed file is re-embedded and its stale windows are replaced; a deleted file's vectors go", async () => {
    const a = touch("a.mp3");
    touch("gone.png");
    const e = new FakeEmbedder("A", 16, { validated: ALL });
    await run(e, probe({ "a.mp3": 95 }));
    expect(vec.list("A", "media")).toHaveLength(4 + 1);
    rmSync(join(media, "gone.png"));
    writeFileSync(a, "changed content, new size");
    utimesSync(a, new Date(), new Date(Date.now() + 5000));
    const rep = await run(e, probe({ "a.mp3": 40 }));
    const left = vec.list("A", "media");
    expect(left.map((m) => m.unitId).sort()).toEqual(["w:0-30", "w:30-40"]);
    expect(rep.files.embedded).toBe(1);
    expect(rep.items.removed).toBe(4 + 1);
  });

  it("a new window layout (different SRT) counts as a change", async () => {
    touch("a.mp3");
    const e = new FakeEmbedder("A", 16, { validated: ALL });
    await run(e, probe({ "a.mp3": 60 }));
    touch("a.srt", "1\n00:00:00,000 --> 00:00:25,000\nx\n\n2\n00:00:25,000 --> 00:01:00,000\ny\n");
    const rep = await run(e, probe({ "a.mp3": 60 }));
    expect(rep.files.embedded).toBe(1);
  });
});

describe("validation gate (E43)", () => {
  it("E43: video unvalidated → png embedded, mp4 reported skipped-unvalidated and never sent", async () => {
    touch("v.mp4"); touch("p.png");
    const e = new FakeEmbedder("A", 16, { validated: { text: true, image: true, audio: true, video: false } });
    const logs: string[] = [];
    const rep = await run(e, probe(), { log: (l) => logs.push(l) });
    expect(vec.list("A", "media").map((m) => m.modality)).toEqual(["image"]);
    expect(rep.skipped).toEqual([{ path: join(media, "v.mp4"), modality: "video", reason: "skipped-unvalidated" }]);
    expect(rep.files.skippedUnvalidated).toBe(1);
    expect(fileItems(e).some((i) => i.path.endsWith("v.mp4"))).toBe(false);
    expect(logs.join("\n")).toContain("skipped-unvalidated");
  });

  it("a PDF page needs the image validation, not a separate one", async () => {
    touch("d.pdf");
    const e = new FakeEmbedder("A", 16, { validated: { text: true, image: false } });
    const rep = await run(e, probe());
    expect(vec.list("A", "media")).toHaveLength(0);
    expect(rep.skipped[0]).toMatchObject({ modality: "pdf-page", reason: "skipped-unvalidated" });
  });
});

describe("media roots (E44)", () => {
  it("E44: a directory outside omni.mediaRoots throws an error naming the config key; nothing is embedded", async () => {
    touch("a.png");
    const e = new FakeEmbedder("A", 16, { validated: ALL });
    const elsewhere = join(dir, "elsewhere");
    mkdirSync(elsewhere);
    const err = await embedMedia(vec, e, { dir: media, set: "s1", mediaRoots: [elsewhere], probe: probe() }).catch((x) => x);
    expect(err).toBeInstanceOf(MediaRootError);
    expect((err as Error).message).toContain("omni.mediaRoots");
    expect(e.calls).toHaveLength(0);
    expect(e.healthCalls).toBe(0);
  });

  it("no configured roots at all is the same refusal", async () => {
    touch("a.png");
    const err = await embedMedia(vec, new FakeEmbedder("A", 16, { validated: ALL }), { dir: media, set: "s1", mediaRoots: [], probe: probe() }).catch((x) => x);
    expect(err).toBeInstanceOf(MediaRootError);
  });

  it("a symlink pointing out of the root does not satisfy the check", async () => {
    const { symlinkSync } = await import("node:fs");
    const outside = join(dir, "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "a.png"), "x");
    const root = join(dir, "root");
    mkdirSync(root);
    symlinkSync(outside, join(root, "link"));
    const err = await embedMedia(vec, new FakeEmbedder("A", 16, { validated: ALL }), { dir: join(root, "link"), set: "s1", mediaRoots: [root], probe: probe() }).catch((x) => x);
    expect(err).toBeInstanceOf(MediaRootError);
  });
});

describe("private content stays out of logs (E47)", () => {
  it("E47: an SRT carrying a canary never reaches the log or console; logs carry counts and timings", async () => {
    touch("talk.mp3");
    touch("talk.srt", `1\n00:00:00,000 --> 00:00:31,000\nthe secret is ${CANARY}\n\n2\n00:00:31,000 --> 00:01:00,000\nmore\n`);
    const logs: string[] = [];
    const spies = (["log", "error", "warn", "info", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { logs.push(a.join(" ")); }));
    try {
      const e = new FakeEmbedder("A", 16, { validated: ALL });
      await run(e, probe({ "talk.mp3": 60 }), { log: (l) => logs.push(l) });
      // the embed request itself carries paths/windows only, never transcript text
      expect(JSON.stringify(e.calls)).not.toContain(CANARY);
    } finally {
      for (const s of spies) s.mockRestore();
    }
    const all = logs.join("\n");
    expect(all).not.toContain(CANARY);
    expect(all).toMatch(/\d+ embedded/);
    expect(all).toMatch(/\d+ ?ms/);
  });
});

describe("failures (X10, probe level)", () => {
  it("X10: the probe tool is missing → the audio file fails with a doctor hint, the image is still embedded, the report counts the failure", async () => {
    touch("p.png"); touch("s.mp3");
    const missing: MediaProbe = {
      duration: async () => { throw new MediaToolMissingError("ffprobe"); },
      pdfPages: async () => 1,
    };
    const logs: string[] = [];
    const rep = await run(new FakeEmbedder("A", 16, { validated: ALL }), missing, { log: (l) => logs.push(l) });
    expect(vec.list("A", "media").map((m) => m.modality)).toEqual(["image"]);
    expect(rep.files.failed).toBe(1);
    expect(rep.failures[0].path).toBe(join(media, "s.mp3"));
    expect(rep.failures[0].error).toContain("pi-omni-embed doctor");
    expect(logs.join("\n")).toContain("pi-omni-embed doctor");
  });

  it("an embed failure of one file does not stop the others; a sidecar that is unreachable aborts the run", async () => {
    touch("a.png"); touch("b.png");
    const e = new FakeEmbedder("A", 16, { validated: ALL, failOnCall: 1 });
    const rep = await run(e, probe());
    expect(rep.files.failed).toBe(1);
    expect(rep.files.embedded).toBe(1);
    expect(vec.list("A", "media")).toHaveLength(1);
  });

  it("an unreachable embedding service stops the run instead of failing every file", async () => {
    touch("a.png");
    const e = new FakeEmbedder("A", 16, { validated: ALL });
    e.health = async () => { throw new (await import("../embedder.js")).EmbedderError("unreachable", "no sidecar"); };
    await expect(run(e, probe())).rejects.toThrow(/no sidecar/);
  });
});
