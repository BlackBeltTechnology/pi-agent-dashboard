/**
 * v1 → v2 normaliser. See change: add-acp-session-driver (test-plan #E5–#E7).
 * Config option names. See change: fix-acp-config-option-id (test-plan #E1–#E4, #E13, #E14, #X1).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createV1Normalizer } from "../normalize-v1.js";

const chunk = (sessionUpdate: string, t: string) => ({ sessionUpdate, content: { type: "text", text: t } });

describe("normalizeV1", () => {
  it("E5: prompt resolution emits exactly one idle with the stop reason", () => {
    const n = createV1Normalizer();
    expect(n.promptResolved("end_turn")).toEqual([{ kind: "state_update", state: "idle", stopReason: "end_turn" }]);
  });

  it("maps dispatch / permission / answer to state updates", () => {
    const n = createV1Normalizer();
    expect(n.promptDispatched()).toEqual([{ kind: "state_update", state: "running" }]);
    expect(n.permissionRequested()).toEqual([{ kind: "state_update", state: "requires_action" }]);
    expect(n.permissionAnswered()).toEqual([{ kind: "state_update", state: "running" }]);
  });

  it("E6: synthetic ids per contiguous same-kind run", () => {
    const n = createV1Normalizer();
    const ids = [
      ...n.update(chunk("agent_message_chunk", "a")),
      ...n.update(chunk("agent_message_chunk", "b")),
      ...n.update(chunk("agent_message_chunk", "c")),
      ...n.update(chunk("agent_thought_chunk", "t")),
      ...n.update(chunk("agent_message_chunk", "d")),
    ].map((u) => (u as { messageId: string }).messageId);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[1]).toBe(ids[2]);
    expect(ids[3]).not.toBe(ids[2]);
    expect(ids[4]).not.toBe(ids[0]);
    expect(ids[4]).not.toBe(ids[3]);
  });

  it("keeps a provided messageId and a tool call breaks the run", () => {
    const n = createV1Normalizer();
    const [a] = n.update({ ...chunk("agent_message_chunk", "a"), messageId: "m9" });
    expect((a as { messageId: string }).messageId).toBe("m9");
    const [b] = n.update(chunk("agent_message_chunk", "b"));
    n.update({ sessionUpdate: "tool_call", toolCallId: "t", title: "x" });
    const [c] = n.update(chunk("agent_message_chunk", "c"));
    expect((c as { messageId: string }).messageId).not.toBe((b as { messageId: string }).messageId);
  });

  it("E7: tool_call / tool_call_update / plan / mode mapping", () => {
    const n = createV1Normalizer();
    const [tc] = n.update({ sessionUpdate: "tool_call", toolCallId: "t1", title: "Read", kind: "read", status: "pending", rawInput: { p: 1 } });
    expect(tc).toMatchObject({ kind: "tool_call_update", toolCallId: "t1", title: "Read", toolKind: "read", status: "pending", rawInput: { p: 1 } });
    const [tu1] = n.update({ sessionUpdate: "tool_call_update", toolCallId: "t1", status: "in_progress" });
    const [tu2] = n.update({ sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed" });
    expect(tu1).toMatchObject({ kind: "tool_call_update", toolCallId: "t1" });
    expect(tu2).toMatchObject({ kind: "tool_call_update", toolCallId: "t1", status: "completed" });

    const [plan] = n.update({ sessionUpdate: "plan", entries: [{ content: "do", priority: "high", status: "pending" }] });
    expect(plan).toEqual({ kind: "plan_update", planId: "default", type: "items", entries: [{ content: "do", priority: "high", status: "pending" }] });

    const [mode] = n.update({ sessionUpdate: "current_mode_update", currentModeId: "code" });
    expect(mode).toMatchObject({ kind: "config_option_update", options: [{ configId: "mode", category: "mode", currentValue: "code" }] });
  });

  it("passes v2-shaped and unknown payloads through the parser", () => {
    const n = createV1Normalizer();
    expect(n.update({ sessionUpdate: "usage_update", used: 1, size: 2 })[0]?.kind).toBe("usage_update");
    expect(n.update({ sessionUpdate: "_x" })[0]).toEqual({ kind: "unknown", raw: { sessionUpdate: "_x" } });
    expect(n.update(null)[0]?.kind).toBe("unknown");
  });
});

/** A valid v1 config option: v1 names it `id`, the v2 draft `configId`. */
const v1Option = () => ({
  id: "effort",
  name: "Effort",
  category: "thought_level",
  type: "select",
  currentValue: "low",
  options: [{ value: "low", name: "Low" }, { value: "high", name: "High" }],
});
const configUpdate = (configOptions: unknown) => ({ sessionUpdate: "config_option_update", configOptions });
const configIds = (raw: unknown): string[] =>
  createV1Normalizer().update(raw).flatMap((u) => (u.kind === "config_option_update" ? u.options.map((o) => o.configId) : [`<${u.kind}>`]));

