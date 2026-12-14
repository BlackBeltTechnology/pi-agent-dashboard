/**
 * Consolidated ChatView tiny satellite tests (merged from 6 files).
 */
import { type ChatImage, type ChatMessage, createInitialState, type SessionState } from "../../lib/chat/event-reducer.js";
import { ChatView } from "../chat/ChatView.js";
import { ThemeProvider } from "../settings/ThemeProvider.js";
import type { ToolContext } from "../tool-renderers/index.js";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React from "react";
import { useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

describe("ChatView.ask-user-suppression", () => {
const defaultToolContext: ToolContext = {};

beforeAll(() => {
  Element.prototype.scrollTo = () => {};
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-color-scheme: dark)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

const TITLE = "Deploy to production?";

function askUserToolResult(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "tool-t1",
    role: "toolResult",
    content: "ask_user",
    toolName: "ask_user",
    toolCallId: "t1",
    args: { method: "confirm", title: TITLE, message: "This is irreversible." },
    toolStatus: "running",
    timestamp: Date.now(),
    ...overrides,
  };
}

function interactiveUi(status: string, overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "ui-r1",
    role: "interactiveUi",
    content: "confirm",
    toolCallId: "t1",
    timestamp: Date.now(),
    args: {
      requestId: "r1",
      method: "confirm",
      params: { title: TITLE, message: "This is irreversible." },
      status,
    } as Record<string, unknown>,
    ...overrides,
  };
}

function renderChat(messages: ChatMessage[]) {
  const state = createInitialState();
  state.messages.push(...messages);
  return render(
    <ThemeProvider>
      <ChatView state={state} toolContext={defaultToolContext} />
    </ThemeProvider>,
  );
}

describe("ChatView — ask_user tool-card suppression (change: fix-ask-user-card-duplication)", () => {
  // The ask_user tool card is ToolCallStep's collapse toggle <button>, whose
  // summary text is getSummary(ask_user) === the ask_user title. A button
  // containing the title exists ONLY for the tool card (the interactive card
  // renders the title in a non-button span), so it proves the tool card
  // rendered. Same detection strategy as ChatView.streaming-text-flush.test.
  const toolCardButton = (c: HTMLElement) =>
    Array.from(c.querySelectorAll("button")).find((b) => b.textContent?.includes(TITLE)) ?? null;

  it("T.1 (pending live): suppresses the ask_user tool card when a paired pending interactiveUi exists; interactive card renders", () => {
    const { container, getByText } = renderChat([
      askUserToolResult({ toolStatus: "running" }),
      interactiveUi("pending"),
    ]);
    expect(toolCardButton(container)).toBeNull();
    // pending ConfirmRenderer widget is the single card
    expect(getByText("Yes")).toBeTruthy();
    expect(getByText("No")).toBeTruthy();
  });

  // After a dashboard restart a LIVE bridge replay leaves an unanswered
  // ask_user call open, so the replayed row is `running` (not a synthesized
  // `complete`/`error`); it must still collapse into the single pending card.
  // See change: fix-replay-fabricates-orphan-end-for-live-calls (test-plan #F7).
  it("post-restart live replay: a RUNNING ask_user row paired with a pending interactiveUi is suppressed", () => {
    const { container, getByText } = renderChat([
      askUserToolResult({ toolStatus: "running", startedAt: Date.now() - 60_000 }),
      { id: "sep", role: "turnSeparator", content: "", timestamp: Date.now() } as ChatMessage,
      interactiveUi("pending"),
    ]);
    expect(toolCardButton(container)).toBeNull();
    expect(getByText("Yes")).toBeTruthy();
  });

  it("T.1 (answered but still live): suppresses the tool card when the paired interactiveUi is RESOLVED but still in the list — the case the adjacency/pending helper misses", () => {
    const { container, getByText } = renderChat([
      askUserToolResult({ toolStatus: "complete", result: 'User responded: true' }),
      interactiveUi("resolved", { args: {
        requestId: "r1",
        method: "confirm",
        params: { title: TITLE, message: "This is irreversible." },
        status: "resolved",
        result: { confirmed: true },
      } as Record<string, unknown> }),
    ]);
    expect(toolCardButton(container)).toBeNull();
    // resolved ConfirmRenderer still shows the question + both options
    expect(getByText(TITLE)).toBeTruthy();
  });

  it("T.2 (history reload): renders the ask_user tool card when there is NO paired interactiveUi", () => {
    const { container } = renderChat([
      askUserToolResult({ toolStatus: "complete", result: 'User responded: true' }),
    ]);
    expect(toolCardButton(container)).not.toBeNull();
  });
});
});

