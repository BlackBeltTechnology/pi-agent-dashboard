/**
 * Pairing approval host (change: add-pairing-approval-dialog, test-plan
 * F4 handled-elsewhere, F5, F8, F9, F10, X10). Exemplar:
 * access-grant/__tests__/GrantPromptHost.test.tsx.
 */
import type {
  GrantRequestMessage,
  ServerToBrowserMessage,
} from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GrantPromptStore } from "../../../lib/access-grants/grant-prompt-store.js";
import type { PendingPairing } from "../../../lib/pairing/pairing-approval-api.js";
import { PairingApprovalStore } from "../../../lib/pairing/pairing-approval-store.js";
import { notificationStack } from "../../../lib/state/notification-stack.js";
import { NotificationStackHost } from "../../primitives/NotificationStackHost.js";
import { PairingApprovalHost } from "../PairingApprovalHost.js";

type Handler = (msg: ServerToBrowserMessage) => void;
const FAKE_WS = {} as WebSocket;
const HINT: ServerToBrowserMessage = { type: "pair_pending_changed" };

function entry(id: string, createdAt = Date.now()): PendingPairing {
  return {
    pendingId: id,
    userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0",
    viaHost: `${id}.example`,
    remoteAddress: "10.0.0.1",
    createdAt,
    expiresAt: createdAt + 60_000,
    attemptsLeft: 5,
  };
}

function setup(opts: { list?: () => Promise<PendingPairing[]>; bearer?: string | null } = {}) {
  const handlers = new Set<Handler>();
  let current: PendingPairing[] = [];
  const api = {
    listPending: vi.fn(opts.list ?? (async () => current)),
    approvePending: vi.fn(async () => ({ ok: false as const, error: "mismatch" as const, attemptsLeft: 4 })),
    denyPending: vi.fn(async () => ({ ok: true })),
  };
  const store = new PairingApprovalStore();
  const grantStore = new GrantPromptStore();
  const props = {
    onMessage: (h: Handler) => {
      handlers.add(h);
      return () => handlers.delete(h);
    },
    store,
    grantStore,
    api,
    getBearer: () => opts.bearer ?? null,
  };
  const view = render(<PairingApprovalHost {...props} ws={null} />);
  return {
    api,
    store,
    grantStore,
    setList: (l: PendingPairing[]) => {
      current = l;
    },
    hint: () => act(() => handlers.forEach((h) => h(HINT))),
    connect: (ws: WebSocket | null = FAKE_WS) => view.rerender(<PairingApprovalHost {...props} ws={ws} />),
  };
}

const grant = (id: string): GrantRequestMessage => ({
  type: "grant_request",
  promptId: id,
  plane: "filesystem",
  subject: `/repo/${id}`,
  expiresAt: Date.now() + 60_000,
  copy: { mode: "held", verdicts: ["allow-once", "allow-always", "deny"], store: "access-grants.json" },
});

afterEach(() => cleanup());

