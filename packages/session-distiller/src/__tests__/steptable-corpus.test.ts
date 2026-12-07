// Determinism over the COMMITTED frozen fixture corpus (#X6) and the cold-pass RSS bound (#P1).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LARGEST_SESSION_BYTES, LARGEST_SESSION_PEAK_RSS_BYTES, PEAK_RSS_BOUND_BYTES, runStepTable } from "../steptable.js";
import { REPO } from "./helpers/steptable-fixtures.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const CORPUS = path.join(here, "fixtures", "steptable-corpus");
const sha = (p: string): string => createHash("sha256").update(readFileSync(p)).digest("hex");

const runCorpus = (out: string) =>
  runStepTable({ sessionsRoot: path.join(CORPUS, "sessions"), outDir: out, repoRoot: REPO, armsDir: path.join(CORPUS, "arms"), minToolCalls: 0 });

describe("#X6 determinism over the frozen fixture corpus", () => {
  it("two runs in fresh directories are byte-identical to each other AND to the committed hashes", () => {
    const a = mkdtempSync(path.join(tmpdir(), "st-a-"));
    const b = mkdtempSync(path.join(tmpdir(), "st-b-"));
    try {
      const ra = runCorpus(a);
      runCorpus(b);
      for (const f of ["steps.jsonl", "episodes.jsonl"]) expect(sha(path.join(a, f))).toBe(sha(path.join(b, f)));
      const expected = JSON.parse(readFileSync(path.join(CORPUS, "expected.json"), "utf8")) as Record<string, string | number>;
      const actual = {
        extractorVersion: ra.extractorVersion,
        steps: sha(path.join(a, "steps.jsonl")),
        episodes: sha(path.join(a, "episodes.jsonl")),
        stepRows: ra.steps,
        episodeRows: ra.episodes,
        included: ra.included,
        harnessExcluded: ra.excluded.harness,
        foreign: ra.excluded.foreign,
      };
      // On a deliberate change (extractor logic / constants / schema): bump FEATURE_SCHEMA_VERSION and paste `actual`.
      expect(actual, `committed expected.json must equal ${JSON.stringify(actual)}`).toEqual(expected);
    } finally {
      rmSync(a, { recursive: true, force: true });
      rmSync(b, { recursive: true, force: true });
    }
  });

  it("the corpus exercises the interesting channels (so the hash is not vacuous)", () => {
    const out = mkdtempSync(path.join(tmpdir(), "st-c-"));
    try {
      runCorpus(out);
      const rows = readFileSync(path.join(out, "steps.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
      const has = (k: string, v: unknown) => rows.some((r) => r[k] === v);
      expect(has("labelSource", "log-reread")).toBe(true);
      expect(has("testVerdict", "unobservable")).toBe(true);
      expect(has("harnessArm", "arms.calibration:A+arms:A")).toBe(true);
      expect(has("errorFieldPresent", false)).toBe(true);
      expect(has("kbBeforeGrep", "kb-first")).toBe(true);
      expect(has("model", "gpt-5.5")).toBe(true);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});

/** One deliberately large in-scope session, sized to ≈ the real largest session the bound was measured on. */
function writeLargeSession(file: string, bytes: number): void {
  const lines: string[] = [JSON.stringify({ type: "session", id: "large-1", cwd: REPO, timestamp: "2026-07-01T10:00:00.000Z", version: 3 })];
  const chunk = "x".repeat(100 * 1024);
  let size = lines[0].length;
  for (let i = 0; size < bytes; i++) {
    const id = `c${i}`;
    lines.push(JSON.stringify({ type: "message", id: `a${i}`, timestamp: "2026-07-01T10:00:01.000Z", message: { role: "assistant", content: [{ type: "toolCall", id, name: "bash", arguments: { command: `ls ${i}` } }] } }));
    lines.push(JSON.stringify({ type: "message", id: `r${i}`, timestamp: "2026-07-01T10:00:02.000Z", message: { role: "toolResult", toolCallId: id, toolName: "bash", isError: false, content: [{ type: "text", text: chunk }] } }));
    size += lines[lines.length - 1].length + lines[lines.length - 2].length + 2;
  }
  writeFileSync(file, `${lines.join("\n")}\n`);
}

describe("#P1 bounded cold-pass cost", () => {
  it("a child process extracting a session sized ≈ the real largest stays within PEAK_RSS_BOUND_BYTES (2 × M)", () => {
    expect(LARGEST_SESSION_PEAK_RSS_BYTES).toBeGreaterThan(0); // M is recorded (task 9.2a), not assumed
    expect(PEAK_RSS_BOUND_BYTES).toBe(2 * LARGEST_SESSION_PEAK_RSS_BYTES);
    const dir = mkdtempSync(path.join(tmpdir(), "st-p1-"));
    try {
      mkdirSync(path.join(dir, "s", "d"), { recursive: true });
      const big = path.join(dir, "s", "d", "2026-07-01T10-00-00-000Z_large.jsonl");
      writeLargeSession(big, LARGEST_SESSION_BYTES);
      // sized relative to M, not trivially small — otherwise 2 × M is never approached and the test passes vacuously
      expect(statSync(big).size).toBeGreaterThan(0.9 * LARGEST_SESSION_BYTES);
      const arms = path.join(dir, "arms");
      mkdirSync(arms);
      writeFileSync(path.join(arms, "arms.json"), JSON.stringify({ A: REPO }));
      const cli = path.join(here, "..", "main.ts");
      const res = spawnSync(
        process.execPath,
        ["--import", "tsx", cli, "--step-table", "--apply", "--json", "--repo-root", REPO, "--arms-dir", arms, "--sessions-root", path.join(dir, "s"), "--out", path.join(dir, "out")],
        { cwd: path.join(here, "..", ".."), encoding: "utf8", maxBuffer: 1 << 24 },
      );
      expect(res.status, res.stderr).toBe(0);
      const out = JSON.parse(res.stdout) as { peakRssBytes: number; included: number; bytesRead: number };
      expect(out.included).toBe(1);
      expect(out.bytesRead).toBeGreaterThan(0.9 * LARGEST_SESSION_BYTES);
      expect(out.peakRssBytes).toBeLessThanOrEqual(PEAK_RSS_BOUND_BYTES);
      expect(existsSync(path.join(dir, "out", "report.md"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
