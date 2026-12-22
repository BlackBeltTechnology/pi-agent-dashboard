/** See change: reduce-client-per-event-cost (D3). */
import { useSessionInteractiveRequests, useSessionPluginState } from "@blackbelt-technology/dashboard-plugin-runtime";
import { PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { memo } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createInitialState, type SessionState } from "../../chat/event-reducer.js";
import { publishSessionStates, useMirroredInteractiveRequests, useMirroredPluginState } from "../session-state-mirror.js";

const withPlugin = (value: unknown): SessionState => ({ ...createInitialState(), pluginState: new Map([["p", value]]) });
const publish = (entries: Array<[string, SessionState]>) => act(() => publishSessionStates(new Map(entries)));

beforeEach(() => publishSessionStates(new Map()));
afterEach(cleanup);

describe("session-state mirror behind the plugin hooks", () => {
  it("re-renders a consumer of session A only when a value it reads changes", () => {
    let renders = 0;
    const Consumer = memo(function Consumer() {
      renders += 1;
      const state = useSessionPluginState("p", "A") as string | undefined;
      const requests = useSessionInteractiveRequests("A");
      return <span>{`${state}/${requests.length}`}</span>;
    });
    const a = withPlugin("one");
    publish([["A", a]]);
    const view = render(
      <PluginContextProvider useSessionPluginState={useMirroredPluginState} useSessionInteractiveRequests={useMirroredInteractiveRequests}>
        <Consumer />
      </PluginContextProvider>,
    );
    expect(view.container.textContent).toBe("one/0");

    // Session B changes, and A only streams text.
    publish([["A", a], ["B", withPlugin("x")]]);
    publish([["A", { ...a, streamingText: "more" }], ["B", withPlugin("y")]]);
    expect(renders).toBe(1);

    publish([["A", withPlugin("two")]]);
    expect(view.container.textContent).toBe("two/0");
    publish([["A", { ...withPlugin("two"), interactiveRequests: [{ requestId: "r", method: "confirm", params: {}, status: "pending" }] }]]);
    expect(view.container.textContent).toBe("two/1");
  });

  it("returns stable references for an unknown session", () => {
    const { result, rerender } = renderHook(() => [useMirroredInteractiveRequests("nope"), useMirroredPluginState("p", "nope")] as const);
    const first = result.current;
    publish([["A", withPlugin("one")]]);
    rerender();
    expect(result.current[0]).toBe(first[0]);
    expect(result.current[0]).toHaveLength(0);
    expect(result.current[1]).toBeUndefined();
  });
});
