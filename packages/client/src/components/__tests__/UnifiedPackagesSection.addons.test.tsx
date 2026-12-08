/**
 * Grouping, filter chips, local banner, tabs. See change:
 * addons-hub-feature-catalog (test-plan #E23, #E24, #E25, #E29).
 */
import type { AddonFeature } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UnifiedPackagesSection } from "../packages/UnifiedPackagesSection.js";
import { feature, goalFeature, part, plugin } from "./addons-feature-fixtures.js";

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

function withFeatures(features: AddonFeature[]) {
	mockCatalog.mockReturnValue({ features, isLoading: false, error: null, refresh: vi.fn().mockResolvedValue(undefined) });
}
const rows = () => Array.from(document.querySelectorAll('[data-testid^="addon-row-"]')).map((e) => e.getAttribute("data-testid")?.replace("addon-row-", ""));
const groupIds = () => Array.from(document.querySelectorAll('[data-testid^="addons-group-"]:not([data-testid="addons-group-by"])')).map((e) => e.getAttribute("data-testid")?.replace("addons-group-", ""));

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

/** One feature per origin and per source type. */
function mixedFixture(): AddonFeature[] {
	return [
		feature("core:dashboard-bridge", { displayName: "Bridge", kind: "core", origin: "first-party", packages: [part("npm:@blackbelt-technology/pi-dashboard-extension")] }),
		feature("plugin:gmail", { displayName: "Gmail", plugin: plugin("gmail"), origin: "first-party" }), // built in
		goalFeature(), // mixed, npm
		feature("pkg:npm:community", { displayName: "Community", origin: "community", packages: [part("npm:community")] }),
		feature("pkg:git:g", { displayName: "GitPkg", origin: "community", packages: [part("git:github.com/a/g")] }),
		feature("pkg:local:l", { displayName: "LocalPkg", origin: "community", packages: [part("/repo/l"), part("npm:l-also")] }),
	];
}

describe("grouping", () => {
	// test-plan #E23 — kind grouping is the ONE grouping (same headings on every surface).
	it("E23: kind groups by default, Group by = None drops headings, each feature once", () => {
		withFeatures(mixedFixture());
		render(<UnifiedPackagesSection />);

		// by kind (default): one heading per kind, the `kind` chip labels
		expect(screen.getByTestId("addons-group-package")).toBeTruthy();
		expect(screen.getByTestId("addons-group-extension")).toBeTruthy();
		expect(screen.getByTestId("addons-group-plugin").textContent).toContain("Gmail");
		expect(screen.getByTestId("addons-group-package").textContent).toContain("Bridge");
		expect(screen.getByTestId("addons-group-package").getAttribute("aria-label")).toMatch(/^Package \d+$/);
		expect(screen.getByTestId("addons-group-plugin").getAttribute("aria-label")).toMatch(/^Dashboard plugin \d+$/);
		// the retired one-off categories are gone
		expect(screen.queryByText("Agent + dashboard features")).toBeNull();
		expect(screen.queryByText("Dashboard-only features")).toBeNull();
		expect(screen.queryByText("Agent-only features")).toBeNull();

		// Group by = None: one heading-less list, every feature exactly once
		fireEvent.click(screen.getByTestId("addons-filter-button"));
		fireEvent.change(screen.getByTestId("addons-group-by"), { target: { value: "none" } });
		expect(groupIds()).toEqual(["all"]); // heading-less single list
		const ids = rows();
		expect(new Set(ids).size).toBe(ids.length);
		expect(ids).toEqual(expect.arrayContaining(["plugin:gmail", "plugin:goal", "pkg:npm:community", "pkg:git:g", "pkg:local:l"]));
	});
});

