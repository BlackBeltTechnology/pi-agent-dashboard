/**
 * Main composer × side thread (`/btw…`): interception, refusals, autocomplete, shortcut.
 * Test-plan #F5 #F7 #F8 #F11 #F29 and #F2(c); tasks 5.8(c), 5.11, 5.13, 5.14, 5.17, 5.25.
 * Exemplar: CommandInput.test.tsx (the composer is the real one, wired like App via the btw harness).
 * See change: add-btw-side-thread.
 */
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { inFlight, lane, laneToggle, renderBtw, snap, thread, turn } from "../chat/__tests__/btw-harness.js";
import { makeSession } from "../chat/__tests__/dock-harness.js";
import { mockPointer } from "./pointer-mock.js";

afterEach(() => cleanup());

const mainInput = () => screen.getByTestId("composer-input-row").querySelector("textarea") as HTMLTextAreaElement;
const type = (text: string) => fireEvent.change(mainInput(), { target: { value: text } });
const enter = () => fireEvent.keyDown(mainInput(), { key: "Enter" });
const send = (text: string) => {
  type(text);
  enter();
};
const dropdownItems = () =>
  Array.from(document.body.querySelectorAll('[data-testid="command-dropdown"] .font-mono'))
    .map((el) => el.textContent ?? "")
    .filter((t) => t.startsWith("/"));

describe("#F5 starting /btw from the main composer opens the Side thread lane", () => {
  it("one btw ask, no send_prompt, Queue closes, Side thread opens, confirmation, mode stays Steer", () => {
    const session = { ...makeSession({ capabilities: { btw: 1 } }), pendingQueues: { followUp: [{ text: "queued", imageCount: 0 }] } };
    const { ctl } = renderBtw({ initial: snap({ thread: thread([turn("t1")]) }), session: session as never, withComposer: true });
    fireEvent.click(document.querySelector('[data-dock-toggle="queue"]') as HTMLElement);
    expect(ctl.accordion.current?.openLane).toBe("queue");

    send("/btw why hold steers?");

    expect(ctl.sent).toEqual([{ type: "btw_command", sessionId: "s1", op: "ask", text: "why hold steers?" }]);
    expect(ctl.prompts).toEqual([]);
    expect(ctl.accordion.current?.openLane).toBe("btw");
    expect(document.querySelector('[data-dock-toggle="queue"]')?.getAttribute("aria-expanded")).toBe("false");
    expect(laneToggle()?.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("btw-composer-notice").textContent).toBe("→ sent to side thread");
    expect(screen.getByTestId("delivery-control").getAttribute("aria-label")).toContain("Steer");
    expect(mainInput().value).toBe("");
  });
});

describe("#F2(c) bare /btw opens an empty lane with its composer and sends nothing", () => {
  it("lane open, side composer present, 0 messages, 0 prompts", () => {
    const { ctl } = renderBtw({ initial: snap(), withComposer: true });
    expect(lane()).toBeNull();
    send("/btw");
    expect(lane()).not.toBeNull();
    expect(screen.getByTestId("btw-composer")).toBeTruthy();
    expect(ctl.sent).toEqual([]);
    expect(ctl.prompts).toEqual([]);
    // Focus moved to the side-thread composer so the user can type the question.
    expect(document.activeElement).toBe(screen.getByTestId("btw-input"));
  });
});

describe("#F7 images are refused in the composer", () => {
  it("refusal notice, the image stays attached, the text stays, nothing is sent", () => {
    const image = { type: "image" as const, data: "AAAA", mimeType: "image/png" };
    const { ctl } = renderBtw({ initial: snap(), withComposer: true, images: [image] });
    send("/btw what is in this screenshot?");
    expect(screen.getByTestId("btw-composer-notice").textContent).toMatch(/text-only/i);
    expect(ctl.images).toEqual([image]);
    expect(mainInput().value).toBe("/btw what is in this screenshot?");
    expect(ctl.sent).toEqual([]);
    expect(ctl.prompts).toEqual([]);
  });
});

describe("#F8 hand-off preview in the browser", () => {
  it("/btw:inject → one handoff_prepare (no send_prompt); the draft shows verbatim with its delivery mode", () => {
    const { ctl } = renderBtw({ initial: snap({ thread: thread([turn("t1")]) }), withComposer: true });
    send("/btw:inject");
    expect(ctl.prompts).toEqual([]);
    expect(ctl.sent).toEqual([{ type: "btw_command", sessionId: "s1", op: "handoff_prepare", mode: "inject" }]);

    ctl.setState(
      snap({
        thread: thread([turn("t1")]),
        draft: { handoffId: "h1", mode: "inject", text: "DRAFT-T", upToTurnId: "t1", delivery: "queued" },
      }),
    );
    expect(screen.getByTestId("btw-handoff-text").textContent).toBe("DRAFT-T");
    expect(screen.getByTestId("btw-handoff-delivery").textContent).toMatch(/queued/i);
    expect(screen.getByTestId("btw-handoff").textContent).toContain("The side thread stays");
  });

  it("/btw:summarize with instructions → handoff_prepare summarize carrying them", () => {
    const { ctl } = renderBtw({ initial: snap({ thread: thread([turn("t1")]) }), withComposer: true });
    send("/btw:summarize keep it short");
    expect(ctl.sent).toEqual([
      { type: "btw_command", sessionId: "s1", op: "handoff_prepare", mode: "summarize", instructions: "keep it short" },
    ]);
  });
});

