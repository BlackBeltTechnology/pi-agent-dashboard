/**
 * PackageDetailsDialog + usePackageMeta: metadata states and copy feedback (test-plan #F5, #F6).
 * See change: addons-package-details-dialog.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DetailsInput } from "../../lib/package/package-details.js";
import { PackageDetailsDialog } from "../packages/PackageDetailsDialog.js";

const copy = vi.hoisted(() => ({ copyText: vi.fn<(t: string) => Promise<boolean>>() }));
vi.mock("../../lib/util/clipboard.js", () => copy);
vi.mock("../../lib/api/api-context.js", () => ({ getApiBase: () => "" }));

const fetchSpy = vi.fn();
beforeEach(() => {
	fetchSpy.mockReset();
	copy.copyText.mockReset();
	vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const npmInput: DetailsInput = { kind: "npm", pkg: { name: "pi-x", version: "1.0.0", keywords: [], date: "2026-12-12", types: ["extension"] } };
const localInput: DetailsInput = {
	kind: "installed",
	target: { source: "/home/me/pi-x", sourceKind: "local", installedPath: "/home/me/pi-x", scope: "user" },
};
const reply = (status: number) =>
	Promise.resolve({ ok: status === 200, status, json: async () => (status === 200 ? { success: true, data: { license: "MIT" } } : { success: false }) });

describe("PackageDetailsDialog metadata states (F5)", () => {
	it("ready → no notice", async () => {
		fetchSpy.mockImplementation(() => reply(200));
		render(<PackageDetailsDialog input={npmInput} onClose={() => {}} />);
		expect(await screen.findByText("MIT · 2026-12-12")).toBeTruthy();
		expect(screen.queryByTestId("details-meta-failed")).toBeNull();
		expect(screen.queryByTestId("details-meta-not-found")).toBeNull();
		expect(fetchSpy).toHaveBeenCalledWith("/api/packages/meta?pkg=pi-x", expect.anything());
	});

	for (const status of [404, 400]) {
		it(`${status} → "does not list"`, async () => {
			fetchSpy.mockImplementation(() => reply(status));
			render(<PackageDetailsDialog input={npmInput} onClose={() => {}} />);
			expect((await screen.findByTestId("details-meta-not-found")).textContent).toMatch(/npm does not list this package/);
		});
	}

	it('502 → "could not be reached"', async () => {
		fetchSpy.mockImplementation(() => reply(502));
		render(<PackageDetailsDialog input={npmInput} onClose={() => {}} />);
		expect((await screen.findByTestId("details-meta-failed")).textContent).toMatch(/npm could not be reached/);
	});

	it('network error → "could not be reached"', async () => {
		fetchSpy.mockImplementation(() => Promise.reject(new TypeError("Failed to fetch")));
		render(<PackageDetailsDialog input={npmInput} onClose={() => {}} />);
		expect(await screen.findByTestId("details-meta-failed")).toBeTruthy();
	});

	it("non-npm target → no notice and no fetch", async () => {
		render(<PackageDetailsDialog input={localInput} onClose={() => {}} />);
		await new Promise((r) => setTimeout(r, 0));
		expect(fetchSpy).not.toHaveBeenCalled();
		expect(screen.queryByTestId("details-meta-failed")).toBeNull();
		expect(screen.queryByTestId("details-meta-not-found")).toBeNull();
		expect(screen.queryByTestId("details-actions")).toBeNull();
	});
});

describe("PackageDetailsDialog copy feedback (F6)", () => {
	it("announces copied, then copy failed (never 'copied' on failure)", async () => {
		const button = () => screen.getByTestId("details-copy-path");
		copy.copyText.mockResolvedValueOnce(true);
		render(<PackageDetailsDialog input={localInput} onClose={() => {}} />);
		fireEvent.click(button());
		await waitFor(() => expect(button().getAttribute("aria-label")).toBe("install path copied"));
		expect(copy.copyText).toHaveBeenCalledWith("/home/me/pi-x");
		copy.copyText.mockResolvedValueOnce(false);
		fireEvent.click(button());
		await waitFor(() => expect(button().getAttribute("aria-label")).toBe("Copy install path failed"));
		expect(button().getAttribute("aria-label")).not.toMatch(/copied/);
	});
});
