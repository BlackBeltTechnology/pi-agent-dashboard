/**
 * Filesystem / cwd access prompt in plain words: project title, three choice cards, ladder, Why, Stop asking.
 * See change: redesign-settings-ux-and-onboarding (task 13.4; 19.86-19.91, 19.90 access part).
 */
import type { GrantRequestMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { yoloStatus } from "../../../lib/access-grants/yolo-status.js";
import { GrantPromptDialog } from "../GrantPromptDialog.js";

const activate = vi.hoisted(() => vi.fn());
vi.mock("../../../lib/access-grants/access-prompts-api.js", async (orig) => ({
  ...(await orig<typeof import("../../../lib/access-grants/access-prompts-api.js")>()),
  activateYolo: activate,
  fetchYoloRoots: vi.fn().mockResolvedValue({ ok: true, data: { roots: [] } }),
}));
vi.mock("../../../lib/pi-trust-mirror/pi-trust-mirror-api.js", async (orig) => ({
  ...(await orig<typeof import("../../../lib/pi-trust-mirror/pi-trust-mirror-api.js")>()),
  fetchPiTrustMirrorConfig: vi.fn().mockResolvedValue({ sources: { yolo: false, pinned: false, accessGrants: false } }),
}));

const NOW = 1_000_000;
const ROOT = "~/Projects/Pi-Packages/pi-agent-dashboard";
const HELD = (ladder: string[] = []) => ({ mode: "held" as const, verdicts: ["allow-once", "allow-always", "deny"] as const, store: "access-grants.json", ladder: ladder.map((subject) => ({ subject })) });
const DEFERRED = { mode: "deferred" as const, verdicts: ["allow-always", "deny"] as const, store: "access-grants.json" };
const fs = (id: string, subject: string, extra: Partial<GrantRequestMessage> = {}): GrantRequestMessage => ({ type: "grant_request", promptId: id, plane: "filesystem", subject, expiresAt: NOW + 24_000, copy: HELD(), ...extra });

function show(p: GrantRequestMessage, o: { joined?: GrantRequestMessage[]; sessionFolder?: string; onAnswer?: ReturnType<typeof vi.fn> } = {}) {
  const onAnswer = o.onAnswer ?? vi.fn();
  render(<GrantPromptDialog prompt={p} joined={o.joined} sessionFolder={o.sessionFolder} now={NOW} queued={0} onAnswer={onAnswer as never} />);
  return onAnswer;
}
const proj = { groupRoot: ROOT, copy: HELD([`${ROOT}/packages/shared`, ROOT]) };

beforeEach(() => activate.mockReset().mockResolvedValue({ ok: true, data: {} }));
afterEach(cleanup);

describe("19.86 AE86 a filesystem prompt names its project, the file and the session folder", () => {
  it("titles by project and names the file and the session folder", () => {
    show(fs("a", `${ROOT}/packages/shared/src/protocol.ts`, proj), { sessionFolder: "packages/server" });
    expect(screen.getByRole("heading", { name: "Let pi work in pi-agent-dashboard?" })).toBeTruthy();
    const body = screen.getByTestId("grant-body").textContent ?? "";
    expect(body).toContain("packages/shared/src/protocol.ts");
    expect(body).toContain("packages/server");
    expect(screen.getByTestId("grant-deny").textContent).toBe("Don't allow");
    expect(screen.getByTestId("grant-allow").textContent).toBe("Allow");
  });
  it("a path outside any project is titled by the denied folder", () => {
    show(fs("b", "~/dotfiles"));
    expect(screen.getByRole("heading", { name: "Let pi work in dotfiles?" })).toBeTruthy();
  });
});

describe("19.87 AE87 verdict cards depend on the settlement mode", () => {
  it("held offers This project, Just this once, Stop asking for a while", () => {
    show(fs("a", `${ROOT}/x.ts`, proj));
    for (const id of ["grant-project", "grant-once", "grant-stop"]) expect(screen.getByTestId(id)).toBeTruthy();
    expect(screen.getByTestId("grant-once").textContent).toContain("Only this path, only now.");
  });
  it("deferred has no Just this once", () => {
    show(fs("a", `${ROOT}/x.ts`, { ...proj, copy: DEFERRED }));
    expect(screen.queryByTestId("grant-once")).toBeNull();
    expect(screen.queryByText("Just this once")).toBeNull();
  });
});

describe("19.88 AE88 This project is preselected, no verdict given", () => {
  it("selects This project (Recommended); Enter sends no answer; Allow is not focused", () => {
    const onAnswer = show(fs("a", `${ROOT}/x.ts`, proj));
    expect(screen.getByTestId("grant-project").getAttribute("aria-checked")).toBe("true");
    expect(within(screen.getByTestId("grant-project")).getByText("Recommended")).toBeTruthy();
    expect(document.activeElement).not.toBe(screen.getByTestId("grant-allow"));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Enter" });
    expect(onAnswer).not.toHaveBeenCalled();
  });
  it("network and CORS prompts keep their form: nothing selected", () => {
    show({ type: "grant_request", promptId: "n", plane: "network", subject: "10.1.2.0/24", expiresAt: NOW + 1000, copy: DEFERRED });
    expect(screen.queryByTestId("grant-project")).toBeNull();
    expect(screen.queryByRole("radio", { checked: true })).toBeNull();
  });
});

describe("19.89 AE89 the dialog offers the denied directory's ancestor ladder", () => {
  it("picking a wider rung updates the card and the selected subject", () => {
    const onAnswer = show(fs("a", `${ROOT}/packages/shared/src/x.ts`, { groupRoot: ROOT, copy: HELD([`${ROOT}/packages/shared`, ROOT, "~/Projects/Pi-Packages"]) }));
    expect(screen.getByTestId("grant-project-path").textContent).toBe(ROOT);
    expect(screen.getByTestId("grant-project").textContent).toContain(`${ROOT} and below.`);
    fireEvent.change(screen.getByRole("combobox", { name: "Folder" }), { target: { value: "~/Projects/Pi-Packages" } });
    expect(screen.getByTestId("grant-project-path").textContent).toBe("~/Projects/Pi-Packages");
    expect(screen.getByTestId("grant-selected").textContent).toContain("~/Projects/Pi-Packages");
    fireEvent.click(screen.getByTestId("grant-allow"));
    expect(onAnswer).toHaveBeenCalledWith("allow-always", "~/Projects/Pi-Packages", undefined);
  });
  it("without rungs there is no ladder control and the denied subject is selected", () => {
    show(fs("a", "~/dotfiles"));
    expect(screen.queryByRole("combobox", { name: "Folder" })).toBeNull();
    expect(screen.getByTestId("grant-project-path").textContent).toBe("~/dotfiles");
  });
});

describe("19.90 AE90 the access prompt says why it appears", () => {
  it("Why am I seeing this? opens the plain sentence; no mechanism word or config key", () => {
    show(fs("a", `${ROOT}/x.ts`, proj), { sessionFolder: "packages/server" });
    const why = screen.getByRole("button", { name: "Why am I seeing this?" });
    expect(why.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(why);
    expect(why.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("grant-why-body").textContent).toBe("pi only touches files you have let it use. Anything outside the session's own folder needs a yes. Choosing \"This project\" once means you won't be asked again for it.");
    const text = Array.from(screen.getByTestId("grant-dialog").querySelectorAll("h2,p,button,label,dt,dd")).map((e) => e.textContent).join(" \n ");
    expect(text).not.toMatch(/\bgate\b|nonce|gate: false|command: true/i);
    expect(text).not.toMatch(/\b[a-z]+[A-Z]\w*\.[a-z]\w+\b/);
  });
});

describe("joined prompts", () => {
  it("lists every subject and a Just this once names the count", () => {
    const a = fs("a", `${ROOT}/src/a.ts`, proj);
    show(a, { joined: [fs("b", `${ROOT}/src/b.ts`, proj), fs("c", `${ROOT}/docs/c.md`, proj)] });
    expect(within(screen.getByTestId("grant-paths")).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByTestId("grant-once").textContent).toContain("Only the 3 paths listed, only now.");
  });
});

describe("19.91 AE91 Stop asking from a prompt is a fresh, bounded activation", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 1, 15, 12)); });
  afterEach(() => vi.useRealTimers());

  it("offers 15 minutes / 1 hour with the end time; Allow starts it, then answers once", async () => {
    const onAnswer = show(fs("a", `${ROOT}/x.ts`, proj));
    fireEvent.click(screen.getByTestId("grant-stop"));
    const select = screen.getByRole("combobox", { name: "Duration" }) as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(["15 minutes", "1 hour"]);
    fireEvent.change(select, { target: { value: "60" } });
    expect(screen.getByTestId("grant-timer").textContent).toMatch(/Ends at 4:12\s?PM\. A countdown shows at the top of the session; Stop now ends it early\./);
    fireEvent.click(screen.getByTestId("grant-allow"));
    await vi.waitFor(() => expect(onAnswer).toHaveBeenCalledWith("allow-once", `${ROOT}/x.ts`, undefined));
    expect(activate).toHaveBeenCalledWith(expect.objectContaining({ durationMinutes: 60 }));
  });
  it("Don't allow denies and starts nothing", () => {
    const onAnswer = show(fs("a", `${ROOT}/x.ts`, proj));
    fireEvent.click(screen.getByTestId("grant-stop"));
    fireEvent.click(screen.getByTestId("grant-deny"));
    expect(onAnswer).toHaveBeenCalledWith("deny", `${ROOT}/x.ts`);
    expect(activate).not.toHaveBeenCalled();
  });
});

