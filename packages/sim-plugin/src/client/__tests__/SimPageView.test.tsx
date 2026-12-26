/**
 * The SIM page through its props.
 * Folded from openspec/changes/redesign-sim-page-and-agent-checks/test-plan.md: #F6 #F7 #F8 #F9 #F10 #X7 #X11.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SimAgent, SimAttempt, SimProblemDetail } from "../../shared/types.js";
import { EDITS, firstItem, SimPageView, type SimPageViewProps } from "../SimPageView.js";
import { attempt, detail, P1, P2, prediction, problemsResponse } from "./fixtures.js";

afterEach(cleanup);

const draft = { id: "d-01jdraftdraft", path: "AGENTS.md", scope: "project" as const, tool: "edit", at: "2026-11-23T00:00:00Z", model: "faux-1" };
const ok = () => vi.fn(async () => {});

function setup(over: Partial<SimPageViewProps> = {}) {
  const props: SimPageViewProps = {
    folderName: "p",
    scope: "project",
    onScope: vi.fn(),
    data: problemsResponse(),
    shown: P1,
    picked: true,
    onPick: vi.fn(),
    selected: detail(),
    drafts: [draft],
    settingsOpen: false,
    onSettings: vi.fn(),
    settings: { onObserve: vi.fn(), onSaveGlobs: vi.fn(), projectGlobs: { custom: [], defaults: ["AGENTS.md"] } },
    onBack: vi.fn(),
    actions: { mark: ok(), revert: ok(), review: ok(), merge: ok(), startAgent: vi.fn(async () => "started" as const), ignoreAgent: ok() },
    edits: { link: ok(), dismiss: ok() },
    ...over,
  };
  const view = render(<SimPageView {...props} />);
  return { ...props, update: (next: Partial<SimPageViewProps>) => view.rerender(<SimPageView {...props} {...next} />) };
}
const withAttempt = (over: Partial<SimAttempt>) => ({ selected: detail([attempt(over)]) });
const withAgent = (agent: Partial<SimAgent>, p = {}) => withAttempt({ predictions: [prediction({ ...p, agent: { job: "j-1", kind: "check", phase: "suggested", sessionId: "s-1", ...agent } })] });
const $ = (id: string) => screen.getByTestId(id);
const click = (id: string) => fireEvent.click($(id));

describe("the list", () => {
  it("groups by next step and shows slugs as sentences; edits without a note are one entry", () => {
    const p = setup();
    expect($("sim-group-needs").textContent).toContain("Needs you (1)");
    expect(within($("sim-group-waiting")).getByTestId("sim-problem-row").textContent).toMatch(/Premature completion.*Not checked yet/);
    expect(within($("sim-group-finished")).getByTestId("sim-problem-row").textContent).toMatch(/Stale worktree modules.*Worked/);
    expect($("sim-page").textContent).not.toMatch(/hit rate|p-0123456789ab/i);
    click("sim-edits-row");
    expect(p.onPick).toHaveBeenCalledWith(EDITS);
  });

  it("a hidden note shows its reason, not a name", () => {
    const data = problemsResponse();
    data.problems[0] = { ...data.problems[0], name: undefined, hiddenReason: "what: secret (sk-key)", group: "finished", state: "hidden" };
    setup({ data, selected: undefined });
    const row = screen.getAllByTestId("sim-problem-row").find((r) => r.dataset.state === "hidden");
    expect(row?.textContent).toMatch(/Hidden note.*what: secret/);
  });

  it("opens on the first item that needs the user, then edits, then the rest", () => {
    const { problems } = problemsResponse();
    expect(firstItem(problems, 1)).toBe(EDITS);
    expect(firstItem(problems, 0)).toBe(P1);
    expect(firstItem([problems[1], { ...problems[0], group: "needs" }], 1)).toBe(P1);
    expect(firstItem([problems[1]], 0)).toBe(P2);
    expect(firstItem([], 0)).toBeUndefined();
  });

  it("explains itself when nothing is recorded, and reports unreadable files under the header", () => {
    setup({ data: problemsResponse({ problems: [], unreadable: 2 }), drafts: [], shown: undefined, selected: undefined });
    expect($("sim-empty").textContent).toMatch(/first note appears/);
    expect($("sim-unreadable").textContent).toMatch(/2$/);
  });

  it("switches to all projects", () => {
    const p = setup();
    fireEvent.change($("sim-scope"), { target: { value: "global" } });
    expect(p.onScope).toHaveBeenCalledWith("global");
  });
});

describe("F6 the user's answers", () => {
  it.each(["fixed", "reduced", "missed", "inconclusive"] as const)("%s is sent, and Change offers the answers again", async (result) => {
    const p = setup();
    click(`sim-answer-${result}`);
    expect(p.actions.mark).toHaveBeenCalledExactlyOnceWith("a-01jabcdefgh", 0, result);
    await waitFor(() => expect(($(`sim-answer-${result}`) as HTMLButtonElement).disabled).toBe(false));
    p.update(withAttempt({ predictions: [prediction({ result, source: "manual" })] }));
    expect($("sim-outcome-source").textContent).toBe("You decided this.");
    expect(screen.queryByTestId("sim-answer-fixed")).toBeNull();
    click("sim-answer-change");
    expect($(`sim-answer-${result}`).getAttribute("aria-pressed")).toBe("true");
    expect($("sim-answer-fixed")).toBeTruthy();
  });

  it("a refused answer is shown at the prediction", async () => {
    const actions = { ...setup().actions, mark: vi.fn(async () => Promise.reject(new Error("read only"))) };
    cleanup();
    setup({ actions });
    click("sim-answer-fixed");
    expect((await screen.findByTestId("sim-check-error")).textContent).toBe("read only");
  });

  it("says where an automatic result came from", () => {
    setup(withAttempt({ predictions: [prediction({ result: "fixed", source: "oracle", localEvidence: true })] }));
    expect($("sim-outcome-source").textContent).toMatch(/later sessions on this computer/);
  });

  it("undo and merge are in the menu; an undone fix has no answers", async () => {
    const p = setup();
    click("sim-fix-menu");
    click("sim-revert");
    expect(p.actions.revert).toHaveBeenCalledWith("a-01jabcdefgh");
    click("sim-fix-menu");
    click("sim-merge-open");
    expect($("sim-merge").textContent).toMatch(/can't be undone/);
    fireEvent.change($("sim-merge-select"), { target: { value: P2 } });
    await waitFor(() => expect(($("sim-merge-apply") as HTMLButtonElement).disabled).toBe(false));
    click("sim-merge-apply");
    expect(p.actions.merge).toHaveBeenCalledWith(P1, P2);
    p.update(withAttempt({ status: "reverted" }));
    expect($("sim-undone-notice")).toBeTruthy();
    expect(screen.queryByTestId("sim-answer-fixed")).toBeNull();
    expect(screen.queryByTestId("sim-agent-check")).toBeNull();
  });
});

describe("sharing", () => {
  const web = (over: Partial<SimAttempt>) => withAttempt({ trust: "web-derived", deliverable: false, ...over });

  it("an undecided note can be shared or kept; no agent works on it meanwhile", () => {
    const p = setup(web({ withheldKind: "unreviewed" }));
    expect(screen.queryByTestId("sim-agent-check")).toBeNull();
    click("sim-approve");
    expect(p.actions.review).toHaveBeenCalledWith("a-01jabcdefgh", "approve");
  });

  it("don't share", () => {
    const p = setup(web({ withheldKind: "unreviewed" }));
    click("sim-decline");
    expect(p.actions.review).toHaveBeenCalledWith("a-01jabcdefgh", "decline");
  });

  it("a kept note stays readable and can be shared; a shared one can be withdrawn; a hidden one offers neither", () => {
    const p = setup(web({ withheldKind: "declined" }));
    expect($("sim-attempt").textContent).toContain("Added a verify-before-done rule");
    expect($("sim-approve")).toBeTruthy();
    expect(screen.queryByTestId("sim-decline")).toBeNull();
    p.update(web({ deliverable: true, reviewed: true }));
    click("sim-fix-menu");
    click("sim-stop-sharing");
    expect(p.actions.review).toHaveBeenCalledWith("a-01jabcdefgh", "decline");
    p.update(web({ withheldKind: "screen", withheldReason: "what: secret", what: "[withheld]" }));
    expect($("sim-hidden-notice").textContent).toContain("what: secret");
    expect(screen.queryByTestId("sim-approve")).toBeNull();
    expect($("sim-attempt").textContent).not.toContain("[withheld]");
  });
});

describe("F8 which try is shown", () => {
  const failed = attempt({ predictions: [prediction({ result: "missed", source: "manual" })] });
  const undone = attempt({ id: "a-01jabcdefgi", status: "reverted", what: "Second change", at: "2026-11-21T10:00:00.000Z", provenance: { projectName: "p", model: "faux-2" } });

  it("a failed first try under an undone second one is shown in full; each try has its own model", () => {
    setup({ selected: detail([failed, undone], failed.id) });
    const [first, second] = screen.getAllByTestId("sim-attempt");
    expect(first.dataset).toMatchObject({ attemptId: failed.id, current: "true" });
    expect(first.textContent).toContain("Added a verify-before-done rule");
    expect(second).toHaveProperty("open", false);
    second.setAttribute("open", "");
    fireEvent(second, new Event("toggle"));
    expect(second.textContent).toContain("Second change");
    expect(screen.getAllByTestId("sim-attempt-meta").map((m) => m.textContent?.match(/faux-\d/)?.[0])).toEqual(["faux-1", "faux-2"]);
  });

  it("an undecided first try under a newer one is open, with its decision", () => {
    const undecided = attempt({ trust: "web-derived", deliverable: false, withheldKind: "unreviewed" });
    const p = setup({ selected: detail([undecided, attempt({ id: "a-01jabcdefgi" })]) });
    const earlier = screen.getAllByTestId("sim-attempt")[1];
    expect(earlier).toHaveProperty("open", true);
    fireEvent.click(within(earlier).getByTestId("sim-decline"));
    expect(p.actions.review).toHaveBeenCalledWith(undecided.id, "decline");
  });
});

describe("edits without a note", () => {
  const open = (over: Partial<SimPageViewProps> = {}) => setup({ shown: EDITS, selected: undefined, ...over });
  const fill = (id: string, value: string) => fireEvent.change($(id), { target: { value } });

  it("F9 an existing problem is picked by id, though it is shown as a sentence", async () => {
    const p = open();
    click("sim-draft-link");
    const options = within($("sim-link-existing")).getAllByRole("option");
    expect(options.map((o) => o.textContent)).toContain("Stale worktree modules");
    fill("sim-link-existing", P2);
    expect(screen.queryByTestId("sim-link-problem")).toBeNull();
    fill("sim-link-rationale", "root cause");
    fill("sim-link-predict", "err:bash:enoent\nnpm test");
    click("sim-link-submit");
    await waitFor(() => expect(p.edits.link).toHaveBeenCalledWith(draft.id, {
      problem: { id: P2 },
      rationale: "root cause",
      predicted: [{ kind: "signature", value: "err:bash:enoent" }, { kind: "oracle", value: "npm test" }],
    }));
  });

  it("X11 a refused save keeps the typed text and shows the reason", async () => {
    open({ edits: { dismiss: ok(), link: vi.fn(async () => Promise.reject(new Error("refused by content screen — rationale: secret"))) } });
    click("sim-draft-link");
    fill("sim-link-problem", "New one");
    fill("sim-link-rationale", "uses a key");
    fill("sim-link-predict", "npm test");
    click("sim-link-submit");
    expect((await screen.findByTestId("sim-link-error")).textContent).toMatch(/content screen/);
    expect(["sim-link-problem", "sim-link-rationale", "sim-link-predict"].map((id) => ($(id) as HTMLInputElement).value)).toEqual(["New one", "uses a key", "npm test"]);
    expect(($("sim-link-submit") as HTMLButtonElement).disabled).toBe(false);
  });

  it("a user-wide edit asks for an error, and only edits of the shown scope are listed", async () => {
    const p = open({ scope: "global", drafts: [draft, { ...draft, id: "d-01jglobaledit", scope: "global" }] });
    expect(screen.getAllByTestId("sim-draft-row")).toHaveLength(1);
    click("sim-draft-link");
    expect($("sim-link-form").textContent).toContain("Which error should stop?");
    fill("sim-link-problem", "New one");
    fill("sim-link-rationale", "x");
    fill("sim-link-predict", "err:bash:enoent");
    click("sim-link-submit");
    await waitFor(() => expect(p.edits.link).toHaveBeenCalledWith("d-01jglobaledit", expect.objectContaining({ predicted: [{ kind: "signature", value: "err:bash:enoent" }] })));
    click("sim-draft-dismiss");
    expect(p.edits.dismiss).toHaveBeenCalledWith("d-01jglobaledit");
  });
});

describe("F10 settings", () => {
  const lastRun = { at: "2026-12-21T19:50:00Z", changed: 2, sessions: 40, filesRead: 1, durationMs: 5 };

  it.each([["project", true], ["global", false]] as const)("%s: reads later sessions; path patterns %s", (scope, paths) => {
    const p = setup({ scope, settingsOpen: true, data: problemsResponse({ observer: { running: false, lastRun } }) });
    expect($("sim-observe").textContent).toBe("Read later sessions now");
    expect($("sim-settings").textContent).toMatch(/doesn't run any checks/);
    expect($("sim-observer-last").textContent).toMatch(/40 sessions, 2 new results/);
    click("sim-observe");
    expect(p.settings.onObserve).toHaveBeenCalled();
    expect(!!screen.queryByTestId("sim-project-paths")).toBe(paths);
  });

  it("opens from the header and adds a path pattern", () => {
    const p = setup();
    click("sim-settings-open");
    expect(p.onSettings).toHaveBeenCalledWith(true);
    p.update({ settingsOpen: true });
    const input = within($("sim-project-globs")).getByRole("textbox");
    fireEvent.change(input, { target: { value: ".pi/tools/**" } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);
    expect(p.settings.onSaveGlobs).toHaveBeenCalledWith([".pi/tools/**"]);
  });
});

describe("agent checks", () => {
  it("a note recorded here starts at once; another one is confirmed with the hash on screen", async () => {
    const p = setup();
    click("sim-agent-check");
    await waitFor(() => expect(p.actions.startAgent).toHaveBeenCalledWith("check", "a-01jabcdefgh", 0, undefined));
    cleanup();
    const q = setup(withAttempt({ recordedHere: false, contentHash: "b".repeat(64), problemDescription: "agent says done", startsIn: "packages/kb" }));
    click("sim-agent-check");
    const box = await screen.findByTestId("sim-agent-confirm");
    // Everything the session gets is on screen: the note's own problem text, the folder, the whole command.
    expect(box.textContent).toMatch(/Premature completion.*agent says done.*packages\/kb/);
    expect($("sim-prediction-value").className).not.toContain("max-h");
    expect(q.actions.startAgent).not.toHaveBeenCalled();
    click("sim-agent-confirm-run");
    await waitFor(() => expect(q.actions.startAgent).toHaveBeenCalledWith("check", "a-01jabcdefgh", 0, "b".repeat(64)));
    await waitFor(() => expect(screen.queryByTestId("sim-agent-confirm")).toBeNull());
  });

  it("the keyboard stays with the question, and returns to the prediction on Cancel", async () => {
    setup(withAttempt({ recordedHere: false }));
    $("sim-agent-check").focus();
    click("sim-agent-check");
    const box = await screen.findByTestId("sim-agent-confirm");
    expect(document.activeElement).toBe(box);
    click("sim-agent-confirm-cancel");
    expect(document.activeElement).toBe($("sim-prediction"));
  });

  it("content that changed after it was shown is refused, shown and confirmed again", async () => {
    const startAgent = vi.fn(async () => "confirm" as "confirm" | "started");
    const p = setup({ ...withAttempt({ recordedHere: false, contentHash: "b".repeat(64) }), actions: { ...setup().actions, startAgent } });
    cleanup();
    const q = setup({ ...withAttempt({ recordedHere: false, contentHash: "b".repeat(64) }), actions: { ...p.actions, startAgent } });
    click("sim-agent-check");
    // A poll replaces the note while the question is open: the click still confirms what was asked about.
    await screen.findByTestId("sim-agent-confirm");
    q.update({ ...withAttempt({ recordedHere: false, contentHash: "c".repeat(64), what: "New content" }), actions: { ...p.actions, startAgent } });
    click("sim-agent-confirm-run");
    await waitFor(() => expect(startAgent).toHaveBeenLastCalledWith("check", "a-01jabcdefgh", 0, "b".repeat(64)));
    expect((await screen.findByText(/changed after it was shown/)).getAttribute("role")).toBe("alert");
    startAgent.mockResolvedValueOnce("started");
    await waitFor(() => expect(($("sim-agent-confirm-run") as HTMLButtonElement).disabled).toBe(false));
    click("sim-agent-confirm-run");
    await waitFor(() => expect(startAgent).toHaveBeenLastCalledWith("check", "a-01jabcdefgh", 0, "c".repeat(64)));
  });

  it("the second question waits for the new content and stays bound to it", async () => {
    const startAgent = vi.fn(async () => "confirm" as const);
    const actions = { ...setup().actions, startAgent };
    cleanup();
    const note = (c: string) => ({ ...withAttempt({ recordedHere: false, contentHash: c.repeat(64) }), actions });
    const p = setup(note("b"));
    click("sim-agent-check");
    await screen.findByTestId("sim-agent-confirm");
    click("sim-agent-confirm-run");
    await screen.findByText(/changed after it was shown/);
    const button = () => $("sim-agent-confirm-run") as HTMLButtonElement;
    expect(button().disabled).toBe(true); // still the refused content
    p.update(note("c"));
    await waitFor(() => expect(button().disabled).toBe(false));
    p.update(note("d")); // swapped between reading and clicking
    click("sim-agent-confirm-run");
    await waitFor(() => expect(startAgent).toHaveBeenLastCalledWith("check", "a-01jabcdefgh", 0, "c".repeat(64)));
  });

  it("running: linked, truthful, still answerable, and no second start on this problem", () => {
    const other = prediction({ value: "npm run lint" });
    setup(withAttempt({ predictions: [prediction({ agent: { job: "j-1", kind: "check", phase: "running", sessionId: "s 1" } }), other] }));
    expect($("sim-agent-running").textContent).toMatch(/told not to change your files/);
    expect($("sim-agent-session").getAttribute("href")).toBe("/session/s%201");
    expect(screen.getAllByTestId("sim-answer-fixed")).toHaveLength(2);
    expect(($("sim-agent-check") as HTMLButtonElement).disabled).toBe(true);
  });

  it.each([
    ["settled", "check", /without suggesting/],
    ["no-extension", "check", /didn't load/],
    ["tool-removed", "check", /folder policy/],
    ["start-failed", "check", /could not be started/],
    ["settled", "fix", /without recording another fix. It may have changed files/],
  ] as const)("stopped (%s, %s) says why and offers to ask again", (reason, kind, text) => {
    setup(withAgent({ phase: "stopped", kind, reason }, kind === "fix" ? { result: "missed", source: "manual" } : {}));
    expect($("sim-agent-stopped").textContent).toMatch(text);
    expect($(kind === "fix" ? "sim-agent-retry" : "sim-agent-check")).toBeTruthy();
  });

  it("no agent for an error, a user-wide note or a note kept from agents", () => {
    setup(withAttempt({ predictions: [prediction({ kind: "signature", value: "err:bash:enoent" })] }));
    expect(screen.queryByTestId("sim-agent-check")).toBeNull();
    expect($("sim-answer-fixed")).toBeTruthy();
    cleanup();
    setup({ scope: "global" });
    expect(screen.queryByTestId("sim-agent-check")).toBeNull();
  });
});

describe("F7 suggestions", () => {
  const primary = () => {
    const s = $("sim-agent-suggestion");
    return within(s).getAllByRole("button").filter((b) => b.className.includes("--accent-solid")).map((b) => b.textContent);
  };

  it.each([
    ["missed with a next step", { verdict: "missed", reason: "Still fails.", next: "Name it." }, "Let an agent fix it"],
    ["missed without one", { verdict: "missed", reason: "Still fails." }, "Just save the result"],
    ["fixed", { verdict: "fixed", reason: "Passes." }, "Just save the result"],
    ["outdated", { verdict: "outdated", reason: "The skill is gone." }, "Mark as undone"],
  ] as const)("%s → one main button: %s", (_n, suggestion, label) => {
    setup(withAgent({ suggestion }));
    expect($("sim-agent-suggestion").textContent).toContain(suggestion.reason);
    expect(primary()).toEqual([label]);
  });

  it("nothing is stored before a click; each button does its own thing", async () => {
    const p = setup(withAgent({ suggestion: { verdict: "fixed", reason: "Passes." } }));
    expect(p.actions.mark).not.toHaveBeenCalled();
    click("sim-agent-accept");
    expect(p.actions.mark).toHaveBeenCalledWith("a-01jabcdefgh", 0, "fixed");
    await waitFor(() => expect(($("sim-agent-ignore") as HTMLButtonElement).disabled).toBe(false));
    click("sim-agent-ignore");
    expect(p.actions.ignoreAgent).toHaveBeenCalledWith("j-1");
    p.update(withAgent({ suggestion: { verdict: "outdated", reason: "Gone." } }));
    await waitFor(() => expect(($("sim-agent-outdated") as HTMLButtonElement).disabled).toBe(false));
    click("sim-agent-outdated");
    expect(p.actions.revert).toHaveBeenCalledWith("a-01jabcdefgh");
    expect(p.actions.mark).toHaveBeenCalledTimes(1);
  });
});

describe("another try by an agent", () => {
  const failed = (over: Partial<SimAttempt> = {}): { selected: SimProblemDetail } => withAttempt({ predictions: [prediction({ result: "missed", source: "manual" })], ...over });

  it("is offered for a failed result only, and confirmed for a note from elsewhere", async () => {
    const p = setup(failed());
    click("sim-agent-retry");
    await waitFor(() => expect(p.actions.startAgent).toHaveBeenCalledWith("fix", "a-01jabcdefgh", 0, undefined));
    p.update(failed({ recordedHere: false }));
    await waitFor(() => expect(($("sim-agent-retry") as HTMLButtonElement).disabled).toBe(false));
    click("sim-agent-retry");
    expect(await screen.findByTestId("sim-agent-confirm")).toBeTruthy();
    cleanup();
    setup();
    expect(screen.queryByTestId("sim-agent-retry")).toBeNull();
  });

  it("X7 the result is saved first and stays saved when the start fails; the button is still offered", async () => {
    const order: string[] = [];
    const base = setup().actions;
    cleanup();
    const actions = {
      ...base,
      mark: vi.fn(async () => void order.push("mark")),
      startAgent: vi.fn(async () => {
        order.push("start");
        throw new Error("no pi found");
      }),
    };
    const p = setup({ ...withAgent({ suggestion: { verdict: "missed", reason: "Still fails.", next: "Name it." } }), actions });
    click("sim-agent-fix");
    expect((await screen.findByTestId("sim-check-error")).textContent).toBe("no pi found");
    expect(order).toEqual(["mark", "start"]);
    p.update({ ...failed(), actions });
    expect($("sim-prediction").dataset.result).toBe("missed");
    expect($("sim-check-error").textContent).toBe("no pi found");
    expect(($("sim-agent-retry") as HTMLButtonElement).disabled).toBe(false);
  });
});
