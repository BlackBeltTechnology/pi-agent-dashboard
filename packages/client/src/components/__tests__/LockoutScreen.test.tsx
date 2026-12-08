/**
 * Lockout screen: explains itself, distinct expired copy, no jargon, auto-unlock poll.
 * See change: redesign-settings-ux-and-onboarding (task 13.4; 19.84, 19.85, 19.90 lockout part).
 */
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useNetworkDenied } from "../../hooks/useNetworkDenied.js";
import { LockoutScreen } from "../connectivity/LockoutScreen.js";

const writeText = vi.fn().mockResolvedValue(undefined);
beforeEach(() => {
  writeText.mockClear();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});
afterEach(cleanup);

describe("19.84 AE84 lockout screen explains itself", () => {
  it("shows title, command, copy, waiting line, other-browser line and a Why disclosure", async () => {
    render(<LockoutScreen />);
    expect(screen.getByRole("heading", { name: "Open the dashboard on this computer" })).toBeTruthy();
    expect(screen.getByText("Run this once in a terminal on the computer where pi runs.")).toBeTruthy();
    expect(screen.getByTestId("lock-command").textContent).toBe("pi-dashboard open");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Copy command" })); });
    expect(writeText).toHaveBeenCalledWith("pi-dashboard open");
    expect(screen.getByTestId("lock-wait").textContent).toContain("Waiting. This page opens as soon as you run it.");
    expect(screen.getByTestId("lock-other-browser").textContent).toBe("Opened in another browser? Run the command, then paste the one-time link it prints into this browser.");
    const why = screen.getByRole("button", { name: /Why do I need this\?/ });
    expect(why.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(why);
    expect(why.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("lock-why-body").textContent).toContain("proves you are at this computer");
    // No link or token and no copy-link control.
    expect(screen.queryByText(/copy link/i)).toBeNull();
    expect(document.body.textContent).not.toMatch(/https?:\/\/|token/i);
  });
});

describe("19.133 AE133 the lockout screen unlocks itself", () => {
  it("AE133: once proof arrives the status line reads Unlocked. Opening setup…", () => {
    render(<LockoutScreen unlocked />);
    expect(screen.getByTestId("lock-wait").textContent).toContain("Unlocked. Opening setup…");
    expect(screen.getByTestId("lock-wait").textContent).not.toContain("Waiting");
  });
});

describe("19.85 AE85 expired authorization copy", () => {
  it("warns that access expired, without a number of hours, above the command", () => {
    render(<LockoutScreen expired />);
    const warn = screen.getByTestId("lock-expired");
    expect(warn.textContent).toContain("Your access expired. Run the command again.");
    expect(warn.textContent).not.toMatch(/\d/);
    expect(warn.compareDocumentPosition(screen.getByTestId("lock-command")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Open the dashboard on this computer" })).toBeTruthy();
  });
  it("shows no expiry warning for a never-authorized browser", () => {
    render(<LockoutScreen />);
    expect(screen.queryByTestId("lock-expired")).toBeNull();
  });
});

describe("19.90 AE90 lockout copy has no jargon", () => {
  it("contains no gate / nonce / dotted config key", () => {
    render(<LockoutScreen expired />);
    const text = Array.from(document.body.querySelectorAll("h1,p,button,[data-testid=lock-expired],[role=status]")).map((e) => e.textContent).join(" \n ");
    expect(text).not.toMatch(/\bgate\b|nonce|gate: false|command: true/i);
    expect(text).not.toMatch(/\b[a-z]+[A-Z]?\w*\.[a-z]\w+\b/);
  });
});

describe("lockout probe", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

  it("maps localProof expired to an expired denial and polls every 2 s until proof arrives", async () => {
    let body: unknown = { localProof: "expired" };
    const fetchImpl = vi.fn(() => json(body));
    const { result } = renderHook(() => useNetworkDenied("offline", "", { fetchImpl: fetchImpl as never }));
    await act(async () => {});
    expect(result.current).toMatchObject({ reason: "local_proof_required", expired: true });
    body = { ok: true };
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    // Proof arrived: "Unlocked" first, the app one moment later (no reload).
    expect(result.current).toMatchObject({ reason: "local_proof_required", unlocked: true });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(result.current).toBeNull();
  });

  it("AP4: polls /api/health every 2 s (30 calls a minute) for 10 simulated minutes and unlocks within one poll of proof arriving", async () => {
    let body: unknown = { localProof: "required" };
    const fetchImpl = vi.fn(() => json(body));
    const { result } = renderHook(() => useNetworkDenied("offline", "", { fetchImpl: fetchImpl as never }));
    await act(async () => {});
    const first = fetchImpl.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    const perMinute = fetchImpl.mock.calls.length - first;
    expect(perMinute).toBeGreaterThanOrEqual(29);
    expect(perMinute).toBeLessThanOrEqual(31);
    await act(async () => { await vi.advanceTimersByTimeAsync(9 * 60_000); });
    expect(result.current).toMatchObject({ reason: "local_proof_required" });
    body = { ok: true };
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    expect(result.current).toMatchObject({ unlocked: true });
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(result.current).toBeNull();
  });

  it("AX14: network errors while locked keep the screen locked and polling continues", async () => {
    let fail = false;
    const fetchImpl = vi.fn(() => (fail ? Promise.reject(new Error("net")) : json({ localProof: "required" })));
    const { result } = renderHook(() => useNetworkDenied("offline", "", { fetchImpl: fetchImpl as never }));
    await act(async () => {});
    expect(result.current).toMatchObject({ reason: "local_proof_required" });
    fail = true;
    const before = fetchImpl.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(6_100); });
    expect(fetchImpl.mock.calls.length - before).toBeGreaterThanOrEqual(3);
    expect(result.current).toMatchObject({ reason: "local_proof_required" });
  });
});
