/**
 * Add-ons Uninstall asks first and a failure is shown under its row (AX6, uninstall half;
 * the Unpair half lives in PairedDevicesSection.test.tsx). See change: redesign-settings-ux-and-onboarding.
 */
import type { AddonFeature } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UnifiedPackagesSection } from "../packages/UnifiedPackagesSection.js";
import { feature, part, plugin } from "./addons-feature-fixtures.js";

const mockCatalog = vi.fn<() => { features: AddonFeature[]; isLoading: boolean; error: string | null; refresh: () => Promise<void> }>();
vi.mock("../../hooks/useAddonCatalog.js", () => ({ useAddonCatalog: () => mockCatalog() }));
vi.mock("../../hooks/usePiCoreVersions.js", () => ({
	usePiCoreVersions: () => ({ status: { packages: [], updatesAvailable: 0, lastChecked: null }, isLoading: false, error: null, refresh: vi.fn() }),
}));
vi.mock("../../hooks/useLaunchSource.js", () => ({ useLaunchSource: () => null }));
vi.mock("../../lib/api/api-context.js", () => ({ getApiBase: () => "" }));
vi.mock("../packages/PackageReadmeDialog.js", () => ({ PackageReadmeDialog: () => null }));

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

describe("Add-ons Uninstall", () => {
	it("AX6: Uninstall asks first; a 500 on POST /api/packages/remove shows an error under that row, the row stays, no Save bar", async () => {
		const f = feature("plugin:widget", { displayName: "Widget", plugin: plugin("widget"), packages: [part("npm:@a/widget", { packageName: "@a/widget" })] });
		mockCatalog.mockReturnValue({ features: [f], isLoading: false, error: null, refresh: vi.fn().mockResolvedValue(undefined) });
		const fetchMock = vi.fn(async (url: string) =>
			String(url).includes("/api/packages/remove")
				? new Response(JSON.stringify({ error: "disk on fire" }), { status: 500 })
				: new Response(JSON.stringify({ success: true, data: [] })),
		);
		vi.stubGlobal("fetch", fetchMock);
		render(<UnifiedPackagesSection />);
		const removeCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).includes("/api/packages/remove"));

		fireEvent.click(await screen.findByTestId("addon-menu-plugin:widget"));
		fireEvent.click(within(screen.getByRole("menu")).getByText("Uninstall"));
		const dialog = await screen.findByTestId("settings-confirm-dialog");
		expect(dialog.textContent).toContain("Uninstall Widget?");
		expect(removeCalls()).toHaveLength(0);

		fireEvent.click(screen.getByTestId("settings-confirm-dialog-confirm"));
		await waitFor(() => expect(removeCalls()).toHaveLength(1));
		const err = await within(screen.getByTestId("addon-row-plugin:widget")).findByTestId("addon-action-error");
		expect(err.textContent).toContain("disk on fire");
		expect(screen.getByTestId("addon-row-plugin:widget")).toBeTruthy();
		expect(screen.queryByTestId("settings-save-bar")).toBeNull();
	});

	it("AX6: Cancel in the Uninstall dialog sends nothing", async () => {
		const f = feature("plugin:widget", { displayName: "Widget", plugin: plugin("widget"), packages: [part("npm:@a/widget", { packageName: "@a/widget" })] });
		mockCatalog.mockReturnValue({ features: [f], isLoading: false, error: null, refresh: vi.fn().mockResolvedValue(undefined) });
		const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify({ success: true, data: [] })));
		vi.stubGlobal("fetch", fetchMock);
		render(<UnifiedPackagesSection />);
		fireEvent.click(await screen.findByTestId("addon-menu-plugin:widget"));
		fireEvent.click(within(screen.getByRole("menu")).getByText("Uninstall"));
		fireEvent.click(await screen.findByTestId("settings-confirm-dialog-cancel"));
		expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/api/packages/remove"))).toBe(false);
		expect(screen.queryByTestId("settings-confirm-dialog")).toBeNull();
	});
});
