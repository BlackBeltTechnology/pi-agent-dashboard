/**
 * S1/S2 grant dialog (change: add-access-grant-dialog, tasks 7.1, 7.2, 7.4,
 * 7.5; test-plan rows 10.61, 10.62, 10.62a, 10.63, 10.64, 10.65, 10.68, 10.70).
 */
import type {
  AccessPlaneId,
  GrantPromptCopy,
  GrantRequestMessage,
} from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GrantPromptDialog } from "../GrantPromptDialog.js";

const NOW = 1_000_000;

const HELD = (store: string, ladder?: string[]): GrantPromptCopy => ({
  mode: "held",
  verdicts: ["allow-once", "allow-always", "deny"],
  store,
  ...(ladder ? { ladder: ladder.map((subject) => ({ subject })) } : {}),
});
const DEFERRED = (store: string): GrantPromptCopy => ({ mode: "deferred", verdicts: ["allow-always", "deny"], store });

function prompt(plane: AccessPlaneId, subject: string, copy: GrantPromptCopy): GrantRequestMessage {
  return { type: "grant_request", promptId: `p-${plane}`, plane, subject, expiresAt: NOW + 24_000, copy };
}

const PROMPTS = {
  filesystem: prompt("filesystem", "/Users/r/Documents/contracts", HELD("access-grants.json")),
  cwd: prompt("cwd", "/Users/r/Project/side", HELD("pinned directories")),
  network: prompt("network", "10.1.2.0/24", DEFERRED("config.trustedNetworks")),
  cors: prompt("cors", "https://app.example.com", DEFERRED("cors.allowedOrigins")),
};

function renderDialog(p: GrantRequestMessage, onAnswer = vi.fn(), queued = 0) {
  render(<GrantPromptDialog prompt={p} now={NOW} queued={queued} onAnswer={onAnswer} />);
  return { onAnswer, dialog: screen.getByTestId("grant-dialog") };
}

const verdictButtons = () =>
  ["grant-deny", "grant-allow-once", "grant-allow-always"]
    .map((id) => screen.queryByTestId(id))
    .filter((b): b is HTMLElement => b !== null);

afterEach(() => cleanup());

describe("GrantPromptDialog", () => {
  // 7.1 — plane-specific copy, subject as monospace headline, store named.
  it.each([
    ["network", "Allow this network?", "network"],
    ["cors", "Allow this origin?", "CORS origin"],
  ] as const)("renders %s copy: title, plane, subject headline, and store", (plane, title, planeLabel) => {
    const p = PROMPTS[plane];
    const { dialog } = renderDialog(p);
    expect(within(dialog).getByRole("heading", { name: title })).toBeTruthy();
    expect(within(dialog).getByTestId("grant-dialog-plane").textContent).toContain(planeLabel);
    const subject = within(dialog).getByTestId("grant-dialog-subject");
    expect(subject.textContent).toBe(p.subject);
    expect(subject.className).toContain("font-mono");
    expect(within(dialog).getByTestId("grant-dialog-consequence").textContent).toContain(p.copy.store);
  });

  // 7.2 / 10.62 / 10.70 (E43/F4) — deferred: no allow-once in the DOM, later-attempt copy, no countdown.
  it.each(["network", "cors"] as const)("a deferred %s prompt omits allow-once and states it applies later", (plane) => {
    renderDialog(PROMPTS[plane]);
    expect(screen.queryByTestId("grant-allow-once")).toBeNull();
    expect(screen.queryByText("Allow once")).toBeNull();
    expect(verdictButtons().map((b) => b.dataset.testid)).toEqual(["grant-deny", "grant-allow-always"]);
    expect(screen.getByTestId("grant-dialog-deferred").textContent).toMatch(/next attempt/);
    expect(screen.getByTestId("grant-dialog").textContent).toMatch(/applies to the next attempt/i);
    expect(screen.queryByTestId("grant-dialog-waiting")).toBeNull();
    expect(screen.getByTestId("grant-dialog").textContent).not.toMatch(/\d+s left/);
  });

  // 10.68 (F2) — every dismissal path answers deny for the denied subject.
  it.each([
    ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
    ["close button", () => fireEvent.click(screen.getByTestId("grant-dialog-close"))],
    ["backdrop", () => fireEvent.click(screen.getByTestId("grant-dialog-overlay"))],
  ])("dismissal via %s answers deny", (_label, dismiss) => {
    const { onAnswer } = renderDialog(PROMPTS.network);
    dismiss();
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith("deny", PROMPTS.network.subject);
  });

  // 7.4 / 10.65 (E46) — a markup-bearing origin renders as inert text.
  it("renders a markup-bearing CORS origin as text, creating no element", () => {
    const hostile = "https://<img src=x onerror=alert(1)>.example.com";
    const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});
    renderDialog(prompt("cors", hostile, DEFERRED("cors.allowedOrigins")));
    expect(screen.getByTestId("grant-dialog-subject").textContent).toBe(hostile);
    expect(document.querySelector("img")).toBeNull();
    expect(alertSpy).not.toHaveBeenCalled();
    alertSpy.mockRestore();
  });
});

// fix-file-link-editor-routing S38 — write/read wording now lives in FileGrantDialog.test.tsx.
describe("GrantPromptDialog — write vs read copy", () => {
  it("action:'write' leaves non-filesystem planes' copy alone", () => {
    const { dialog } = renderDialog({ ...PROMPTS.network, action: "write" });
    expect(dialog.textContent).not.toContain("A write was blocked");
  });
});
