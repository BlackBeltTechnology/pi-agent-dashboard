// Part of the pi-blackhole fork; not upstream code.
/**
 * The 0.6.0 `recall` surface as the fork wires it (change: adopt-pi-blackhole-0-6), on pi's real
 * `SessionManager`: scoped search (#E5), the live-context refusal (#E6), the `/context recall`
 * response budget (#E10), and the live-context detection against the model input that the fork's
 * chassis `context` consumer produces (#E11, design D5).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as piCoding from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerChassis, registerConsumer, unregisterConsumers } from "../../chassis.js";
import { registerVccRecallCommand } from "../commands/vcc-recall.js";
import { detectContextWindow } from "../core/context-window.js";
import { buildRetainedToolOutputProjection } from "../core/tool-output-budget.js";
import { registerCompactionContextHook } from "../hooks/compaction-context.js";
import { registerRecallTool } from "../tools/recall.js";
import { assistantMessage, type FixtureSession, userMessage } from "./fork-rig.js";

type Entry = { id: string; type: string; message?: Record<string, unknown> };
type Session = FixtureSession & {
  getBranch(): Entry[];
  buildSessionProjection(): { entries: { messages: Record<string, unknown>[] }[] };
};
type Ctx = { sessionManager: Record<string, unknown> };

let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "cm-recall-fork-"));
});
afterEach(() => {
  unregisterConsumers("blackhole");
  rmSync(root, { recursive: true, force: true });
});

const newSession = (): Session => (piCoding as unknown as { SessionManager: { create(cwd: string, dir: string): Session } }).SessionManager.create(root, root);

async function recall(session: Session, params: Record<string, unknown>, manager: Record<string, unknown> = session as never): Promise<string> {
  let execute: ((id: string, params: unknown, signal: undefined, onUpdate: undefined, ctx: Ctx) => Promise<{ content: { text: string }[] }>) | undefined;
  registerRecallTool({ registerTool: (t: { execute: typeof execute }) => void (execute = t.execute) } as never);
  const result = await execute!("t", params, undefined, undefined, { sessionManager: manager });
  return result.content[0]!.text;
}

/** `session` with one method replaced (the real manager stays untouched). */
const withProjection = (session: Session, buildSessionProjection: () => unknown): Record<string, unknown> =>
  new Proxy(session as unknown as Record<string, unknown>, {
    get: (target, prop) => {
      if (prop === "buildSessionProjection") return buildSessionProjection;
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });

/** `count` messages; the indices in `texts` hold that text. Everything before `keptFrom` is compacted away. */
function transcript(count: number, texts: Record<number, string>, keptFrom = count - 1): Session {
  const session = newSession();
  let kept = "";
  for (let i = 0; i < count; i++) {
    const text = texts[i] ?? `filler ${i}`;
    const id = session.appendMessage(i % 2 === 0 ? userMessage(text) : assistantMessage(text));
    if (i === keptFrom) kept = id;
  }
  session.appendCompaction("summary of the earlier work", kept, 1_000);
  return session;
}

describe("scoped search (E5)", () => {
  it("limits the hits to the ref in front of the query", async () => {
    const session = transcript(220, { 10: "a timeout in the parser", 195: "the timeout came from the proxy", 200: "another timeout" });
    const text = await recall(session, { query: "#195 timeout" });
    expect(text).toContain("Scope: #195 (1 entry)");
    expect(text).toContain("the timeout came from the proxy");
    expect(text).not.toContain("a timeout in the parser");
    expect(text).not.toContain("another timeout");
  });

  it("falls back to the active lineage when the scope has no hit", async () => {
    const session = transcript(220, { 10: "a timeout in the parser", 200: "another timeout" });
    const text = await recall(session, { query: "#195 timeout" });
    expect(text).toContain("No matches within the referenced scope; showing global results.");
    expect(text).toContain("a timeout in the parser");
    expect(text).toContain("another timeout");
  });
});

describe("live context is refused (E6)", () => {
  // #0-#5 are compacted away, #6-#9 are in the window
  const session = () => transcript(10, { 2: "older body", 7: "live body" }, 6);

  it("all refs live: the teaching note, no bodies", async () => {
    const text = await recall(session(), { refs: "#6-7" });
    expect(text).toContain("This context is already in the current window (#6-7)");
    expect(text).not.toContain("live body");
  });

  it("mixed: the older entry plus the omitted count", async () => {
    const text = await recall(session(), { refs: ["#2", "#7"] });
    expect(text).toContain("older body");
    expect(text).toContain("1 entry already in the current window (omitted)");
    expect(text).not.toContain("live body");
  });

  it("none live: the bodies, no note", async () => {
    const text = await recall(session(), { refs: "#2" });
    expect(text).toContain("older body");
    expect(text).not.toContain("current window");
  });

  it("the projection cannot be built: every entry is returned", async () => {
    const s = session();
    const broken = withProjection(s, () => {
      throw new Error("no projection");
    });
    const text = await recall(s, { refs: ["#2", "#7"] }, broken);
    expect(text).toContain("older body");
    expect(text).toContain("live body");
    expect(text).not.toContain("current window");
  });
});

describe("/context recall shares the tool's budget (E10)", () => {
  async function command(session: Session, args: string, runtime?: { config: { recallResponseMaxChars: number } }): Promise<string> {
    let handler: ((args: string, ctx: Ctx) => Promise<void>) | undefined;
    const sent: string[] = [];
    registerVccRecallCommand(
      {
        registerCommand: (_name: string, def: { handler: typeof handler }) => void (handler = def.handler),
        sendMessage: (m: { content: string }) => void sent.push(m.content),
      } as never,
      runtime,
    );
    await handler!(args, { sessionManager: session as never });
    return sent[0]!;
  }

  it("an output just above `recallResponseMaxChars` is cut at the cap with a continuation; at the cap it is whole", async () => {
    const session = transcript(4, { 1: Array.from({ length: 20 }, (_, i) => `row ${i} of the body`).join("\n") });
    const whole = await command(session, "#1:text");
    expect(whole).toContain("row 19 of the body");
    expect(await command(session, "#1:text", { config: { recallResponseMaxChars: whole.length } })).toBe(whole);

    const cap = whole.length - 1;
    const capped = await command(session, "#1:text", { config: { recallResponseMaxChars: cap } });
    expect(capped.length).toBeLessThanOrEqual(cap);
    expect(capped).toContain(`recall response capped at ${cap} characters`);
    expect(capped).not.toContain("row 19 of the body");
  });
});

describe("a model-supplied regex cannot hang the session (X1)", () => {
  // `(a+)+$` on 60 a's and a `!` needs about 2^60 steps
  const trap = `${"a".repeat(60)}!`;

  it("a catastrophic pattern is searched as literal text, with a note", async () => {
    const session = transcript(6, { 1: trap, 2: "the code says (a+)+$ here" });
    const text = await recall(session, { query: "(a+)+$" });
    expect(text).toContain("searched as literal text");
    expect(text).toContain("the code says (a+)+$ here");
    expect(text).not.toContain(trap);
  });

  it.each([
    ["in one line of a block", { 1: `first\n${trap}\nlast` }, "^(a+)+$"],
    ["without a quantifier", { 1: trap }, `${"(a|a)".repeat(40)}c`],
    ["in a scoped search that falls back to the lineage", { 1: trap, 3: trap }, "#1 (a+)+$"],
    ["over the length cap", { 1: "short" }, `x${"y?".repeat(300)}`],
  ])("%s", async (_name, texts: Record<number, string>, query) => {
    const text = await recall(transcript(6, texts), { query });
    expect(text).toContain("No matches");
    expect(text).toContain("searched as literal text");
  });

  it("an ordinary pattern keeps its regex meaning and gets no note", async () => {
    const session = transcript(6, { 1: "Read the auth module", 2: "nothing here" });
    const text = await recall(session, { query: "Read.*auth" });
    expect(text).toContain("Read the auth module");
    expect(text).not.toContain("literal text");
  });
});

describe("live-context detection agrees with the chassis' model input (E11)", () => {
  type Handler = (event: unknown, ctx: unknown) => unknown;

  /** The kernel's one `pi.on("context")` with the fork's replay hook as its consumer. */
  function chassisContext(): Handler {
    const handlers = new Map<string, Handler>();
    registerChassis({ on: (n: string, h: Handler) => void handlers.set(n, h) } as never, () => true);
    unregisterConsumers("blackhole");
    registerCompactionContextHook(
      { on: (hook: never, handler: Handler) => registerConsumer({ hook, owner: "blackhole", order: 0, handler: handler as never }) } as never,
      { config: { debugLog: false }, ensureConfig: () => {} } as never,
    );
    return handlers.get("context")!;
  }

  const toolResult = (id: string, text: string) => ({ role: "toolResult", toolCallId: id, toolName: "bash", content: [{ type: "text", text }], isError: false, timestamp: 1 });

  function sessionWithOmittedOutput() {
    const session = newSession();
    session.appendMessage(userMessage("compacted question"));
    session.appendMessage(assistantMessage("compacted answer"));
    const kept = session.appendMessage(userMessage("kept question"));
    const big = session.appendMessage(toolResult("c1", "big output ".repeat(400)));
    session.appendMessage(toolResult("c2", "small output"));
    session.appendMessage(assistantMessage("kept answer"));
    const branch = session.getBranch();
    const projection = buildRetainedToolOutputProjection(branch.slice(2), branch, 50);
    expect(projection.omissions.map((o) => o.entryId)).toEqual([big]); // the fixture omits exactly the big output
    session.appendCompaction("summary", kept, 5_000, { compactor: "blackhole", version: 1, retainedToolOutputProjection: projection });
    session.appendMessage(userMessage("new question"));
    return { session, big };
  }

  it("the entries whose original body the model receives are the entries reported live", async () => {
    const { session, big } = sessionWithOmittedOutput();
    const messages = session.buildSessionProjection().entries.flatMap((e) => e.messages);
    const replay = (await chassisContext()({ type: "context", messages }, { cwd: root, sessionManager: session })) as { messages: unknown[] } | undefined;
    const sent = new Set((replay?.messages ?? messages).map((m) => JSON.stringify(m)));
    const inModelInput = session.getBranch().filter((e) => e.type === "message" && sent.has(JSON.stringify(e.message))).map((e) => e.id);

    const detection = detectContextWindow(session);
    if (detection.status !== "available") throw new Error(detection.reason);
    const messageIds = new Set(session.getBranch().filter((e) => e.type === "message").map((e) => e.id));
    expect([...detection.entryIds].filter((id) => messageIds.has(id)).sort()).toEqual([...inModelInput].sort());
    expect(inModelInput).toHaveLength(4); // kept question, small output, kept answer, new question
    expect(inModelInput).not.toContain(big);
  });

  it("a malformed projection fails open", async () => {
    const { session } = sessionWithOmittedOutput();
    const malformed = withProjection(session, () => ({ entries: [{ messages: [] }] }));
    expect(detectContextWindow(malformed).status).toBe("unavailable");
    const text = await recall(session, { refs: "#2" }, malformed);
    expect(text).toContain("kept question"); // live, yet still returned
  });
});
