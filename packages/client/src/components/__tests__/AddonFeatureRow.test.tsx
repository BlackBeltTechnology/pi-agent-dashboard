/**
 * Installed-tab feature rows. See change: addons-hub-feature-catalog
 * (test-plan #E21, #E22, #F1).
 */
import type { AddonFeature } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { packageQueue } from "../../lib/package/package-queue.js";
import { AddonFeatureRow } from "../packages/AddonFeatureRow.js";
import { UnifiedPackagesSection } from "../packages/UnifiedPackagesSection.js";
import { feature, goalFeature, part, plugin } from "./addons-feature-fixtures.js";

const mockCatalog = vi.fn<() => { features: AddonFeature[]; isLoading: boolean; error: string | null; refresh: () => Promise<void> }>();

vi.mock("../../hooks/useAddonCatalog.js", () => ({ useAddonCatalog: () => mockCatalog() }));
vi.mock("../../hooks/usePiCoreVersions.js", () => ({
	usePiCoreVersions: () => ({ status: { packages: [], updatesAvailable: 0, lastChecked: null }, isLoading: false, error: null, refresh: vi.fn() }),
}));
const mockRemove = vi.fn();
const mockUpdate = vi.fn();
const mockMoveStates: Record<string, unknown> = {};
vi.mock("../../hooks/usePackageOperations.js", () => ({
	usePackageOperations: () => ({
		operation: { operationId: null, status: "idle", message: "", source: "" },
		install: vi.fn(), remove: mockRemove, update: mockUpdate, coreUpdate: vi.fn(), move: vi.fn(), resetToNpm: vi.fn(),
		moveStateFor: (s: string) => mockMoveStates[s], clearMove: vi.fn(), statusFor: () => "idle", messageFor: () => "",
		clearOperation: vi.fn(), queueDepth: 0, runningSource: null, isAnyRunning: false, handleMessage: vi.fn(),
	}),
}));
vi.mock("../../hooks/useLaunchSource.js", () => ({ useLaunchSource: () => null }));
vi.mock("../../lib/api/api-context.js", () => ({ getApiBase: () => "" }));
vi.mock("../packages/PackageReadmeDialog.js", () => ({ PackageReadmeDialog: () => null }));

function withFeatures(features: AddonFeature[], updates: string[] = []) {
	mockCatalog.mockReturnValue({ features, isLoading: false, error: null, refresh: vi.fn().mockResolvedValue(undefined) });
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string) =>
			String(url).includes("check-updates")
				? new Response(JSON.stringify({ success: true, data: updates.map((source) => ({ source })) }))
				: new Response(JSON.stringify({ success: true, dryRun: true, cascaded: [], filtered: [], restored: [], keptOn: [], requiredBy: [], restoreSkipped: [], stillLoadedIn: [], restartRequired: true, confirmToken: "t" })),
		),
	);
}

