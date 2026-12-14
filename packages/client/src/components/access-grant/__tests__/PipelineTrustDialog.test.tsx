/**
 * Pipeline-trust web dialog, its host and the OpenSpec folder-row line (change:
 * dashboard-grant-pipeline-trust, tasks 4.3-4.6; test-plan rows F1, F2, F3, F4).
 * Exemplar: ProvisionPromptDialog.test.tsx / ProvisionPromptHost.test.tsx. The server half is
 * mocked: frames are delivered through a fake `onMessage`, answers are read from `send`.
 */
import type {
  BrowserToServerMessage,
  PipelineTrustCode,
  PipelineTrustRequestMessage,
  ServerToBrowserMessage,
} from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PipelineTrustStore } from "../../../lib/pipeline-trust/pipeline-trust-store.js";
import { PipelineTrustFolderStatus } from "../../openspec/PipelineTrustFolderStatus.js";
import { PipelineTrustHost } from "../PipelineTrustHost.js";

type Handler = (msg: ServerToBrowserMessage) => void;

const HASH = "6af91300aed1bc9d7952805f81ff80ca9aa72652fc31c91c7765d7bc895f38a1";
const PHRASE = "trust 6af91300";
const LINES = ["verify.test = \"npm test\"", "tests.levels.L1.cmd = \"npx vitest run\"", "git.baseRef = \"origin/develop\""];
const GRANT_COMMAND = "openspec-pipeline trust --grant";

function makeClient() {
  const handlers = new Set<Handler>();
  const sent: BrowserToServerMessage[] = [];
  const store = new PipelineTrustStore();
  const send = vi.fn((m: BrowserToServerMessage) => {
    sent.push(m);
  });
  const onMessage = (h: Handler) => {
    handlers.add(h);
    return () => {
      handlers.delete(h);
    };
  };
  store.connect(onMessage, send);
  return { store, sent, deliver: (msg: ServerToBrowserMessage) => act(() => handlers.forEach((h) => h(msg))) };
}

function request(over: Partial<PipelineTrustRequestMessage> = {}): PipelineTrustRequestMessage {
  return {
    type: "pipeline_trust_request",
    id: "X",
    projectRoot: "/w/app",
    mainRoot: "/w/app",
    commandsHash: HASH,
    lines: LINES,
    createdAt: 1_000,
    expiresAt: 1_000 + 600_000,
    nativeOnly: false,
    ...over,
  };
}

function open(over: Partial<PipelineTrustRequestMessage> = {}) {
  const c = makeClient();
  render(<PipelineTrustHost store={c.store} />);
  c.deliver(request(over));
  return c;
}

const typePhrase = (value: string) =>
  fireEvent.change(screen.getByTestId("pipeline-trust-phrase"), { target: { value } });
const trustButton = () => screen.getByTestId("pipeline-trust-approve") as HTMLButtonElement;
const denial = (id = "X"): BrowserToServerMessage => ({ type: "pipeline_trust_response", id, decision: "deny", phrase: "" });

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PipelineTrustDialog content (F1)", () => {
  it("is a labelled modal dialog that shows the project, the full hash and every line", () => {
    open();
    const dialog = screen.getByTestId("pipeline-trust-dialog");
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-label")).toBe("Trust pipeline commands?");
    expect(within(dialog).getByTestId("pipeline-trust-project").textContent).toBe("/w/app");
    expect(within(dialog).getByTestId("pipeline-trust-hash").textContent).toBe(HASH);
    expect(within(dialog).getByTestId("pipeline-trust-lines").textContent).toBe(LINES.join("\n"));
  });

  it("renders server text as literal text, never markup", () => {
    open({ lines: ["verify.test = \"<img src=x onerror=alert(1)>\""], projectRoot: "/w/<b>x</b>" });
    const dialog = screen.getByTestId("pipeline-trust-dialog");
    expect(dialog.querySelector("img")).toBeNull();
    expect(dialog.querySelector("b")).toBeNull();
    expect(within(dialog).getByTestId("pipeline-trust-lines").textContent).toContain("<img src=x onerror=alert(1)>");
  });

  it("focuses the built-in close, never an answer", () => {
    open();
    expect(document.activeElement).toBe(screen.getByTestId("pipeline-trust-dialog-close"));
  });
});

