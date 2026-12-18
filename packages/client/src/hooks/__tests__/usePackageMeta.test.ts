/**
 * usePackageMeta: idle for non-npm keys, state mapping, abort on unmount.
 * See change: addons-package-details-dialog (task 3.2).
 */
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePackageMeta } from "../usePackageMeta.js";

vi.mock("../../lib/api/api-context.js", () => ({ getApiBase: () => "" }));

const fetchSpy = vi.fn();
beforeEach(() => {
	fetchSpy.mockReset();
	vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => vi.unstubAllGlobals());

const reply = (status: number, data?: unknown) =>
	Promise.resolve({ ok: status === 200, status, json: async () => ({ success: status === 200, data }) });

describe("usePackageMeta", () => {
	it("is idle and sends nothing without an npm name", () => {
		const { result } = renderHook(() => usePackageMeta(null));
		expect(result.current).toEqual({ state: "idle" });
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it("loading → ready with the metadata", async () => {
		fetchSpy.mockImplementation(() => reply(200, { license: "MIT" }));
		const { result } = renderHook(() => usePackageMeta("@scope/pi-x"));
		expect(result.current.state).toBe("loading");
		await waitFor(() => expect(result.current).toEqual({ meta: { license: "MIT" }, state: "ready" }));
		expect(fetchSpy.mock.calls[0][0]).toBe("/api/packages/meta?pkg=%40scope%2Fpi-x");
	});

	it("maps 400/404 to not-found and 502 to failed", async () => {
		for (const [status, state] of [[400, "not-found"], [404, "not-found"], [502, "failed"]] as const) {
			fetchSpy.mockImplementation(() => reply(status));
			const { result, unmount } = renderHook(() => usePackageMeta(`pi-${status}`));
			await waitFor(() => expect(result.current.state).toBe(state));
			unmount();
		}
	});

	it("aborts the request on unmount", () => {
		let signal: AbortSignal | undefined;
		fetchSpy.mockImplementation((_u: string, init: RequestInit) => {
			signal = init.signal ?? undefined;
			return new Promise(() => {});
		});
		const { unmount } = renderHook(() => usePackageMeta("pi-x"));
		unmount();
		expect(signal?.aborted).toBe(true);
	});
});
