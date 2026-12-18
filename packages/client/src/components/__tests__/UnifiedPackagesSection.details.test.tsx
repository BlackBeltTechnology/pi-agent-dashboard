/**
 * Installed views open the package details form read-only (test-plan #E19, #E20, #F4, #F7b,
 * #F8 Installed tab). See change: addons-package-details-dialog.
 */
import type { AddonFeature } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UnifiedPackagesSection } from "../packages/UnifiedPackagesSection.js";
import { feature, part, plugin } from "./addons-feature-fixtures.js";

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
vi.mock("../../hooks/usePiChangelog.js", () => ({ usePiChangelog: () => ({ data: null, loading: false, error: null, refresh: vi.fn() }) }));
vi.mock("../../hooks/useLaunchSource.js", () => ({ useLaunchSource: () => null }));
vi.mock("../../lib/api/api-context.js", () => ({ getApiBase: () => "" }));

const fetchSpy = vi.fn();
function withFeatures(features: AddonFeature[], updates: string[] = []) {
	mockCatalog.mockReturnValue({ features, isLoading: false, error: null, refresh: vi.fn().mockResolvedValue(undefined) });
	fetchSpy.mockImplementation(async (url: string) => {
		const u = String(url);
		if (u.includes("check-updates")) return new Response(JSON.stringify({ success: true, data: updates.map((source) => ({ source })) }));
		if (u.includes("/api/packages/meta")) return new Response(JSON.stringify({ success: true, data: { version: "0.14.0" } }));
		return new Response(JSON.stringify({ success: false, error: "not stubbed" }));
	});
	vi.stubGlobal("fetch", fetchSpy);
}

const PI_FLOWS = "npm:@blackbelt-technology/pi-flows";
const flows = () =>
	feature("pkg:pi-flows", {
		displayName: "pi-flows",
		packages: [
			part(PI_FLOWS, {
				scope: "user",
				version: "0.14.0",
				installedPath: "/h/.pi/agent/npm/node_modules/@blackbelt-technology/pi-flows",
				contents: { extensions: 1, skills: 1, prompts: 0, themes: 0 },
			}),
		],
	});

beforeEach(() => {
	localStorage.clear();
	// The Add-ons tab lives in the URL; start every test on the Installed tab.
	window.history.replaceState(null, "", "/");
	fetchSpy.mockReset();
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

const dialog = () => screen.getByTestId("package-details-dialog");
const marks = () => within(within(dialog()).getByTestId("details-identity")).getAllByText(/./).map((e) => e.textContent);

describe("Installed tab → package details (read-only)", () => {
	it("E19: a Package details item per part (npm, git, local); single-part menu keeps Details separate", () => {
		const multi = feature("plugin:multi", {
			displayName: "Multi",
			plugin: plugin("multi"),
			packages: [part("npm:@a/one", { packageName: "@a/one" }), part("git:github.com/o/two"), part("/home/me/three")],
		});
		const single = feature("pkg:solo", { displayName: "Solo", packages: [part("npm:solo")] });
		withFeatures([multi, single]);
		render(<UnifiedPackagesSection />);
		fireEvent.click(screen.getByTestId("addon-menu-plugin:multi"));
		expect(within(screen.getByRole("menu")).getAllByRole("menuitem", { name: /^Package details/ })).toHaveLength(3);
		fireEvent.click(screen.getByTestId("addon-menu-plugin:multi"));
		fireEvent.click(screen.getByTestId("addon-menu-pkg:solo"));
		const items = within(screen.getByRole("menu")).getAllByRole("menuitem").map((i) => i.textContent);
		expect(items).toContain("Details");
		expect(items).toContain("Package details");
	});

	it("E20 + F4 (feature row): target mapping; Installed mark; no footer, no Remove", async () => {
		withFeatures([flows()], [PI_FLOWS]);
		render(<UnifiedPackagesSection />);
		await waitFor(() => expect(fetchSpy.mock.calls.some(([u]) => String(u).includes("check-updates"))).toBe(true));
		await waitFor(() => expect(screen.getByTestId("addons-tab-updates")).toBeTruthy());
		fireEvent.click(screen.getByTestId("addon-menu-pkg:pi-flows"));
		fireEvent.click(screen.getByTestId("addon-package-details-pkg:pi-flows"));
		expect(within(dialog()).getByRole("heading").textContent).toBe("pi-flows");
		expect(marks()).toEqual(expect.arrayContaining(["Global", "Installed"]));
		expect(within(dialog()).getByTestId("details-installed-at").textContent).toContain(
			"/h/.pi/agent/npm/node_modules/@blackbelt-technology/pi-flows",
		);
		await waitFor(() => expect(within(dialog()).getByTestId("details-version").textContent).toContain("0.14.0 · update available"));
		expect(within(dialog()).queryByTestId("details-actions")).toBeNull();
		expect(within(dialog()).queryByTestId("install-action")).toBeNull();
		expect(within(dialog()).queryByTestId("details-remove")).toBeNull();
	});

	it("F4 (buildPartRowProps row): read-only form from the Updates tab part row", async () => {
		withFeatures([flows()], [PI_FLOWS]);
		render(<UnifiedPackagesSection />);
		await waitFor(() => expect(screen.getByTestId("addons-tab-updates")).toBeTruthy());
		fireEvent.click(screen.getByTestId("addons-tab-updates"));
		const testId = `pkg-row-${PI_FLOWS.replace(/[^a-z0-9]/gi, "-")}`;
		fireEvent.click(await screen.findByTestId(`${testId}-menu`));
		fireEvent.click(screen.getByTestId(`${testId}-package-details`));
		expect(marks()).toContain("Installed");
		expect(within(dialog()).queryByTestId("install-action")).toBeNull();
		expect(within(dialog()).queryByTestId("details-remove")).toBeNull();
	});

	it("F7b: Escape returns focus to the row's menu button", async () => {
		withFeatures([flows()]);
		render(<UnifiedPackagesSection />);
		fireEvent.click(screen.getByTestId("addon-menu-pkg:pi-flows"));
		fireEvent.click(screen.getByTestId("addon-package-details-pkg:pi-flows"));
		expect(dialog()).toBeTruthy();
		fireEvent.keyDown(document, { key: "Escape" });
		await waitFor(() => expect(screen.queryByTestId("package-details-dialog")).toBeNull());
		await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("addon-menu-pkg:pi-flows")));
	});

	it("F8: the Installed tab never requests a README", async () => {
		withFeatures([flows()]);
		render(<UnifiedPackagesSection />);
		fireEvent.click(screen.getByTestId("addon-menu-pkg:pi-flows"));
		fireEvent.click(screen.getByTestId("addon-package-details-pkg:pi-flows"));
		await waitFor(() => expect(fetchSpy.mock.calls.some(([u]) => String(u).includes("/api/packages/meta?pkg="))).toBe(true));
		expect(fetchSpy.mock.calls.some(([u]) => String(u).includes("/api/packages/readme"))).toBe(false);
		expect(document.querySelector(".markdown-content")).toBeNull();
	});
});
