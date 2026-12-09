/**
 * Context breakdown bridge handler: patch-resolved measurement, privacy,
 * emission gating, re-send lifecycle, failure isolation.
 * test-plan #E4 #E5 #E6 #E7 #E8b #E24 #E25 #E26 #E27 #E28–#E40 #X1 #X2 #X3.
 * See change: add-context-breakdown-view.
 */
import { describe, expect, it } from "vitest";
import { a, assistant, makeHarness, makeTool, SECTIONS, sysMsg, user } from "./helpers/context-breakdown-fixtures.js";

const baseline = (tools = [makeTool("read")]) => [sysMsg({ sections: SECTIONS, tools }), user(), assistant()];

describe("#E4 section patch applied", () => {
  it("later system message replaces skills → 3000", () => {
    const h = makeHarness();
    h.request([sysMsg({ sections: { ...SECTIONS, skills: a(12000) } }), user(), sysMsg({ sections: { skills: a(3000) } }), user()]);
    expect(h.sent[0].chars.skills).toBe(3000);
  });
});

describe("#E5 tools added/removed mid-conversation", () => {
  const tools44 = Array.from({ length: 44 }, (_, i) => makeTool(i === 0 ? "read" : `t${i}`));
  it("toolsAdded → 45 entries", () => {
    const h = makeHarness();
    h.request([sysMsg({ sections: SECTIONS, tools: tools44 }), user(), sysMsg({ toolsAdded: [makeTool("serve_mock_site")] })]);
    expect(h.sent[0].tools).toHaveLength(45);
    expect(h.sent[0].tools.some((t: any) => t.name === "serve_mock_site")).toBe(true);
    expect(h.sent[0].counts.tools).toBe(45);
  });
  it("toolsRemoved → 43 entries, none named read", () => {
    const h = makeHarness();
    h.request([sysMsg({ sections: SECTIONS, tools: tools44 }), user(), sysMsg({ toolsRemoved: [{ name: "read" }] })]);
    expect(h.sent[0].tools).toHaveLength(43);
    expect(h.sent[0].tools.some((t: any) => t.name === "read")).toBe(false);
    expect(h.sent[0].counts.tools).toBe(43);
  });
});

describe("#E6 three context files", () => {
  it("items from before_agent_start options, home shortened", () => {
    const h = makeHarness();
    h.sessionStart("S-A");
    h.emit("before_agent_start", {
      systemPromptOptions: {
        contextFiles: [
          { path: "/Users/robson/.pi/agent/AGENTS.md", content: a(1200) },
          { path: "/Users/robson/Project/AGENTS.md", content: a(3400) },
          { path: "/Users/robson/Project/pi-agent-dashboard/AGENTS.md", content: a(14000) },
        ],
      },
    });
    h.request(baseline());
    const m = h.sent[0];
    expect([...m.contextFiles].sort((x: any, y: any) => x.chars - y.chars)).toEqual([
      { path: "~/.pi/agent/AGENTS.md", chars: 1200 },
      { path: "~/Project/AGENTS.md", chars: 3400 },
      { path: "~/Project/pi-agent-dashboard/AGENTS.md", chars: 14000 },
    ]);
    expect(m.counts.contextFiles).toBe(3);
  });
});

describe("#E7 quoted tag is not an item", () => {
  it("project_instructions tag inside a file body creates no item", () => {
    const h = makeHarness();
    h.emit("before_agent_start", { systemPromptOptions: { contextFiles: [{ path: "/p/AGENTS.md", content: 'x <project_instructions path="SECRET"> y' }] } });
    h.request([sysMsg({ sections: { ...SECTIONS, project_context: '<project_instructions path="SECRET">x</project_instructions>' }, tools: [makeTool("read")] })]);
    const m = h.sent[0];
    expect(m.contextFiles).toHaveLength(1);
    expect(m.contextFiles.some((f: any) => f.path === "SECRET")).toBe(false);
    expect(JSON.stringify(m)).not.toContain("SECRET");
  });
});

describe("#E8b no prompt options yet", () => {
  it("mid-run reload: lists empty, categories from sections", () => {
    const h = makeHarness();
    h.sessionStart("S-A");
    h.handler.onConnectionRegistered();
    h.request([sysMsg({ sections: SECTIONS, tools: [makeTool("read")] })]);
    expect(h.sent).toHaveLength(1);
    const m = h.sent[0];
    expect(m.contextFiles).toEqual([]);
    expect(m.skills).toEqual([]);
    expect(m.counts.contextFiles).toBe(0);
    expect(m.counts.skills).toBe(0);
    expect(m.chars.projectContext).toBe(17200);
    expect(m.chars.skills).toBe(12000);
  });
});

