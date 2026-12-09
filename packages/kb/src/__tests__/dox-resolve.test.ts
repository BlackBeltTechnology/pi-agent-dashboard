// Transactional stale-row resolve: validation, lint-guarded apply, locked ack of fully resolved targets.
// See change: redesign-kb-folder-page-and-stale-resolver (test-plan #E21–#E24, #X9).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../staleness.js", async (orig) => {
  const real = await orig<typeof import("../staleness.js")>();
  return { ...real, withStalenessLock: vi.fn(real.withStalenessLock) };
});

import { type Decision, resolveDecisions } from "../dox-triage.js";
import { readStaleness, withStalenessLock } from "../staleness.js";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const HEADER = "# DOX\n\n| File | Purpose |\n|------|---------|\n";

let root: string;
let cwd: string;
let sidecar: string;

const write = (rel: string, text: string) => {
  mkdirSync(join(cwd, rel, ".."), { recursive: true });
  writeFileSync(join(cwd, rel), text);
};
const read = (rel: string) => readFileSync(join(cwd, rel), "utf8");
const agents = (...rows: [string, string][]) => HEADER + rows.map(([p, d]) => `| \`${p}\` | ${d} |\n`).join("");

/** Source files acked at an OLD hash, then edited: every row documenting them is stale. */
function stale(...files: string[]): void {
  const acked: Record<string, { sha256: string }> = {};
  for (const f of files) {
    write(f, `export const ${f.replace(/\W/g, "_")} = 2;\n`);
    acked[f] = { sha256: sha(`old ${f}`) };
  }
  mkdirSync(join(cwd, ".pi", "dashboard", "kb"), { recursive: true });
  writeFileSync(sidecar, JSON.stringify({ version: 2, files: acked }));
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "dox-resolve-"));
  cwd = join(root, "proj");
  mkdirSync(cwd);
  sidecar = join(cwd, ".pi", "dashboard", "kb", "dox-staleness.json");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const rewrite = (agentsFile: string, row: string, purpose?: string): Decision => ({ agentsFile, row, verdict: "REWRITE", purpose });

describe("resolveDecisions: decision table (E21)", () => {
  it("reports rewritten / kept / unchanged / skipped reasons exactly and opens nothing outside cwd", () => {
    const files = ["valid.ts", "keep.ts", "nopurpose.ts", "equal.ts", "pipe.ts", "len301.ts", "len300.ts", "link.ts", "html.ts"];
    stale(...files);
    write("AGENTS.md", agents(...files.map((f): [string, string] => [f, `Old ${f}.`])));
    // A stale-looking sibling OUTSIDE cwd that must stay untouched.
    mkdirSync(join(root, "x"));
    const outside = join(root, "x", "AGENTS.md");
    writeFileSync(outside, agents(["a.ts", "Outside."]));
    utimesSync(outside, 1_000_000, 1_000_000);
    const outsideBefore = readFileSync(outside, "utf8");

    const r = resolveDecisions({
      cwd,
      write: true,
      decisions: [
        rewrite("AGENTS.md", "valid.ts", "Brand new purpose."),
        { agentsFile: "AGENTS.md", row: "keep.ts", verdict: "KEEP" },
        rewrite("AGENTS.md", "nopurpose.ts"),
        rewrite("AGENTS.md", "equal.ts", "Old equal.ts."),
        rewrite("AGENTS.md", "ghost.ts", "No such row."),
        rewrite("../x/AGENTS.md", "a.ts", "Escape."),
        rewrite("AGENTS.md", "pipe.ts", "a | b"),
        rewrite("AGENTS.md", "len301.ts", "x".repeat(301)),
        rewrite("AGENTS.md", "len300.ts", "y".repeat(300)),
        rewrite("AGENTS.md", "link.ts", "See [docs](https://example.com)."),
        rewrite("AGENTS.md", "html.ts", "Has <b>bold</b>."),
      ],
    });

    expect(r.rewritten.map((x) => x.row)).toEqual(["valid.ts", "len300.ts"]);
    expect(r.rewritten[0]).toMatchObject({ from: "Old valid.ts.", to: "Brand new purpose." });
    expect(r.kept.map((x) => x.row)).toEqual(["keep.ts"]);
    expect(r.unchanged.map((x) => x.row)).toEqual(["equal.ts"]);
    expect(r.skipped.map((x) => [x.row, x.reason])).toEqual([
      ["nopurpose.ts", "missing-purpose"],
      ["ghost.ts", "unknown-row"],
      ["a.ts", "outside-cwd"],
      ["pipe.ts", "invalid-purpose"],
      ["len301.ts", "invalid-purpose"],
      ["link.ts", "invalid-purpose"],
      ["html.ts", "invalid-purpose"],
    ]);
    expect(r.acked.sort()).toEqual(["equal.ts", "keep.ts", "len300.ts", "valid.ts"]);

    const md = read("AGENTS.md");
    expect(md).toContain("| `valid.ts` | Brand new purpose. |");
    expect(md).toContain(`| \`len300.ts\` | ${"y".repeat(300)} |`);
    expect(md).toContain("| `pipe.ts` | Old pipe.ts. |"); // rejected decisions change nothing
    expect(readFileSync(outside, "utf8")).toBe(outsideBefore);
    expect(statSync(outside).mtimeMs).toBe(1_000_000_000);

    const map = readStaleness(sidecar);
    expect(map["valid.ts"]?.sha256).toBe(sha(read("valid.ts")));
    expect(map["nopurpose.ts"]?.sha256).toBe(sha("old nopurpose.ts")); // not acked
    expect(existsSync(`${sidecar}.lock`)).toBe(false);
  });

  it("skips a second decision for the same row", () => {
    stale("a.ts");
    write("AGENTS.md", agents(["a.ts", "Old."]));
    const r = resolveDecisions({ cwd, write: true, decisions: [rewrite("AGENTS.md", "a.ts", "First."), rewrite("AGENTS.md", "a.ts", "Second.")] });
    expect(r.rewritten).toHaveLength(1);
    expect(r.skipped.map((x) => x.reason)).toEqual(["duplicate-decision"]);
    expect(read("AGENTS.md")).toContain("| `a.ts` | First. |");
  });
});

