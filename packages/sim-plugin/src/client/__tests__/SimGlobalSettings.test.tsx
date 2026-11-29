/** Global settings section (task 8.3). */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SimGlobalSettings } from "../SimGlobalSettings.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("SimGlobalSettings", () => {
  it("loads the global config and PUTs the edited settings", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        const body = init?.method === "PUT" ? { ok: true } : { config: { harnessGlobs: ["skills/**"], deliveryBudget: 12288, windowN: 20, autoObserve: true, webTools: ["web_search"], invalid: [] } };
        return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    render(<SimGlobalSettings />);
    const form = await screen.findByTestId("sim-global-settings");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.submit(form);
    await waitFor(() => expect(calls.some((c) => c.init?.method === "PUT")).toBe(true));
    const put = calls.find((c) => c.init?.method === "PUT");
    expect(put?.url).toBe("/api/sim/config?scope=global");
    expect(JSON.parse(String(put?.init?.body))).toMatchObject({ autoObserve: false, deliveryBudget: 12288, harnessGlobs: ["skills/**"] });
  });
});
