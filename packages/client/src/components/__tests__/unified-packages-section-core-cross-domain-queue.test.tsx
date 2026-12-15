/**
 * Cross-domain serialization: an extension op fired while a pi-core
 * update is running must QUEUE, not 409.
 *
 * Deviation from tasks.md 5.2: the Recommended-Extensions sub-group only
 * renders ALREADY-INSTALLED packages, so it offers Update rather than
 * Install. Update takes the identical `kind: "extension"` dispatch arm
 * (POST `/api/packages/<action>`), so the queueing behaviour under test
 * is the same.
 *
 * See change: unify-pi-core-into-package-queue.
 */

import type {
	AddonFeature,
	PiCoreStatus,
} from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { packageQueue } from "../../lib/package/package-queue.js";
import { UnifiedPackagesSection } from "../packages/UnifiedPackagesSection.js";
import { feature, part } from "./addons-feature-fixtures.js";

const PI = "@earendil-works/pi-coding-agent";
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
					currentVersion: "0.70.2",
					latestVersion: "0.70.3",
					updateAvailable: true,
					installSource: "global",
				},
			],
			updatesAvailable: 1,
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
				packages: [part(EXT_SRC, { version: "0.1.1" })],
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

describe("UnifiedPackagesSection — cross-domain queueing", () => {
	it("an extension op behind a running pi-core update is POSTed and shows queued (the server orders it)", async () => {
		const calls: string[] = [];
		const fetchMock = vi.fn(async (url: string) => {
			calls.push(url);
			if (url === "/api/pi-core/update") return new Promise<Response>(() => {});
			if (url === "/api/packages/check-updates") return jsonResponse({ success: true, data: [{ source: EXT_SRC }] });
			return jsonResponse({ success: true, data: { operationId: "op-ext", position: 1 } }, 202);
		});
		vi.stubGlobal("fetch", fetchMock);

		render(<UnifiedPackagesSection />);
		const extTestId = `addon-update-${FEATURE_ID}`;
		await waitFor(() => expect(screen.getByTestId(extTestId)).toBeTruthy());

		openRowMenu(`pi-core-row-${PI}`);
		await act(async () => {
			fireEvent.click(screen.getByTestId(`pi-core-row-${PI}-update`));
			await flush();
		});
		await act(async () => {
			window.dispatchEvent(new CustomEvent("pi-package-event", {
				detail: { type: "package_queue_state", running: { id: "job-core", kind: "exclusive", label: "pi-core update", source: `pi-core:${PI}`, position: 0 }, queued: [] },
			}));
			await flush();
		});
		expect(packageQueue.getRunning()?.source).toBe(`pi-core:${PI}`);

		await act(async () => {
			fireEvent.click(screen.getByTestId(extTestId));
			await flush();
		});
		// POSTed at once; no error, shown queued.
		expect(calls.filter((u) => u === "/api/packages/update")).toHaveLength(1);
		expect(packageQueue.getStateForSource(EXT_SRC)).toBe("queued");

		// The server starts it after pi-core: the frame moves it to running.
		await act(async () => {
			window.dispatchEvent(new CustomEvent("pi-package-event", {
				detail: { type: "package_queue_state", running: { id: "op-ext", kind: "package", action: "update", source: EXT_SRC, label: "update", position: 0 }, queued: [] },
			}));
			await flush();
		});
		expect(packageQueue.getStateForSource(EXT_SRC)).toBe("running");
	});
});
