/**
 * BrowserRelayBadge RTL (change: add-browser-relay task 4.3; menu semantics from
 * add-browser-editor-pane-tab, test-plan #F13). The badge is the "open in pane"
 * menu; it only reads the relay store (fed by BrowserRelayFeed, mounted by the
 * harness). Gate/render agreement + malformed frames: fix-empty-status-subcard #E2, #X3.
 */

import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserRelayStatusMessage } from "../../protocol.js";

const navigate = vi.fn();
vi.mock("wouter", () => ({ useLocation: () => ["/", navigate] }));

import { BrowserRelayBadge } from "../BrowserRelayBadge.js";
import { __resetLastSessionForTests } from "../last-session.js";
import { __resetRelayStoreForTests, getRelayStatus, hasRelayTabs } from "../relay-store.js";
import { renderWithPlugin, SESSION } from "./test-utils.js";

function status(tabCount: number): BrowserRelayStatusMessage {
	return {
		type: "browser_relay_status",
		auditSeq: 0,
		instances:
			tabCount > 0
				? [
						{
							instanceId: "i1",
							profileDirectory: "OSS",
							host: "dashboard",
							state: "connected",
							tabs: Array.from({ length: tabCount }, (_, i) => ({
								tabId: i + 1,
								title: `Tab ${i + 1}`,
								url: "https://example.test",
								state: "live" as const,
							})),
						},
					]
				: [],
	};
}