describe("PipelineTrustDialog typed phrase (F1)", () => {
  it("keeps Trust disabled until the exact phrase is typed, then sends the approval", () => {
    const c = open();
    expect(trustButton().disabled).toBe(true);
    typePhrase("trust 6af9130");
    expect(trustButton().disabled).toBe(true);
    typePhrase(PHRASE);
    expect(trustButton().disabled).toBe(false);
    typePhrase(`${PHRASE} `);
    expect(trustButton().disabled).toBe(true);
    typePhrase(PHRASE);
    fireEvent.click(trustButton());
    expect(c.sent).toEqual([{ type: "pipeline_trust_response", id: "X", decision: "approve", phrase: PHRASE }]);
  });

  it.each([
    ["Deny", () => fireEvent.click(screen.getByTestId("pipeline-trust-deny"))],
    ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
    ["the close button", () => fireEvent.click(screen.getByTestId("pipeline-trust-dialog-close"))],
    ["the backdrop", () => fireEvent.click(screen.getByTestId("pipeline-trust-dialog-overlay"))],
  ])("%s sends a deny once and closes the dialog", (_name, dismiss) => {
    const c = open();
    typePhrase(PHRASE);
    dismiss();
    expect(c.sent).toEqual([denial()]);
    expect(screen.queryByTestId("pipeline-trust-dialog")).toBeNull();
  });

  it("shows one request at a time and counts the rest", () => {
    const c = open();
    c.deliver(request({ id: "Y", projectRoot: "/w/other" }));
    expect(screen.getAllByTestId("pipeline-trust-dialog")).toHaveLength(1);
    expect(screen.getByTestId("pipeline-trust-queued").textContent).toContain("1");
    fireEvent.click(screen.getByTestId("pipeline-trust-deny"));
    expect(screen.getByTestId("pipeline-trust-project").textContent).toBe("/w/other");
  });
});

describe("PipelineTrustDialog desktop-app state (F2)", () => {
  it("offers no phrase input and no Trust, and says to approve in the desktop app", () => {
    open({ nativeOnly: true });
    const dialog = screen.getByTestId("pipeline-trust-dialog");
    expect(screen.queryByTestId("pipeline-trust-phrase")).toBeNull();
    expect(screen.queryByTestId("pipeline-trust-approve")).toBeNull();
    expect(within(dialog).getByTestId("pipeline-trust-notice").textContent).toContain("Approve in the desktop app");
  });

  it("closing it hides the dialog without denying the request the desktop app will decide", () => {
    const c = open({ nativeOnly: true });
    fireEvent.click(screen.getByTestId("pipeline-trust-close"));
    expect(screen.queryByTestId("pipeline-trust-dialog")).toBeNull();
    expect(c.sent).toEqual([]);
  });
});

describe("PipelineTrustDialog refusal replies (F3)", () => {
  const refuse = (c: ReturnType<typeof makeClient>, code: PipelineTrustCode) =>
    c.deliver({ type: "pipeline_trust_reply", id: "X", ok: false, code });

  beforeEach(() => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: vi.fn(() => Promise.resolve()) } });
  });

  it("hash_mismatch: nothing trusted, input gone, Copy command offers the terminal grant", async () => {
    const c = open();
    typePhrase(PHRASE);
    fireEvent.click(trustButton());
    refuse(c, "hash_mismatch");
    const notice = screen.getByTestId("pipeline-trust-notice");
    expect(notice.getAttribute("data-code")).toBe("hash_mismatch");
    expect(notice.textContent).toContain(GRANT_COMMAND);
    expect(screen.queryByTestId("pipeline-trust-phrase")).toBeNull();
    expect(screen.queryByTestId("pipeline-trust-approve")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Copy command" }));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(GRANT_COMMAND));
  });

  it("expired: says the request expired, offers no Trust and closing sends nothing", () => {
    const c = open();
    refuse(c, "expired");
    expect(screen.getByTestId("pipeline-trust-notice").textContent).toContain("expired");
    expect(screen.queryByTestId("pipeline-trust-approve")).toBeNull();
    fireEvent.click(screen.getByTestId("pipeline-trust-close"));
    expect(screen.queryByTestId("pipeline-trust-dialog")).toBeNull();
    expect(c.sent).toEqual([]);
  });

  it("phrase: says the phrase did not match and keeps the input for another try", () => {
    const c = open();
    refuse(c, "phrase");
    expect(screen.getByTestId("pipeline-trust-notice").getAttribute("data-code")).toBe("phrase");
    expect(screen.getByTestId("pipeline-trust-phrase")).toBeTruthy();
    typePhrase(PHRASE);
    fireEvent.click(trustButton());
    expect(screen.queryByTestId("pipeline-trust-notice")).toBeNull();
  });

  it("native_only: says to approve in the desktop app and offers no Trust", () => {
    const c = open();
    refuse(c, "native_only");
    expect(screen.getByTestId("pipeline-trust-notice").textContent).toContain("Approve in the desktop app");
    expect(screen.queryByTestId("pipeline-trust-phrase")).toBeNull();
    expect(screen.queryByTestId("pipeline-trust-approve")).toBeNull();
  });
});

const untrusted = { hasConfig: true, valid: true, trusted: false, projectRoot: "/w/app", mainRoot: "/w/app" };