describe("#E24 builtin and npm tools", () => {
  it("kind + package, no version", () => {
    const h = makeHarness({
      allTools: [
        { name: "read", sourceInfo: { source: "builtin" } },
        { name: "kb_search", sourceInfo: { source: "npm:@blackbelt-technology/pi-dashboard-kb-extension@0.12.1" } },
      ],
    });
    h.request(baseline([makeTool("read"), makeTool("kb_search")]));
    const m = h.sent[0];
    const read = m.tools.find((t: any) => t.name === "read");
    expect(read.kind).toBe("builtin");
    expect(read).not.toHaveProperty("package");
    expect(m.tools.find((t: any) => t.name === "kb_search")).toMatchObject({ kind: "extension", package: "@blackbelt-technology/pi-dashboard-kb-extension" });
    expect(JSON.stringify(m)).not.toContain("0.12.1");
  });
});

describe("#E25 local path not sent", () => {
  it("kinds + packages; no local path / git URL", () => {
    const names = ["a_sdk", "b_local", "c_git", "d_npm", "e_scoped", "ghost"];
    const h = makeHarness({
      allTools: [
        { name: "a_sdk", sourceInfo: { source: "sdk" } },
        { name: "b_local", sourceInfo: { source: "/Users/robson/dev/my-ext" } },
        { name: "c_git", sourceInfo: { source: "git:github.com/acme/ext" } },
        { name: "d_npm", sourceInfo: { source: "npm:plain-pkg" } },
        { name: "e_scoped", sourceInfo: { source: "npm:@scope/p@^1.2.0" } },
      ],
    });
    h.request(baseline(names.map((n) => makeTool(n))));
    const by = (n: string) => h.sent[0].tools.find((t: any) => t.name === n);
    expect(names.map((n) => by(n).kind)).toEqual(["sdk", "extension", "extension", "extension", "extension", "unknown"]);
    expect(names.map((n) => by(n).package)).toEqual([undefined, undefined, undefined, "plain-pkg", "@scope/p", undefined]);
    const s = JSON.stringify(h.sent[0]);
    expect(s).not.toContain("/Users/robson/dev/my-ext");
    expect(s).not.toContain("github.com/acme");
  });
});

describe("#E26 no content leaks", () => {
  it("5 markers absent; key allowlists hold", () => {
    const h = makeHarness({ allTools: [{ name: "t", sourceInfo: { source: "builtin" } }] });
    h.emit("before_agent_start", {
      systemPromptOptions: {
        contextFiles: [{ path: "/p/AGENTS.md", content: "SECRET-AGENTS-BODY" }],
        skills: [{ name: "kb", description: "SECRET-SKILL-DESC", filePath: "/p/SKILL.md" }],
      },
    });
    const tool = { name: "t", description: "d", parameters: { type: "object", properties: { q: { type: "string", description: "SECRET-TOOL-SCHEMA" } } } };
    h.request([sysMsg({ sections: { preamble: "SECRET-PROMPT-TEXT", skills: "s" }, tools: [tool] }), user("SECRET-USER-TEXT")]);
    const m = h.sent[0];
    const s = JSON.stringify(m);
    for (const marker of ["SECRET-PROMPT-TEXT", "SECRET-USER-TEXT", "SECRET-TOOL-SCHEMA", "SECRET-AGENTS-BODY", "SECRET-SKILL-DESC"]) expect(s).not.toContain(marker);
    const top = ["type", "sessionId", "measuredAt", "model", "chars", "counts", "tools", "contextFiles", "skills", "systemBlocks"];
    expect(Object.keys(m).every((k) => top.includes(k))).toBe(true);
    for (const t of m.tools) expect(Object.keys(t).every((k) => ["name", "kind", "package", "chars", "folded"].includes(k))).toBe(true);
  });
});

describe("#E27 home shortened via handler", () => {
  it("~ path sent", () => {
    const h = makeHarness({ homedir: "/Users/robson" });
    h.emit("before_agent_start", { systemPromptOptions: { contextFiles: [{ path: "/Users/robson/Project/AGENTS.md", content: "x" }] } });
    h.request(baseline());
    expect(h.sent[0].contextFiles[0].path).toBe("~/Project/AGENTS.md");
  });
});

