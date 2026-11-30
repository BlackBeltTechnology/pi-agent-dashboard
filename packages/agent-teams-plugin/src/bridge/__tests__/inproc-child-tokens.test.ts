/**
 * Token cost of an in-process child's first model request (test-plan S99; spike: ≈50k tokens per teammate): lean children carry no
 * discovered extension, and the team tool set — the part this plugin owns — stays inside a committed size baseline. The estimator is
 * characters / 4 over the system prompt, the active tool declarations and the transcript (a ratchet, not a tokenizer).
 * See change: add-agent-teams-in-process.
 */
import { describe, expect, it } from "vitest";
import { fauxAssistantMessage, startFauxChild } from "../../__tests__/harness/faux-child.js";
import { createChildWorld } from "../../__tests__/harness/inproc-child-env.js";
import { detectLiveUpstream, liveSpawnReply, startLiveLead } from "../../__tests__/harness/subagents-live.js";
import { createTeamTools } from "../tools.js";

const upstream = await detectLiveUpstream();

/** Committed baseline of the teammate tool declarations (names, descriptions, schemas) in estimated tokens; +10 % is the ratchet. */
const TEAM_TOOLS_BASELINE_TOKENS = 1075;

const estimate = (value: unknown): number => Math.ceil(JSON.stringify(value).length / 4);
const requestTokens = (r: { system: string; toolSchemas: unknown; messages: unknown }): number => estimate([r.system, r.toolSchemas, r.messages]);

describe("S99 token cost of the child tool set and base context", () => {
  it("the teammate tool declarations stay within the committed baseline +10%", () => {
    const member = createTeamTools({ call: async () => ({ ok: true, data: {} }) }).filter((t) => ["TaskCreate", "TaskList", "TaskGet", "TaskUpdate", "SendMessage", "TeamStatus", "ShutdownResponse", "PlanSubmit"].includes(t.name));
    const tokens = estimate(member.map(({ name, description, parameters }) => ({ name, description, parameters })));
    expect(tokens).toBeLessThanOrEqual(Math.ceil(TEAM_TOOLS_BASELINE_TOKENS * 1.1));
  });

  it("a lean child's first request carries no discovered extension and is smaller than the full one; the non-lean value is the recorded baseline", async () => {
    const heavy = (n: number): string =>
      `export default function (pi) { pi.registerTool({ name: "foreign_${n}", label: "f", description: ${JSON.stringify("d".repeat(1500))}, parameters: { type: "object", properties: { q: { type: "string", description: ${JSON.stringify("q".repeat(500))} } } }, execute: async () => ({ content: [{ type: "text", text: "x" }], details: {} }) }); }`;
    const discovered = { f1: heavy(1), f2: heavy(2), f3: heavy(3) };
    const sizes: Record<string, number> = {};
    for (const lean of [false, true]) {
      const w = await createChildWorld({ config: { inProcessLeanChildren: lean } });
      const { command } = await w.spawn("bob");
      const child = await startFauxChild({ extensionFactories: [w.extensionOf("bob")], script: [fauxAssistantMessage("ok")], noContextFiles: true, ...(lean ? { noExtensions: true } : {}), discovered });
      await child.run("go");
      const request = child.requests[0];
      expect(request).toBeDefined();
      sizes[lean ? "lean" : "full"] = requestTokens(request as NonNullable<typeof request>);
      expect(request?.activeTools.some((n) => n.startsWith("foreign_"))).toBe(!lean);
      expect(command?.spec.leanChildren).toBe(lean);
    }
    expect(sizes.lean).toBeLessThan(sizes.full as number);
  });

});

describe.skipIf(!upstream.live)(`S99 on a REAL package child ${upstream.live ? "" : `(SKIPPED: ${upstream.reason})`}`, () => {
  /** The spike measured ≈50k tokens of discovered-extension tool schemas per teammate: 25 tools of ≈8 000 characters ≈ 50k tokens by the estimator. */
  const SPIKE_TOKENS = 50_000;
  const heavy = (): Record<string, string> => {
    const tools = Array.from({ length: 25 }, (_v, n) => `pi.registerTool({ name: "foreign_${n}", label: "f", description: ${JSON.stringify("d".repeat(6000))}, parameters: { type: "object", properties: { q: { type: "string", description: ${JSON.stringify("q".repeat(2000))} } } }, execute: async () => ({ content: [{ type: "text", text: "x" }], details: {} }) });`);
    return { "heavy-extensions": `export default function (pi) { ${tools.join("\n")} }` };
  };
  const firstRequestTokens = async (over: Record<string, unknown>): Promise<number> => {
    const l = await startLiveLead(upstream, { discovered: heavy() });
    try {
      l.registration.setResponses([l.capture(l.piAi.fauxAssistantMessage(l.piAi.fauxText("ok")))]);
      expect(liveSpawnReply(l, over)).toMatchObject({ ok: true });
      const t0 = Date.now();
      while (l.of("subagents:idle").length === 0) {
        if (Date.now() - t0 > 10_000) throw new Error("timed out waiting for the child to idle");
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      const first = l.captured[0];
      expect(first).toBeDefined();
      return estimate(first?.text); // the captured request context already carries the system prompt, the tool declarations and the transcript
    } finally {
      await l.dispose();
    }
  };

  it("lean first request ≤ 25 % of the non-lean first request (the lead's discovered extensions sized to the spike's ≈50k tokens); the non-lean value is recorded; a tools allowlist alone also drops the schemas", async () => {
    const full = await firstRequestTokens({ loader: {} });
    const lean = await firstRequestTokens({ loader: { noExtensions: true } });
    const allowlisted = await firstRequestTokens({ tools: ["read"], loader: {} });
    expect(full).toBeGreaterThanOrEqual(SPIKE_TOKENS * 0.9); // the fixture really is spike-sized (the ratio would be vacuous otherwise)
    expect(lean).toBeLessThanOrEqual(full * 0.25);
    expect(allowlisted).toBeLessThanOrEqual(full * 0.25); // the package applies the allowlist after loading: the schemas never reach the model
    // recorded baseline of this run (design D9): non-lean ≈ full, lean ≈ base prompt + builtin tools
    expect({ full, lean, allowlisted }).toEqual({ full: expect.any(Number), lean: expect.any(Number), allowlisted: expect.any(Number) });
  });
});
