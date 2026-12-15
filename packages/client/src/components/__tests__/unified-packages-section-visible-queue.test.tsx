/**
 * The queue is VISIBLE and nothing is disabled by another job: a click on a core row or an
 * extension row during a running operation is POSTed at once (the SERVER orders and queues it) and
 * renders `queued`; Move and Reset-to-published stay enabled. "Update All" is one POST with every name.
 *
 * See change: rework-addons-browse-tab (tests 6.4, 6.7; test-plan #E24, #E25).
 */

import type {
	AddonFeature,
	PiCoreStatus,
} from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { packageQueue } from "../../lib/package/package-queue.js";

const piCoreJob = (names: string[]) => ({ id: "job-core", kind: "exclusive", label: "pi-core update", source: `pi-core:${names.join(",")}`, position: 0 });
const queueFrame = (running: unknown, queued: unknown[] = []) =>
	window.dispatchEvent(new CustomEvent("pi-package-event", { detail: { type: "package_queue_state", running, queued } }));
import { UnifiedPackagesSection } from "../packages/UnifiedPackagesSection.js";
import { feature, part } from "./addons-feature-fixtures.js";

const PI = "@earendil-works/pi-coding-agent";
const DASH = "@blackbelt-technology/pi-agent-dashboard";
const EXT_SRC = "npm:@blackbelt-technology/pi-dashboard-subagents";
const FEATURE_ID = `pkg:${EXT_SRC}`;

const mockUsePiCoreVersions = vi.fn<() => {
	status: PiCoreStatus | null;
	isLoading: boolean;
	error: string | null;
	refresh: (force?: boolean) => Promise<void>;
}>();
const mockUseAddonCatalog = vi.fn<() => {
	features: AddonFeature[];
	isLoading: boolean;
	error: string | null;
	refresh: () => Promise<void>;
}>();

vi.mock("../../hooks/usePiCoreVersions.js", () => ({
	usePiCoreVersions: () => mockUsePiCoreVersions(),
}));
vi.mock("../../hooks/useAddonCatalog.js", () => ({
	useAddonCatalog: () => mockUseAddonCatalog(),
}));
vi.mock("../../hooks/usePiChangelog.js", () => ({
	usePiChangelog: () => ({ data: null, isLoading: false, error: null }),
}));
vi.mock("../../lib/api/api-context.js", () => ({ getApiBase: () => "" }));
vi.mock("../packages/PackageReadmeDialog.js", () => ({ PackageReadmeDialog: () => null }));

