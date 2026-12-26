/**
 * QuestionStack as the notification center: the bell, its marks, and the sections In progress,
 * Active access and Recent.
 * See change: centralize-notification-center (test-plan #E14–#E21, #E26–#E29, #X5).
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { mdiShieldAlertOutline } from "@mdi/js";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { initStore } from "../../../lib/git/worktree-init-store.js";
import { QuestionStackStore } from "../../../lib/questions/question-store.js";
import { ReviewArrivalStore } from "../../../lib/questions/review-arrivals.js";
import { ANONYMOUS, notificationHistory } from "../../../lib/state/notification-history.js";
import { notificationStack, type StackEntryInput } from "../../../lib/state/notification-stack.js";
import { __resetSudoCredentialBus, setSudoCredentialCache } from "../../../lib/state/sudo-credential-bus.js";
import { NotificationStackHost } from "../../primitives/NotificationStackHost.js";
import { QuestionStack, type QuestionStackProps } from "../QuestionStack.js";
import { warmQuestionPanel } from "./panel-warmup.js";
import { mockReducedMotion, NOW, rows, session } from "./question-fixtures.js";

let store: QuestionStackStore;
let arrivals: ReviewArrivalStore;

beforeAll(warmQuestionPanel);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.setSystemTime(NOW);
  store = new QuestionStackStore();
  arrivals = new ReviewArrivalStore();
  mockReducedMotion(false);
  notificationStack.__resetForTests();
  notificationHistory.__resetForTests();
  notificationHistory.bind({ server: "a:1", user: ANONYMOUS });
  initStore.__resetForTests();
  __resetSudoCredentialBus();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const reviewSessions = (n: number): DashboardSession[] =>
  Array.from({ length: n }, (_, i) => session(`r${i + 1}`, { status: "idle", unread: true, unreadReason: "turn_end", unreadAt: NOW - (i + 1) * 60_000 }));

function mount(props: Partial<QuestionStackProps> = {}) {
  const loc = memoryLocation({ path: "/", record: true });
  const tree = (p: Partial<QuestionStackProps>) => (
    <Router hook={loc.hook}>
      <NotificationStackHost />
      <QuestionStack sessions={[]} onOpenSession={vi.fn()} store={store} arrivals={arrivals} {...p} />
    </Router>
  );
  const view = render(tree(props));
  act(() => store.set([]));
  return { again: (p: Partial<QuestionStackProps>) => act(() => view.rerender(tree(p))) };
}
const toast = (over: Partial<StackEntryInput> = {}) =>
  act(() => {
    notificationStack.push({ owner: "t", variant: "success", text: "Done", durationMs: 0, onDismiss: () => {}, ...over });
  });
const bell = () => screen.getByTestId("question-pill");
const name = () => bell().getAttribute("aria-label") ?? "";
const click = () => fireEvent.click(bell());
const panel = () => screen.getByTestId("question-panel");
const headings = () => within(panel()).queryAllByRole("heading").map((h) => h.textContent);

describe("the bell", () => {
  it.each([
    [0, 0, null, null, "Notifications"],
    [1, 0, "1", "needs-you", "Notifications, 1 open question"],
    [0, 3, "3", "unread", "Notifications, 3 to review"],
    [2, 5, "7", "needs-you", "Notifications, 2 open questions, 5 to review"],
  ])("E14: %i questions, %i reviews → %s", (q, r, count, tone, label) => {
    mount({ sessions: reviewSessions(r) });
    act(() => store.set(rows(q)));
    const badge = within(bell()).queryByTestId("pill-count");
    expect(badge?.textContent ?? null).toBe(count);
    expect(badge?.getAttribute("data-tone") ?? null).toBe(tone);
    if (tone) expect(badge?.className).toContain(`--status-${tone}`);
    expect(name()).toBe(label);
  });

  it.each([
    [[], null, "Notifications"],
    [["success", "success"], "info", "Notifications, 2 new"],
    [["success", "success", "error"], "error", "Notifications, 3 new"],
  ] as const)("E15: unseen %j → dot %s", (variants, tone, label) => {
    mount();
    for (const variant of variants) toast({ variant });
    const dot = screen.queryByTestId("bell-dot");
    expect(dot?.getAttribute("data-tone") ?? null).toBe(tone);
    expect(name()).toBe(label);
    expect(bell().className).not.toContain("arrive");
  });

  it("E16: opening the panel clears the dot; a toast that arrives while it is open is seen", () => {
    mount();
    for (let i = 0; i < 3; i++) toast();
    expect(screen.getByTestId("bell-dot")).toBeTruthy();
    click();
    expect(screen.queryByTestId("bell-dot")).toBeNull();
    toast({ text: "Fourth" });
    expect(screen.queryByTestId("bell-dot")).toBeNull();
    click();
    expect(screen.queryByTestId("question-panel")).toBeNull();
    expect(screen.queryByTestId("bell-dot")).toBeNull();
    expect(name()).toBe("Notifications");
  });

  it("an open panel marks records as seen that join once the owner is known", () => {
    notificationHistory.unbind();
    mount();
    toast();
    expect(screen.queryByTestId("bell-dot")).toBeNull();
    click();
    act(() => notificationHistory.bind({ server: "a:1", user: ANONYMOUS }));
    expect(notificationHistory.getSnapshot().unseen).toBe(0);
  });
});

describe("the empty panel", () => {
  it("E17: says there is nothing new, without a heading", () => {
    mount();
    click();
    expect(panel().textContent).toBe("Nothing new");
    expect(headings()).toEqual([]);
    expect(document.activeElement).toBe(panel());
  });

  it("E18: stays open when its last entry leaves, and keeps the focus", () => {
    mount();
    act(() => store.set(rows(1)));
    click();
    expect(headings()).toEqual(["Needs you · 1"]);
    act(() => store.set([]));
    expect(panel().textContent).toBe("Nothing new");
    expect(panel().contains(document.activeElement)).toBe(true);
  });
});

it("a control that loses the focus but stays listed does not pull it back", () => {
  mount();
  toast();
  click();
  (document.activeElement as HTMLElement).blur();
  toast({ text: "another render" });
  expect(document.activeElement).toBe(document.body);
});

describe("Recent", () => {
  it("E19: text only — no markup, no action of the toast", () => {
    mount();
    const text = "<img src=x onerror=alert(1)>";
    toast({ variant: "error", text, detail: "while saving", action: { label: "Retry", onClick: vi.fn() } });
    click();
    const recent = screen.getByTestId("recent-section");
    expect(recent.textContent).toContain(text);
    expect(recent.textContent).toContain("while saving");
    expect(recent.textContent).toContain("ago");
    expect(within(recent).getByRole("img", { name: "Error" })).toBeTruthy();
    expect(panel().querySelector("img")).toBeNull();
    expect(within(panel()).queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it("E20: Show more only from the fifth line on", () => {
    mount();
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join("\n");
    toast({ text: lines(4) });
    toast({ text: lines(5), variant: "error" });
    click();
    const [five, four] = within(screen.getByTestId("recent-section")).getAllByRole("listitem");
    expect(within(four).queryByRole("button")).toBeNull();
    const body = within(five).getByTestId("recent-text");
    expect(body.className).toContain("line-clamp-4");
    fireEvent.click(within(five).getByRole("button", { name: "Show more" }));
    expect(body.className).not.toContain("line-clamp");
    expect(body.textContent).toContain("line 5");
  });

  it("E21: Clear all empties Recent, leaves the banners and keeps the focus in the panel", () => {
    mount();
    for (const text of ["a", "b", "c"]) toast({ text });
    click();
    const clear = screen.getByRole("button", { name: "Clear all" });
    clear.focus();
    fireEvent.click(clear);
    expect(screen.queryByTestId("recent-section")).toBeNull();
    expect(panel().contains(document.activeElement)).toBe(true);
    expect(notificationStack.getSnapshot().entries).toHaveLength(3);
  });

  it("lists the newest first under its count", () => {
    mount();
    toast({ text: "first" });
    toast({ text: "second" });
    click();
    expect(headings()).toEqual(["Recent · 2"]);
    expect(screen.getAllByTestId("recent-text").map((e) => e.textContent)).toEqual(["second", "first"]);
  });
});

describe("In progress", () => {
  const run = (cwd: string) => initStore.startRun(cwd);
  const fail = (cwd: string) => initStore.markFailed(cwd, "script_nonzero_exit", "exit 1");

  it.each([
    ["1 running", ["a"], [], true, "In progress · 1 running"],
    ["2 running, 1 failed", ["a", "b"], ["c"], true, "In progress · 2 running, 1 failed"],
    ["1 failed", [], ["c"], false, "In progress · 1 failed"],
  ] as const)("E26: %s", (_n, running, failed, glyph, heading) => {
    for (const r of running) run(`/repo/wt-${r}`);
    for (const f of failed) fail(`/repo/wt-${f}`);
    mount();
    expect(screen.queryByTestId("bell-setup") !== null).toBe(glyph);
    expect(name().includes("setup running")).toBe(glyph);
    click();
    expect(headings()).toEqual([heading]);
    const items = within(screen.getByTestId("in-progress-section")).getAllByRole("listitem");
    expect(items.map((i) => /wt-\w/.exec(i.textContent ?? "")?.[0]).sort()).toEqual([...running, ...failed].map((x) => `wt-${x}`).sort());
    for (const item of items) {
      const isFailed = item.textContent?.includes("Setup failed") ?? false;
      expect(within(item).queryByRole("button", { name: /Dismiss/ }) !== null).toBe(isFailed);
    }
    expect(items.filter((i) => i.textContent?.includes("Setup failed"))).toHaveLength(failed.length);
  });

  it("Dismiss removes the failed run", () => {
    fail("/repo/wt-c");
    mount();
    click();
    fireEvent.click(within(panel()).getByRole("button", { name: /Dismiss/ }));
    expect(initStore.getRun("/repo/wt-c")).toBeUndefined();
    expect(panel().textContent).toBe("Nothing new");
  });

  it("E29: approvals that did not go through have a title and a shield, no code", () => {
    initStore.markApprovalFailed("/repo/wt-a", "refused", "You are not allowed to approve it.");
    initStore.markApprovalFailed("/repo/wt-b", "unconfirmed", "No answer came back.");
    mount();
    click();
    const [a, b] = within(screen.getByTestId("in-progress-section")).getAllByRole("listitem");
    for (const [item, folder, title] of [[a, "wt-a", "Script not approved"], [b, "wt-b", "Approval not confirmed"]] as const) {
      expect(item.textContent).toContain(folder);
      expect(item.textContent).toContain(title);
      expect(item.textContent).not.toContain("failed");
      expect(item.querySelector(`path[d="${mdiShieldAlertOutline}"]`)).toBeTruthy();
      expect(within(item).getByRole("button", { name: /Dismiss/ })).toBeTruthy();
    }
    expect(screen.queryByTestId("bell-setup")).toBeNull();
  });
});

describe("Active access", () => {
  const until = NOW + 15 * 60_000;

  it("E27: Forget asks the server once; the entry and the key stay until the server says it is gone", () => {
    const onForgetSudo = vi.fn();
    setSudoCredentialCache("s1", until);
    mount({ sessions: [session("s1", { name: "deploy" })], onForgetSudo, connected: true });
    expect(screen.getByTestId("bell-key")).toBeTruthy();
    expect(name()).toBe("Notifications, sudo password cached");
    click();
    const access = screen.getByTestId("access-section");
    expect(access.textContent).toContain("deploy");
    expect(access.textContent).toContain(new Date(until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    fireEvent.click(screen.getByTestId("sudo-credential-forget"));
    expect(onForgetSudo.mock.calls).toEqual([["s1"]]);
    expect(screen.getByTestId("access-section")).toBeTruthy();
    expect(screen.getByTestId("bell-key")).toBeTruthy();
    act(() => setSudoCredentialCache("s1", null));
    expect(screen.queryByTestId("access-section")).toBeNull();
    expect(screen.queryByTestId("bell-key")).toBeNull();
  });

  it("X5: without a connection Forget is disabled and nothing is sent", () => {
    const onForgetSudo = vi.fn();
    setSudoCredentialCache("s1", until);
    mount({ onForgetSudo, connected: false });
    click();
    const forget = screen.getByTestId<HTMLButtonElement>("sudo-credential-forget");
    expect(forget.disabled).toBe(true);
    fireEvent.click(forget);
    expect(onForgetSudo).not.toHaveBeenCalled();
  });
});

describe("all sections, and Focus mode", () => {
  it("shows the five sections in order", () => {
    initStore.startRun("/repo/wt-a");
    setSudoCredentialCache("s1", NOW + 60_000);
    mount({ sessions: reviewSessions(1) });
    act(() => store.set(rows(1)));
    toast();
    click();
    expect(headings()).toEqual(["Needs you · 1", "To review · 1", "In progress · 1 running", "Active access · 1", "Recent · 1"]);
  });

  it("E28: hideWaiting drops counts, sections and the ring; turning it off does not ring for old entries", () => {
    const sessions = reviewSessions(1);
    const view = mount({ sessions, hideWaiting: true });
    toast();
    act(() => store.set(rows(2)));
    const quiet = () => {
      expect(screen.getByTestId("bell-dot")).toBeTruthy();
      expect(screen.queryByTestId("pill-count")).toBeNull();
      expect(name()).toBe("Notifications, 1 new");
      expect(bell().className).not.toContain("arrive");
    };
    quiet();
    act(() => store.set(rows(3)));
    quiet();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    view.again({ sessions });
    expect(screen.getByTestId("pill-count").textContent).toBe("4");
    expect(bell().className).not.toContain("arrive");
    click();
    expect(headings()).toEqual(["Needs you · 3", "To review · 1", "Recent · 1"]);
    view.again({ sessions, hideWaiting: true });
    expect(headings()).toEqual(["Recent · 1"]);
  });
});