describe("held countdown, queue, dismissal, write wording, cwd (ported from the retired plane-generic dialog tests)", () => {
  it("shows the held 'request waiting' pill and the queue count", () => {
    render(<GrantPromptDialog prompt={fs("a", `${ROOT}/x.ts`, proj)} now={NOW} queued={2} onAnswer={vi.fn()} />);
    expect(screen.getByTestId("grant-dialog-waiting").textContent).toMatch(/Request waiting.*24s left/);
    expect(screen.getByTestId("grant-dialog-queued").textContent).toMatch(/2 more/);
  });
  it.each([
    ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
    ["close button", () => fireEvent.click(screen.getByTestId("grant-dialog-close"))],
    ["backdrop", () => fireEvent.click(screen.getByTestId("grant-dialog-overlay"))],
  ])("19.88 AE88 dismissal via %s answers deny (picking a card is not an answer)", (_n, dismiss) => {
    const onAnswer = show(fs("a", `${ROOT}/x.ts`, proj));
    fireEvent.click(screen.getByTestId("grant-once"));
    dismiss();
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith("deny", `${ROOT}/x.ts`);
  });
  it("a write denial says change and that allowing also allows reading and saving text documents", () => {
    show(fs("a", `${ROOT}/x.ts`, { ...proj, action: "write" }));
    expect(screen.getByTestId("grant-body").textContent).toContain("pi wants to change");
    expect(screen.getByTestId("grant-project").textContent).toContain("also allows reading and saving text documents");
  });
  it("carries the boundary note under the Folder ladder", () => {
    show(fs("a", `${ROOT}/x.ts`, { groupRoot: ROOT, copy: { ...HELD(), ladder: [{ subject: `${ROOT}/pkg` }, { subject: ROOT, boundary: "Highest rung is the checkout root." }] } }));
    expect(screen.getByTestId("grant-boundary").textContent).toBe("Highest rung is the checkout root.");
  });
  it("a working-directory prompt uses the same dialog and answers Just this once for its subject", () => {
    const onAnswer = show({ type: "grant_request", promptId: "c", plane: "cwd", subject: "/Users/r/Project/side", expiresAt: NOW + 5000, copy: HELD() });
    expect(screen.getByRole("heading", { name: "Let pi work in side?" })).toBeTruthy();
    fireEvent.click(screen.getByTestId("grant-once"));
    fireEvent.click(screen.getByTestId("grant-allow"));
    expect(onAnswer).toHaveBeenCalledWith("allow-once", "/Users/r/Project/side", undefined);
  });
  it("Trust this folder is off every time and only sent when turned on", () => {
    const onAnswer = show(fs("a", `${ROOT}/x.ts`, proj));
    const sw = screen.getByRole("switch", { name: "Trust this folder" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByTestId("grant-trust").textContent).toContain("Off. pi asks before it starts anything it finds here.");
    fireEvent.click(sw);
    expect(screen.getByTestId("grant-trust").textContent).toContain("pi will run any extension or server in this folder.");
    fireEvent.click(screen.getByTestId("grant-allow"));
    expect(onAnswer).toHaveBeenCalledWith("allow-always", ROOT, true);
  });
});

describe("19.154 AE154 a second surface adds rather than restarts", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 1, 15, 12)); });
  afterEach(() => { vi.useRealTimers(); yoloStatus.publish({ available: true, durationsMinutes: [15, 30, 60], session: null }); });

  it("AE154: root A running with 10:00 left; a prompt for root B starts a fresh 1 hour activation on root B (the server adds it to the same session)", async () => {
    const A = "~/Projects/Pi-Packages/pi-kb-indexer";
    const now = Date.now();
    yoloStatus.publish({ available: true, durationsMinutes: [15, 30, 60], session: { source: "operator", activatedAt: now - 5 * 60_000, expiresAt: now + 10 * 60_000, unscoped: false, roots: [{ path: A, addedAt: now - 5 * 60_000 }] } });
    const onAnswer = show(fs("b", `${ROOT}/x.ts`, proj));
    fireEvent.click(screen.getByTestId("grant-stop"));
    fireEvent.change(screen.getByRole("combobox", { name: "Duration" }), { target: { value: "60" } });
    fireEvent.click(screen.getByTestId("grant-allow"));
    await vi.waitFor(() => expect(onAnswer).toHaveBeenCalledWith("allow-once", `${ROOT}/x.ts`, undefined));
    expect(activate).toHaveBeenCalledTimes(1);
    expect(activate).toHaveBeenCalledWith(expect.objectContaining({ durationMinutes: 60, root: ROOT }));
    // The request names ONLY root B: root A is never re-sent or removed by this surface.
    expect(JSON.stringify(activate.mock.calls[0][0])).not.toContain("pi-kb-indexer");
  });
});
