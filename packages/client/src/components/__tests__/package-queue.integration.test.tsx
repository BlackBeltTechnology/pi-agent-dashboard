/**
 * Cross-component integration of the package queue MIRROR (fake WS frames + fake fetch).
 * See change: rework-addons-browse-tab (tests 6.9, 6.10, 6.12, 6.13, 6.14; test-plan #F1, #F2, #F4, #P1, #X12).
 */
import { act, cleanup, render } from "@testing-library/react";
import React, { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePackageOperations } from "../../hooks/usePackageOperations.js";
import { packageQueue } from "../../lib/package/package-queue.js";
import { applyPackageCleanup } from "../../lib/package/package-health-api.js";
import { postAddonToggle } from "../../lib/addons/addons-api.js";

type Api = ReturnType<typeof usePackageOperations>;

function Consumer({ onApi }: { onApi: (api: Api) => void }) {
	const ops = usePackageOperations("global");
	useEffect(() => onApi(ops));
	return (
		<div>
			<span data-testid="status-a">{ops.statusFor("npm:a")}</span>
			<span data-testid="summary">{ops.operation.status === "running" ? `Installing ${ops.operation.source} · ${ops.queueDepth} queued` : ""}</span>
		</div>
	);
}

const job = (id: string, source: string, action = "install") => ({ id, kind: "package", action, source, label: `${action} ${source}`, position: 0 });
const frame = (running: unknown, queued: unknown[] = []) =>
	window.dispatchEvent(new CustomEvent("pi-package-event", { detail: { type: "package_queue_state", running, queued } }));
const complete = (operationId: string, source: string, success = true) =>
	window.dispatchEvent(new CustomEvent("pi-package-event", { detail: { type: "package_operation_complete", operationId, action: "install", source, scope: "global", success } }));
const json = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json" } });
const flush = async () => {
	for (let i = 0; i < 50; i++) await Promise.resolve();
};

let api!: Api;
const mount = () => render(<Consumer onApi={(a) => { api = a; }} />);

beforeEach(() => packageQueue.__resetForTests());
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("package queue mirror — integration", () => {
	it("F1: frames that arrive before the 202 win; the row ends success and never returns to queued", async () => {
		let release!: (r: Response) => void;
		vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => { release = r; })));
		const { getByTestId } = mount();
		await act(async () => {
			api.install("npm:a");
			await flush();
		});
		expect(getByTestId("status-a").textContent).toBe("queued");
		await act(async () => {
			frame(job("op-1", "npm:a"));
			complete("op-1", "npm:a");
			frame(null);
			await flush();
		});
		expect(getByTestId("status-a").textContent).toBe("success");
		await act(async () => {
			release(json({ success: true, data: { operationId: "op-1", position: 0 } }, 202));
			await flush();
		});
		expect(getByTestId("status-a").textContent).toBe("success");
	});

	it("F2: a reconnect with an empty server queue settles queued and running rows to idle", async () => {
		const { getByTestId } = mount();
		await act(async () => {
			frame(job("op-b", "npm:b"), [job("op-a", "npm:a")]);
			await flush();
		});
		expect(getByTestId("status-a").textContent).toBe("queued");
		expect(api.runningSource).toBe("npm:b");
		vi.stubGlobal("fetch", vi.fn(async () => json({ success: true, data: { running: null, queued: [] } })));
		await act(async () => {
			window.dispatchEvent(new Event("pi-ws-open"));
			await flush();
		});
		expect(getByTestId("status-a").textContent).toBe("idle");
		expect(api.statusFor("npm:b")).toBe("idle");
		expect(api.queueDepth).toBe(0);
	});

	it("F4: cancel(source, action) DELETEs the remove job's id only; the update stays queued", async () => {
		const fetchMock = vi.fn(async () => json({ success: true }));
		vi.stubGlobal("fetch", fetchMock);
		mount();
		await act(async () => {
			frame(job("run", "npm:x"), [job("u1", "npm:foo", "update"), job("r1", "npm:foo", "remove")]);
			await flush();
		});
		await act(async () => {
			await api.cancel("npm:foo", "remove");
		});
		const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
		expect(calls).toHaveLength(1);
		expect(calls[0][0]).toBe("/api/packages/queue/r1");
		expect(calls[0][1].method).toBe("DELETE");
		expect(api.statusFor("npm:foo")).toBe("queued");
		expect(packageQueue.getSourceOp("npm:foo")?.action).toBeDefined();
	});

	it("P1: 76 frames over 38 jobs: the summary follows every frame, well inside 500 ms each", async () => {
		const names = Array.from({ length: 38 }, (_, i) => `npm:p${i}`);
		const jobs = names.map((s, i) => job(`j${i}`, s));
		const { getByTestId } = mount();
		const t0 = performance.now();
		let slowest = 0;
		for (let i = 0; i < jobs.length; i++) {
			// start frame (job i running, the rest queued), then finish frame (job i done, i+1 running).
			for (const [running, queued] of [
				[jobs[i], jobs.slice(i + 1)],
				[jobs[i + 1] ?? null, jobs.slice(i + 2)],
			] as const) {
				const f0 = performance.now();
				await act(async () => {
					frame(running, [...queued]);
					await flush();
				});
				slowest = Math.max(slowest, performance.now() - f0);
				const expected = running ? `Installing ${running.source} · ${queued.length} queued` : "";
				expect(getByTestId("summary").textContent).toBe(expected);
			}
		}
		expect(slowest).toBeLessThan(500);
		expect(performance.now() - t0).toBeLessThan(38 * 2 * 500);
		expect(api.isAnyRunning).toBe(false);
	});
});

describe("dropped held requests (X12)", () => {
	it("pi-core: a network error shows no error text and re-reads versions once", async () => {
		const seen: string[] = [];
		const h = (e: Event) => seen.push((e as CustomEvent).detail?.type);
		window.addEventListener("pi-core-event", h);
		vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
		mount();
		await act(async () => {
			api.coreUpdate("@earendil-works/pi-coding-agent");
			await flush();
		});
		window.removeEventListener("pi-core-event", h);
		expect(api.statusFor("pi-core:@earendil-works/pi-coding-agent")).toBe("idle");
		expect(api.messageFor("pi-core:@earendil-works/pi-coding-agent")).toBe("");
		expect(seen.filter((t) => t === "pi_core_refresh_needed")).toHaveLength(1);
	});

	it("toggle: the API wrapper rejects on a network error (callers refresh instead of showing it)", async () => {
		vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
		await expect(postAddonToggle("plugin:x", { enabled: true })).rejects.toThrow();
	});

	it("cleanup: the API wrapper rejects on a network error (the tab refreshes, no error banner)", async () => {
		vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
		await expect(applyPackageCleanup(["npm:x"])).rejects.toThrow("Failed to fetch");
	});
});
