/**
 * URL install is a folded <form>: Enter opens the confirm dialog, Cancel keeps the text,
 * Confirm queues and clears. Covers the internal dialog and a parent-owned one.
 * See change: rework-addons-browse-tab (test 8.13; test-plan #E23).
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PackageBrowser } from "../packages/PackageBrowser.js";
import { PackageInstallConfirmDialog } from "../packages/PackageInstallConfirmDialog.js";

const installSpy = vi.fn();
vi.mock("../../hooks/usePackageOperations.js", () => ({
	usePackageOperations: () => ({
		operation: { operationId: null, status: "idle", message: "", source: "" },
		install: installSpy, remove: vi.fn(), update: vi.fn(), cancel: vi.fn(),
		statusFor: () => "idle", messageFor: () => "", queueDepth: 0, runningSource: null, drainNotice: null,
	}),
}));
vi.mock("../../hooks/usePackageSearch.js", () => ({
	usePackageSearch: () => ({ query: "", setQuery: vi.fn(), typeFilter: null, setTypeFilter: vi.fn(), packages: [], isLoading: false, error: null }),
}));
vi.mock("../../hooks/useInstalledPackages.js", () => ({ useInstalledPackages: () => ({ packages: [], refresh: vi.fn() }) }));
vi.mock("../../hooks/useRecommendedExtensions.js", () => ({
	useRecommendedExtensions: () => ({ recommended: [], isLoading: false, error: null, refresh: vi.fn() }),
}));

const SRC = "npm:pi-simplify";
const input = () => screen.getByTestId("package-url-input") as HTMLInputElement;
function openForm() {
	fireEvent.click(screen.getByTestId("url-install-toggle"));
}
const enter = () => fireEvent.submit(screen.getByTestId("url-install-form"));

beforeEach(() => installSpy.mockClear());
afterEach(() => cleanup());

// fix-addons-browse-schema-drift test-plan #8: URL install is the kit Advanced disclosure.
describe("URL install renders as kit Advanced", () => {
	it("toggle keeps url-install-toggle, expands, and Enter opens the confirm dialog", () => {
		render(<PackageBrowser scope="global" showInstalledSection={false} />);
		const toggle = screen.getByTestId("url-install-toggle");
		expect(toggle.closest('[data-testid="settings-advanced"]')).toBeTruthy();
		expect(toggle.getAttribute("aria-expanded")).toBe("false");
		fireEvent.click(toggle);
		expect(toggle.getAttribute("aria-expanded")).toBe("true");
		expect(screen.getByTestId("url-install-form")).toBeTruthy();
		expect(input().className).not.toContain("--bg-primary");
		fireEvent.change(input(), { target: { value: "npm:@foo/bar" } });
		enter();
		expect(screen.getByRole("dialog")).toBeTruthy();
	});
});

describe("URL install form keeps the text until confirmed", () => {
	it("internal dialog: Enter opens it, Cancel keeps the value, Confirm installs once and clears", () => {
		render(<PackageBrowser scope="global" showInstalledSection={false} />);
		expect(screen.queryByTestId("package-url-input")).toBeNull(); // folded away
		openForm();
		fireEvent.change(input(), { target: { value: SRC } });
		enter();
		expect(screen.getByRole("dialog")).toBeTruthy();
		expect(input().value).toBe(SRC);
		fireEvent.click(screen.getByText("Cancel"));
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(input().value).toBe(SRC);
		expect(installSpy).not.toHaveBeenCalled();

		enter();
		fireEvent.click(screen.getAllByRole("button", { name: /^Install$/ }).at(-1) as HTMLElement);
		expect(installSpy).toHaveBeenCalledTimes(1);
		expect(installSpy).toHaveBeenCalledWith(SRC);
		expect(input().value).toBe("");
	});

	it("parent-owned dialog: onConfirmInstall gets onConfirmed; the field clears only after the parent confirms", () => {
		function Parent() {
			const [ask, setAsk] = useState<{ source: string; onConfirmed?: () => void } | null>(null);
			return (
				<>
					<PackageBrowser scope="global" showInstalledSection={false} onConfirmInstall={(source, _pkg, opts) => setAsk({ source, onConfirmed: opts?.onConfirmed })} />
					{ask && (
						<PackageInstallConfirmDialog
							source={ask.source}
							scope="global"
							lockScope="global"
							onConfirm={() => { installSpy(ask.source); ask.onConfirmed?.(); setAsk(null); }}
							onCancel={() => setAsk(null)}
						/>
					)}
				</>
			);
		}
		render(<Parent />);
		openForm();
		fireEvent.change(input(), { target: { value: SRC } });
		enter();
		expect(screen.getByRole("dialog")).toBeTruthy();
		expect(input().value).toBe(SRC);
		fireEvent.click(screen.getByText("Cancel"));
		expect(input().value).toBe(SRC);
		expect(installSpy).not.toHaveBeenCalled();

		enter();
		fireEvent.click(screen.getAllByRole("button", { name: /^Install$/ }).at(-1) as HTMLElement);
		expect(installSpy).toHaveBeenCalledTimes(1);
		expect(input().value).toBe("");
	});
});
