/**
 * Bounds helper — string cap, list caps + fold, 64 KiB UTF-8 fold.
 * test-plan #E16 #E17 #E18 #E19 #E20 #E21 #E22.
 * See change: add-context-breakdown-view.
 */
import { describe, expect, it } from "vitest";
import type { ContextBreakdownMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { isValidContextBreakdown } from "@blackbelt-technology/pi-dashboard-shared/context-breakdown.js";
import { applyBounds, boundString } from "../bounds.js";

type Tool = ContextBreakdownMessage["tools"][number];
type Skill = ContextBreakdownMessage["skills"][number];

function msg(over: Partial<ContextBreakdownMessage> = {}): ContextBreakdownMessage {
  return {
    type: "context_breakdown", sessionId: "S-A", measuredAt: 1000,
    chars: { systemPrompt: 1, tools: 1, projectContext: 1, skills: 1 },
    counts: { tools: 0, contextFiles: 0, skills: 0 },
    tools: [], contextFiles: [], skills: [],
    systemBlocks: [{ label: "other", kind: "other", chars: 3 }],
    ...over,
  };
}
const tools = (n: number, name = (i: number) => `t${i}`): Tool[] =>
  Array.from({ length: n }, (_, i) => ({ name: name(i), kind: "extension", chars: 10 + i }));
const skills = (n: number): Skill[] => Array.from({ length: n }, (_, i) => ({ name: `s${i}`, chars: 5 + i }));
const sum = (l: { chars: number }[]) => l.reduce((s, e) => s + e.chars, 0);
const bytes = (m: unknown) => Buffer.byteLength(JSON.stringify(m), "utf8");

describe("#E16 strings ≤ 200", () => {
  it("199/200 unchanged; 201 truncated keeping first 199", () => {
    const s = (n: number) => "n".repeat(n - 1) + "Z".repeat(1);
    const names = [s(199), s(200), s(201)];
    const out = applyBounds(msg({
      tools: names.map((name) => ({ name, kind: "unknown", chars: 1 })),
      contextFiles: [{ path: s(201), chars: 1 }],
      systemBlocks: [{ label: s(201), kind: "section", chars: 1 }, { label: "other", kind: "other", chars: 0 }],
    }));
    expect(out.tools[0]!.name).toBe(names[0]);
    expect(out.tools[1]!.name).toBe(names[1]);
    for (const v of [out.tools[2]!.name, out.contextFiles[0]!.path, out.systemBlocks[0]!.label]) {
      expect(v.length).toBeLessThanOrEqual(200);
      expect(v.slice(0, 199)).toBe(s(201).slice(0, 199));
    }
  });
});

describe("#E17 tools cap", () => {
  it.each([299, 300])("%i tools: no fold", (n) => {
    const out = applyBounds(msg({ tools: tools(n) }));
    expect(out.tools).toHaveLength(n);
    expect(out.tools.some((t) => t.folded)).toBe(false);
  });
  it("301 tools: 300 entries, last folded (+2 more), chars preserved", () => {
    const input = tools(301);
    const out = applyBounds(msg({ tools: input, counts: { tools: 301, contextFiles: 0, skills: 0 } }));
    expect(out.tools).toHaveLength(300);
    expect(out.tools[299]).toMatchObject({ name: "(+2 more)", folded: true, kind: "unknown" });
    expect(out.counts.tools).toBe(301);
    expect(sum(out.tools)).toBe(sum(input));
  });
});

describe("#E18 skills fold", () => {
  it.each([[299, 299], [300, 300]])("%i → %i, no fold", (n, len) => {
    const out = applyBounds(msg({ skills: skills(n) }));
    expect(out.skills).toHaveLength(len);
    expect(out.skills.some((s) => s.folded)).toBe(false);
  });
  it.each([[301, "(+2 more)"], [450, "(+151 more)"]])("%i → 300, last %s", (n, label) => {
    const input = skills(n);
    const out = applyBounds(msg({ skills: input, counts: { tools: 0, contextFiles: 0, skills: n } }));
    expect(out.skills).toHaveLength(300);
    expect(out.skills[299]).toMatchObject({ name: label, folded: true });
    expect(out.counts.skills).toBe(n);
    expect(sum(out.skills)).toBe(sum(input));
  });
});

describe("#E19 contextFiles cap", () => {
  const files = (n: number) => Array.from({ length: n }, (_, i) => ({ path: `/f${i}`, chars: i + 1 }));
  it.each([49, 50])("%i: no fold", (n) => {
    const out = applyBounds(msg({ contextFiles: files(n) }));
    expect(out.contextFiles).toHaveLength(n);
    expect(out.contextFiles.some((f) => f.folded)).toBe(false);
  });
  it("51: 50 entries, last (+2 more)", () => {
    const out = applyBounds(msg({ contextFiles: files(51), counts: { tools: 0, contextFiles: 51, skills: 0 } }));
    expect(out.contextFiles).toHaveLength(50);
    expect(out.contextFiles[49]).toMatchObject({ path: "(+2 more)", folded: true });
    expect(out.counts.contextFiles).toBe(51);
  });
});

describe("#E20 systemBlocks cap", () => {
  const blocks = (n: number) => [
    ...Array.from({ length: n - 1 }, (_, i) => ({ label: `sec${i}`, kind: "section" as const, chars: i + 1 })),
    { label: "other", kind: "other" as const, chars: 1 },
  ];
  it.each([49, 50])("%i: no fold", (n) => {
    const out = applyBounds(msg({ systemBlocks: blocks(n) }));
    expect(out.systemBlocks).toHaveLength(n);
    expect(out.systemBlocks.some((b) => b.folded)).toBe(false);
  });
  it("51: 50 entries, one fold, other kept unfolded", () => {
    const out = applyBounds(msg({ systemBlocks: blocks(51) }));
    expect(out.systemBlocks).toHaveLength(50);
    const folded = out.systemBlocks.filter((b) => b.folded);
    expect(folded).toHaveLength(1);
    expect(folded[0]!.label).toBe("(+2 more)");
    const other = out.systemBlocks.find((b) => b.kind === "other")!;
    expect(other).toBeDefined();
    expect(other.folded).toBeUndefined();
  });
});

describe("#E21 oversized folded to fit", () => {
  it("300 tools + 300 skills with 200-CJK names fit in 64 KiB", () => {
    const cjk = (i: number) => `${"漢".repeat(197)}${String(i).padStart(3, "0")}`;
    const t = tools(300, cjk);
    const s: Skill[] = Array.from({ length: 300 }, (_, i) => ({ name: cjk(i), chars: 7 + i }));
    const out = applyBounds(msg({ tools: t, skills: s, counts: { tools: 300, contextFiles: 0, skills: 300 } }));
    expect(bytes(out)).toBeLessThanOrEqual(65536);
    expect(sum(out.tools)).toBe(sum(t));
    expect(sum(out.skills)).toBe(sum(s));
    expect(out.counts).toEqual({ tools: 300, contextFiles: 0, skills: 300 });
    const other = out.systemBlocks.find((b) => b.kind === "other");
    expect(other).toBeDefined();
    expect(other!.folded).toBeUndefined();
    expect(isValidContextBreakdown(out)).toBe(true);
  });
});

describe("#E22 64 KiB boundary", () => {
  /** Entries padded (multi-byte `≈` + ascii tail) so the serialized size is exactly `target` bytes. */
  function exact(target: number): ContextBreakdownMessage {
    const m = msg({ tools: [] });
    const entries: Tool[] = [];
    const overhead = bytes({ name: "", kind: "unknown", chars: 1 }) + 1;
    while (target - bytes({ ...m, tools: entries }) > 700) entries.push({ name: "≈".repeat(150), kind: "unknown", chars: 1 });
    while (target - bytes({ ...m, tools: entries }) > 240) entries.push({ name: "a".repeat(100), kind: "unknown", chars: 1 });
    const room = target - bytes({ ...m, tools: entries });
    entries.push({ name: "a".repeat(room - overhead), kind: "unknown", chars: 1 });
    const input = { ...m, tools: entries };
    expect(bytes(input)).toBe(target);
    return input;
  }
  it.each([65535, 65536])("%i bytes: unchanged", (target) => {
    const input = exact(target);
    expect(applyBounds(input).tools).toEqual(input.tools);
  });
  it("65537 bytes: folds, final ≤ 65536", () => {
    const out = applyBounds(exact(65537));
    expect(out.tools.some((t) => t.folded)).toBe(true);
    expect(bytes(out)).toBeLessThanOrEqual(65536);
  });
  it("≤ 65,536 chars but > 65,536 bytes: folded", () => {
    const t = Array.from({ length: 150 }, (_, i) => ({ name: `${"≈".repeat(190)}${i}`.slice(0, 200), kind: "unknown" as const, chars: 1 }));
    const input = msg({ tools: t });
    expect(JSON.stringify(input).length).toBeLessThanOrEqual(65536);
    expect(bytes(input)).toBeGreaterThan(65536);
    const out = applyBounds(input);
    expect(out.tools.some((x) => x.folded)).toBe(true);
    expect(bytes(out)).toBeLessThanOrEqual(65536);
  });
});

describe("boundString surrogate safety", () => {
  it("does not leave a lone high surrogate before the ellipsis", () => {
    const s = `${"x".repeat(198)}😀${"y".repeat(10)}`; // 😀 occupies code units 198–199
    const out = boundString(s);
    expect(out.length).toBeLessThanOrEqual(200);
    const beforeEllipsis = out.charCodeAt(out.length - 2);
    expect(beforeEllipsis >= 0xd800 && beforeEllipsis <= 0xdbff).toBe(false);
    expect(out.endsWith("…")).toBe(true);
  });
});