describe("ChatView.attachment-zoom-a11y", () => {
/**
 * Keyboard + assistive-tech path to the attachment zoom.
 *
 * The thumbnail carried `onClick` on a bare `<img>`, which is reachable by
 * mouse only: no tab stop, no Enter/Space, nothing for a screen reader to
 * announce as actionable. Click-to-zoom is the ONLY way to reach the
 * full-resolution original, so keyboard users had no path to it at all.
 *
 * The fix is a real `<button>` rather than `tabIndex` + an `onKeyDown` that
 * re-implements activation. These tests therefore assert the ELEMENT, not
 * synthesized key events: Enter/Space activation is the browser's contract for
 * a native button, and jsdom does not synthesize it — a `fireEvent.keyDown`
 * assertion here would pass on a div with a hand-rolled handler and prove
 * nothing about real AT behaviour.
 *
 * See change: fit-attachments-for-display (CodeRabbit round 2, a11y).
 */

const PNG_1x1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function stateWithImages(images: ChatImage[]) {
  const state = createInitialState();
  state.messages.push({
    id: "u-img",
    role: "user",
    content: "here is an image",
    images,
    timestamp: Date.now(),
  });
  return state;
}

function renderChat(images: ChatImage[]) {
  return render(
    <ThemeProvider>
      <ChatView sessionId="s1" state={stateWithImages(images)} toolContext={{} as ToolContext} />
    </ThemeProvider>,
  );
}

// This project does NOT enable vitest `globals`, so RTL's automatic cleanup
// never runs — a rendered ChatView stays mounted after its test ends and its
// TanStack Virtual timer can fire after jsdom tears the window down, which
// surfaces as an unhandled `ReferenceError: window is not defined` that fails
// the whole run even when every assertion passed. Every sibling ChatView spec
// unmounts explicitly for this reason.
afterEach(cleanup);

beforeAll(() => {
  Element.prototype.scrollTo = () => {};
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

describe("attachment zoom accessibility", () => {
  it("exposes the thumbnail as a NATIVE button, so Enter/Space work for free", () => {
    renderChat([{ data: PNG_1x1, mimeType: "image/png" }]);

    const trigger = screen.getByRole("button", { name: /zoom attachment 1/i });
    // A real <button>: focusable in tab order and activated by Enter/Space by
    // the user agent. `role="button"` on a div would satisfy the query above
    // while still being dead to the keyboard, so assert the tag itself.
    expect(trigger.tagName).toBe("BUTTON");
    expect(trigger.getAttribute("type")).toBe("button"); // never submits a form
  });

  it("keeps the image inside the control and out of the a11y tree", () => {
    renderChat([{ data: PNG_1x1, mimeType: "image/png" }]);

    const trigger = screen.getByRole("button", { name: /zoom attachment 1/i });
    const image = trigger.querySelector("[data-testid='attachment-image']");
    expect(image).not.toBeNull();
    // The button carries the accessible name; the img must not announce a
    // second, competing one. AT should hear one actionable thing, not two.
    expect(image?.getAttribute("alt")).toBe("");
  });

  it("is reachable by keyboard focus", () => {
    renderChat([{ data: PNG_1x1, mimeType: "image/png" }]);

    const trigger = screen.getByRole("button", { name: /zoom attachment 1/i });
    act(() => trigger.focus());
    expect(document.activeElement).toBe(trigger);
  });

  it("still opens the lightbox on click", () => {
    renderChat([{ data: PNG_1x1, mimeType: "image/png" }]);

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: /zoom attachment 1/i }));
    });
    expect(screen.getByTestId("lightbox-image")).toBeTruthy();
  });

  it("gives each attachment in a row its own distinguishable control", () => {
    renderChat([
      { data: PNG_1x1, mimeType: "image/png" },
      { data: PNG_1x1, mimeType: "image/png" },
    ]);

    // Names must differ, or a screen-reader user hears "zoom attachment"
    // twice with no way to tell which is which.
    expect(screen.getByRole("button", { name: /zoom attachment 1/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /zoom attachment 2/i })).toBeTruthy();
  });
});
});

