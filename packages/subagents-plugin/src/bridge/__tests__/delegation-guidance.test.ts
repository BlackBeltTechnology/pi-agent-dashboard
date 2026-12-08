/**
 * subagents bridge attaches delegation guidance published by other bridges (roles)
 * to the `Agent` tool; absent publisher → nothing, no error (test-plan #E34).
 * See change: externalize-flows-and-subagents (C7).
 */

import { DELEGATION_GUIDANCE_CHANNEL } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/bridge-seams.js";
import { describe, expect, it } from "vitest";
import activate from "../index.js";

type Opts = { selectedTools: string[]; toolGuidelines: Record<string, string[]> };

function bus() {
  const handlers = new Map<string, Array<(d: unknown) => void>>();
  let beforeStart: ((e: unknown) => void) | undefined;
  return {
    events: {
      on: (channel: string, h: (d: unknown) => void) => {
        handlers.set(channel, [...(handlers.get(channel) ?? []), h]);
      },
      emit: (channel: string, data: unknown) => {
        for (const h of handlers.get(channel) ?? []) h(data);
      },
    },
    on: (name: string, h: (e: unknown) => void) => {
      if (name === "before_agent_start") beforeStart = h;
    },
    fire(opts: Opts) {
      beforeStart?.({ type: "before_agent_start", systemPromptOptions: opts });
    },
    /** Another bridge (e.g. roles) answering the generic probe; the subagents bridge never names it. */
    publish(text: string) {
      this.events.on(DELEGATION_GUIDANCE_CHANNEL, (d) => {
        (d as { guidelines?: string[] }).guidelines?.push(text);
      });
    },
  };
}
const withAgent = (): Opts => ({ selectedTools: ["read", "Agent"], toolGuidelines: {} });

describe("subagents bridge: delegation guidance attach (E34)", () => {
  it("attaches a published bullet to Agent exactly once, even on repeated runs", () => {
    const pi = bus();
    pi.publish("use list_roles");
    activate(pi);
    const opts = withAgent();
    pi.fire(opts);
    pi.fire(opts);
    expect(opts.toolGuidelines.Agent).toHaveLength(1);
    expect(opts.toolGuidelines.Agent[0]).toContain("list_roles");
  });

  it("appends after existing Agent guidelines", () => {
    const pi = bus();
    pi.publish("use list_roles");
    activate(pi);
    const opts: Opts = { selectedTools: ["Agent"], toolGuidelines: { Agent: ["existing"] } };
    pi.fire(opts);
    expect(opts.toolGuidelines.Agent[0]).toBe("existing");
    expect(opts.toolGuidelines.Agent[1]).toContain("list_roles");
  });

  it("no publisher: no bullet, no error", () => {
    const pi = bus();
    activate(pi);
    const opts = withAgent();
    expect(() => pi.fire(opts)).not.toThrow();
    expect(opts.toolGuidelines).toEqual({});
  });

  it("subagents bridge absent: a publisher alone attaches nothing", () => {
    const pi = bus();
    pi.publish("use list_roles");
    const opts = withAgent();
    pi.fire(opts);
    expect(opts.toolGuidelines).toEqual({});
  });

  it("does nothing without the Agent tool selected", () => {
    const pi = bus();
    pi.publish("use list_roles");
    activate(pi);
    const opts: Opts = { selectedTools: ["read"], toolGuidelines: {} };
    pi.fire(opts);
    expect(opts.toolGuidelines).toEqual({});
  });
});