describe("resolveDecisions: shared target (E22)", () => {
  it("does not ack a target while another stale row on it is unresolved", () => {
    stale("lib/shared.ts");
    write("AGENTS.md", agents(["lib/shared.ts", "Root row."]));
    write("lib/AGENTS.md", agents(["shared.ts", "Dir row."]));
    const before = readFileSync(sidecar, "utf8");

    const r = resolveDecisions({
      cwd,
      write: true,
      decisions: [{ agentsFile: "AGENTS.md", row: "lib/shared.ts", verdict: "KEEP" }, rewrite("lib/AGENTS.md", "shared.ts")],
    });

    expect(r.kept).toHaveLength(1);
    expect(r.skipped.map((x) => x.reason)).toEqual(["missing-purpose"]);
    expect(r.acked).toEqual([]);
    expect(readFileSync(sidecar, "utf8")).toBe(before);
  });
});

describe("resolveDecisions: lint regression (E23)", () => {
  it("restores the exact pre-run bytes (user edit kept) and acks none of its targets", () => {
    stale("a.ts", "b.ts");
    mkdirSync(join(cwd, "docs"));
    write("docs/real.md", "# real\n");
    // `<!-- uncommitted user edit -->` is bytes the rewrite must not lose on restore.
    write("AGENTS.md", `${agents(["a.ts", "Old a."], ["b.ts", "Old b."])}\n<!-- uncommitted user edit -->\n`);
    const pre = readFileSync(join(cwd, "AGENTS.md"));
    const before = readFileSync(sidecar, "utf8");

    const r = resolveDecisions({
      cwd,
      write: true,
      decisions: [rewrite("AGENTS.md", "a.ts", "Now cites `docs/ghost.md`."), { agentsFile: "AGENTS.md", row: "b.ts", verdict: "KEEP" }],
    });

    expect(readFileSync(join(cwd, "AGENTS.md")).equals(pre)).toBe(true);
    expect(r.skipped.map((x) => [x.row, x.reason])).toEqual([
      ["a.ts", "lint-regression"],
      ["b.ts", "lint-regression"],
    ]);
    expect(r.rewritten).toEqual([]);
    expect(r.acked).toEqual([]);
    expect(readFileSync(sidecar, "utf8")).toBe(before);
  });
});

describe("resolveDecisions: dry run (E24)", () => {
  it("reports the same shape and changes nothing", () => {
    stale("a.ts", "b.ts", "c.ts");
    write("AGENTS.md", agents(["a.ts", "Old a."], ["b.ts", "Old b."], ["c.ts", "Old c."]));
    utimesSync(join(cwd, "AGENTS.md"), 1_000_000, 1_000_000);
    utimesSync(sidecar, 1_000_000, 1_000_000);
    const decisions: Decision[] = [rewrite("AGENTS.md", "a.ts", "New a."), { agentsFile: "AGENTS.md", row: "b.ts", verdict: "KEEP" }, rewrite("AGENTS.md", "c.ts")];
    const snapshot = () => ({ md: read("AGENTS.md"), side: readFileSync(sidecar, "utf8"), mt: [statSync(join(cwd, "AGENTS.md")).mtimeMs, statSync(sidecar).mtimeMs], ls: readdirSync(join(cwd, ".pi", "dashboard", "kb")) });
    const before = snapshot();

    const dry = resolveDecisions({ cwd, decisions, write: false });

    expect(snapshot()).toEqual(before);
    expect(Object.keys(dry).sort()).toEqual(["acked", "kept", "rewritten", "skipped", "unchanged"]);
    expect(dry.rewritten.map((x) => x.row)).toEqual(["a.ts"]);
    expect(dry.kept.map((x) => x.row)).toEqual(["b.ts"]);
    expect(dry.skipped.map((x) => x.reason)).toEqual(["missing-purpose"]);
    expect(dry.acked.sort()).toEqual(["a.ts", "b.ts"]);

    const wet = resolveDecisions({ cwd, decisions, write: true });
    expect({ ...wet, acked: wet.acked.sort() }).toEqual({ ...dry, acked: dry.acked.sort() });
  });
});

describe("resolveDecisions: killed before the ack phase (X9)", () => {
  it("leaves rewritten rows stale and the staleness file valid JSON", () => {
    stale("a.ts");
    write("AGENTS.md", agents(["a.ts", "Old a."]));
    const before = readFileSync(sidecar, "utf8");
    vi.mocked(withStalenessLock).mockImplementationOnce(() => {
      throw new Error("killed before the ack phase");
    });

    expect(() => resolveDecisions({ cwd, write: true, decisions: [rewrite("AGENTS.md", "a.ts", "New a.")] })).toThrow(/killed/);

    expect(read("AGENTS.md")).toContain("| `a.ts` | New a. |"); // the rewrite landed
    expect(readFileSync(sidecar, "utf8")).toBe(before); // never torn, never acked
    expect(readStaleness(sidecar)["a.ts"]?.sha256).toBe(sha("old a.ts"));
    // inspect: the row is still reported stale by a fresh resolve
    const again = resolveDecisions({ cwd, write: false, decisions: [{ agentsFile: "AGENTS.md", row: "a.ts", verdict: "KEEP" }] });
    expect(again.kept).toHaveLength(1);
  });
});