describe("normalizeV1 config options (fix-acp-config-option-id)", () => {
  it("E1: a v1 option named by id becomes configId", () => {
    expect(createV1Normalizer().update(configUpdate([v1Option()]))).toEqual([
      {
        kind: "config_option_update",
        options: [
          {
            configId: "effort",
            name: "Effort",
            category: "thought_level",
            type: "select",
            currentValue: "low",
            options: [{ value: "low", name: "Low" }, { value: "high", name: "High" }],
          },
        ],
      },
    ]);
  });

  it("E2: configId is kept when id is absent or not a string", () => {
    const base = { type: "select", currentValue: "x" };
    expect(configIds(configUpdate([{ ...base, configId: "model" }]))).toEqual(["model"]);
    expect(configIds(configUpdate([{ ...base, id: 42, configId: "model" }]))).toEqual(["model"]);
  });

  it("E3: id wins over configId", () => {
    expect(configIds(configUpdate([{ id: "a", configId: "b", type: "select", currentValue: "x" }]))).toEqual(["a"]);
  });

  it("E4: an option without a usable name makes the update unknown with the untouched original", () => {
    const option = v1Option();
    const raw = configUpdate([option, { id: 42, type: "select", currentValue: "x" }]);
    const updates = createV1Normalizer().update(raw);
    expect(updates).toHaveLength(1);
    expect(updates[0]?.kind).toBe("unknown");
    expect((updates[0] as { raw: unknown }).raw).toBe(raw);
    expect(option).toEqual(v1Option());
  });

  it.each([[null], ["x"], [[null]], [["x"]]])("X1: malformed configOptions %j never throws", (configOptions) => {
    const raw = configUpdate(configOptions);
    const updates = createV1Normalizer().update(raw);
    expect(updates).toHaveLength(1);
    expect(updates[0]?.kind).toBe("unknown");
    expect((updates[0] as { raw: unknown }).raw).toBe(raw);
  });

  it("E13: the fixtures name config options as their protocol version does", () => {
    const names = (version: 1 | 2) => {
      const fixture = JSON.parse(readFileSync(resolve(__dirname, "fixtures", `querymt-v${version}.json`), "utf8"));
      return fixture.sessionNew.configOptions.map((o: Record<string, unknown>) => ({ id: o.id, configId: o.configId }));
    };
    expect(names(1)).toEqual([{ id: "model" }, { id: "thought_level" }]);
    expect(names(2)).toEqual([{ configId: "model" }, { configId: "thought_level" }]);
  });

  it("E14: a config option update does not end a run of message chunks", () => {
    const n = createV1Normalizer();
    const [a] = n.update(chunk("agent_message_chunk", "a"));
    n.update(configUpdate([v1Option()]));
    const [b] = n.update(chunk("agent_message_chunk", "b"));
    expect((a as { messageId: string }).messageId).toMatch(/^acp-v1-agent-/);
    expect((b as { messageId: string }).messageId).toBe((a as { messageId: string }).messageId);
  });
});
