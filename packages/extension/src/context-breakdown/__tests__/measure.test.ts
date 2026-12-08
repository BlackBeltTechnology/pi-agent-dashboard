/**
 * measureSystemMessage — blocks partition, items, categories, home shortening.
 * test-plan #E1 #E2 #E3 #E8 #E9 #E10 #E11 #E12 #E13 #E14 #E15.
 * See change: add-context-breakdown-view.
 */
import { describe, expect, it } from "vitest";
import { measureSystemMessage, type MeasureInput } from "../measure.js";

const a = (n: number, ch = "x") => ch.repeat(n);

function base(over: Partial<MeasureInput> = {}): MeasureInput {
  return { rendered: "", content: "", sections: {}, tools: [], contextFiles: [], skills: [], homedir: "/Users/robson", ...over };
}

const NINE = {
  preamble: a(1000), tools: a(500), rules: a(300), docs: a(200), addendum: a(100),
  project_context: a(17200), skills: a(12000), cwd: a(50), dashboard_session: a(80),
};
const joined = Object.values(NINE).join("\n\n");

describe("#E1 blocks partition", () => {
  it("7 section blocks + exactly one other; no content block", () => {
    const r = measureSystemMessage(base({ rendered: joined, sections: NINE }));
    expect(joined.length).toBe(31446);
    const sec = r.systemBlocks.filter((b) => b.kind === "section").map((b) => b.label);
    expect(sec).toEqual(["preamble", "tools", "rules", "docs", "addendum", "cwd", "dashboard_session"]);
    expect(r.systemBlocks.filter((b) => b.kind === "other")).toEqual([{ label: "other", kind: "other", chars: 16 }]);
    expect(r.systemBlocks.some((b) => b.kind === "content")).toBe(false);
    const sum = r.systemBlocks.reduce((s, b) => s + b.chars, 0);
    expect(sum + 17200 + 12000).toBe(31446);
  });
});

describe("#E2 content block", () => {
  it("non-empty content → one content block, other absorbs separator", () => {
    const rendered = `BASE\n\n${joined}`;
    const r = measureSystemMessage(base({ rendered, content: "BASE", sections: NINE }));
    const c = r.systemBlocks.filter((b) => b.kind === "content");
    expect(c).toHaveLength(1);
    expect(c[0]!.chars).toBe(4);
    expect(r.systemBlocks.find((b) => b.kind === "other")!.chars).toBe(18);
    expect(r.systemBlocks.reduce((s, b) => s + b.chars, 0) + 17200 + 12000).toBe(rendered.length);
  });
});

describe("#E3 blocks carry kind", () => {
  it("extension sections named other/content do not collide", () => {
    const sections = { other: a(40), content: a(30) };
    const r = measureSystemMessage(base({ rendered: `${a(40)}\n\n${a(30)}`, sections }));
    const others = r.systemBlocks.filter((b) => b.label === "other");
    expect(others.map((b) => [b.kind, b.chars]).sort()).toEqual([["other", 2], ["section", 40]]);
    expect(r.systemBlocks.filter((b) => b.label === "content")).toEqual([{ label: "content", kind: "section", chars: 30 }]);
    expect(r.systemBlocks.some((b) => b.kind === "content")).toBe(false);
  });
});

describe("#E8 skill item size", () => {
  it("name + description + filePath; no text on the wire", () => {
    const description = `SECRET-SKILL-DESC${a(83)}`;
    expect(description.length).toBe(100);
    const r = measureSystemMessage(base({ skills: [{ name: "kb", description, filePath: a(40) }] }));
    expect(r.skills).toEqual([{ name: "kb", chars: 142 }]);
    expect(JSON.stringify(r)).not.toContain("SECRET-SKILL-DESC");
  });
});

describe("#E9 category covers items", () => {
  it("tools chars ≥ Σ items", () => {
    const tools = [{ name: "a" }, { name: "b" }];
    const r = measureSystemMessage(base({ tools }));
    expect(r.tools.map((t) => t.chars)).toEqual([12, 12]);
    expect(r.chars.tools).toBe(27);
  });
});

describe("#E10 no tools", () => {
  it("category 0, not 2", () => {
    const r = measureSystemMessage(base({ tools: [] }));
    expect(r.chars.tools).toBe(0);
    expect(r.tools).toEqual([]);
    expect(r.counts.tools).toBe(0);
  });
});

describe("#E11 multi-byte characters", () => {
  it("chars are UTF-16 lengths, not bytes", () => {
    const A = `≈→${a(998)}`;
    const B = "😀".repeat(500);
    expect(Buffer.byteLength(A)).toBe(1004);
    const r = measureSystemMessage(base({ contextFiles: [{ path: "/a", content: A }, { path: "/b", content: B }] }));
    expect(r.contextFiles.map((f) => f.chars)).toEqual([1000, 1000]);
  });
});

describe("#E12 categories sum to the baseline", () => {
  it("systemPrompt = rendered − project_context − skills", () => {
    const sections = { preamble: a(7200 - 0), project_context: a(17200), skills: a(12000) };
    const rendered = a(36400);
    const nameLen = 125600 - JSON.stringify([{ name: "" }]).length;
    const r = measureSystemMessage(base({ rendered, sections, tools: [{ name: a(nameLen) }] }));
    expect(r.chars).toEqual({ systemPrompt: 7200, projectContext: 17200, skills: 12000, tools: 125600 });
  });
});

describe("#E13 home shortened", () => {
  it("~ replaces home; home absent from output", () => {
    const r = measureSystemMessage(base({ contextFiles: [{ path: "/Users/robson/Project/AGENTS.md", content: "x" }] }));
    expect(r.contextFiles[0]!.path).toBe("~/Project/AGENTS.md");
    expect(JSON.stringify(r)).not.toContain("/Users/robson");
  });
});

describe("#E14 home prefix boundary", () => {
  it("sibling dirs sharing the prefix are untouched", () => {
    const paths = ["/Users/robsonX/AGENTS.md", "/Users/robson/AGENTS.md", "/etc/AGENTS.md"];
    const r = measureSystemMessage(base({ contextFiles: paths.map((path) => ({ path, content: "" })) }));
    expect(r.contextFiles.map((f) => f.path)).toEqual(["/Users/robsonX/AGENTS.md", "~/AGENTS.md", "/etc/AGENTS.md"]);
  });
});

describe("#E15 windows home", () => {
  it("case-insensitive prefix, backslashes → /", () => {
    const paths = ["c:\\users\\robson\\Project\\AGENTS.md", "C:\\Users\\robson\\Project\\AGENTS.md", "C:\\Users\\robsonX\\AGENTS.md"];
    const r = measureSystemMessage(base({ homedir: "C:\\Users\\robson", platform: "win32", contextFiles: paths.map((path) => ({ path, content: "" })) }));
    const out = r.contextFiles.map((f) => f.path);
    expect(out[0]).toBe("~/Project/AGENTS.md");
    expect(out[1]).toBe("~/Project/AGENTS.md");
    expect(out[2]).not.toContain("~");
    const s = JSON.stringify(r);
    expect(s).not.toContain("c:\\\\users\\\\robson\\\\");
    expect(s).not.toContain("C:\\\\Users\\\\robson\\\\");
  });
});