describe("filters", () => {
	// test-plan #E24
	it("E24: kind chips AND with the From/Status selects; Off includes partial; text ignores bridge paths", () => {
		withFeatures([
			goalFeature({ description: "keeps goals" }), // mixed, has bridge path containing "goal"
			feature("plugin:gmail", { displayName: "Gmail", plugin: plugin("gmail"), origin: "first-party" }),
			feature("pkg:npm:community", { displayName: "Community", origin: "community", state: "off", packages: [part("npm:community")] }),
			feature("pkg:local:memory", { displayName: "Memory tool", origin: "community", state: "partial", packages: [part("/repo/memory")] }),
		]);
		render(<UnifiedPackagesSection />);

		// kind chips narrow by kind
		fireEvent.click(screen.getByTestId("addons-kind-plugin"));
		expect(rows().sort()).toEqual(["plugin:gmail", "plugin:goal"]);
		fireEvent.click(screen.getByTestId("addons-kind-all"));

		// From = pi-dashboard keeps first-party rows
		fireEvent.click(screen.getByTestId("addons-filter-button"));
		fireEvent.change(screen.getByTestId("addons-filter-from"), { target: { value: "first-party" } });
		expect(rows().sort()).toEqual(["plugin:gmail", "plugin:goal"]); // first-party + mixed

		// AND with Status = Off (off + partial), From back to Anyone
		fireEvent.change(screen.getByTestId("addons-filter-from"), { target: { value: "any" } });
		fireEvent.change(screen.getByTestId("addons-filter-status"), { target: { value: "off" } });
		expect(rows().sort()).toEqual(["pkg:local:memory", "pkg:npm:community"]);
		fireEvent.change(screen.getByTestId("addons-filter-status"), { target: { value: "any" } });
		fireEvent.click(screen.getByTestId("addons-filter-button")); // close

		// text search hits names + descriptions, never bridge paths
		fireEvent.change(screen.getByTestId("addons-filter-input"), { target: { value: "memory" } });
		expect(rows()).toEqual(["pkg:local:memory"]);
		fireEvent.change(screen.getByTestId("addons-filter-input"), { target: { value: "goal-plugin/src/bridge" } });
		expect(rows()).toEqual([]);
		expect(screen.queryByTestId("addons-kind-update")).toBeNull(); // no Update kind chip
		expect(screen.getByTestId("addons-no-match")).toBeTruthy();
	});

	it("hides kind groups with no match while filtering, shows them all otherwise", () => {
		withFeatures([goalFeature(), feature("pkg:npm:memory", { displayName: "Memory tool", packages: [part("npm:memory")] })]);
		render(<UnifiedPackagesSection />);
		expect(screen.getByTestId("addons-group-plugin")).toBeTruthy();
		expect(screen.getByTestId("addons-group-extension")).toBeTruthy();
		fireEvent.change(screen.getByTestId("addons-filter-input"), { target: { value: "memory" } });
		expect(screen.queryByTestId("addons-group-plugin")).toBeNull();
		expect(screen.getByTestId("addons-group-extension")).toBeTruthy();
	});

	// test-plan #E25 — the single warning banner counts features and opens the Issues tab.
	it("E25: the attention banner counts issues and Show them opens the Issues tab", () => {
		withFeatures([feature("pkg:npm:n", { displayName: "npmpkg", packages: [part("npm:n")] })]);
		render(<UnifiedPackagesSection />);
		// The Issues store is fed by the plugins snapshot (same source as the rail badge).
		act(() => {
			window.dispatchEvent(new CustomEvent("plugins-changed", {
				detail: {
					plugins: Array.from({ length: 9 }, (_, i) => ({
						id: `p${i}`, displayName: `plug-${i}`, enabled: true, loaded: false, error: `boom ${i}`, missingRequirements: [],
					})),
				},
			}));
		});
		// No warning banner: the count lives on the "Needs attention" tab only.
		expect(screen.queryByTestId("addons-problems-notice")).toBeNull();
		expect(screen.getByTestId("addons-tab-issues").textContent).toBe("Needs attention9");
		fireEvent.click(screen.getByTestId("addons-tab-issues"));
		expect(window.location.search).toBe("?tab=issues");
		expect(screen.getByTestId("addons-tab-issues").getAttribute("aria-selected")).toBe("true");
	});
});

describe("tabs", () => {
	// test-plan #E29
	it("E29: Installed by default, ?tab=discover selects Discover, an unknown value falls back; labels are plain, Updates shows only with updates", async () => {
		withFeatures([goalFeature(), feature("pkg:npm:a", { packages: [part("npm:a")] })]);
		const { unmount } = render(<UnifiedPackagesSection />);
		expect(screen.getByTestId("addons-tab-installed").getAttribute("aria-selected")).toBe("true");
		expect(screen.getByTestId("addons-tab-installed").textContent).toBe("Installed");
		expect(screen.queryByTestId("addons-tab-updates")).toBeNull();
		fireEvent.click(screen.getByTestId("addons-tab-discover"));
		expect(window.location.search).toBe("?tab=discover");
		expect(screen.getByTestId("discover-stub")).toBeTruthy();
		unmount();

		// reload on ?tab=discover
		render(<UnifiedPackagesSection />);
		expect(screen.getByTestId("addons-tab-discover").getAttribute("aria-selected")).toBe("true");
		cleanup();

		window.history.replaceState({}, "", "/settings/add-ons?tab=bogus");
		render(<UnifiedPackagesSection />);
		expect(screen.getByTestId("addons-tab-installed").getAttribute("aria-selected")).toBe("true");
	});

	it("the update count in the tab label follows the update check", async () => {
		withFeatures([feature("pkg:npm:a", { packages: [part("npm:a")] })]);
		vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ success: true, data: [{ source: "npm:a" }] }))));
		render(<UnifiedPackagesSection />);
		await waitFor(() => expect(screen.getByTestId("addons-tab-updates").textContent).toBe("Updates (1)"));
	});
});