describe("PairingApprovalHost", () => {
  it("F5: one dialog, oldest first, with +1 more waiting; after A resolves B opens without the chip", async () => {
    const h = setup();
    h.setList([entry("aaa", 1), entry("bbb", 2)]);
    h.connect();
    await waitFor(() => expect(screen.getByTestId("pairing-dialog-via").textContent).toBe("aaa.example"));
    expect(screen.getAllByTestId("pairing-dialog")).toHaveLength(1);
    expect(screen.getByTestId("pairing-dialog-queued").textContent).toBe("+1 more waiting");

    h.setList([entry("bbb", 2)]);
    await h.hint();
    await waitFor(() => expect(screen.getByTestId("pairing-dialog-via").textContent).toBe("bbb.example"));
    expect(screen.queryByTestId("pairing-dialog-queued")).toBeNull();
  });

  it("F4/D6: an open request answered elsewhere closes with a handled-elsewhere toast", async () => {
    const h = setup();
    h.setList([entry("aaa")]);
    h.connect();
    await screen.findByTestId("pairing-dialog");
    h.setList([]);
    await h.hint();
    await waitFor(() => expect(screen.queryByTestId("pairing-dialog")).toBeNull());
    expect(screen.getByText("Pairing request handled in another window.")).toBeTruthy();
  });

  it("F8: fetches on mount, and again on reconnect with no hint frame, then shows the dialog", async () => {
    const h = setup();
    await waitFor(() => expect(h.api.listPending).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("pairing-dialog")).toBeNull();
    h.setList([entry("aaa")]);
    h.connect();
    await waitFor(() => expect(h.api.listPending).toHaveBeenCalledTimes(2));
    await screen.findByTestId("pairing-dialog");
  });

  it("an older list response resolving after a newer one never overwrites it", async () => {
    const resolvers: Array<(l: PendingPairing[]) => void> = [];
    const h = setup({ list: () => new Promise<PendingPairing[]>((r) => resolvers.push(r)) });
    await waitFor(() => expect(resolvers).toHaveLength(1)); // mount fetch (stale)
    await h.hint(); // newer fetch
    await waitFor(() => expect(resolvers).toHaveLength(2));
    await act(async () => resolvers[1]([entry("aaa")]));
    await screen.findByTestId("pairing-dialog");
    await act(async () => resolvers[0]([]));
    expect(h.store.getState().pending.map((p) => p.pendingId)).toEqual(["aaa"]);
    expect(screen.getByTestId("pairing-dialog")).toBeTruthy();
  });

  it("F9: waits while a grant dialog is open, opens right after, and is never dismissed", async () => {
    const h = setup();
    act(() => h.grantStore.apply(grant("g1")));
    h.setList([entry("aaa")]);
    h.connect();
    await waitFor(() => expect(h.api.listPending).toHaveBeenCalled());
    await waitFor(() => expect(h.store.getState().pending).toHaveLength(1));
    expect(screen.queryByTestId("pairing-dialog")).toBeNull();

    act(() => {
      h.grantStore.claim("g1");
    });
    await screen.findByTestId("pairing-dialog");
    expect(h.store.getState().dismissed.has("aaa")).toBe(false);
  });

  it("deny answered elsewhere (no_pending) closes with the handled-elsewhere notice", async () => {
    const h = setup();
    h.api.denyPending.mockResolvedValueOnce({ ok: false, error: "no_pending" } as never);
    h.setList([entry("aaa")]);
    h.connect();
    await screen.findByTestId("pairing-dialog");
    fireEvent.click(screen.getByTestId("pairing-deny"));
    await waitFor(() => expect(screen.queryByTestId("pairing-dialog")).toBeNull());
    expect(screen.getByText("Pairing request handled in another window.")).toBeTruthy();
  });

  it("F10: a paired-device browser never fetches and never renders", async () => {
    const h = setup({ bearer: "device-token" });
    h.setList([entry("aaa")]);
    h.connect();
    await h.hint();
    expect(h.api.listPending).not.toHaveBeenCalled();
    expect(screen.queryByTestId("pairing-dialog")).toBeNull();
  });

  it("F6: a cookie-paired browser (marker, no bearer) never fetches", async () => {
    localStorage.setItem("pi-dashboard:device-paired", "1");
    try {
      const h = setup();
      h.setList([entry("aaa")]);
      h.connect();
      await h.hint();
      expect(h.api.listPending).not.toHaveBeenCalled();
    } finally {
      localStorage.removeItem("pi-dashboard:device-paired");
    }
  });

  it.each([
    ["network error", async () => Promise.reject(new TypeError("Failed to fetch"))],
    ["HTTP 500", async () => Promise.reject(Object.assign(new Error("HTTP 500"), { status: 500 }))],
  ])("X10: %s on the list fetch → no dialog, no throw; the next hint retries", async (_n, fail) => {
    let calls = 0;
    const h = setup({
      list: async () => {
        calls += 1;
        return calls === 1 ? fail() : [entry("aaa")];
      },
    });
    // The mount fetch is the failing one.
    await waitFor(() => expect(h.api.listPending).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("pairing-dialog")).toBeNull();
    await h.hint();
    await waitFor(() => expect(h.api.listPending).toHaveBeenCalledTimes(2));
    await screen.findByTestId("pairing-dialog");
  });

  it("closing keeps the request pending (dismissed) and Review reopens it", async () => {
    const h = setup();
    h.setList([entry("aaa")]);
    h.connect();
    await screen.findByTestId("pairing-dialog");
    fireEvent.click(screen.getByTestId("pairing-dialog-close"));
    await waitFor(() => expect(screen.queryByTestId("pairing-dialog")).toBeNull());
    expect(h.store.getState().dismissed.has("aaa")).toBe(true);
    expect(h.api.denyPending).not.toHaveBeenCalled();
    act(() => h.store.review("aaa"));
    await screen.findByTestId("pairing-dialog");
  });

  it("a non-terminal approve failure (e.g. 401) keeps handled-elsewhere detection armed", async () => {
    const h = setup();
    h.api.approvePending.mockResolvedValueOnce({ ok: false, error: "operator credential required" } as never);
    h.setList([entry("aaa")]);
    h.connect();
    await screen.findByTestId("pairing-dialog");
    fireEvent.change(screen.getByTestId("pairing-code-input"), { target: { value: "12345678" } });
    fireEvent.click(screen.getByTestId("pairing-approve"));
    await screen.findByTestId("pairing-dialog-error");
    h.setList([]);
    await h.hint();
    await waitFor(() => expect(screen.queryByTestId("pairing-dialog")).toBeNull());
    expect(screen.getByText("Pairing request handled in another window.")).toBeTruthy();
  });

  // See change: device-key-mutual-check (task 4.5): the operator's tick reaches approvePending.
  it("a companion request forwards the tick as approvePending's fifth argument", async () => {
    const h = setup();
    h.setList([{ ...entry("aaa"), provenance: "knock", keyId: "dk:AbCdEfGhIjKl", companionOrigin: "http://192.168.16.31:8000" }]);
    h.connect();
    await screen.findByTestId("pairing-dialog");
    fireEvent.click(screen.getByLabelText("Allow this status check"));
    fireEvent.change(screen.getByTestId("pairing-code-input"), { target: { value: "12345678" } });
    fireEvent.click(screen.getByTestId("pairing-approve"));
    await waitFor(() => expect(h.api.approvePending).toHaveBeenCalledTimes(1));
    expect(h.api.approvePending).toHaveBeenCalledWith("aaa", "12345678", expect.anything(), "operate", true);
  });

  it("deny calls the API for the open request and closes without a toast", async () => {
    const h = setup();
    h.setList([entry("aaa")]);
    h.connect();
    await screen.findByTestId("pairing-dialog");
    fireEvent.click(screen.getByTestId("pairing-deny"));
    await waitFor(() => expect(h.api.denyPending).toHaveBeenCalledWith("aaa"));
    await waitFor(() => expect(screen.queryByTestId("pairing-dialog")).toBeNull());
    h.setList([]);
    await h.hint();
    expect(screen.queryByText("Pairing request handled in another window.")).toBeNull();
  });

  describe("refused Deny and CLI answers (change: fix-pairing-approval-credential, F4/F5)", () => {
    const REFUSED = {
      ok: false,
      error: "operator credential required",
      reason: "no-credential",
      remedies: ["authorize-browser", "approve-on-host"],
    };

    it("F4: a Deny answered 401 with remedies shows the same rows, keeps the dialog open, the request queued and Deny enabled", async () => {
      vi.stubEnv("DEV", false);
      try {
        const h = setup();
        h.api.denyPending.mockResolvedValueOnce(REFUSED as never);
        h.setList([entry("aaa")]);
        h.connect();
        await screen.findByTestId("pairing-dialog");
        fireEvent.click(screen.getByTestId("pairing-deny"));
        await screen.findByTestId("pairing-dialog-remedies");
        expect(screen.getAllByTestId("pairing-remedy-row").map((r) => r.getAttribute("data-remedy"))).toEqual([
          "authorize-browser",
          "approve-on-host",
        ]);
        expect(screen.getByTestId("pairing-dialog")).toBeTruthy();
        expect(h.store.getState().pending.map((p) => p.pendingId)).toEqual(["aaa"]);
        expect(h.store.getState().dismissed.has("aaa")).toBe(false);
        expect((screen.getByTestId("pairing-deny") as HTMLButtonElement).disabled).toBe(false);
        // Retry in place: the next Deny is sent again, nothing was retried on its own.
        expect(h.api.denyPending).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByTestId("pairing-deny"));
        await waitFor(() => expect(screen.queryByTestId("pairing-dialog")).toBeNull());
        expect(h.api.denyPending).toHaveBeenCalledTimes(2);
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it("F4: a Deny refused by an older server (no remedies) keeps the dialog open with the legacy sentence", async () => {
      const h = setup();
      h.api.denyPending.mockResolvedValueOnce({ ok: false, error: "operator credential required" } as never);
      h.setList([entry("aaa")]);
      h.connect();
      await screen.findByTestId("pairing-dialog");
      fireEvent.click(screen.getByTestId("pairing-deny"));
      const err = await screen.findByTestId("pairing-dialog-error");
      expect(err.textContent).toContain("Approval needs an operator credential");
      expect(screen.queryByTestId("pairing-dialog-remedies")).toBeNull();
      expect(screen.getByTestId("pairing-dialog")).toBeTruthy();
    });

    it("F5: a CLI deny/approve (hint without P) closes the dialog with the handled-elsewhere notice, even after a refusal", async () => {
      const h = setup();
      h.api.approvePending.mockResolvedValueOnce(REFUSED as never);
      h.setList([entry("aaa")]);
      h.connect();
      await screen.findByTestId("pairing-dialog");
      fireEvent.change(screen.getByTestId("pairing-code-input"), { target: { value: "12345678" } });
      fireEvent.click(screen.getByTestId("pairing-approve"));
      await screen.findByTestId("pairing-dialog-remedies");

      h.setList([]);
      await h.hint();
      await waitFor(() => expect(screen.queryByTestId("pairing-dialog")).toBeNull());
      expect(screen.getByText("Pairing request handled in another window.")).toBeTruthy();
    });
  });
});

beforeEach(() => {
  notificationStack.__resetForTests();
  render(<NotificationStackHost />); // <Toast> is a pass-through into the one notification stack
});
