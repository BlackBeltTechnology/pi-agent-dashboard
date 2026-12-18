/**
 * Browse rows open the package details form; the form follows its row (test-plan #F1, #F2, #F3,
 * #F7a/c, #F8 Browse, #X5). See change: addons-package-details-dialog.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { packageQueue } from "../../lib/package/package-queue.js";
import { AddonsDiscoverTab } from "../packages/AddonsDiscoverTab.js";
import { PackageBrowser } from "../packages/PackageBrowser.js";

const npm = (name: string) => ({ name, version: "1.0.0", keywords: [], date: "2026-12-12", description: `${name} d`, types: ["extension"] });
const recEntry = (over: Record<string, unknown> = {}) => ({
	id: "pi-flows",
	source: "npm:pi-flows",
	displayName: "pi-flows",
	fallbackDescription: "",
	description: "Flow engine for pi",
	status: "optional",
	unlocks: [],
	activeInPi: false,
	installed: { scope: null },
	updateAvailable: false,
	skillsRegistered: ["flow-author"],
	...over,
});

let searchPackages: any[] = [];
let searchQuery = "";
let recommended: any[] = [];
let status: Record<string, string> = {};
const ops = { install: vi.fn(), remove: vi.fn(), update: vi.fn(), cancel: vi.fn() };

vi.mock("../../lib/api/api-context.js", () => ({ getApiBase: () => "" }));
let installedRows: any[] = [];
vi.mock("../../hooks/useInstalledPackages.js", () => ({
	useInstalledPackages: (scope: string) => ({ packages: scope === "global" ? installedRows : [], refresh: vi.fn() }),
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
		...ops,
		statusFor: (s: string) => status[s] ?? "idle",
		messageFor: () => "",
		queueDepth: 0,
		runningSource: null,
		drainNotice: null,
	}),
}));

const fetchSpy = vi.fn();
function metaReply(statusCode: number, data?: unknown) {
	return Promise.resolve({ ok: statusCode === 200, status: statusCode, json: async () => (statusCode === 200 ? { success: true, data } : { success: false, error: "x" }) });
}

beforeEach(() => {
	installedRows = [];
	searchPackages = [];
	searchQuery = "";
	recommended = [];
	status = {};
	for (const f of Object.values(ops)) f.mockReset();
	fetchSpy.mockReset();
	fetchSpy.mockImplementation(() => metaReply(200, { license: "MIT", repository: { url: "github:o/pi-flows" } }));
	vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const dialog = () => screen.getByTestId("package-details-dialog");
const formState = () => within(dialog()).getByTestId("install-action").getAttribute("data-state");
const rowState = () => screen.queryByTestId("rec-row-pi-flows")?.getAttribute("data-state");

describe("Browse → package details form", () => {
	it("F1: the form's control follows the row through the queue; Remove appears with the row's", async () => {
		recommended = [recEntry()];
		const { rerender } = render(<AddonsDiscoverTab />);
		fireEvent.click(screen.getByText("Flow engine for pi"));
		expect(dialog()).toBeTruthy();
		expect(formState()).toBe("idle");
		fireEvent.click(within(dialog()).getByTestId("details-install"));
		expect(ops.install).toHaveBeenCalledWith("npm:pi-flows", undefined);

		for (const s of ["queued", "running", "success"]) {
			status["npm:pi-flows"] = s;
			rerender(<AddonsDiscoverTab />);
			expect(formState()).toBe(s === "success" ? "done" : s);
			expect(rowState()).toBe(formState());
		}
		// Queue cleared; the refreshed list reports it active in pi: the row offers Remove, so does the form.
		status = {};
		recommended = [recEntry({ activeInPi: true, installed: { scope: "global" } })];
		rerender(<AddonsDiscoverTab />);
		expect(dialog()).toBeTruthy();
		expect(formState()).toBe("done");
		fireEvent.click(within(dialog()).getByTestId("details-remove"));
		expect(ops.remove).toHaveBeenCalledWith("npm:pi-flows", "global");
		await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
	});

	it("F2: Install on an npm search result closes the form and opens the install confirm", async () => {
		searchQuery = "obs";
		searchPackages = [npm("pi-obs")];
		render(<AddonsDiscoverTab />);
		fireEvent.click(screen.getByRole("button", { name: "pi-obs" }));
		expect(dialog()).toBeTruthy();
		fireEvent.click(within(dialog()).getByTestId("details-install"));
		expect(screen.queryByTestId("package-details-dialog")).toBeNull();
		const confirm = await screen.findByRole("dialog");
		expect(confirm.textContent).toContain("pi-obs");
		expect(confirm.textContent).toContain("npm:pi-obs");
		expect(confirm.textContent?.toLowerCase()).toContain("global");
		expect(ops.install).not.toHaveBeenCalled();
	});

	it("npm form stays Installed (with Remove) after the queue clears success; Cancel targets any queued job", () => {
		searchQuery = "obs";
		searchPackages = [npm("pi-obs")];
		status["npm:pi-obs"] = "success";
		const { rerender } = render(<AddonsDiscoverTab />);
		fireEvent.click(screen.getByRole("button", { name: "pi-obs" }));
		expect(formState()).toBe("done");
		status = {};
		installedRows = [{ source: "npm:pi-obs", scope: "user", filtered: false }];
		rerender(<AddonsDiscoverTab />);
		expect(formState()).toBe("done");
		fireEvent.click(within(dialog()).getByTestId("details-remove"));
		expect(ops.remove).toHaveBeenCalledWith("npm:pi-obs", "global");
		status["npm:pi-obs"] = "queued";
		rerender(<AddonsDiscoverTab />);
		expect(within(dialog()).queryByTestId("details-remove")).toBeNull();
		fireEvent.click(within(dialog()).getByTestId("install-action-cancel"));
		expect(ops.cancel).toHaveBeenCalledWith("npm:pi-obs");
	});

	it("a finished Remove is not Installed; a failed Remove retries the removal in the row's scope", () => {
		searchQuery = "obs";
		searchPackages = [npm("pi-obs")];
		const op = vi.spyOn(packageQueue, "getSourceOp").mockReturnValue({ action: "remove", status: "success" });
		status["npm:pi-obs"] = "success";
		const { rerender } = render(<AddonsDiscoverTab />);
		fireEvent.click(screen.getByRole("button", { name: "pi-obs" }));
		expect(formState()).toBe("idle");
		expect(within(dialog()).queryByTestId("details-remove")).toBeNull();

		op.mockReturnValue({ action: "remove", status: "error" });
		status["npm:pi-obs"] = "error";
		installedRows = [{ source: "npm:pi-obs", scope: "user", filtered: false }];
		rerender(<AddonsDiscoverTab />);
		expect(formState()).toBe("error");
		fireEvent.click(within(dialog()).getByRole("button", { name: /Retry/ }));
		expect(ops.remove).toHaveBeenCalledWith("npm:pi-obs", "global");
		expect(ops.install).not.toHaveBeenCalled();
		expect(screen.getByTestId("package-details-dialog")).toBeTruthy();
	});

	it("a failed Remove on a recommended row retries the removal", () => {
		recommended = [recEntry()];
		vi.spyOn(packageQueue, "getSourceOp").mockReturnValue({ action: "remove", status: "error" });
		status["npm:pi-flows"] = "error";
		render(<AddonsDiscoverTab />);
		fireEvent.click(screen.getByRole("button", { name: "pi-flows" }));
		fireEvent.click(within(dialog()).getByRole("button", { name: /Retry/ }));
		expect(ops.remove).toHaveBeenCalledWith("npm:pi-flows", undefined);
		expect(ops.install).not.toHaveBeenCalled();
	});

	it("F3: Cancel from the form cancels the queued job once; form and row both show Install", () => {
		recommended = [recEntry()];
		status["npm:pi-flows"] = "queued";
		const { rerender } = render(<AddonsDiscoverTab />);
		fireEvent.click(screen.getByRole("button", { name: "pi-flows" }));
		expect(formState()).toBe("queued");
		fireEvent.click(within(dialog()).getByTestId("install-action-cancel"));
		expect(ops.cancel).toHaveBeenCalledTimes(1);
		expect(ops.cancel).toHaveBeenCalledWith("npm:pi-flows");
		status = {};
		rerender(<AddonsDiscoverTab />);
		expect(formState()).toBe("idle");
		expect(rowState()).toBe("idle");
	});

	it("X5: npm unreachable keeps the form usable", async () => {
		recommended = [recEntry()];
		fetchSpy.mockImplementation(() => metaReply(502));
		render(<AddonsDiscoverTab />);
		fireEvent.click(screen.getByText("Flow engine for pi"));
		expect(await within(dialog()).findByTestId("details-meta-failed")).toBeTruthy();
		expect(within(dialog()).getByTestId("details-description").textContent).toBe("Flow engine for pi");
		expect(within(dialog()).getByTestId("details-skill-flow-author")).toBeTruthy();
		const links = within(within(dialog()).getByTestId("details-links")).getAllByRole("link");
		expect(links.map((l) => l.getAttribute("href"))).toEqual(["https://www.npmjs.com/package/pi-flows"]);
		fireEvent.click(within(dialog()).getByTestId("details-install"));
		expect(ops.install).toHaveBeenCalledTimes(1);
	});

	it("F7a: Escape returns focus to the row title", async () => {
		recommended = [recEntry()];
		render(<PackageBrowser scope="global" showInstalledSection={false} />);
		const title = screen.getByRole("button", { name: "pi-flows" });
		title.focus();
		fireEvent.click(title);
		expect(dialog()).toBeTruthy();
		fireEvent.keyDown(document, { key: "Escape" });
		await waitFor(() => expect(screen.queryByTestId("package-details-dialog")).toBeNull());
		await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "pi-flows" })));
	});

	it("F7c: the opener row removed while open → focus falls back to the Browse search input", async () => {
		searchQuery = "obs";
		searchPackages = [npm("pi-obs")];
		const { rerender } = render(<PackageBrowser scope="global" showInstalledSection={false} />);
		const title = screen.getByRole("button", { name: "pi-obs" });
		title.focus();
		fireEvent.click(title);
		searchPackages = [];
		rerender(<PackageBrowser scope="global" showInstalledSection={false} />);
		expect(dialog()).toBeTruthy();
		fireEvent.keyDown(document, { key: "Escape" });
		await waitFor(() => expect(screen.queryByTestId("package-details-dialog")).toBeNull());
		await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("package-search-input")));
	});

	it("F8: Browse never requests a README and renders no markdown body", async () => {
		recommended = [recEntry()];
		searchPackages = [npm("pi-obs")];
		render(<AddonsDiscoverTab />);
		fireEvent.click(screen.getByText("Flow engine for pi"));
		await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
		await act(async () => {});
		expect(document.querySelector(".markdown-content")).toBeNull();
		fireEvent.keyDown(document, { key: "Escape" });
		await waitFor(() => expect(screen.queryByTestId("package-details-dialog")).toBeNull());
		fireEvent.click(screen.getByRole("button", { name: "pi-obs" }));
		await waitFor(() => expect(fetchSpy.mock.calls.some(([u]) => String(u).includes("pkg=pi-obs"))).toBe(true));
		const urls = fetchSpy.mock.calls.map(([u]) => String(u));
		expect(urls.every((u) => u.startsWith("/api/packages/meta?pkg="))).toBe(true);
		expect(urls.some((u) => u.includes("/api/packages/readme"))).toBe(false);
	});
});
