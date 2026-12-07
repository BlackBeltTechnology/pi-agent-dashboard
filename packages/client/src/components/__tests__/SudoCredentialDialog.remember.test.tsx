/**
 * Sudo prompt "Remember for": fixed choices, shows its end time.
 * See change: redesign-settings-ux-and-onboarding (task 13.4; 19.112, 19.113).
 */
import { __resetEscapeStack } from "@blackbelt-technology/pi-dashboard-client-utils/escape-stack";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SudoCredentialDialog } from "../SudoCredentialDialog.js";

const req = () => ({ sessionId: "s1", callId: "C1", commands: ["sudo brew services restart postgresql@16"], prompt: "[sudo] password:" });
const setup = () => {
  const send = vi.fn(() => ({ status: "handed" as const }));
  render(<SudoCredentialDialog request={req()} send={send as never} onDone={() => {}} />);
  return send;
};
const opts = () => Array.from((screen.getByTestId("sudo-remember-select") as HTMLSelectElement).options).map((o) => o.textContent);
const selected = () => (screen.getByTestId("sudo-remember-select") as HTMLSelectElement).selectedOptions[0].textContent;

beforeEach(__resetEscapeStack);
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("19.112 AE112 sudo prompt shows the command and a Remember for", () => {
  it("offers 'Use my setting' plus the fixed choices, preselecting 'Use my setting'", () => {
    setup();
    expect(opts()).toEqual(["Use my setting", "Don't remember", "5 minutes", "15 minutes", "1 hour"]);
    expect(selected()).toBe("Use my setting");
    expect(screen.getByRole("heading", { name: "pi needs your password for sudo" })).toBeTruthy();
    expect(screen.getByText("pi wants to run")).toBeTruthy();
    expect(screen.getByTestId("sudo-credential-commands").textContent).toContain("sudo brew services restart postgresql@16");
  });
});

describe("19.113 AE113 Remember for shows its end time", () => {
  it("1 hour ends an hour from now; Don't remember says pi asks every time and sends 0", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 1, 15, 42));
    const send = setup();
    fireEvent.change(screen.getByTestId("sudo-remember-select"), { target: { value: "60" } });
    const note = () => screen.getByTestId("sudo-remember-note").textContent ?? "";
    expect(note()).toMatch(/^Ends at 4:42\s?PM\. Ask again after that\.$/);
    fireEvent.change(screen.getByTestId("sudo-remember-select"), { target: { value: "0" } });
    expect(note()).toBe("pi asks every time.");
    fireEvent.change(screen.getByTestId("sudo-credential-password"), { target: { value: "pw" } });
    fireEvent.click(screen.getByTestId("sudo-credential-submit"));
    expect(send).toHaveBeenCalledWith({ type: "sudo_credential_response", sessionId: "s1", callId: "C1", password: "pw", rememberMinutes: 0 });
  });
});

describe("untouched Remember for sends no rememberMinutes", () => {
  it("response carries no rememberMinutes and the note points at the setting", () => {
    const send = setup();
    expect(screen.getByTestId("sudo-remember-note").textContent).toBe("As set in Security & access › Secrets.");
    fireEvent.change(screen.getByTestId("sudo-credential-password"), { target: { value: "pw" } });
    fireEvent.click(screen.getByTestId("sudo-credential-submit"));
    expect(send).toHaveBeenCalledWith({ type: "sudo_credential_response", sessionId: "s1", callId: "C1", password: "pw" });
  });
});
