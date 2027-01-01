/** The command-line sign-in card. See change: add-mid-turn-tool-oauth (mockups/ui-plan.md). */
import type { CliSignInStep, CliSignInSubject } from "@blackbelt-technology/pi-dashboard-shared/cli-sign-in.js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetCliSignIn, clearCliSignIn, setCliSignInStep, settleCliSignIn } from "../../lib/state/cli-sign-in-bus.js";
import { copyText } from "../../lib/util/clipboard.js";
import { CliSignInRow, type CliSignInRowProps } from "../CliSignInCard.js";

vi.mock("../../lib/util/clipboard.js", () => ({ copyText: vi.fn() }));

const ids = { sessionId: "s1", requestId: "r1" };
const on = (tool: CliSignInSubject["tool"], extra = {}): CliSignInSubject => ({ tool, computer: "studio-mac", ...extra });
const GH: CliSignInStep = { step: 1, kind: "code", link: "https://github.com/login/device", code: "8F4K-2QJT", remainingMs: 892_000 };
const NPM: CliSignInStep = { step: 1, kind: "link", link: "https://www.npmjs.com/login?next=/login/cli/1", remainingMs: 892_000 };
const GOOGLE: CliSignInStep = { step: 1, kind: "pasted-code", link: "https://accounts.google.com/o/oauth2/auth?state=a", remainingMs: 892_000 };
const DROPBOX: CliSignInStep = { step: 1, kind: "pasted-address", link: "https://www.dropbox.com/oauth2/authorize?state=a", remainingMs: 892_000 };

const q = (id: string) => screen.queryByTestId(`cli-sign-in-${id}`);
const get = (id: string) => screen.getByTestId(`cli-sign-in-${id}`);
const card = () => get("card");

function setup(extra: Partial<CliSignInRowProps> = {}) {
  const send = vi.fn((_msg: Record<string, unknown>): unknown => ({ status: "handed" }));
  const onSendMessage = vi.fn();
  render(
    <CliSignInRow sessionId="s1" running send={send as never} onSendMessage={onSendMessage} {...extra}>
      <div data-testid="tool-row" />
    </CliSignInRow>,
  );
  return { send, onSendMessage };
}
const show = (subject: CliSignInSubject, step: CliSignInStep) => act(() => setCliSignInStep({ type: "cli_sign_in_step", ...ids, subject, step: { ...step } }));
const settle = (subject: CliSignInSubject, ending: "signed_in" | "cancelled" | "expired" | "failed", account?: string) =>
  act(() => settleCliSignIn({ type: "cli_sign_in_settled", ...ids, subject, ending, ...(account ? { account } : {}) }));
// jsdom has no navigation: the real link stays, only its default action is stopped.
const open = () => {
  const stop = (e: Event): void => e.preventDefault();
  document.addEventListener("click", stop, { once: true });
  return act(async () => void fireEvent.click(get("open")));
};
const type = (value: string) => fireEvent.change(get("value"), { target: { value } });