describe("ChatView.pending-ask-marker", () => {
/**
 * DOM contract for the question stack's "Go to session": a PENDING inline ask is
 * wrapped in `[data-pending-ask]` (focusable, tabindex -1); a resolved one is
 * not. See change: add-pending-question-stack.
 */

beforeAll(() => {
  Element.prototype.scrollTo = () => {};
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-color-scheme: dark)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

const ui = (status: string): ChatMessage => ({
  id: "ui-r1",
  role: "interactiveUi",
  content: "confirm",
  timestamp: Date.now(),
  args: { requestId: "r1", method: "confirm", params: { title: "Ship it?" }, status } as Record<string, unknown>,
});

function renderChat(m: ChatMessage) {
  const state = createInitialState();
  state.messages.push(m);
  return render(
    <ThemeProvider>
      <ChatView state={state} toolContext={{}} />
    </ThemeProvider>,
  );
}

describe("ChatView pending-ask marker", () => {
  it("wraps a pending ask in a focusable [data-pending-ask]", () => {
    const { container } = renderChat(ui("pending"));
    const el = container.querySelector("[data-pending-ask]");
    expect(el).toBeTruthy();
    expect(el?.getAttribute("tabindex")).toBe("-1");
    expect(el?.textContent).toContain("Ship it?");
  });

  it("does not mark a resolved ask", () => {
    const { container } = renderChat(ui("resolved"));
    expect(container.querySelector("[data-pending-ask]")).toBeNull();
  });
});
});

describe("ChatView.streaming-behavior-badge", () => {
/**
 * Inline streamingBehavior badge tests — verifies the user bubble shows a
 * "steered" / "queued" badge when a message arrived mid-stream, and shows
 * nothing for an ordinary (idle) user message.
 *
 * See change: surface-input-streaming-behavior.
 */

afterEach(() => cleanup());

const defaultToolContext: ToolContext = {};

beforeAll(() => {
  Element.prototype.scrollTo = () => {};
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-color-scheme: dark)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

function renderWithUser(extra: Partial<ChatMessage>) {
  const state = createInitialState();
  state.messages.push({
    id: "u1",
    role: "user",
    content: "do the thing",
    timestamp: Date.now(),
    ...extra,
  });
  return render(
    <ThemeProvider>
      <ChatView sessionId="s1" state={state} toolContext={defaultToolContext} />
    </ThemeProvider>,
  );
}

describe("ChatView streamingBehavior badge", () => {
  it("renders 'steered' badge for streamingBehavior=steer", () => {
    const { getByText } = renderWithUser({ streamingBehavior: "steer" });
    const badge = getByText("steered");
    expect(badge).toBeTruthy();
    expect(badge.getAttribute("title")).toMatch(/steered the current turn/i);
  });

  it("renders 'queued' badge for streamingBehavior=followUp", () => {
    const { getByText } = renderWithUser({ streamingBehavior: "followUp" });
    const badge = getByText("queued");
    expect(badge).toBeTruthy();
    expect(badge.getAttribute("title")).toMatch(/after the current turn/i);
  });

  it("renders no badge for an ordinary idle user message", () => {
    const { queryByText } = renderWithUser({});
    expect(queryByText("steered")).toBeNull();
    expect(queryByText("queued")).toBeNull();
  });
});
});

describe("ChatView.streaming-tail-selection", () => {
const defaultToolContext: ToolContext = {};

beforeAll(() => {
  Element.prototype.scrollTo = () => {};
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-color-scheme: dark)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

// Production-faithful harness: ThemeProvider mounts ONCE above the state owner,
// so a state change (a streamed chunk / message_end) re-renders ChatView but
// NOT ThemeProvider. This mirrors the real app tree (ThemeProvider is at the
// root); re-wrapping ChatView in a fresh ThemeProvider per rerender would push
// a new theme context value and force every MarkdownContent consumer to
// re-render, defeating the React.memo the tail freeze relies on.
let pushState: (s: SessionState) => void = () => {};
function Inner({ initial }: { initial: SessionState }) {
  const [st, setSt] = useState(initial);
  pushState = setSt;
  return <ChatView state={st} toolContext={defaultToolContext} />;
}
function renderChat(initial: SessionState) {
  return render(
    <ThemeProvider>
      <Inner initial={initial} />
    </ThemeProvider>,
  );
}

function getScrollContainer(container: HTMLElement): HTMLElement {
  return container.querySelector("[data-testid='chat-scroll-container']")!;
}

function getTail(container: HTMLElement): HTMLElement | null {
  return container.querySelector(".chat-stream-live");
}

/** Count non-overlapping occurrences of `needle` in an element's textContent. */
function countText(el: HTMLElement | null, needle: string): number {
  const hay = el?.textContent ?? "";
  let n = 0;
  let i = hay.indexOf(needle);
  while (i !== -1) {
    n++;
    i = hay.indexOf(needle, i + needle.length);
  }
  return n;
}

async function flushRaf() {
  await act(async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });
}

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
  });
}

/** The streaming tail's first rendered text node, or null. */
function tailTextNode(container: HTMLElement): Text | null {
  const tail = getTail(container);
  const p = tail?.querySelector("p") ?? tail;
  return (p?.firstChild as Text | null) ?? null;
}

/** Select the given text node inside the tail and announce a selectionchange. */
function selectNode(textNode: Text): void {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(textNode);
  sel.removeAllRanges();
  sel.addRange(range);
  document.dispatchEvent(new Event("selectionchange"));
}

function collapseSelection() {
  window.getSelection()?.removeAllRanges();
  document.dispatchEvent(new Event("selectionchange"));
}

function userState(streamingText: string): SessionState {
  const s = createInitialState();
  s.messages.push({ id: "u0", role: "user", content: "ask", timestamp: Date.now() });
  s.streamingText = streamingText;
  return s;
}

const PREFIX = "UNIQZPREFIX";

describe("ChatView streaming-tail selection preservation", () => {
  it("2.1 keeps the committed tail nodes stable across a chunk append (buffer + flush)", async () => {
    const { container } = renderChat(userState(`${PREFIX} streaming answer`));
    await flushRaf();

    const textNode = tailTextNode(container);
    expect(textNode).not.toBeNull();
    await act(async () => {
      selectNode(textNode!);
    });
    await flushMicrotasks();

    // A new chunk arrives while the tail selection is held.
    await act(async () => {
      pushState(userState(`${PREFIX} streaming answer with MORE text appended`));
    });
    await flushMicrotasks();

    // Buffered: the tail still shows the frozen snapshot, not the new chunk.
    const tail = getTail(container);
    expect(tail?.textContent).toContain(`${PREFIX} streaming answer`);
    expect(tail?.textContent).not.toContain("MORE text appended");
    // The originally-selected Text node was never replaced, so the selection
    // is still intact (non-collapsed).
    expect(textNode?.isConnected).toBe(true);
    expect(window.getSelection()?.isCollapsed).toBe(false);

    // Collapse → flush to the latest streamed text.
    await act(async () => collapseSelection());
    await flushMicrotasks();
    // With chat motion on, the flush is a paced reveal: the appended text is
    // fully visible within the 500 ms lag bound rather than in the same render.
    await waitFor(() => expect(getTail(container)?.textContent).toContain("MORE text appended"), { timeout: 1000 });
  });

  it("2.2 preserves a tail selection across turn completion, then reveals the committed twin on collapse", async () => {
    const { container } = renderChat(userState(`${PREFIX} final answer body`));
    await flushRaf();

    const textNode = tailTextNode(container);
    expect(textNode).not.toBeNull();
    await act(async () => {
      selectNode(textNode!);
    });
    await flushMicrotasks();

    // message_end: streamingText cleared, committed assistant twin appended.
    const done = createInitialState();
    done.messages.push({ id: "u0", role: "user", content: "ask", timestamp: Date.now() });
    done.messages.push({
      id: "msg-1",
      role: "assistant",
      content: `${PREFIX} final answer body`,
      timestamp: Date.now(),
    });
    done.streamingText = "";
    await act(async () => {
      pushState(done);
    });
    await flushMicrotasks();
    await flushRaf();

    const scroll = getScrollContainer(container);
    // Frozen tail still mounted; committed twin hidden → text appears exactly
    // once, and the anchored node survived the streaming→committed swap.
    expect(getTail(container)).not.toBeNull();
    expect(textNode?.isConnected).toBe(true);
    expect(countText(scroll, PREFIX)).toBe(1);
    expect(window.getSelection()?.isCollapsed).toBe(false);

    // Collapse: tail unmounts, committed twin is revealed (never dropped).
    await act(async () => collapseSelection());
    await flushMicrotasks();
    await flushRaf();
    expect(getTail(container)).toBeNull();
    expect(countText(getScrollContainer(container), PREFIX)).toBe(1);
  });
});
});