describe("emission gating", () => {
  it("#E28 first request emits", () => {
    const h = makeHarness();
    h.sessionStart("S-A");
    h.emit("before_agent_start", { systemPromptOptions: {} });
    h.handler.onConnectionRegistered();
    h.request(baseline());
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toMatchObject({ type: "context_breakdown", sessionId: "S-A" });
  });
  it("#E29 unchanged baseline is silent", () => {
    const h = makeHarness();
    h.request(baseline());
    h.request([...baseline(), user("another"), assistant("more")]);
    expect(h.sent).toHaveLength(1);
  });
  it("session id change without session_start re-emits for the new id", () => {
    const h = makeHarness();
    h.request(baseline());
    h.state.sessionId = "S-B";
    h.request(baseline());
    expect(h.sent).toHaveLength(2);
    expect(h.sent[1].sessionId).toBe("S-B");
  });
  it("#E30 baseline change emits", () => {
    const h = makeHarness();
    h.request(baseline());
    h.request(baseline([makeTool("read"), makeTool("extra")]));
    expect(h.sent).toHaveLength(2);
    expect(h.sent[1].counts.tools).toBe(h.sent[0].counts.tools + 1);
  });
  it("#E31 model switch re-emits with new model", () => {
    const h = makeHarness();
    h.request(baseline());
    h.emit("model_select", { type: "model_select", model: { provider: "anthropic", id: "claude-opus-4-5" } });
    h.request(baseline());
    expect(h.sent).toHaveLength(2);
    expect(h.sent[1].model).toContain("claude-opus-4-5");
    expect(h.sent[1].model).not.toBe(h.sent[0].model);
  });
  it("#E32 model switch alone is silent", () => {
    const h = makeHarness();
    h.request(baseline());
    h.emit("model_select", { type: "model_select", model: { provider: "anthropic", id: "claude-opus-4-5" } });
    expect(h.sent).toHaveLength(1);
  });
  it("#E33 no system message → no breakdown, hash not poisoned", () => {
    const h = makeHarness();
    const msgs = [user(), assistant(), user()];
    expect(h.request(msgs)).toBeUndefined();
    expect(h.sent).toHaveLength(0);
    expect(h.request(baseline())).toBeUndefined();
    expect(h.sent).toHaveLength(1);
  });
});

describe("session lifecycle", () => {
  it.each(["new", "fork", "resume"])("#E34 session_start (%s) does not leak S-A cache", (reason) => {
    const h = makeHarness();
    h.request(baseline());
    expect(h.sent).toHaveLength(1);
    h.sessionStart("S-B", reason);
    h.handler.onConnectionRegistered();
    expect(h.sent).toHaveLength(1);
    expect(h.sent.every((m) => m.sessionId === "S-A")).toBe(true);
  });
  it("#E35 reconnect re-sends cached breakdown before any request", () => {
    const h = makeHarness();
    h.request(baseline());
    const b1 = h.sent[0];
    h.handler.onConnectionRegistered();
    expect(h.sent).toHaveLength(2);
    expect(h.sent[1]).toEqual(b1);
  });
  it("#E36 reconnect with no cache sends nothing", () => {
    const h = makeHarness();
    h.sessionStart("S-A");
    h.handler.onConnectionRegistered();
    expect(h.sent).toHaveLength(0);
  });
  it("#E38 re-send does not reset the hash", () => {
    const h = makeHarness();
    h.request(baseline());
    h.handler.onConnectionRegistered();
    h.request(baseline());
    expect(h.sent).toHaveLength(2);
  });
  it("#E39 cache is bound to its session (session_switch without session_start)", () => {
    const h = makeHarness();
    h.request(baseline());
    h.state.sessionId = "S-B";
    h.handler.onConnectionRegistered();
    expect(h.sent).toHaveLength(1);
    expect(h.sent.every((m) => m.sessionId !== "S-B")).toBe(true);
  });
});

describe("#E40 transcript unchanged", () => {
  it("returns undefined, same reference, deep-equal snapshot", () => {
    const h = makeHarness();
    for (const messages of [baseline(), [user(), assistant()]]) {
      const snap = structuredClone(messages);
      const event = { type: "context_with_system", messages };
      const ret = h.emit("context_with_system", event)[0];
      expect(ret).toBeUndefined();
      expect(event.messages).toBe(messages);
      expect(event.messages).toEqual(snap);
    }
  });
});

describe("failure isolation", () => {
  const poisoned = () => {
    const sys: any = sysMsg({ tools: [makeTool("read")] });
    Object.defineProperty(sys, "sections", { get() { throw new Error("boom"); } });
    return [sys, user()];
  };
  it("#X1 measuring failure does not affect the request; one log", () => {
    const h = makeHarness();
    expect(h.request(poisoned())).toBeUndefined();
    expect(h.request(poisoned())).toBeUndefined();
    expect(h.log).toHaveBeenCalledTimes(1);
    expect(h.sent).toHaveLength(0);
  });
  it("#X2 logs once per session", () => {
    const h = makeHarness();
    h.request(poisoned());
    h.request(poisoned());
    h.sessionStart("S-B");
    h.request(poisoned());
    h.request(poisoned());
    expect(h.log).toHaveBeenCalledTimes(2);
  });
  it("#X3 send failure isolated", () => {
    const h = makeHarness({ overrides: { send: () => { throw new Error("socket"); } } });
    expect(() => h.request(baseline())).not.toThrow();
    expect(h.request(baseline())).toBeUndefined();
  });
});
