/**
 * Renames + deprecated aliases (page mode). See change: background-subagent-ux (D7).
 */
import { withUiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import { cleanup, render } from "@testing-library/react";
import type React from "react";
import { afterEach, describe, expect, it } from "vitest";
import * as entry from "../index.js";
import { SubagentDetailClaim } from "../SubagentDetailClaim.js";
import { SubagentDetailPage } from "../SubagentDetailPage.js";
import { SubagentDetailView, type SessionStateLike } from "../SubagentDetailView.js";
import type { SubagentState } from "../types.js";

const MockMarkdown: React.FC<{ content: string }> = ({ content }) => <div>{content}</div>;
const session: SessionStateLike = {
  subagents: new Map([["a1", {
    id: "a1", type: "Explore", description: "", status: "running", displayName: "explorer",
    entries: [{ kind: "text", text: "hello", ts: 1 }],
  } as unknown as SubagentState]]),
};
const wrap = (ui: React.ReactElement) => render(withUiPrimitiveProvider({ "ui:markdown-content": MockMarkdown }, ui));

describe("subagent detail renames", () => {
  afterEach(cleanup);

  it("exports new names and deprecated aliases that are identical; claim stays lazy", () => {
    expect(entry.SubagentDetailPage).toBe(SubagentDetailPage);
    expect(entry.SubagentPopoutPage).toBe(entry.SubagentDetailPage);
    expect(SubagentDetailClaim).toBeTypeOf("function");
    // The claim is a lazy shell-overlay-route module: never in the eager entry.
    expect("SubagentDetailClaim" in entry).toBe(false);
    expect("SubagentPopoutClaim" in entry).toBe(false);
  });

  it('mode "popout" renders identically to "page"', () => {
    const html = (mode: "page" | "popout") => {
      const { container, unmount } = wrap(<SubagentDetailView session={session} agentId="a1" mode={mode} />);
      const out = container.innerHTML;
      unmount();
      return out;
    };
    expect(html("popout")).toBe(html("page"));
    expect(html("page")).toContain("hello");
  });
});