describe("ChatView.transcript-links", () => {
/**
 * Provider scope: only the dashboard transcript pre-confirms links (change: rich-chat-links, test-plan #F5;
 * design D1). Pattern: ChatView.copy-fidelity.test.tsx.
 */

const toolContext: ToolContext = { cwd: "/repo", sessionId: "S" };
let batchBodies: { cwd: string; items: { mention: string }[] }[] = [];

beforeAll(() => {
  Element.prototype.scrollTo = () => {};
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  });
});
beforeEach(() => {
  batchBodies = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const reply = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { "Content-Type": "application/json" } });
    if (String(input).endsWith("/api/file/resolve-mentions")) {
      const body = JSON.parse(String(init?.body));
      batchBodies.push(body);
      return reply({ results: body.items.map(() => ({ state: "missing" })) });
    }
    if (String(input).endsWith("/api/file/resolve-mention")) return reply({ resolved: "/repo/docs/README.md", kind: "relative" });
    return reply({ type: "file", content: "# Doc\n\nsee `src/inner.ts` in the overlay" });
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function transcript(transcriptLinks: boolean) {
  const state = createInitialState();
  state.messages.push({ id: "a1", role: "assistant", content: "see `src/foo.ts` for details", timestamp: Date.now() });
  return render(
    <ThemeProvider>
      <ChatView state={state} toolContext={toolContext} transcriptLinks={transcriptLinks} />
    </ThemeProvider>,
  );
}

