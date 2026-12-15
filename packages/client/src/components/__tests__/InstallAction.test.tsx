/**
 * InstallAction: one control that never wraps; Install / Queued + Cancel / Installing… / Installed + Manage /
 * Failed + Retry. See change: rework-addons-browse-tab (tests 7.3, 7.4; test-plan #E22, #X13).
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePackageOperations } from "../../hooks/usePackageOperations.js";
import { packageQueue } from "../../lib/package/package-queue.js";
import { InstallAction, type InstallActionState } from "../packages/InstallAction.js";
import { PackageCard } from "../packages/PackageCard.js";

afterEach(() => cleanup());

const LABELS: Array<[InstallActionState, string[]]> = [
	["idle", ["Install"]],
	["queued", ["Queued", "Cancel"]],
	["running", ["Installing…"]],
	["done", ["Installed", "Manage"]],
	["error", ["Failed", "Retry"]],
];

describe("InstallAction — never wraps (E22)", () => {
	it.each([320, 375, 1000])("every state renders its exact labels with white-space: nowrap in a %ipx container", (width) => {
		for (const [state, labels] of LABELS) {
			const { unmount } = render(
				<div style={{ width }}>
					<InstallAction state={state} name="pkg" onInstall={vi.fn()} onCancel={vi.fn()} onManage={vi.fn()} progress="added 12 packages" />
				</div>,
			);
			const root = screen.getByTestId("install-action");
			for (const label of labels) {
				const el = within(root).getByText(label);
				const nowrap = el.closest("[data-testid='install-action-label']") ?? el;
				expect(getComputedStyle(nowrap as HTMLElement).whiteSpace, `${state}/${label}`).toBe("nowrap");
			}
			unmount();
		}
	});

	it("Cancel calls onCancel; the queued control itself is disabled; running shows the latest progress line", () => {
		const onCancel = vi.fn();
		const { rerender } = render(<InstallAction state="queued" name="pkg" onInstall={vi.fn()} onCancel={onCancel} />);
		fireEvent.click(screen.getByTestId("install-action-cancel"));
		expect(onCancel).toHaveBeenCalledTimes(1);
		expect((screen.getByRole("button", { name: /Queued/ }) as HTMLButtonElement).disabled).toBe(true);
		rerender(<InstallAction state="running" name="pkg" progress="added 12 packages" onInstall={vi.fn()} />);
		expect(screen.getByTestId("install-action-progress").textContent).toBe("added 12 packages");
	});
});

// test-plan #X13
function Row({ source }: { source: string }) {
	const ops = usePackageOperations("global");
	const status = ops.statusFor(source);
	return (
		<PackageCard
			pkg={{ name: "foo", version: "1.0.0", keywords: [], date: "", types: ["extension"], description: "a package" }}
			installed={false}
			operationStatus={status === "idle" ? undefined : status}
			operationMessage={status === "idle" ? undefined : ops.messageFor(source)}
			onInstall={() => ops.install(source)}
			onCancel={() => void ops.cancel(source, "install")}
			onUninstall={vi.fn()}
			onUpdate={vi.fn()}
			onClick={vi.fn()}
		/>
	);
}

describe("install fails (X13)", () => {
	beforeEach(() => packageQueue.__resetForTests());

	it("shows Failed, the error on the meta line, and Retry re-enqueues the same (action, source, scope)", async () => {
		const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, data: { operationId: "op-1", position: 0 } }), { status: 202 }));
		vi.stubGlobal("fetch", fetchMock);
		render(<Row source="npm:foo" />);
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: /Install foo/ }));
			await Promise.resolve();
			await Promise.resolve();
		});
		await act(async () => {
			window.dispatchEvent(new CustomEvent("pi-package-event", {
				detail: { type: "package_operation_complete", operationId: "op-1", action: "install", source: "npm:foo", scope: "global", success: false, error: "npm ERR! 404" },
			}));
			await Promise.resolve();
		});
		expect(screen.getByText("Failed")).toBeTruthy();
		expect(screen.getByTestId("package-card-error").textContent).toBe("npm ERR! 404");

		fetchMock.mockClear();
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: /Retry foo/ }));
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe("/api/packages/install");
		expect(JSON.parse(init.body as string)).toMatchObject({ source: "npm:foo", scope: "global" });
		vi.unstubAllGlobals();
	});
});