/** `GET /api/pipeline-trust/status` answers `bodies` in turn (the last one repeats). */
function stubStatus(...bodies: object[]) {
  const queue = [...bodies];
  const fn = vi.fn((_url: string) =>
    Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(queue.shift() ?? bodies.at(-1)) }),
  );
  vi.stubGlobal("fetch", fn);
  return fn;
}

function renderRow(c: ReturnType<typeof makeClient>, cwd = "/w/app") {
  return render(
    <PipelineTrustFolderStatus cwd={cwd} store={c.store}>
      {(t) => (
        <div data-testid="row">
          {t.pill}
          {t.review}
          {t.notice}
        </div>
      )}
    </PipelineTrustFolderStatus>,
  );
}

describe("pipeline_trust_state settles the dialog and the folder row (F4)", () => {
  it("closes the dialog for its id and refetches the folder status, which is now trusted", async () => {
    const fetchMock = stubStatus(untrusted, { ...untrusted, trusted: true });
    const c = open();
    renderRow(c);
    expect(await screen.findByTestId("pipeline-untrusted-/w/app")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain("/api/pipeline-trust/status?cwd=%2Fw%2Fapp");

    c.deliver({ type: "pipeline_trust_state", id: "other", state: "approved" });
    expect(screen.getByTestId("pipeline-trust-dialog")).toBeTruthy();

    c.deliver({ type: "pipeline_trust_state", id: "X", state: "approved" });
    expect(screen.queryByTestId("pipeline-trust-dialog")).toBeNull();
    await waitFor(() => expect(screen.queryByTestId("pipeline-untrusted-/w/app")).toBeNull());
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(c.sent).toEqual([]);
  });

  it.each(["denied", "expired", "superseded"] as const)("a %s state closes the dialog without refetching the row", async (state) => {
    const fetchMock = stubStatus(untrusted);
    const c = open();
    renderRow(c);
    await screen.findByTestId("pipeline-untrusted-/w/app");
    c.deliver({ type: "pipeline_trust_state", id: "X", state });
    expect(screen.queryByTestId("pipeline-trust-dialog")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("folder row line (4.2)", () => {
  const status = (over: object) => ({ ...untrusted, ...over });

  it("shows the untrusted line and sends pipeline_trust_open from the button", async () => {
    stubStatus(status({}));
    const c = makeClient();
    renderRow(c);
    expect((await screen.findByTestId("pipeline-untrusted-/w/app")).textContent).toContain("Pipeline config untrusted");
    fireEvent.click(screen.getByTestId("pipeline-review-/w/app"));
    expect(c.sent).toEqual([{ type: "pipeline_trust_open", cwd: "/w/app", clientRequestId: expect.any(String) }]);
  });

  it.each([
    ["trusted", status({ trusted: true })],
    ["without a config", status({ hasConfig: false })],
    ["with an invalid config", status({ valid: false })],
  ])("shows nothing for a folder %s", async (_name, body) => {
    const fetchMock = stubStatus(body);
    renderRow(makeClient());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.getByTestId("row").textContent).toBe("");
  });

  it("shows nothing when the status cannot be read", async () => {
    const fetchMock = vi.fn((_url: string) => Promise.resolve({ ok: false, status: 403, json: () => Promise.resolve({}) }));
    vi.stubGlobal("fetch", fetchMock);
    renderRow(makeClient());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.getByTestId("row").textContent).toBe("");
  });

  it("keeps the dialog open when the server's ok reply to an open arrives after its request", async () => {
    stubStatus(status({}));
    const c = makeClient();
    render(<PipelineTrustHost store={c.store} />);
    renderRow(c);
    fireEvent.click(await screen.findByTestId("pipeline-review-/w/app"));
    const [opened] = c.sent;
    if (opened.type !== "pipeline_trust_open") throw new Error("expected pipeline_trust_open");
    // Server order: the request frame, then the reply that echoes the open (clientRequestId AND the request id).
    c.deliver(request());
    c.deliver({ type: "pipeline_trust_reply", clientRequestId: opened.clientRequestId, id: "X", ok: true });
    expect(screen.getByTestId("pipeline-trust-dialog")).toBeTruthy();
  });

  it("names a refused open next to the row", async () => {
    stubStatus(status({}));
    const c = makeClient();
    renderRow(c);
    fireEvent.click(await screen.findByTestId("pipeline-review-/w/app"));
    const [opened] = c.sent;
    if (opened.type !== "pipeline_trust_open") throw new Error("expected pipeline_trust_open");
    c.deliver({ type: "pipeline_trust_reply", clientRequestId: opened.clientRequestId, ok: false, code: "no_operator" });
    expect(screen.getByTestId("pipeline-trust-open-refused-/w/app").textContent).toContain(GRANT_COMMAND);
  });
});