describe("ChatView — transcriptLinks scope (F5)", () => {
  it("with the prop: file links get a state, an icon slot and ONE batch request", async () => {
    const { container } = transcript(true);
    const link = container.querySelector("button[data-link-state]");
    expect(link).toBeTruthy();
    expect(link?.querySelector("[data-link-icon]")).toBeTruthy();
    await waitFor(() => expect(batchBodies).toHaveLength(1), { timeout: 3000 });
    expect(batchBodies[0]).toMatchObject({ cwd: "/repo", items: [{ mention: "src/foo.ts" }] });
    await waitFor(() => expect(container.querySelector("button[data-link-state='missing']")).toBeTruthy());
  });

  it("streaming text is never pre-confirmed, even in view", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const state = createInitialState();
    state.streamingText = "working on `src/live.ts` now";
    const { container } = render(
      <ThemeProvider>
        <ChatView state={state} toolContext={toolContext} transcriptLinks />
      </ThemeProvider>,
    );
    expect(container.querySelector("button[data-link-state]")).toBeTruthy(); // linkified + icon slot…
    await act(async () => void (await vi.advanceTimersByTimeAsync(1400))); // fake clock: no fixed-tick barrier
    expect(batchBodies).toHaveLength(0); // …but not requested while it can still change
  });

  it("the preview overlay (FilePreviewHost) stays outside the provider: its content renders pre-change and requests nothing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const state = createInitialState();
    state.messages.push({ id: "a1", role: "assistant", content: "open `docs/README.md`", timestamp: Date.now() });
    // No sessionId: a click routes to the hoisted preview overlay instead of the editor pane.
    const { container, findByTestId } = render(
      <ThemeProvider>
        <ChatView state={state} toolContext={{ cwd: "/repo" }} transcriptLinks />
      </ThemeProvider>,
    );
    fireEvent.click(container.querySelector("button[data-link-state]") as Element);
    const overlay = await findByTestId("file-preview-overlay");
    await waitFor(() => expect(overlay.textContent).toContain("src/inner.ts"));
    expect(overlay.querySelector("[data-link-state], [data-link-icon]")).toBeNull();
    await act(async () => void (await vi.advanceTimersByTimeAsync(1400))); // fake clock: no fixed-tick barrier
    expect(batchBodies).toHaveLength(0);
  });

  it("without the prop: no request and the pre-change DOM (no icon, no state attribute)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { container } = transcript(false);
    const link = container.querySelector("button");
    expect(link?.textContent).toBe("src/foo.ts");
    expect(link?.hasAttribute("data-link-state")).toBe(false);
    expect(link?.querySelector("[data-link-icon]")).toBeNull();
    await act(async () => void (await vi.advanceTimersByTimeAsync(1400))); // fake clock: no fixed-tick barrier
    expect(batchBodies).toHaveLength(0);
  });

  it("only the dashboard App opts in; the plugin ui:chat-view primitive does not", () => {
    const src = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");
    expect(src("../../App.tsx")).toMatch(/<ChatView[^>]*\btranscriptLinks\b/);
    expect(src("../../lib/plugins/chat-view-primitive.tsx")).not.toContain("transcriptLinks");
  });
});
});
