/**
 * Add-on settings entity-list pattern on the MCP page (mock 2026-12-01-settings-addon-settings-patterns):
 * ⋮ menu per Pi-global row (Edit / Stop|Start / Remove) and the "Remove <name>?" confirm (Add server already opens the editor dialog).
 * Test-plan: 19.123 (AE123) — "Remove Linear?" Cancel keeps the list; a stopped server's menu is Edit, Start, Remove.
 * See change: redesign-settings-ux-and-onboarding (task 15.1).
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { invalidateEffective } from "../hooks.js";
import { McpSettings } from "../McpSettings.js";

vi.mock("@blackbelt-technology/dashboard-plugin-runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@blackbelt-technology/dashboard-plugin-runtime")>();
  return { ...actual, useT: () => (_key: string, params?: Record<string, unknown>, fallback?: string) => {
    const text = fallback ?? _key;
    return params ? text.replace(/\{(\w+)\}/g, (_m, k) => String(params[k])) : text;
  } };
});

const jsonOk = (body: unknown): Response => ({ ok: true, status: 200, json: async () => body }) as unknown as Response;
const server = (name: string, entry: Record<string, unknown>) => ({
  name, provenance: "pi-global", entry, transport: typeof entry.url === "string" ? "http" : "stdio",
  enabled: entry.enabled !== false, exposure: "codemode", active: entry.enabled !== false, ignoredKeys: [], adapterLeftovers: [],
});

function setup(servers: Array<Record<string, unknown>>) {
  let state = { scope: "global", servers, layers: [] as unknown[] };
  const calls: Array<{ url: string; method: string; body: Record<string, unknown> }> = [];
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: test fetch router, one branch per route
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    const method = init?.method ?? "GET";
    if (method === "GET" && u.includes("/effective")) return jsonOk(state);
    if (method === "GET" && u.includes("/live")) return jsonOk({ ok: true, servers: {}, errors: [] });
    if (method === "GET" && u.includes("/schema")) return jsonOk({});
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ url: u, method, body });
    const name = decodeURIComponent(u.split("/servers/")[1]?.split(/[/?]/)[0] ?? "");
    if (method === "DELETE") {
      state = { ...state, servers: state.servers.filter((s) => s.name !== name) };
      return jsonOk({ removed: {} });
    }
    if (method === "PUT" && u.includes("/enabled")) {
      const enabled = body.enabled as boolean;
      state = { ...state, servers: state.servers.map((s) => (s.name === name ? { ...s, enabled, entry: { ...(s.entry as object), enabled } } : s)) };
      return jsonOk({ ok: true, action: "written" });
    }
    if (method === "PUT") {
      state = { ...state, servers: [...state.servers, server(name, body.entry as Record<string, unknown>)] };
      return jsonOk({});
    }
    return jsonOk({});
  }));
  return calls;
}

afterEach(() => {
  cleanup();
  invalidateEffective();
  vi.unstubAllGlobals();
});

const LINEAR = server("Linear", { url: "https://mcp.linear.app/sse" });
const FS = server("Filesystem", { command: "npx" });

async function openMenu(name: string) {
  const row = await screen.findByTestId(`mcp-server-row-${name}`);
  fireEvent.click(within(row).getByRole("button", { name: `More actions for ${name}` }));
  return within(await within(row).findByRole("menu"));
}

describe("19.123 AE123 MCP entity list", () => {
  it("AE123: Remove Linear → dialog 'Remove Linear?' → Cancel keeps the list, Remove deletes it", async () => {
    const calls = setup([FS, LINEAR]);
    render(<McpSettings />);
    fireEvent.click((await openMenu("Linear")).getByRole("menuitem", { name: "Remove" }));
    const dlg = await screen.findByRole("alertdialog", { name: "Remove Linear?" });
    fireEvent.click(within(dlg).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByTestId("mcp-server-row-Linear")).toBeTruthy();
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(0);

    fireEvent.click((await openMenu("Linear")).getByRole("menuitem", { name: "Remove" }));
    fireEvent.click(within(await screen.findByRole("alertdialog", { name: "Remove Linear?" })).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.queryByTestId("mcp-server-row-Linear")).toBeNull());
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(1);
    expect(screen.getByTestId("mcp-server-row-Filesystem")).toBeTruthy();
  });

  it("AE123: a stopped server's ⋮ menu is Edit, Start, Remove in that order", async () => {
    setup([server("Linear", { url: "https://mcp.linear.app/sse", enabled: false })]);
    render(<McpSettings />);
    const menu = await openMenu("Linear");
    expect(menu.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Edit", "Start", "Remove"]);
  });

  it("AE123: a running server's ⋮ menu is Edit, Stop, Remove; Start writes enabled and Edit opens the editor", async () => {
    const calls = setup([FS, server("Linear", { url: "https://x/sse", enabled: false })]);
    render(<McpSettings />);
    expect((await openMenu("Filesystem")).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Edit", "Stop", "Remove"]);
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click((await openMenu("Linear")).getByRole("menuitem", { name: "Start" }));
    await waitFor(() => expect(calls.some((c) => c.url.includes("/servers/Linear/enabled") && c.body.enabled === true)).toBe(true));
    fireEvent.click((await openMenu("Filesystem")).getByRole("menuitem", { name: "Edit" }));
    expect(await screen.findByTestId("mcp-editor-dialog")).toBeTruthy();
  });
});