beforeEach(() => {
	__resetRelayStoreForTests();
	__resetLastSessionForTests();
	navigate.mockClear();
	vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ profiles: {} }) })));
});
afterEach(() => {
	cleanup();
	__resetRelayStoreForTests();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

async function mount(tabCount: number) {
	const r = renderWithPlugin(<BrowserRelayBadge />, { sessions: [SESSION], selected: SESSION.id });
	act(() => r.ws.emit(status(tabCount)));
	await waitFor(() => expect(r.getByTestId("browser-relay-badge")).toBeTruthy());
	return r;
}

describe("BrowserRelayBadge", () => {
	it("hides with no live instance and appears once one has a tab", async () => {
		const { queryByTestId, getByTestId, ws } = renderWithPlugin(<BrowserRelayBadge />);
		expect(queryByTestId("browser-relay-badge")).toBeNull();
		act(() => ws.emit(status(2)));
		await waitFor(() => expect(getByTestId("browser-relay-badge").textContent).toBe("2"));
		expect(getRelayStatus()?.instances).toHaveLength(1);
		act(() => ws.emit(status(0)));
		await waitFor(() => expect(queryByTestId("browser-relay-badge")).toBeNull());
	});

	it("is a menu button whose aria-label names the action and keeps the visible label", async () => {
		const { getByTestId } = await mount(1);
		const badge = getByTestId("browser-relay-badge");
		expect(badge.tagName).toBe("BUTTON");
		expect(badge.getAttribute("aria-haspopup")).toBe("menu");
		expect(badge.getAttribute("aria-expanded")).toBe("false");
		expect(badge.getAttribute("aria-label")).toBe("1 browser tabs — Open browser tabs in the pane");
	});

	it("#F1/#F13 opening the menu never navigates; 'Open in pane' is ONE navigation to that session's editor tab", async () => {
		const { getByTestId, queryByTestId } = await mount(2);
		fireEvent.click(getByTestId("browser-relay-badge"));
		expect(getByTestId("browser-relay-badge").getAttribute("aria-expanded")).toBe("true");
		expect(navigate).not.toHaveBeenCalled();

		fireEvent.click(getByTestId("browser-relay-open-i1-2"));
		expect(navigate).toHaveBeenCalledTimes(1);
		expect(navigate.mock.calls[0][0]).toBe("/session/s1/editor?tab=browser%3Ai1%3A2");
		expect(navigate.mock.calls[0][1].state.openNonce).toBeTruthy();
		expect(queryByTestId("browser-relay-menu")).toBeNull(); // closes after acting
	});

	it("#F13 'Open all in pane' is one navigation with every tab in list order (last = active)", async () => {
		const { getByTestId } = await mount(2);
		fireEvent.click(getByTestId("browser-relay-badge"));
		fireEvent.click(getByTestId("browser-relay-open-all"));
		expect(navigate).toHaveBeenCalledTimes(1);
		expect(navigate.mock.calls[0][0]).toBe("/session/s1/editor?tab=browser%3Ai1%3A1&tab=browser%3Ai1%3A2");
	});

	it("#F13 keyboard: ArrowDown opens, focus lands on the first item, arrows traverse (wrapping), Escape closes and refocuses", async () => {
		const { getByTestId, getAllByRole, queryByTestId } = await mount(2);
		const badge = getByTestId("browser-relay-badge");
		badge.focus();
		fireEvent.keyDown(badge, { key: "ArrowDown" });
		const items = () => getAllByRole("menuitem");
		await waitFor(() => expect(document.activeElement).toBe(items()[0]));
		const menu = getByTestId("browser-relay-menu");
		fireEvent.keyDown(menu, { key: "ArrowDown" });
		expect(document.activeElement).toBe(items()[1]);
		fireEvent.keyDown(menu, { key: "ArrowDown" });
		expect(document.activeElement).toBe(items()[2]); // "Open all"
		fireEvent.keyDown(menu, { key: "ArrowDown" });
		expect(document.activeElement).toBe(items()[0]); // wraps
		fireEvent.keyDown(menu, { key: "ArrowUp" });
		expect(document.activeElement).toBe(items()[2]);
		fireEvent.keyDown(menu, { key: "Escape" });
		expect(queryByTestId("browser-relay-menu")).toBeNull();
		expect(document.activeElement).toBe(badge);
	});

	it("an outside press closes the menu", async () => {
		const { getByTestId, queryByTestId } = await mount(1);
		fireEvent.click(getByTestId("browser-relay-badge"));
		expect(getByTestId("browser-relay-menu")).toBeTruthy();
		fireEvent.mouseDown(document.body);
		expect(queryByTestId("browser-relay-menu")).toBeNull();
	});
});

// test-plan #E26. See change: add-app-bar-status-slot.
describe("target session (#E26)", () => {
	const S = { id: "s1", cwd: "/tmp", name: "Fix login" } as unknown as DashboardSession;
	const hint = "Open a session first to open tabs in its pane.";

	async function openMenu(selected?: string) {
		const r = renderWithPlugin(<BrowserRelayBadge />, { sessions: [S], selected });
		act(() => r.ws.emit(status(1)));
		await waitFor(() => expect(r.getByTestId("browser-relay-badge")).toBeTruthy());
		return r;
	}

	it("the selected session: named in the menu, opened in its pane", async () => {
		const { getByTestId } = await openMenu("s1");
		fireEvent.click(getByTestId("browser-relay-badge"));
		expect(getByTestId("browser-relay-target").textContent).toBe("Opens in “Fix login”");
		fireEvent.click(getByTestId("browser-relay-open-i1-1"));
		expect(navigate.mock.calls[0][0]).toBe("/session/s1/editor?tab=browser%3Ai1%3A1");
	});

	it("none selected: the last selected session", async () => {
		const r = await openMenu("s1");
		r.setSelected(undefined);
		fireEvent.click(r.getByTestId("browser-relay-badge"));
		expect(r.getByTestId("browser-relay-target").textContent).toContain("Fix login");
		fireEvent.click(r.getByTestId("browser-relay-open-all"));
		expect(navigate.mock.calls[0][0]).toBe("/session/s1/editor?tab=browser%3Ai1%3A1");
	});

	it.each<[string, (r: Awaited<ReturnType<typeof openMenu>>) => void, string | undefined]>([
		["the last selected session was removed", (r) => r.setSelected(undefined, { sessions: [] }), "s1"],
		["no session was ever selected", () => {}, undefined],
	])("%s: actions disabled, hint shown, tabs still listed", async (_name, change, selected) => {
		const r = await openMenu(selected);
		change(r);
		const badge = r.getByTestId("browser-relay-badge");
		fireEvent.click(badge);
		const one = r.getByTestId("browser-relay-open-i1-1") as HTMLButtonElement;
		expect(one.textContent).toContain("Tab 1");
		expect(one.disabled).toBe(true);
		expect((r.getByTestId("browser-relay-open-all") as HTMLButtonElement).disabled).toBe(true);
		expect(r.getByTestId("browser-relay-target").textContent).toBe(hint);
		fireEvent.click(one);
		expect(navigate).not.toHaveBeenCalled();
		// Nothing focusable inside: the menu itself takes focus, so Escape still closes it.
		const menu = r.getByTestId("browser-relay-menu");
		expect(document.activeElement).toBe(menu);
		fireEvent.keyDown(menu, { key: "Escape" });
		expect(document.activeElement).toBe(badge);
	});
});

describe("gate / render agreement (#E2) and malformed frames (#X3)", () => {
	const tab = { tabId: 1, title: "t", url: "https://x.test", state: "live" as const };
	const raw = (instances: unknown) => ({ type: "browser_relay_status", instances, auditSeq: 0 });
	const corpus: Array<[string, unknown]> = [
		["empty", raw([])],
		["instance without tabs", raw([{ instanceId: "i", tabs: [] }])],
		["one tab", raw([{ instanceId: "i", tabs: [tab] }])],
		["non-array instances", raw({})],
		["null tabs then a tab", raw([{ instanceId: "i0", tabs: null }, { instanceId: "i", tabs: [tab] }])],
		["missing tabs", raw([{ instanceId: "i" }])],
	];

	it.each(corpus)("badge renders iff the snapshot has a tab: %s", (_name, frame) => {
		const { queryByTestId, ws } = renderWithPlugin(<BrowserRelayBadge />);
		act(() => ws.emit(frame));
		expect(queryByTestId("browser-relay-badge") !== null).toBe(hasRelayTabs(getRelayStatus()));
	});
});

describe("menu placement near the viewport bottom", () => {
	const rect = (top: number, height: number) =>
		({ top, bottom: top + height, left: 40, right: 140, width: 100, height, x: 40, y: top, toJSON: () => ({}) }) as DOMRect;

	it("flips above the badge when the menu would overflow the viewport (fix-empty-status-subcard)", async () => {
		const inner = vi.spyOn(window, "innerHeight", "get").mockReturnValue(720);
		const spy = vi
			.spyOn(Element.prototype, "getBoundingClientRect")
			.mockImplementation(function (this: Element) {
				return this.getAttribute("data-testid") === "browser-relay-menu" ? rect(0, 67) : rect(705, 19);
			});
		try {
			const { getByTestId } = await mount(1);
			fireEvent.click(getByTestId("browser-relay-badge"));
			const menu = getByTestId("browser-relay-menu");
			// Below would be 705+19+4 = 728 (> 720). Above: 705 - 67 - 4 = 634.
			await waitFor(() => expect(menu.style.top).toBe("634px"));
		} finally {
			spy.mockRestore();
			inner.mockRestore();
		}
	});

	it("stays below the badge when there is room", async () => {
		const inner = vi.spyOn(window, "innerHeight", "get").mockReturnValue(720);
		const spy = vi
			.spyOn(Element.prototype, "getBoundingClientRect")
			.mockImplementation(function (this: Element) {
				return this.getAttribute("data-testid") === "browser-relay-menu" ? rect(0, 67) : rect(100, 19);
			});
		try {
			const { getByTestId } = await mount(1);
			fireEvent.click(getByTestId("browser-relay-badge"));
			expect(getByTestId("browser-relay-menu").style.top).toBe("123px");
		} finally {
			spy.mockRestore();
			inner.mockRestore();
		}
	});
});