beforeEach(() => {
	localStorage.clear();
	for (const k of Object.keys(mockMoveStates)) delete mockMoveStates[k];
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

describe("Installed tab feature rows", () => {
	// test-plan #E21 — the row lost its part chips (mock `settings-add-ons`: name ⓘ pill);
	// provenance now lives in the ⓘ tip and the parts in the row's Details panel.
	it("E21: Goal is one row carrying the mixed origin and all three parts; package and bridge have no row", () => {
		withFeatures([goalFeature()]);
		render(<UnifiedPackagesSection />);
		expect(document.querySelectorAll('[data-testid^="addon-row-"]')).toHaveLength(1);
		const row = within(screen.getByTestId("addon-row-plugin:goal"));
		fireEvent.click(row.getByRole("button", { name: /About Goal/i }));
		expect(screen.getByTestId("settings-help-tip").textContent).toContain("dashboard UI · ext by @ricoyudog");
		fireEvent.click(screen.getByTestId("addon-menu-plugin:goal"));
		fireEvent.click(screen.getByTestId("addon-expand-plugin:goal"));
		const panels = within(screen.getByTestId("addon-panels-plugin:goal"));
		expect(panels.getByTestId("addon-panel-dashboard-plugin:goal")).toBeTruthy(); // dashboard UI part
		expect(panels.getByTestId("addon-panel-agent-plugin:goal")).toBeTruthy(); // extension package part
		expect(panels.getByTestId("addon-bridge-plugin:goal")).toBeTruthy(); // bridge part
		expect(screen.queryByText("index.ts")).toBeNull();
	});

	// test-plan #E22
	it("E22: per-part actions; one Reset naming the local part; none on core or dashboard-only", async () => {
		const multi = feature("plugin:multi", {
			displayName: "Multi",
			plugin: plugin("multi"),
			packages: [
				part("npm:@a/one", { packageName: "@a/one" }),
				part("/repo/local-two", { packageName: "local-two", publishedVariantSource: "npm:local-two", publishedVariantVersion: "2.0.0" }),
			],
			bridge: { path: "/r/b.ts" },
		});
		const only = feature("plugin:only", { displayName: "OnlyDash", plugin: plugin("only") });
		const core = feature("core:dashboard-bridge", { displayName: "Bridge", kind: "core", origin: "first-party", packages: [part("npm:@blackbelt-technology/pi-dashboard-extension")] });
		withFeatures([multi, only, core], ["npm:@a/one", "/repo/local-two"]);
		render(<UnifiedPackagesSection />);
		await waitFor(() => expect(screen.getByTestId("addon-update-plugin:multi")).toBeTruthy());

		fireEvent.click(screen.getByTestId("addon-menu-plugin:multi"));
		const menu = within(screen.getByRole("menu"));
		for (const base of ["Move → Local", "Uninstall"]) {
			expect(menu.getByText(`${base} — @a/one`)).toBeTruthy();
			expect(menu.getByText(`${base} — local-two`)).toBeTruthy();
		}
		expect(menu.queryByText(/^Update/)).toBeNull(); // E30: per-part Update lives in Details
		const resets = menu.getAllByText(/Reset to published version/);
		expect(resets).toHaveLength(1);
		expect(resets[0].textContent).toContain("local-two");

		// Every row now has a ⋮ (it also carries Details), so "none" means: no
		// per-part action on a dashboard-only feature.
		fireEvent.click(screen.getByTestId("addon-menu-plugin:multi")); // close
		fireEvent.click(screen.getByTestId("addon-menu-plugin:only"));
		const onlyMenu = within(screen.getByRole("menu"));
		expect(onlyMenu.queryByRole("menuitem", { name: /Update|Move →|Uninstall|Reset to published version/ })).toBeNull();

		fireEvent.click(screen.getByTestId("addon-menu-plugin:only")); // close
		fireEvent.click(screen.getByTestId("addon-menu-core:dashboard-bridge"));
		const coreMenu = within(screen.getAllByRole("menu")[0]);
		expect(coreMenu.queryByText(/Uninstall/)).toBeNull();
	});

	// test-plan #E30
	it("E30: per-part Update lives in Details and fires the part's source", async () => {
		const multi = feature("plugin:multi", {
			displayName: "Multi",
			plugin: plugin("multi"),
			packages: [part("npm:@a/one", { packageName: "@a/one" }), part("npm:@a/two", { packageName: "@a/two" })],
		});
		withFeatures([multi], ["npm:@a/one", "npm:@a/two"]);
		render(<UnifiedPackagesSection />);
		await waitFor(() => expect(screen.getByTestId("addon-update-plugin:multi")).toBeTruthy());
		fireEvent.click(screen.getByTestId("addon-menu-plugin:multi"));
		expect(within(screen.getByRole("menu")).queryByRole("menuitem", { name: /^Update/ })).toBeNull();
		fireEvent.click(screen.getByTestId("addon-expand-plugin:multi"));
		const panels = within(screen.getByTestId("addon-panels-plugin:multi"));
		expect(panels.getByTestId("addon-part-update-npm:@a/one")).toBeTruthy();
		expect(panels.getByTestId("addon-part-update-npm:@a/two")).toBeTruthy();
		fireEvent.click(panels.getByTestId("addon-part-update-npm:@a/two"));
		expect(mockUpdate).toHaveBeenCalledTimes(1);
		expect(mockUpdate).toHaveBeenCalledWith("npm:@a/two");
	});

	// test-plan #F1
	it("F1: a partial feature exposes aria-checked=mixed, says partly on, and asks for the off confirmation via a dry run", async () => {
		withFeatures([goalFeature({ state: "partial" })]);
		render(<UnifiedPackagesSection />);
		const sw = screen.getByTestId("addon-switch-plugin:goal");
		expect(sw.getAttribute("role")).toBe("checkbox");
		expect(sw.getAttribute("aria-checked")).toBe("mixed");
		expect(screen.getByText("partly on")).toBeTruthy();
		fireEvent.click(sw);
		await waitFor(() => expect(screen.getByTestId("addon-toggle-confirm")).toBeTruthy());
		const post = (fetch as ReturnType<typeof vi.fn>).mock.calls.find(([u]) => String(u).includes("/toggle"));
		const init = (post as unknown[] | undefined)?.[1] as RequestInit;
		expect(JSON.parse(init.body as string)).toEqual({ enabled: false, dryRun: true });
	});

	// Review B1 (round 1): partial-success cleanup removes the part that was moved, not packages[0].
	it("cleanup after a partial move removes that part's own source on a multi-package feature", () => {
		const multi = feature("plugin:multi", {
			displayName: "Multi",
			plugin: plugin("multi"),
			packages: [part("npm:@a/one"), part("npm:@a/two")],
		});
		withFeatures([multi]);
		mockMoveStates["npm:@a/two"] = { moveId: "m1", source: "npm:@a/two", phase: "partial-success", message: "installed, remove failed" };
		render(<UnifiedPackagesSection />);
		const banner = within(screen.getByTestId("installed-pkg-partial-success"));
		fireEvent.click(banner.getByRole("button", { name: /clean/i }));
		expect(mockRemove).toHaveBeenCalledTimes(1);
		expect(mockRemove).toHaveBeenCalledWith("npm:@a/two");
	});
});

// test-plan #E24 — Move and Reset queue on the server; nothing is locked by another job.
describe("AddonFeatureRow: no locked controls (rework-addons-browse-tab 6.6)", () => {
	const LOCAL = "/repo/local-two";
	const feat = () =>
		feature("plugin:multi", {
			displayName: "Multi",
			packages: [part(LOCAL, { packageName: "local-two", publishedVariantSource: "npm:local-two", publishedVariantVersion: "2.0.0" })],
		});
	const frame = (running: unknown) =>
		window.dispatchEvent(new CustomEvent("pi-package-event", { detail: { type: "package_queue_state", running, queued: [] } }));
	const renderRow = (onMove = vi.fn()) => {
		const onResetToPublished = vi.fn((source: string) =>
			void packageQueue.trackPost(source, "reset", async () => ({ ok: true, resetId: "r-1" }), (r) => r.resetId),
		);
		render(
			<AddonFeatureRow
				feature={feat()}
				updates={new Set()}
				statusFor={(src) => packageQueue.getStateForSource(src)}
				toggling={false}
				onToggle={vi.fn()}
				onUpdate={vi.fn()}
				onUninstall={vi.fn()}
				onMove={onMove}
				onResetToPublished={onResetToPublished}
				featureName={(id) => id}
			/>,
		);
		return { onMove, onResetToPublished };
	};
	beforeEach(() => packageQueue.__resetForTests());

	it.each([
		["a running pi-core job", { id: "j1", kind: "exclusive", label: "pi-core update", source: "pi-core:@earendil-works/pi-coding-agent", position: 0 }],
		["a running package install", { id: "j2", kind: "package", action: "install", source: "npm:other", label: "install npm:other", position: 0 }],
	])("Move and Reset to published stay enabled behind %s, and Reset marks the part Queued", async (_n, running) => {
		frame(running);
		const { onMove, onResetToPublished } = renderRow();
		fireEvent.click(screen.getByTestId("addon-menu-plugin:multi"));
		const move = screen.getByTestId("addon-move-plugin:multi") as HTMLButtonElement;
		const reset = screen.getByTestId("addon-reset-plugin:multi") as HTMLButtonElement;
		expect(move.disabled).toBe(false);
		expect(reset.disabled).toBe(false);
		fireEvent.click(move);
		expect(onMove).toHaveBeenCalledWith(LOCAL);
		fireEvent.click(screen.getByTestId("addon-menu-plugin:multi"));
		fireEvent.click(screen.getByTestId("addon-reset-plugin:multi"));
		fireEvent.click(screen.getByTestId("addon-reset-accept-plugin:multi"));
		expect(onResetToPublished).toHaveBeenCalledWith(LOCAL);
		await waitFor(() => expect(packageQueue.getStateForSource(LOCAL)).toBe("queued"));
	});
});
