/**
 * AgentToolRenderer — expand toggle + popout button tests.
 *
 * See change: add-subagent-inspector.
 */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type React from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { SubagentState } from "../types.js";
import { AgentToolRenderer, type ToolContext, withHostPrimitives } from "./agent-test-harness.js";
import { subagentSlot } from "../pluginState.js";

// The renderer and SubagentDetailView read the host primitives through
// useUiPrimitive; every render is wrapped in a provider carrying them.
function wrapInProviders(ui: React.ReactElement) {
  return withHostPrimitives(ui);
}

type SessionState = { pluginState: Map<string, unknown> };
const createInitialState = (): SessionState => ({ pluginState: subagentSlot(new Map()) });

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((q: string) => ({
      matches: q === "(prefers-color-scheme: dark)",
      media: q,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

/** Render inside a wouter memory router; `history` records navigations. */
function renderAt(ui: React.ReactElement) {
  const loc = memoryLocation({ path: "/", record: true });
  render(<Router hook={loc.hook}>{wrapInProviders(ui)}</Router>);
  return loc as { history: string[] };
}

function makeContext(
  session?: SessionState,
  sessionId?: string,
  send?: ToolContext["send"],
): ToolContext {
  return { sessionId, session, send };
}

function sessionWithAgent(agentId: string, sub: Partial<SubagentState> = {}): SessionState {
  const s = createInitialState();
  s.pluginState = subagentSlot(new Map([[agentId, {
    id: agentId,
    type: "Explore",
    description: "",
    status: "running",
    ...sub,
  } as SubagentState]]));
  return s;
}

describe("AgentToolRenderer — expand + popout", () => {
  afterEach(() => cleanup());

  it("renders collapsed by default and shows expand toggle", () => {
    render(wrapInProviders(
      <AgentToolRenderer
        toolName="Agent"
        args={{ subagent_type: "Explore", prompt: "do work" }}
        status="running"
        context={makeContext()}
        toolDetails={{
          displayName: "explorer",
          status: "running",
          activity: "reading",
          agentId: "abc123",
        }}
      />
    ));
    // Expand button is present
    expect(screen.getByTitle(/Expand to inspect/i)).toBeTruthy();
    // Detail view body NOT rendered until expanded.
    expect(screen.queryByText(/No detail available yet/i)).toBeNull();
  });

  it("clicking expand shows the SubagentDetailView body", () => {
    const session = sessionWithAgent("abc123", {
      displayName: "explorer",
      status: "running",
      activity: "reading src/foo.ts",
      toolUses: 3,
    });
    render(wrapInProviders(
      <AgentToolRenderer
        toolName="Agent"
        args={{ subagent_type: "Explore", prompt: "do work" }}
        status="running"
        context={makeContext(session, "sess_42")}
        toolDetails={{
          displayName: "explorer",
          status: "running",
          activity: "reading src/foo.ts",
          agentId: "abc123",
        }}
      />
    ));
    fireEvent.click(screen.getByTitle(/Expand to inspect/i));
    // After expanding without entries[], Tier-4 placeholder shows
    // (Tier-2 footnote was removed in add-subagent-inspector §14).
    expect(screen.getByText(/No detail available yet/i)).toBeTruthy();
  });

  it("inline expand does NOT resync when the timeline already has entries", () => {
    const send = vi.fn();
    const session = sessionWithAgent("abc123", {
      status: "running",
      entries: [{ kind: "text", text: "hi", ts: 0 }],
    });
    render(wrapInProviders(
      <AgentToolRenderer
        toolName="Agent"
        args={{ subagent_type: "Explore", prompt: "do work" }}
        status="running"
        context={makeContext(session, "sess_42", send)}
        toolDetails={{ displayName: "explorer", status: "running", agentId: "abc123" }}
      />
    ));
    fireEvent.click(screen.getByTitle(/Expand to inspect/i));
    expect(send).not.toHaveBeenCalled();
  });

  // X4 (change: resolve-subagent-inspector-by-session-id): the populated-timeline
  // guard survives Open — navigating to the page sends no resync from the card.
  it("X4: Open does NOT resync when the timeline already has entries", () => {
    const send = vi.fn();
    const session = sessionWithAgent("abc123", {
      status: "running",
      entries: [{ kind: "text", text: "hi", ts: 0 }],
    });
    renderAt(
      <AgentToolRenderer
        toolName="Agent"
        args={{ subagent_type: "Explore", prompt: "do work" }}
        status="running"
        context={makeContext(session, "sess_42", send)}
        toolDetails={{ displayName: "explorer", status: "running", agentId: "abc123" }}
      />
    );
    fireEvent.click(screen.getByTitle(/Open subagent detail/i));
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "subagent_resync_request" }));
  });

  // Open navigates to the full-screen page; no dialog, no new tab.
  // See change: background-subagent-ux (D7).
  it("Open navigates to /session/:sid/subagent/:aid (no dialog, no new tab)", () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const nav = renderAt(
      <AgentToolRenderer
        toolName="Agent"
        args={{ subagent_type: "Explore" }}
        status="running"
        context={makeContext(sessionWithAgent("abc123"), "sess_42")}
        toolDetails={{ displayName: "explorer", status: "running", agentId: "abc123" }}
      />
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByTitle(/Open subagent detail/i));
    expect(nav.history.at(-1)).toBe("/session/sess_42/subagent/abc123");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("Open stays disabled while queued (no navigation)", () => {
    const nav = renderAt(
      <AgentToolRenderer
        toolName="Agent"
        args={{ subagent_type: "Explore" }}
        status="running"
        context={makeContext(sessionWithAgent("abc123"), "sess_42")}
        toolDetails={{ displayName: "explorer", status: "queued", agentId: "abc123" }}
      />
    );
    const btn = screen.getByTitle(/Subagent id not yet available/i) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(nav.history.at(-1)).toBe("/");
  });

  it("popout button is disabled when agentId is missing (no dialog opens)", () => {
    render(wrapInProviders(
      <AgentToolRenderer
        toolName="Agent"
        args={{ subagent_type: "Explore" }}
        status="running"
        context={makeContext()}
        toolDetails={{ displayName: "explorer", status: "running" }}
      />
    ));
    const btn = screen.getByTitle(/Subagent id not yet available/i);
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(btn);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

// See change: show-background-subagents-in-dock (tasks 2.1–2.3, test-plan #E2, #E3, #F5).
describe("AgentToolRenderer — background started card (D2)", () => {
  afterEach(() => cleanup());

  const bgArgs = { subagent_type: "docs-writer", description: "write the docs", prompt: "p" };
  const renderBg = (toolStatus: "running" | "complete", detailsStatus: string | undefined, session?: SessionState) =>
    render(wrapInProviders(
      <AgentToolRenderer
        toolName="Agent"
        args={bgArgs}
        status={toolStatus}
        result="Started background subagent bg-7a3f (running)"
        context={makeContext(session, "s1")}
        toolDetails={{ background: true, id: "bg-7a3f", ...(detailsStatus ? { status: detailsStatus } : {}) }}
      />,
    ));

  const cells: Array<["running" | "complete", string | undefined]> = [];
  for (const ts of ["running", "complete"] as const) {
    for (const ds of ["running", "completed", "error", "aborted", "stopped", undefined]) cells.push([ts, ds]);
  }

  it.each(cells)("tool %s × details.status %s → started card only (#E2)", (ts, ds) => {
    const { container } = renderBg(ts, ds);
    expect(screen.getByText("Started in background")).toBeTruthy();
    expect(screen.getByText("bg-7a3f")).toBeTruthy();
    expect(screen.getByText(/In Processes/)).toBeTruthy();
    expect(container.querySelector(".animate-spin")).toBeNull();
    expect(screen.queryByTestId("elapsed-badge")).toBeNull();
    expect(screen.queryByTestId("agent-run-time")).toBeNull();
    expect(screen.queryByTestId("agent-activity-row")).toBeNull();
    expect(screen.queryByTestId("agent-stop-row")).toBeNull();
    expect(screen.queryByText("Details")).toBeNull();
    expect(screen.queryByText("Popout")).toBeNull();
    // No result block either: the card only says "started".
    expect(screen.queryByText(/Started background subagent bg-7a3f/)).toBeNull();
  });

  it("a rejected background call (limit reached, no bg- id) is not shown as started", () => {
    render(wrapInProviders(
      <AgentToolRenderer
        toolName="Agent"
        args={bgArgs}
        status="error"
        result="Background limit reached"
        context={makeContext(undefined, "s1")}
        toolDetails={{ background: true, status: "rejected", outstanding: ["bg-1"] }}
      />,
    ));
    expect(screen.queryByText("Started in background")).toBeNull();
  });

  it("a foreground running card is unchanged (#E3)", () => {
    render(wrapInProviders(
      <AgentToolRenderer
        toolName="Agent"
        args={{ subagent_type: "Explore" }}
        status="running"
        context={makeContext(undefined, "s1")}
        toolDetails={{ status: "running", agentId: "ag-1", durationMs: 1000 }}
      />,
    ));
    expect(screen.getByTestId("agent-run-time")).toBeTruthy();
    expect(screen.getByTestId("agent-activity-row")).toBeTruthy();
    expect(screen.queryByText("Started in background")).toBeNull();
  });

  it("the card markup never changes while the background run progresses or ends (#F5)", () => {
    const sub = (status: SubagentState["status"]) =>
      ({ pluginState: subagentSlot(new Map([["sub-1", { id: "sub-1", type: "docs-writer", description: "write the docs", status, background: true } as SubagentState]])) });
    const { container, rerender } = renderBg("complete", "running", sub("running"));
    const first = container.innerHTML;
    for (const status of ["completed", "failed", "stopped"] as const) {
      rerender(wrapInProviders(
        <AgentToolRenderer
          toolName="Agent"
          args={bgArgs}
          status="complete"
          result="Started background subagent bg-7a3f (running)"
          context={makeContext(sub(status), "s1")}
          toolDetails={{ background: true, id: "bg-7a3f", status: "running" }}
        />,
      ));
      expect(container.innerHTML).toBe(first);
    }
  });
});