async function flush() {
	for (let i = 0; i < 50; i++) await Promise.resolve();
}
function jsonResponse(payload: any, status = 200): Response {
	return new Response(JSON.stringify(payload), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}
const btn = (id: string) => screen.getByTestId(id) as HTMLButtonElement;
/**
 * Add-ons core rows keep Update inside the ⋮ menu (mock `settings-add-ons`),
 * so open the menu before reaching the action. Called OUTSIDE `act` so the
 * open flushes; a click inside `act` would batch the open past the read.
 */
function openRowMenu(rowTestId: string) {
	if (!screen.queryByTestId(`${rowTestId}-update`)) fireEvent.click(screen.getByTestId(`${rowTestId}-menu`));
}

beforeEach(() => {
	packageQueue.__resetForTests();
	mockUsePiCoreVersions.mockReturnValue({
		status: {
			packages: [
				{
					name: PI,
					displayName: "pi (core agent)",
					currentVersion: "0.82.0",
					latestVersion: "0.83.0",
					updateAvailable: true,
					installSource: "global",
				},
				{
					name: DASH,
					displayName: "pi-dashboard",
					currentVersion: "0.4.0",
					latestVersion: "0.4.1",
					updateAvailable: true,
					installSource: "global",
				},
			],
			updatesAvailable: 2,
			lastChecked: new Date().toISOString(),
		},
		isLoading: false,
		error: null,
		refresh: vi.fn().mockResolvedValue(undefined),
	});
	mockUseAddonCatalog.mockReturnValue({
		features: [
			feature(FEATURE_ID, {
				displayName: "pi-dashboard-subagents",
				packages: [part(EXT_SRC, { version: "0.1.1", publishedVariantSource: EXT_SRC, publishedVariantVersion: "0.1.2" })],
			}),
		],
		isLoading: false,
		error: null,
		refresh: vi.fn().mockResolvedValue(undefined),
	});
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe("UnifiedPackagesSection — visible queue", () => {
	it("mid-flight clicks on another core row AND an extension row POST at once and render queued", async () => {
		const calls: Array<{ url: string; body: any }> = [];
		vi.stubGlobal(
			"fetch",
			vi.fn(async (url: string, init?: RequestInit) => {
				calls.push({ url, body: init?.body ? JSON.parse(init.body as string) : undefined });
				if (url === "/api/pi-core/update") return new Promise<Response>(() => {});
				if (url === "/api/packages/check-updates") return jsonResponse({ success: true, data: [{ source: EXT_SRC }] });
				return jsonResponse({ success: true, data: { operationId: "op-ext", position: 1 } }, 202);
			}),
		);

		render(<UnifiedPackagesSection />);
		await waitFor(() => expect(screen.getByTestId(`addon-update-${FEATURE_ID}`)).toBeTruthy());

		// 1. Start a core update; the server frame says it runs.
		openRowMenu(`pi-core-row-${PI}`);
		await act(async () => {
			fireEvent.click(btn(`pi-core-row-${PI}-update`));
			await flush();
		});
		await act(async () => {
			queueFrame(piCoreJob([PI]));
			await flush();
		});
		expect(packageQueue.getStateForSource(`pi-core:${PI}`)).toBe("running");

		// 2. The other core row and the extension row are still clickable.
		openRowMenu(`pi-core-row-${DASH}`);
		expect(btn(`pi-core-row-${DASH}-update`).disabled).toBe(false);
		expect(btn(`addon-update-${FEATURE_ID}`).disabled).toBe(false);

		await act(async () => {
			fireEvent.click(btn(`pi-core-row-${DASH}-update`));
			fireEvent.click(btn(`addon-update-${FEATURE_ID}`));
			await flush();
		});

		// 3. Both render queued (marked before the POST); the server holds the order.
		expect(packageQueue.getStateForSource(`pi-core:${DASH}`)).toBe("queued");
		expect(packageQueue.getStateForSource(EXT_SRC)).toBe("queued");
		expect(btn(`pi-core-row-${DASH}-update`).textContent).toContain("Queued");
		expect(screen.getByTestId(`addon-queued-${FEATURE_ID}`)).toBeTruthy();
		expect(screen.queryByText(/already in progress/i)).toBeNull();
		// No client-side FIFO: every click POSTed right away.
		expect(calls.filter((c) => c.url === "/api/pi-core/update").map((c) => c.body.packages)).toEqual([[PI], [DASH]]);
		expect(calls.filter((c) => c.url === "/api/packages/update")).toHaveLength(1);
	});

	it("a queued row's button is disabled and labelled Queued", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async (url: string) =>
				url === "/api/packages/check-updates" ? jsonResponse({ success: true, data: [] }) : new Promise<Response>(() => {}),
			),
		);
		render(<UnifiedPackagesSection />);
		openRowMenu(`pi-core-row-${DASH}`);
		await act(async () => {
			fireEvent.click(btn(`pi-core-row-${DASH}-update`));
			await flush();
		});
		openRowMenu(`pi-core-row-${DASH}`);
		const queuedBtn = btn(`pi-core-row-${DASH}-update`);
		expect(queuedBtn.disabled).toBe(true);
		expect(queuedBtn.textContent).toContain("Queued");
	});

	it("E25: Update All sends exactly one POST /api/pi-core/update with both names", async () => {
		const fetchMock = vi.fn(async (url: string) =>
			url === "/api/packages/check-updates"
				? jsonResponse({ success: true, data: [] })
				: url === "/api/packages/health"
					? jsonResponse({ success: true, data: { entries: [], summary: { ok: 0, staleNpm: 0, missingPath: 0, duplicateGroups: [] } } })
					: new Promise<Response>(() => {}),
		);
		vi.stubGlobal("fetch", fetchMock);
		render(<UnifiedPackagesSection />);
		await act(async () => {
			fireEvent.click(btn("pi-core-update-all"));
			await flush();
		});
		const coreCalls = fetchMock.mock.calls.filter(([u]) => u === "/api/pi-core/update") as unknown as Array<[string, RequestInit]>;
		expect(coreCalls).toHaveLength(1);
		expect(JSON.parse(coreCalls[0][1].body as string)).toEqual({ packages: [PI, DASH] });
		expect(packageQueue.getStateForSource(`pi-core:${PI}`)).toBe("queued");
		expect(packageQueue.getStateForSource(`pi-core:${DASH}`)).toBe("queued");
	});

	it("E24: Move and Reset-to-published stay enabled while another job runs", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async (url: string) =>
				url === "/api/packages/check-updates" ? jsonResponse({ success: true, data: [{ source: EXT_SRC }] }) : new Promise<Response>(() => {}),
			),
		);
		render(<UnifiedPackagesSection />);
		await waitFor(() => expect(screen.getByTestId(`addon-update-${FEATURE_ID}`)).toBeTruthy());

		openRowMenu(`pi-core-row-${PI}`);
		await act(async () => {
			fireEvent.click(btn(`pi-core-row-${PI}-update`));
			await flush();
		});
		await act(async () => {
			queueFrame(piCoreJob([PI]));
			await flush();
		});
		expect(packageQueue.isAnyRunning()).toBe(true);

		await act(async () => {
			fireEvent.click(btn(`addon-menu-${FEATURE_ID}`));
			await flush();
		});
		expect(btn(`addon-reset-${FEATURE_ID}`).disabled).toBe(false);
		expect(btn(`addon-move-${FEATURE_ID}`).disabled).toBe(false);
		expect(btn(`addon-update-${FEATURE_ID}`).disabled).toBe(false);
	});
});