beforeEach(() => {
  __resetCliSignIn();
  sessionStorage.clear();
  vi.mocked(copyText).mockReset().mockResolvedValue(true);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("each kind of step (#F1)", () => {
  it("shows the ordinary tool row until there is a step", () => {
    setup();
    expect(screen.getByTestId("tool-row")).toBeTruthy();
    show(on("gh"), GH);
    expect(screen.queryByTestId("tool-row")).toBeNull();
  });

  it("code: shows it, copies it and opens GitHub with one click", async () => {
    setup();
    show(on("gh"), GH);
    expect(card().textContent).toContain("Sign in to GitHub");
    expect(card().textContent).toContain("studio-mac");
    expect(get("code").textContent).toBe("8F4K-2QJT");
    expect(get("open").getAttribute("href")).toBe(GH.link);
    expect(get("open").getAttribute("target")).toBe("_blank");
    expect(get("open").getAttribute("rel")).toContain("noopener");
    expect(copyText).not.toHaveBeenCalled();
    await open();
    expect(copyText).toHaveBeenCalledWith("8F4K-2QJT");
    expect(get("status").textContent).toBe("Code copied. Paste it on GitHub's page.");
    expect(q("value")).toBeNull();
  });

  it("link only: nothing to copy or type", async () => {
    setup();
    show(on("npm"), NPM);
    expect(q("code")).toBeNull();
    await open();
    expect(q("value")).toBeNull();
    expect(get("status").textContent).toBe("Waiting for you to approve on npm.");
    expect(copyText).not.toHaveBeenCalled();
  });

  it("pasted code: the field appears after opening, and its value goes to the server only", async () => {
    const { send } = setup();
    show(on("gcloud"), GOOGLE);
    expect(q("value")).toBeNull();
    await open();
    expect(screen.getByLabelText("Code from Google")).toBe(get("value"));
    expect(document.activeElement).not.toBe(get("value")); // never takes the focus from a draft
    expect((get("submit") as HTMLButtonElement).disabled).toBe(true);
    type(" 4/0SECRET-CODE ");
    fireEvent.submit(get("value"));
    expect(send.mock.calls.map(([m]) => m)).toEqual([{ type: "cli_sign_in_response", ...ids, step: 1, value: "4/0SECRET-CODE" }]);
    expect(get("status").textContent).toBe("Finishing sign-in…");
    expect(q("value")).toBeNull();
    expect(JSON.stringify({ ...localStorage, ...sessionStorage }) + document.body.innerHTML).not.toContain("SECRET");
  });

  it("pasted address: explains the page that does not load", async () => {
    setup();
    show(on("rclone", { remoteType: "dropbox" }), DROPBOX);
    expect(card().textContent).toContain("Sign in to Dropbox for rclone");
    await open();
    const field = screen.getByLabelText("Address of the last page");
    expect(document.getElementById(field.getAttribute("aria-describedby") as string)?.textContent).toContain("the last page won't load");
  });

  it("names extra access, a named account and the shared Google login", () => {
    setup();
    show(on("gh"), { ...GH, scopes: ["workflow"] });
    expect(card().textContent).toContain("Allow more on GitHub");
    expect(get("scopes").textContent).toContain("workflow (change GitHub Actions)");
    show(on("gcloud"), { ...GOOGLE, account: "dana@northwind.dev" });
    expect(card().textContent).toContain("Approve with dana@northwind.dev.");
    show(on("gcloud-adc"), GOOGLE);
    expect(get("shared").textContent).toBe("This replaces the Google login that apps on studio-mac share.");
  });

  it("keeps the field after a reload of the page, without the typed value", async () => {
    setup();
    show(on("gcloud"), GOOGLE);
    await open();
    type("4/typed");
    cleanup();
    __resetCliSignIn();
    setup();
    show(on("gcloud"), GOOGLE);
    expect((get("value") as HTMLInputElement).value).toBe("");
  });
});

it.each([
  ["refuses", () => vi.mocked(copyText).mockRejectedValue(new Error("denied"))],
  ["cannot", () => vi.mocked(copyText).mockResolvedValue(false)],
])("a browser that %s to copy: says to type the code, and the page still opens (#F2)", async (_name, arrange) => {
  arrange();
  setup();
  show(on("gh"), GH);
  await open();
  expect(get("status").textContent).toBe("Couldn't copy. Type the code on GitHub's page.");
  expect(card().textContent).not.toContain("Code copied");
  expect(get("open").textContent).toContain("Open GitHub again");
});

describe("wrong input (#F3)", () => {
  const message = () => document.getElementById(get("value").getAttribute("aria-describedby")?.split(" ").at(-1) as string)?.textContent;

  it.each([
    [undefined, "Google refused this code. Open Google again to get a new one."],
    ["dana@northwind.dev", "Google refused this code. Open Google again to get a new one. Another account than dana@northwind.dev may have been used."],
  ])("a refused code, account %s: an empty field and a new link", async (account, expected) => {
    setup();
    show(on("gcloud"), GOOGLE);
    await open();
    type("4/bad");
    fireEvent.submit(get("value"));
    show(on("gcloud"), { ...GOOGLE, step: 2, link: `${GOOGLE.link}2`, error: "refused-code", ...(account ? { account } : {}) });
    expect(message()).toBe(expected);
    expect((get("value") as HTMLInputElement).value).toBe("");
    expect(get("value").getAttribute("aria-invalid")).toBe("true");
    expect(get("open").getAttribute("href")).toBe(`${GOOGLE.link}2`);
  });

  it("a wrong address", async () => {
    setup();
    show(on("wrangler"), DROPBOX);
    await open();
    show(on("wrangler"), { ...DROPBOX, step: 2, error: "wrong-address" });
    expect(message()).toContain("That isn't the address Cloudflare sent you to.");
  });

  it("an answer that was not sent, told by the server or by this browser", async () => {
    const { send } = setup();
    show(on("gcloud"), GOOGLE);
    await open();
    type("4/a");
    fireEvent.submit(get("value"));
    show(on("gcloud"), { ...GOOGLE, error: "not-sent" });
    expect(message()).toBe("Not sent. Try again when the session is back.");

    send.mockReturnValue({ status: "rejected", reason: "no_socket" });
    show(on("gcloud"), GOOGLE);
    type("4/a");
    fireEvent.submit(get("value"));
    expect(message()).toBe("Not sent. Try again when the session is back.");
  });
});

describe("how it ended (#F4)", () => {
  it.each([
    ["signed_in", "dana-k", "Signed in to GitHub as dana-k on studio-mac"],
    ["signed_in", undefined, "Signed in to GitHub on studio-mac"],
    ["cancelled", undefined, "GitHub sign-in on studio-mac cancelled"],
    ["failed", undefined, "GitHub sign-in on studio-mac failed"],
    ["expired", undefined, "The GitHub sign-in on studio-mac ran out of time."],
  ] as const)("%s, account %s", (ending, account, text) => {
    setup();
    show(on("gh"), GH);
    settle(on("gh"), ending, account);
    expect(card().textContent).toBe(ending === "expired" ? `${text}Try again` : text);
    expect(screen.queryAllByRole("button")).toHaveLength(ending === "expired" ? 1 : 0);
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });

  it("stays in the transcript: read from the finished call, without the server", () => {
    setup({ running: false, args: { tool: "rclone", remote: "box1" }, result: JSON.stringify({ outcome: "signed_in", account: "box1", computer: "studio-mac", remoteType: "dropbox", shown: true }) });
    expect(card().textContent).toBe("Signed in to Dropbox for rclone as box1 on studio-mac");
  });

  it.each([
    ['{"outcome":"already_signed_in","computer":"studio-mac"}'],
    ['{"outcome":"unanswerable","computer":"studio-mac"}'],
    ['{"outcome":"failed","computer":"studio-mac"}'],
    ["not json"],
    [undefined],
  ])("a call that had no card keeps its tool row: %s", (result) => {
    setup({ running: false, args: { tool: "gh" }, result });
    expect(q("card")).toBeNull();
    expect(screen.getByTestId("tool-row")).toBeTruthy();
  });

  it("keeps the line of a card whose new link could not be started", () => {
    setup({ running: false, args: { tool: "wrangler" }, result: JSON.stringify({ outcome: "port_in_use", computer: "studio-mac", shown: true }) });
    expect(card().textContent).toBe("Cloudflare sign-in on studio-mac failed");
  });

  it("a new sign-in clears the last line", () => {
    setup();
    settle(on("gh"), "failed");
    act(() => clearCliSignIn("s1"));
    expect(screen.getByTestId("tool-row")).toBeTruthy();
  });
});

it("time left: a warning under two minutes, never below zero, and not announced (#F5)", () => {
  vi.useFakeTimers();
  setup();
  show(on("gh"), { ...GH, remainingMs: 121_000 });
  const announced = get("status").textContent;
  const warns = () => get("left").className.includes("--severity-warning-fg");
  expect([get("left").textContent, warns()]).toEqual(["2:01 left", false]);
  act(() => void vi.advanceTimersByTime(2_000));
  expect([get("left").textContent, warns()]).toEqual(["1:59 left", true]);
  act(() => void vi.advanceTimersByTime(200_000));
  expect(get("left").textContent).toBe("0:00 left");
  expect(get("status").textContent).toBe(announced);
  expect(get("left").closest('[role="status"], [aria-live]')).toBeNull();
});

it("remembers the opened page per sign-in, also while another session signs in", async () => {
  setup();
  show(on("gcloud"), GOOGLE);
  await open();
  cleanup();
  setup({ sessionId: "s2" });
  act(() => setCliSignInStep({ type: "cli_sign_in_step", sessionId: "s2", requestId: "r9", subject: on("gh"), step: GH }));
  await open();
  cleanup();
  setup();
  expect(get("value")).toBeTruthy();
});

it("an answer given before a reload still counts: no second field", () => {
  setup();
  act(() => setCliSignInStep({ type: "cli_sign_in_step", ...ids, subject: on("gcloud"), step: GOOGLE, answered: true }));
  expect(get("status").textContent).toBe("Finishing sign-in…");
  expect(q("value")).toBeNull();
});

it("the next sign-in starts fresh, also with the same link", async () => {
  setup();
  show(on("gh"), GH);
  await open();
  settle(on("gh"), "signed_in");
  act(() => setCliSignInStep({ type: "cli_sign_in_step", sessionId: "s1", requestId: "r2", subject: on("gh"), step: GH }));
  expect(get("open").textContent).toContain("Copy code and open GitHub");
});

it("never shows one call's step or ending on another call", () => {
  setup({ toolCallId: "call-2" });
  settle(on("gh", { callId: "call-1" }), "signed_in", "dana-k");
  expect(q("card")).toBeNull();
  show(on("gh", { callId: "call-1" }), GH);
  expect(q("card")).toBeNull();
  show(on("gh", { callId: "call-2" }), GH);
  expect(get("code")).toBeTruthy();
  settle(on("gh", { callId: "call-2" }), "cancelled");
  expect(card().textContent).toContain("cancelled");
});

describe("running out of time (#F10)", () => {
  it("the tool gave up: one click asks for a new link", () => {
    const { send } = setup();
    show(on("wrangler"), { step: 2, kind: "timed-out", remainingMs: 700_000 });
    expect(get("status").textContent).toBe("Time ran out.");
    expect(q("open")).toBeNull();
    fireEvent.click(get("renew"));
    fireEvent.click(get("renew"));
    expect(send.mock.calls.map(([m]) => m)).toEqual([{ type: "cli_sign_in_renew", ...ids, step: 2 }]);
  });

  it("the sign-in expired: one click asks the agent, once", () => {
    const { onSendMessage } = setup();
    show(on("wrangler"), DROPBOX);
    settle(on("wrangler"), "expired");
    const button = get("again");
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onSendMessage.mock.calls).toEqual([["Please start the Cloudflare sign-in (wrangler) on studio-mac again. It ran out of time."]]);
  });

  it("has no button where the chat cannot send a message", () => {
    setup({ onSendMessage: undefined });
    settle(on("gh"), "expired");
    expect(q("again")).toBeNull();
  });
});

it("Cancel tells the server and leaves the card until the outcome arrives", () => {
  const { send } = setup();
  show(on("gh"), GH);
  fireEvent.click(get("cancel"));
  expect(send.mock.calls.map(([m]) => m)).toEqual([{ type: "cli_sign_in_cancel", ...ids }]);
  expect(get("code")).toBeTruthy();
});
