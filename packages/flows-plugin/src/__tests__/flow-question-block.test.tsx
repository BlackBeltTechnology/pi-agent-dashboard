/**
 * The Question block fits any question length: options summary, two-line
 * clamp, expanded full text + numbered options in a bounded scroll box, the
 * context block as plain text, and no remaining time without `expiresAt`.
 * test-plan #E10, #E11, #E27, #X2. See change: adopt-flow-parent-mailbox (D4).
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FlowQuestionBlock } from "../client/FlowQuestionBlock.js";
import type { FlowQuestionState } from "../types.js";

afterEach(() => cleanup());

const NOW = 1_000_000;
const q = (over: Partial<FlowQuestionState> = {}): FlowQuestionState => ({
  id: "q-7f2",
  stepId: "implement",
  question: "REST or tRPC for /api/flows/history?",
  options: ["REST", "tRPC"],
  expiresAt: NOW + 58 * 60_000,
  ...over,
});

describe("Question block options (E10)", () => {
  it.each([
    [undefined, "free answer"],
    [[], "free answer"],
    [["REST"], "REST"],
    [["a", "b", "c", "d"].map((c) => c.repeat(16)), ["a", "b", "c", "d"].map((c) => c.repeat(16)).join(" · ")],
    [["a", "b", "c", "d", "e"], "5 options"],
    [["x".repeat(17)], "1 options"],
  ] as Array<[string[] | undefined, string]>)("options %j → %s", (options, text) => {
    render(<FlowQuestionBlock q={q({ options })} now={NOW} />);
    expect(screen.getByTestId("flow-question-options").textContent).toBe(text);
  });

  it("short question: header QUESTION · 58m, footer unread + Ask session", () => {
    render(<FlowQuestionBlock q={q()} now={NOW} />);
    const block = screen.getByTestId("flow-card-question");
    expect(within(block).getByTestId("flow-question-toggle").textContent).toContain("QUESTION· 58m");
    expect(screen.getByTestId("flow-question-note").textContent).toBe("unread");
    expect(screen.getByTestId("flow-question-ask").textContent).toContain("Ask session");
  });
});

describe("Question block clamp (E11)", () => {
  it("clamps a 1 200-char question; the chevron shows full text and a numbered list in max-h-32", () => {
    const long = "word ".repeat(240).trim();
    render(<FlowQuestionBlock q={q({ question: long, options: ["one option text that is long", "two", "three"] })} now={NOW} />);
    const text = screen.getByTestId("flow-question-text");
    expect(text.className).toContain("line-clamp-2");
    expect(text.getAttribute("title")).toBe(long);
    fireEvent.click(screen.getByTestId("flow-question-toggle"));
    const full = screen.getByTestId("flow-question-full");
    expect(full.className).toContain("max-h-32");
    expect(full.className).toContain("overflow-auto");
    expect(full.textContent).toContain(long);
    const ol = full.querySelector("ol");
    expect(ol?.querySelectorAll("li")).toHaveLength(3);
  });
});

describe("Question context block (E27)", () => {
  it("summary, file counts, markup kept as text", () => {
    const evil = "<img src=x onerror=alert(1)>";
    render(
      <FlowQuestionBlock
        q={q({
          context: {
            values: { api_style: evil, target_env: "staging" },
            changes: [
              { path: "packages/server/src/routes/flows.ts", added: 84, removed: 3 },
              { path: "packages/server/src/routes/flows.test.ts", added: 41, removed: 0 },
            ],
            upstream: { plan: "Add a read-only GET route." },
          },
        })}
        now={NOW}
      />,
    );
    fireEvent.click(screen.getByTestId("flow-question-toggle"));
    expect(screen.getByTestId("flow-question-context-summary").textContent).toBe("2 values · 2 files · 1 upstream");
    fireEvent.click(within(screen.getByTestId("flow-question-context")).getByRole("button"));
    const files = screen.getAllByTestId("flow-question-context-file");
    expect(files[0].textContent).toContain("+84");
    expect(files[0].textContent).toContain("-3");
    const ctx = screen.getByTestId("flow-question-context");
    expect(ctx.querySelector("img")).toBeNull();
    expect(ctx.textContent).toContain(evil);
    expect(ctx.textContent).toContain("Add a read-only GET route.");
  });
});

describe("older pi-flows (X2)", () => {
  it("no expiresAt and no context → no remaining time, no Context section", () => {
    render(<FlowQuestionBlock q={q({ expiresAt: undefined, timeoutS: undefined })} now={NOW} />);
    expect(screen.queryByTestId("flow-question-remaining")).toBeNull();
    fireEvent.click(screen.getByTestId("flow-question-toggle"));
    expect(screen.queryByTestId("flow-question-context")).toBeNull();
  });

  it("remaining time reads `due` once passed", () => {
    render(<FlowQuestionBlock q={q({ expiresAt: NOW - 1 })} now={NOW} />);
    expect(screen.getByTestId("flow-question-remaining").textContent).toBe("· due");
  });
});
