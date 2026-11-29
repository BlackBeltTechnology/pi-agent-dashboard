/** SimPageView + timeline + review queues (task 8.3). See change: add-self-improvement-memory. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SimPageView, type SimPageViewProps } from "../SimPageView.js";
import { detail, problemsResponse } from "./fixtures.js";

afterEach(cleanup);

function setup(over: Partial<SimPageViewProps> = {}) {
  const props: SimPageViewProps = {
    folderName: "p",
    scope: "project",
    onScope: vi.fn(),
    tab: "problems",
    onTab: vi.fn(),
    data: problemsResponse(),
    selected: detail(),
    onSelect: vi.fn(),
    drafts: [{ id: "d-01jdraftdraft", path: "AGENTS.md", scope: "project", tool: "edit", at: "2026-11-23T00:00:00Z", model: "faux-1" }],
    onSaveGlobs: vi.fn(),
    onObserve: vi.fn(),
    onBack: vi.fn(),
    timeline: { mark: vi.fn(), revert: vi.fn(), approve: vi.fn(), merge: vi.fn() },
    review: { link: vi.fn(async () => {}), dismiss: vi.fn(), approve: vi.fn(), open: vi.fn() },
    ...over,
  };
  render(<SimPageView {...props} />);
  return props;
}

describe("problems tab", () => {
  it("lists problems with attempts, pending and hit rate", () => {
    setup();
    const rows = screen.getAllByTestId("sim-problem-row");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("Premature completion");
    expect(rows[0].textContent).toContain("50%");
    expect(rows[1].textContent).toContain("n/a");
  });

  it("timeline shows each attempt's model chip and labels automatic outcomes local evidence", () => {
    setup();
    const attempts = screen.getAllByTestId("sim-attempt");
    expect(attempts.map((a) => within(a).getByTestId("sim-model-chip").textContent)).toEqual(["faux-1", "faux-2"]);
    expect(within(attempts[0]).getByTestId("sim-outcome-source").textContent).toMatch(/local evidence/);
    expect(within(attempts[0]).getByText("3/20 → 0/20")).toBeTruthy();
  });

  it("mark, revert and merge call their actions", () => {
    const p = setup();
    const first = screen.getAllByTestId("sim-attempt")[0];
    fireEvent.change(within(first).getByTestId("sim-mark-select"), { target: { value: "missed" } });
    expect(p.timeline.mark).toHaveBeenCalledWith("a-01jabcdefgh", 0, "missed");
    fireEvent.click(within(first).getByTestId("sim-revert"));
    expect(p.timeline.revert).toHaveBeenCalledWith("a-01jabcdefgh");
    fireEvent.change(screen.getByTestId("sim-merge-select"), { target: { value: "p-ba9876543210" } });
    fireEvent.click(screen.getByTestId("sim-merge-apply"));
    expect(p.timeline.merge).toHaveBeenCalledWith("p-0123456789ab", "p-ba9876543210");
  });

  it("scope toggle and observe", () => {
    const p = setup();
    fireEvent.click(screen.getByTestId("sim-scope-global"));
    expect(p.onScope).toHaveBeenCalledWith("global");
    fireEvent.click(screen.getByTestId("sim-observe"));
    expect(p.onObserve).toHaveBeenCalled();
  });
});

describe("review tab", () => {
  it("links a draft with parsed predictions, dismisses, approves web-derived", async () => {
    const p = setup({ tab: "review" });
    expect(screen.getByTestId("sim-tab-review").textContent).toContain("2");
    fireEvent.click(screen.getByTestId("sim-draft-link"));
    fireEvent.change(screen.getByTestId("sim-link-problem"), { target: { value: "Premature completion" } });
    fireEvent.change(screen.getByTestId("sim-link-rationale"), { target: { value: "root cause" } });
    fireEvent.change(screen.getByTestId("sim-link-predict"), { target: { value: "err:bash:enoent\nnpm test" } });
    fireEvent.click(screen.getByTestId("sim-link-submit"));
    await waitFor(() =>
      expect(p.review.link).toHaveBeenCalledWith("d-01jdraftdraft", {
        problem: { id: "p-0123456789ab" },
        rationale: "root cause",
        predicted: [
          { kind: "signature", value: "err:bash:enoent" },
          { kind: "oracle", value: "npm test" },
        ],
      }),
    );
    fireEvent.click(screen.getByTestId("sim-draft-dismiss"));
    expect(p.review.dismiss).toHaveBeenCalledWith("d-01jdraftdraft");
    fireEvent.click(within(screen.getByTestId("sim-withheld-queue")).getByTestId("sim-approve"));
    expect(p.review.approve).toHaveBeenCalledWith("a-01jwebwebwe");
  });

  it("a refused link shows the server error", async () => {
    setup({ tab: "review", review: { link: vi.fn(async () => { throw new Error("refused by content screen — rationale: secret (sk-key)"); }), dismiss: vi.fn(), approve: vi.fn(), open: vi.fn() } });
    fireEvent.click(screen.getByTestId("sim-draft-link"));
    fireEvent.change(screen.getByTestId("sim-link-problem"), { target: { value: "New" } });
    fireEvent.change(screen.getByTestId("sim-link-rationale"), { target: { value: "x" } });
    fireEvent.change(screen.getByTestId("sim-link-predict"), { target: { value: "err:bash:enoent" } });
    fireEvent.click(screen.getByTestId("sim-link-submit"));
    expect((await screen.findByTestId("sim-link-error")).textContent).toMatch(/content screen/);
  });
});

describe("settings tab", () => {
  it("adds a project glob", () => {
    const p = setup({ tab: "settings", projectGlobs: { custom: [], defaults: ["AGENTS.md"] } });
    const box = screen.getByTestId("sim-project-globs");
    fireEvent.change(within(box).getByRole("textbox"), { target: { value: ".pi/tools/**" } });
    fireEvent.submit(within(box).getByRole("textbox").closest("form") as HTMLFormElement);
    expect(p.onSaveGlobs).toHaveBeenCalledWith([".pi/tools/**"]);
  });
});
