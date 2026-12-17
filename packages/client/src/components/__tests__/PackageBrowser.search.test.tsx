/**
 * Browse search: one box over recommended AND npm (merged), debounce, type chips.
 * Real `usePackageSearch` / `useRecommendedExtensions` over a fetch stub.
 * See change: rework-addons-browse-tab (tests 8.8-8.10; test-plan #E17, #E18, #E19).
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADDONS_SEARCH_INPUT_CLASS } from "../packages/AddonsSearchInput.js";
import { PackageBrowser } from "../packages/PackageBrowser.js";

vi.mock("../../hooks/usePackageOperations.js", () => ({
	usePackageOperations: () => ({
		operation: { operationId: null, status: "idle", message: "", source: "" },
		install: vi.fn(), remove: vi.fn(), update: vi.fn(), cancel: vi.fn(),
		statusFor: () => "idle", messageFor: () => "", queueDepth: 0, runningSource: null, drainNotice: null,
	}),
}));
vi.mock("../../hooks/useInstalledPackages.js", () => ({
	useInstalledPackages: () => ({ packages: [], refresh: vi.fn() }),
}));
vi.mock("../../lib/api/api-context.js", () => ({ getApiBase: () => "" }));

const rec = (id: string, extra: Record<string, unknown> = {}) => ({
	id, source: `npm:${id}`, displayName: id, fallbackDescription: "", description: `${id} description`,
	status: "strongly-suggested", unlocks: [], activeInPi: false, installed: { scope: null }, ...extra,
});
const RECOMMENDED = [
	rec("pi-web-access", { description: "Web search and fetch" }),
	rec("web-dash", { description: "A web dashboard add-on", dashboardPlugin: "web-dash" }),
	rec("pi-flows", { description: "Flows" }),
];
const npm = (name: string, weekly: number, types = ["extension"], description = `${name} package`) => ({
	name, version: "1.0.0", keywords: [], date: "", description, types, downloads: { weekly, monthly: weekly * 4 },
});
const NPM_WEB = [npm("pi-web-access", 167_000), npm("web-skill", 900, ["skill"]), npm("pi-webhooks", 1200)];

let searchUrls: string[] = [];
function stubFetch() {
	searchUrls = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string) => {
			const u = String(url);
			if (u.includes("/api/packages/recommended")) return new Response(JSON.stringify({ success: true, data: { recommended: RECOMMENDED } }));
			if (u.includes("/api/packages/search")) {
				searchUrls.push(u);
				const q = new URL(u, "http://x").searchParams.get("q") ?? "";
				const type = new URL(u, "http://x").searchParams.get("type");
				const packages = q === "web" ? NPM_WEB.filter((p) => !type || p.types.includes(type)) : [];
				return new Response(JSON.stringify({ success: true, data: { packages, total: packages.length } }));
			}
			return new Response(JSON.stringify({ success: true, data: [] }));
		}),
	);
}
const names = () =>
	[...document.querySelectorAll("[data-testid='results'] [data-testid^='rec-row-'], [data-testid='results'] [data-testid='package-card']")].map(
		(e) => e.getAttribute("data-name") ?? (e.getAttribute("data-testid") ?? "").replace("rec-row-", ""),
	);
const type = (q: string) => fireEvent.change(screen.getByTestId("package-search-input"), { target: { value: q } });

beforeEach(() => stubFetch());
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe("PackageBrowser search", () => {
	// fix-addons-browse-schema-drift test-plan #9: Browse reuses the Installed tab's search field
	// (`AddonsSearchInput`), and its pinned bar paints the host's --settings-surface (fallback --bg-primary).
	it("#9: the search field is the shared AddonsSearchInput on a --settings-surface pin", () => {
		render(<PackageBrowser scope="global" showInstalledSection={false} />);
		const input = screen.getByRole("searchbox", { name: "Search packages" });
		expect(input.className).toBe(ADDONS_SEARCH_INPUT_CLASS);
		const pin = screen.getByTestId("search-bar").className;
		// The host (Settings window / phone page / Folder settings) sets --settings-surface; the pin follows it.
		expect(pin).toContain("bg-[var(--settings-surface,var(--bg-primary))]");
	});

	it("E17: recommended matches first, then npm; pi-web-access once with downloads from the npm hit; the plugin entry is typed dashboard-plugin", async () => {
		render(<PackageBrowser scope="global" showInstalledSection={false} />);
		await screen.findByTestId("rec-section");
		type("web");
		await waitFor(() => expect(names()).toContain("web-skill"), { timeout: 3000 });
		expect(names()).toEqual(["pi-web-access", "web-dash", "web-skill", "pi-webhooks"]);
		expect(names().filter((n) => n === "pi-web-access")).toHaveLength(1);
		const access = screen.getByTestId("rec-row-pi-web-access");
		expect(access.textContent).toContain("Suggested");
		expect(access.textContent).toContain("167k/wk");
		const dash = screen.getByTestId("rec-row-web-dash");
		expect(dash.getAttribute("data-type")).toBe("dashboard-plugin");
		expect(within(dash).getByText("dashboard-plugin")).toBeTruthy();
		// the search box is the first control
		expect((document.querySelector("button, input, select, textarea, a[href]") as HTMLElement).getAttribute("data-testid")).toBe("package-search-input");
	});

	it("E18: typing w, e, b at 0/100/200 ms sends no request at 599 ms and exactly one q=web at 600 ms", async () => {
		render(<PackageBrowser scope="global" showInstalledSection={false} />);
		await screen.findByTestId("rec-section");
		vi.useFakeTimers();
		searchUrls.length = 0;
		type("w");
		await act(async () => { await vi.advanceTimersByTimeAsync(100); });
		type("we");
		await act(async () => { await vi.advanceTimersByTimeAsync(100); });
		type("web");
		await act(async () => { await vi.advanceTimersByTimeAsync(399); }); // t = 599
		expect(searchUrls.filter((u) => u.includes("q="))).toHaveLength(0);
		await act(async () => { await vi.advanceTimersByTimeAsync(1); }); // t = 600
		const withQuery = searchUrls.filter((u) => u.includes("q="));
		expect(withQuery).toHaveLength(1);
		expect(new URL(withQuery[0], "http://x").searchParams.get("q")).toBe("web");
	});

	it("E19: All + 5 type chips (no Installed pill) filter the merged rows", async () => {
		render(<PackageBrowser scope="global" showInstalledSection={false} />);
		await screen.findByTestId("rec-section");
		type("web");
		await waitFor(() => expect(names()).toContain("web-skill"), { timeout: 3000 });
		const chips = within(screen.getByTestId("type-chips")).getAllByRole("button").map((b) => b.textContent);
		expect(chips).toEqual(["All", "Extensions", "Skills", "Themes", "Prompts", "Dashboard plugins"]);
		expect(chips).not.toContain("Installed");

		fireEvent.click(screen.getByTestId("type-chip-extension"));
		await waitFor(() => expect(names()).not.toContain("web-skill"), { timeout: 3000 });
		expect(names()).toEqual(["pi-web-access", "pi-webhooks"]);

		fireEvent.click(screen.getByTestId("type-chip-dashboard-plugin"));
		await waitFor(() => expect(names()).toEqual(["web-dash"]), { timeout: 3000 });

		fireEvent.click(screen.getByTestId("type-chip-all"));
		await waitFor(() => expect(names()).toHaveLength(4), { timeout: 3000 });
	});
});
