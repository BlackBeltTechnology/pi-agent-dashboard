/**
 * Budget lane (`*.budget.test.*`, nightly `budget` job). Context breakdown
 * handler cost on a 300,000-char baseline with a 2,000-message transcript:
 * silent path p95 ≤ 2 ms (#P1), emitting path incl. 64 KiB fold p95 ≤ 10 ms (#P2).
 * See change: add-context-breakdown-view (task 3.4).
 */
import { describe, expect, it } from "vitest";
import { a, assistant, makeHarness, makeTool, sysMsg, user } from "./helpers/context-breakdown-fixtures.js";

const SECTION_NAMES = ["preamble", "tools", "rules", "docs", "addendum", "project_context", "skills", "cwd", "dashboard_session"];

function sections(stamp: string): Record<string, string> {
  const per = Math.floor(150_000 / SECTION_NAMES.length);
  return Object.fromEntries(SECTION_NAMES.map((n, i) => [n, i === 0 ? `${stamp}${a(per - stamp.length)}` : a(per)]));
}

function transcript(tools: any[], stamp = "0"): any[] {
  const msgs: any[] = [sysMsg({ sections: sections(stamp), tools })];
  for (let i = 0; i < 1999; i++) msgs.push(i % 2 ? assistant(a(200)) : user(a(200)));
  return msgs;
}

const p95 = (xs: number[]) => [...xs].sort((x, y) => x - y)[Math.floor(xs.length * 0.95)]!;

describe("#P1 silent path", () => {
  it("300 KB baseline, 2,000 messages, unchanged: p95 ≤ 2 ms over 1,000 calls", () => {
    const tools = Array.from({ length: 150 }, (_, i) => makeTool(`tool_${i}`, a(900)));
    const h = makeHarness();
    const msgs = transcript(tools);
    h.request(msgs); // emitting call excluded
    expect(h.sent).toHaveLength(1);
    const samples: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const t0 = performance.now();
      h.request(msgs);
      samples.push(performance.now() - t0);
    }
    expect(h.sent).toHaveLength(1);
    // eslint-disable-next-line no-console
    console.log(`[budget] silent p95=${p95(samples).toFixed(3)}ms`);
    expect(p95(samples)).toBeLessThanOrEqual(2);
  });
});

describe("#P2 emitting path", () => {
  it("hash change every call, 300 tools + 300 skills with 200-CJK names (64 KiB fold): p95 ≤ 10 ms over 200 calls", () => {
    const cjk = (i: number) => `${"漢".repeat(197)}${String(i).padStart(3, "0")}`;
    const tools = Array.from({ length: 300 }, (_, i) => makeTool(cjk(i), a(300)));
    const skills = Array.from({ length: 300 }, (_, i) => ({ name: cjk(i), description: a(100), filePath: a(40) }));
    const allTools = tools.map((t) => ({ name: t.name, sourceInfo: { source: "npm:some-pkg@1.0.0" } }));
    const h = makeHarness({ allTools });
    h.emit("before_agent_start", { systemPromptOptions: { skills, contextFiles: [] } });
    const samples: number[] = [];
    for (let i = 0; i < 200; i++) {
      const msgs = transcript(tools, `s${i}-`);
      const t0 = performance.now();
      h.request(msgs);
      samples.push(performance.now() - t0);
    }
    expect(h.sent).toHaveLength(200);
    expect(Buffer.byteLength(JSON.stringify(h.sent[199]), "utf8")).toBeLessThanOrEqual(65536);
    // eslint-disable-next-line no-console
    console.log(`[budget] emitting p95=${p95(samples).toFixed(3)}ms`);
    expect(p95(samples)).toBeLessThanOrEqual(10);
  });
});
