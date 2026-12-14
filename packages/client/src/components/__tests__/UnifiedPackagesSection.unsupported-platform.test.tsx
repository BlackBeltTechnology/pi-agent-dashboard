/**
 * Add-ons list: a plugin row on an unsupported OS is marked "Not available on <OS>", never "Needs setup".
 * See change: add-platform-scoped-plugin-requirements.
 */
import type { AddonFeature } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UnifiedPackagesSection } from "../packages/UnifiedPackagesSection.js";
import { feature, plugin } from "./addons-feature-fixtures.js";

const mockCatalog = vi.fn<() => { features: AddonFeature[]; isLoading: boolean; error: string | null; refresh: () => Promise<void> }>();

vi.mock("../../hooks/useAddonCatalog.js", () => ({ useAddonCatalog: () => mockCatalog() }));
vi.mock("../../hooks/usePiCoreVersions.js", () => ({
	usePiCoreVersions: () => ({ status: { packages: [], updatesAvailable: 0, lastChecked: null }, isLoading: false, error: null, refresh: vi.fn() }),
}));
vi.mock("../../hooks/usePackageOperations.js", () => ({
	usePackageOperations: () => ({
		operation: { operationId: null, status: "idle", message: "", source: "" },
		install: vi.fn(), remove: vi.fn(), update: vi.fn(), coreUpdate: vi.fn(), move: vi.fn(), resetToNpm: vi.fn(),
		moveStateFor: () => undefined, clearMove: vi.fn(), statusFor: () => "idle", messageFor: () => "",
		clearOperation: vi.fn(), queueDepth: 0, runningSource: null, isAnyRunning: false, handleMessage: vi.fn(),
	}),
}));
vi.mock("../../hooks/useLaunchSource.js", () => ({ useLaunchSource: () => null }));
vi.mock("../../lib/api/api-context.js", () => ({ getApiBase: () => "" }));
vi.mock("../packages/PackageReadmeDialog.js", () => ({ PackageReadmeDialog: () => null }));
vi.mock("../packages/AddonsDiscoverTab.js", () => ({ AddonsDiscoverTab: () => <div data-testid="discover-stub" /> }));

beforeEach(() => {
	localStorage.clear();
	window.history.replaceState({}, "", "/settings/add-ons");
	vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ success: true, data: [] }))));
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

describe("Add-ons row — unsupported platform", () => {
	it("marks the row 'Not available on Linux' and shows no Needs-setup pill", () => {
		mockCatalog.mockReturnValue({
			features: [
				feature("plugin:bag", {
					displayName: "Bag mode",
					origin: "first-party",
					plugin: plugin("bag", { loaded: false, missingRequirements: ["pmset"], unsupportedPlatform: true, hostPlatform: "linux" }),
				}),
				feature("plugin:ok", { displayName: "Fine", origin: "first-party", plugin: plugin("ok") }),
			],
			isLoading: false,
			error: null,
			refresh: vi.fn().mockResolvedValue(undefined),
		});
		render(<UnifiedPackagesSection />);
		expect(screen.getByTestId("addon-unsupported-plugin:bag").textContent).toContain("Not available on Linux");
		expect(screen.queryByTestId("addon-needs-setup-plugin:bag")).toBeNull();
		expect(screen.queryByTestId("addon-unsupported-plugin:ok")).toBeNull();
	});
});