describe("#F11 unsupported sessions disable the surface", () => {
  it("without the capability: no /btw entries, no lane, /btw hi refused with no WS message", () => {
    const { ctl } = renderBtw({ initial: snap({ thread: thread([turn("t1")]) }), session: makeSession(), withComposer: true });
    type("/bt");
    expect(dropdownItems().filter((i) => i.startsWith("/btw"))).toEqual([]);
    expect(lane()).toBeNull();
    send("/btw hi");
    expect(screen.getByTestId("btw-composer-notice").textContent).toMatch(/side thread unavailable/i);
    expect(mainInput().value).toBe("/btw hi");
    expect(ctl.sent).toEqual([]);
    expect(ctl.prompts).toEqual([]);
  });

  it("with the capability: the five /btw entries are listed", () => {
    renderBtw({ initial: snap(), withComposer: true });
    type("/bt");
    expect(dropdownItems().filter((i) => i.startsWith("/btw")).sort()).toEqual(
      ["/btw", "/btw:clear", "/btw:inject", "/btw:new", "/btw:summarize"].sort(),
    );
  });
});

describe("other /btw forms", () => {
  it("/btw:new <q> → new with text; /btw:clear → clear; /btw:frobnicate → refused locally", () => {
    const { ctl } = renderBtw({ initial: snap({ thread: thread([turn("t1")]) }), withComposer: true });
    send("/btw:new what about the queue?");
    send("/btw:clear");
    send("/btw:frobnicate");
    expect(ctl.sent).toEqual([
      { type: "btw_command", sessionId: "s1", op: "new", text: "what about the queue?" },
      { type: "btw_command", sessionId: "s1", op: "clear" },
    ]);
    expect(screen.getByTestId("btw-composer-notice").textContent).toContain("Unknown side-thread command");
    expect(ctl.prompts).toEqual([]);
  });

  it("a normal message and /btwx still go through send_prompt", () => {
    const { ctl } = renderBtw({ initial: snap(), withComposer: true });
    send("hello");
    send("/btwx");
    expect(ctl.prompts).toEqual(["hello", "/btwx"]);
    expect(ctl.sent).toEqual([]);
  });
});

describe("#F29 Alt+/ from the main composer", () => {
  it("opens the lane, focuses the side-thread composer, leaves the main text alone, sends nothing", () => {
    const { ctl } = renderBtw({ initial: snap({ thread: thread([turn("t1")]) }), withComposer: true });
    type("WIP text");
    mainInput().focus();
    expect(laneToggle()?.getAttribute("aria-expanded")).toBe("false");
    fireEvent.keyDown(mainInput(), { key: "/", code: "Slash", altKey: true });
    expect(laneToggle()?.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(screen.getByTestId("btw-input"));
    expect(mainInput().value).toBe("WIP text");
    expect(ctl.sent).toEqual([]);
  });

  it("a session without the capability ignores Alt+/", () => {
    renderBtw({ initial: snap(), session: makeSession(), withComposer: true });
    fireEvent.keyDown(mainInput(), { key: "/", code: "Slash", altKey: true });
    expect(lane()).toBeNull();
  });
});

describe("stop from the lane never reaches the main abort", () => {
  it("only btw_command abort is sent", () => {
    const { ctl } = renderBtw({
      initial: snap({ thread: thread([turn("t1")]), inFlight: inFlight("t2") }),
      withComposer: true,
    });
    fireEvent.click(screen.getByTestId("btw-lane-stop"));
    expect(ctl.sent.map((m) => m.type)).toEqual(["btw_command"]);
  });
});

// See change: mobile-enter-newline (test-plan #E9). The complete side-thread command exception
// keeps its desktop behaviour (Return sends it); on a touch device Return never sends, so the
// send gesture there is Cmd/Ctrl+Return (or the Send button).
describe("#E9 complete /btw command on Return, by pointer", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("fine pointer: Return sends /btw:clear (unchanged)", () => {
    mockPointer("fine");
    const { ctl } = renderBtw({ initial: snap({ thread: thread([turn("t1")]) }), withComposer: true });
    send("/btw:clear");
    expect(ctl.sent).toEqual([{ type: "btw_command", sessionId: "s1", op: "clear" }]);
  });

  it("coarse pointer: Return does not send /btw:clear; Ctrl+Return does", () => {
    mockPointer("coarse");
    const { ctl } = renderBtw({ initial: snap({ thread: thread([turn("t1")]) }), withComposer: true });
    type("/btw:clear");
    expect(enter()).toBe(true);
    expect(ctl.sent).toEqual([]);
    fireEvent.keyDown(mainInput(), { key: "Enter", ctrlKey: true });
    expect(ctl.sent).toEqual([{ type: "btw_command", sessionId: "s1", op: "clear" }]);
  });
});
