/**
 * Browse hides what is already installed on the surface (test-plan #E11-#E15, #F2, #X1).
 * See change: addons-browse-hide-installed.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PackageBrowser } from "../packages/PackageBrowser.js";

const row = (source: string, extra: Record<string, unknown> = {}) => ({ source, scope: "user", filtered: false, ...extra });
const npm = (name: string) => ({ name, version: "1", keywords: [], date: "", description: `${name} d`, types: ["extension"] });

let packagesByScope: Record<string, any[]> = {};
let searchPackages: any[] = [];
let searchQuery = "";
let recommended: any[] = [];
let status: Record<string, string> = {};
const installedCalls: Array<[string, string | undefined, boolean | undefined]> = [];

vi.mock("../../hooks/useInstalledPackages.js", () => ({
	useInstalledPackages: (scope: string, cwd?: string, enabled = true) => {
		installedCalls.push([scope, cwd, enabled]);
		return { packages: enabled ? (packagesByScope[scope] ?? []) : [], refresh: vi.fn() };
	},
}));
vi.mock("../../hooks/usePackageSearch.js", () => ({
	usePackageSearch: () => ({ query: searchQuery, setQuery: () => {}, typeFilter: null, setTypeFilter: () => {}, packages: searchPackages, isLoading: false, error: null }),
}));
vi.mock("../../hooks/useRecommendedExtensions.js", () => ({
	useRecommendedExtensions: () => ({ recommended, isLoading: false, error: null, refresh: vi.fn() }),
}));
vi.mock("../../hooks/usePackageOperations.js", () => ({
	usePackageOperations: () => ({
		operation: { operationId: null, status: "idle", message: "", source: "" },
		install: vi.fn(), remove: vi.fn(), update: vi.fn(), cancel: vi.fn(),
		statusFor: (s: string) => status[s] ?? "idle", messageFor: () => "", queueDepth: 0, runningSource: null, drainNotice: null,
	}),
}));

const cards = () => [...document.querySelectorAll("[data-testid='package-card']")].map((e) => e.getAttribute("data-name"));

beforeEach(() => {
	packagesByScope = {};
	searchPackages = [];
	searchQuery = "";
	recommended = [];
	status = {};
	installedCalls.length = 0;
});
afterEach(() => cleanup());

describe("PackageBrowser hides installed", () => {
	it("E11: Popular drops an installed package and still fills from the rest", () => {
		packagesByScope.global = [row("npm:pi-web-access")];
		searchPackages = ["pi-web-access", "a", "b", "c", "d", "e", "f"].map(npm);
		render(<PackageBrowser scope="global" showInstalledSection={false} />);
		expect(cards()).toEqual(["a", "b", "c", "d", "e", "f"]);
	});

	it("E12: a search that only finds an installed package shows 0 results", () => {
		packagesByScope.global = [row("npm:pi-web-access")];
		searchQuery = "pi-web-access";
		searchPackages = [npm("pi-web-access")];
		render(<PackageBrowser scope="global" showInstalledSection={false} />);
		expect(cards()).toEqual([]);
		expect(screen.getByText("No packages found")).toBeTruthy();
	});

	it("E13: a folder surface also hides globally installed packages", () => {
		packagesByScope.global = [row("npm:pi-web-access")];
		packagesByScope.local = [];
		searchQuery = "x";
		searchPackages = [npm("pi-web-access"), npm("other")];
		render(<PackageBrowser scope="local" cwd="/repo" showInstalledSection={false} />);
		expect(cards()).toEqual(["other"]);
	});

	it("E14: the global surface ignores folder installs and never fetches the local list", () => {
		packagesByScope.local = [row("npm:pi-web-access")];
		searchQuery = "x";
		searchPackages = [npm("pi-web-access")];
		render(<PackageBrowser scope="global" showInstalledSection={false} />);
		expect(cards()).toEqual(["pi-web-access"]);
		expect(installedCalls.filter(([s]) => s === "local").every(([, , en]) => en === false)).toBe(true);
	});

	it("F1: a success queue state keeps the row; F2: an error state does not", () => {
		packagesByScope.global = [row("npm:pi-web-access")];
		searchQuery = "x";
		searchPackages = [npm("pi-web-access")];
		status["npm:pi-web-access"] = "success";
		const { unmount } = render(<PackageBrowser scope="global" showInstalledSection={false} />);
		expect(cards()).toEqual(["pi-web-access"]);
		unmount();
		status["npm:pi-web-access"] = "error";
		render(<PackageBrowser scope="global" showInstalledSection={false} />);
		expect(cards()).toEqual([]);
	});

	it("E15: a folder install hides the recommended entry on the folder surface", () => {
		packagesByScope.local = [row("npm:pi-flows")];
		recommended = [
			{ id: "pi-flows", source: "npm:pi-flows", displayName: "pi-flows", fallbackDescription: "", description: "d", status: "optional", unlocks: [], activeInPi: false, installed: { scope: null } },
		];
		render(<PackageBrowser scope="local" cwd="/repo" showInstalledSection={false} />);
		expect(screen.queryByTestId("rec-row-pi-flows")).toBeNull();
		expect(screen.getByTestId("rec-all-installed")).toBeTruthy();
	});

	it("X1: no installed rows (fetch failed) shows npm rows; global recommended still hidden", () => {
		searchQuery = "x";
		searchPackages = [npm("pi-web-access")];
		recommended = [
			{ id: "pi-flows", source: "npm:pi-flows", displayName: "pi-flows", fallbackDescription: "", description: "flows", status: "optional", unlocks: [], activeInPi: true, installed: { scope: "global" } },
		];
		render(<PackageBrowser scope="global" showInstalledSection={false} />);
		expect(cards()).toEqual(["pi-web-access"]);
		expect(screen.queryByTestId("rec-row-pi-flows")).toBeNull();
	});
});
