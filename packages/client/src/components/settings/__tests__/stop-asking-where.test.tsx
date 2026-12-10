/**
 * Folder access › Stop asking: "Where" is a folder picker button over today's roots ladder (test-plan #W1–#W3).
 * See change: settings-hotfix (5.1–5.3).
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  fetchYoloRoots: vi.fn(),
  activateYolo: vi.fn(),
  endYolo: vi.fn(),
}));
vi.mock("../../../lib/access-grants/access-prompts-api.js", () => api);
vi.mock("../../../lib/pi-trust-mirror/pi-trust-mirror-api.js", () => ({
  fetchPiTrustMirrorConfig: () => Promise.resolve({ sources: { yolo: false } }),
}));

import { yoloStatus } from "../../../lib/access-grants/yolo-status.js";
import { StopAskingSection } from "../pages/StopAskingSection.js";

const CWD = "/Users/me/Projects/pi-agent-dashboard/packages/client";
const DASH = "/Users/me/Projects/pi-agent-dashboard";

beforeEach(() => {
  api.fetchYoloRoots.mockReset().mockResolvedValue({ ok: true, status: 200, data: { roots: [CWD, DASH] } });
  api.activateYolo.mockReset().mockResolvedValue({ ok: true, status: 200 });
  api.endYolo.mockReset().mockResolvedValue({ ok: true, status: 200 });
  yoloStatus.publish({ available: true, durationsMinutes: [15, 30, 60], session: null });
});
afterEach(cleanup);

const mount = (base?: string) => render(<StopAskingSection base={base} durations={[15, 30, 60]} available />);
const openMenu = async () => {
  const btn = screen.getByTestId("yolo-where");
  await act(async () => { fireEvent.click(btn); });
  return btn;
};

describe("Stop asking Where picker (#W1)", () => {
  it("lists today's roots in answer order then 'Every folder'; starts on the first root; one check; no other folders", async () => {
    mount(CWD);
    await waitFor(() => expect(screen.getByTestId("yolo-where").textContent).toContain("client"));
    expect(api.fetchYoloRoots).toHaveBeenCalledTimes(1);
    expect(api.fetchYoloRoots).toHaveBeenCalledWith(CWD);
    expect(screen.getByTestId("yolo-where").tagName).toBe("BUTTON");
    expect(screen.queryByTestId("yolo-where-option")).toBeNull();

    await openMenu();
    const rows = screen.getAllByTestId("yolo-where-option");
    expect(rows.map((r) => r.getAttribute("data-path"))).toEqual([CWD, DASH]);
    const every = screen.getByTestId("yolo-where-every");
    expect(every.textContent).toContain("Every folder");
    expect(rows[1].compareDocumentPosition(every) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(rows.map((r) => r.getAttribute("aria-checked"))).toEqual(["true", "false"]);
    expect(every.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(rows[1]);
    expect(screen.queryByTestId("yolo-where-option")).toBeNull(); // menu closed
    expect(screen.getByTestId("yolo-where").textContent).toContain("pi-agent-dashboard");
    await openMenu();
    expect(screen.getAllByTestId("yolo-where-option").map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "true"]);
    // No other folder, no directory picker.
    expect(screen.getAllByRole("menuitemradio")).toHaveLength(3);
    expect(screen.queryByText(/browse|pick a folder|directory/i)).toBeNull();
    expect(api.fetchYoloRoots).toHaveBeenCalledTimes(1);
  });
});

describe("Stop asking Where picker without a session (#W2)", () => {
  it("reads 'Choose where', the menu holds only 'Every folder', and Start stays disabled until a choice", async () => {
    mount(undefined);
    const btn = screen.getByTestId("yolo-where");
    expect(btn.textContent).toContain("Choose where");
    expect((screen.getByTestId("yolo-go") as HTMLButtonElement).disabled).toBe(true);
    await openMenu();
    expect(screen.queryAllByTestId("yolo-where-option")).toHaveLength(0);
    expect(screen.getAllByRole("menuitemradio")).toHaveLength(1);
    fireEvent.click(screen.getByTestId("yolo-where-every"));
    expect((screen.getByTestId("yolo-go") as HTMLButtonElement).disabled).toBe(false);
    expect(api.fetchYoloRoots).not.toHaveBeenCalled();
  });
});

describe("Stop asking Where picker starts today's activation (#W3)", () => {
  it("sends base + root for a rung, unscoped for Every folder (with the warning), and shows a refusal", async () => {
    mount(CWD);
    await waitFor(() => expect(screen.getByTestId("yolo-where").textContent).toContain("client"));
    await openMenu();
    fireEvent.click(screen.getAllByTestId("yolo-where-option")[1]);
    await act(async () => { fireEvent.click(screen.getByTestId("yolo-go")); });
    expect(api.activateYolo).toHaveBeenLastCalledWith({ durationMinutes: 15, base: CWD, root: DASH });

    await openMenu();
    fireEvent.click(screen.getByTestId("yolo-where-every"));
    expect(screen.getByTestId("yolo-start-note").textContent).toContain("Every folder pi can reach stops asking until the time ends.");
    api.activateYolo.mockResolvedValueOnce({ ok: false, status: 403, error: "refused by the host check" });
    await act(async () => { fireEvent.click(screen.getByTestId("yolo-go")); });
    expect(api.activateYolo).toHaveBeenLastCalledWith({ durationMinutes: 15, unscoped: true });
    expect(within(await screen.findByTestId("yolo-error")).getByText(/refused by the host check/)).toBeTruthy();
  });
});
