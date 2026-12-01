/**
 * `AgentCardShell` question accent: a purple border replaces the status
 * border; selection (blue) still wins. test-plan #E26.
 * See change: adopt-flow-parent-mailbox (agent-card delta).
 */
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AgentCardShell } from "../AgentCardShell.js";

afterEach(cleanup);

function classOf(props: { accent?: "question"; selected?: boolean }): string {
  const { container } = render(<AgentCardShell name="implement" status="running" {...props} />);
  return (container.firstElementChild as HTMLElement).className;
}

describe("AgentCardShell accent (E26)", () => {
  it("no accent, not selected → the running (yellow) border", () => {
    const c = classOf({});
    expect(c).toContain("border-yellow-500/30");
    expect(c).not.toContain("accent-purple");
  });

  it("question accent, not selected → purple replaces yellow", () => {
    const c = classOf({ accent: "question" });
    expect(c).toContain("border-[var(--accent-purple)]");
    expect(c).not.toContain("border-yellow-500/30");
  });

  it("question accent, selected → blue (selection wins)", () => {
    const c = classOf({ accent: "question", selected: true });
    expect(c).toContain("border-blue-500/60");
    expect(c).not.toContain("accent-purple");
    expect(c).not.toContain("border-yellow-500/30");
  });
});
