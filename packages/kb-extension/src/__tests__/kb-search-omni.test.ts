// `kb_search` stays lexical when omni is enabled — change: add-omni-embedding-retrieval,
// test-plan #E36 (model-facing tools unchanged; no `omni_search` tool; media vectors never leak
// into the tool's pages). Exemplar: kb-search-tool.test.ts.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteVectorStore, vecDbPath } from "@blackbelt-technology/pi-dashboard-kb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import kbExtension from "../extension.js";

type Tool = {
  name: string;
  execute: (id: string, params: Record<string, unknown>, signal: undefined, onUpdate: undefined, ctx: { cwd: string }) => Promise<{ content: { type: string; text: string }[] }>;
};

function loadTools(): Map<string, Tool> {
  const tools = new Map<string, Tool>();
  const pi = { registerTool: (t: Tool) => tools.set(t.name, t), on: () => {} } as unknown as Parameters<typeof kbExtension>[0];
  kbExtension(pi);
  return tools;
}

const QUERIES = [
  "tunnel gateway", "session persistence", "websocket bridge", "extension reload", "terminal pty", "docker harness", "oauth login", "flow editor",
  "kb index", "theme tokens", "zrok share", "pool server", "marker3", "guide overview", "metrics usage", "retries failures", "subsystem number",
  "requests component", "variant 5 marker5", "how does the bridge work",
];
const TOPICS = ["tunnel gateway", "session persistence", "websocket bridge", "extension reload", "terminal pty", "docker harness", "oauth login", "flow editor"];

/** Temp project; `omni` = extra config block. Same docs every time, so two projects answer identically. */
function project(omni?: object): string {
  const dir = mkdtempSync(join(tmpdir(), "kb-omni-tool-"));
  mkdirSync(join(dir, ".pi", "dashboard", "kb"), { recursive: true });
  writeFileSync(
    join(dir, ".pi", "dashboard", "knowledge_base.json"),
    JSON.stringify({ sources: [{ kind: "filesystem", ref: "docs", priority: 5 }], dbPath: ".pi/dashboard/kb/index.db", ...(omni ? { omni } : {}) }),
  );
  mkdirSync(join(dir, "docs"), { recursive: true });
  TOPICS.forEach((t, i) => {
    writeFileSync(
      join(dir, "docs", `topic-${i}.md`),
      `# ${t} guide ${i}\n\nOverview of the ${t} subsystem number ${i} marker${i}. It explains how the ${t} works in enough detail to clear the merge threshold of the chunker comfortably.\n\n## Details of ${t} ${i}\n\nThe ${t} component handles requests, retries failures and reports metrics about ${t} usage over time, variant ${i} marker${i}.\n`,
    );
  });
  return dir;
}

let plain: string;
let omni: string;
let spawnLog: string;

beforeAll(() => {
  plain = project();
  spawnLog = join(plain, "spawned.log");
  writeFileSync(join(plain, "spy.mjs"), `import { appendFileSync } from "node:fs"; appendFileSync(${JSON.stringify(spawnLog)}, "spawned\\n");`);
  omni = project({ enabled: true, sidecarCommand: `${process.execPath} ${join(plain, "spy.mjs")}` });
  // media vectors in the omni project's vector plane (what `kb embed --media` would have written)
  const vs = new SqliteVectorStore(vecDbPath(join(omni, ".pi", "dashboard", "kb", "index.db")));
  const v = new Float32Array(8).fill(0.35);
  vs.upsert([
    { model: "ATH-MaaS/Ovis-Omni-Embedding-3B", unit: "media", root: "meetings", path: "standup.mp3", unitId: "w:0-30", modality: "audio", mediaSet: "meetings", startS: 0, endS: 30, contentHash: "h", vec: v },
    { model: "ATH-MaaS/Ovis-Omni-Embedding-3B", unit: "media", root: "meetings", path: "diagram.png", unitId: "img", modality: "image", mediaSet: "meetings", contentHash: "h", vec: v },
  ]);
  vs.close();
});
afterAll(() => {
  rmSync(plain, { recursive: true, force: true });
  rmSync(omni, { recursive: true, force: true });
});

describe("E36: kb_search with omni.enabled and media vectors present", () => {
  it("20 queries return output identical to the lexical project; every hit is a .md; the sidecar is never started", async () => {
    const lexicalTools = loadTools();
    const omniTools = loadTools();
    for (const format of ["json", "condensed"]) {
      for (const q of QUERIES) {
        const a = await lexicalTools.get("kb_search")!.execute("id", { query: q, format }, undefined, undefined, { cwd: plain });
        const b = await omniTools.get("kb_search")!.execute("id", { query: q, format }, undefined, undefined, { cwd: omni });
        expect(b.content[0].text, `${format}: ${q}`).toBe(a.content[0].text);
        if (format === "json") for (const h of JSON.parse(b.content[0].text) as { path: string }[]) expect(h.path).toMatch(/\.md$/);
      }
    }
    expect(existsSync(spawnLog)).toBe(false);
  });

  it("the registered tool list has no omni_search (or any omni-named tool)", () => {
    const names = [...loadTools().keys()].sort();
    expect(names).not.toContain("omni_search");
    expect(names.some((n) => /omni/i.test(n))).toBe(false);
  });
});
