/**
 * Harness behaviour (task 5.2): the mock REST, the refcounted global host (fetch / storage / WebSocket),
 * the provider's language handling and the light markdown stand-in.
 * See change: add-welcome-tutorial.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CLIENT_SPECIMENS } from "../registry.js";
import { createMockApi, mockRoute } from "../mock-api.js";
import { acquireSpecimenHost, specimenNetworkLog } from "../specimen-host.js";
import { InlineMarkdown, MarkdownContent } from "../lite-markdown.js";

afterEach(cleanup);

describe("mock api", () => {
  const api = () =>
    createMockApi([
      mockRoute("GET", "/api/x", { ok: true }),
      mockRoute("GET", /^\/api\/items\/\d+$/, { item: 1 }),
      mockRoute("GET", "/api/q", { who: "a" }, { query: { cwd: "/a" } }),
      mockRoute("GET", "/api/q", { who: "b" }, { query: { cwd: "/b" } }),
      mockRoute<{ got: unknown }>("POST", "/api/echo", (req) => ({ got: req.body }), { status: 201 }),
    ]);

  it("answers by method + path (exact or pattern) + query, with the typed fixture", async () => {
    const m = api();
    expect(await (await m.fetch("/api/x")).json()).toEqual({ ok: true });
    expect(await (await m.fetch("/api/items/42")).json()).toEqual({ item: 1 });
    expect(await (await m.fetch("/api/q?cwd=%2Fb")).json()).toEqual({ who: "b" });
    const echo = await m.fetch("/api/echo", { method: "POST", body: JSON.stringify({ a: 1 }) });
    expect(echo.status).toBe(201);
    expect(await echo.json()).toEqual({ got: { a: 1 } });
    expect(m.unhandled).toEqual([]);
  });

  it("answers 404 and records the call when nothing matches (never reaches the network)", async () => {
    const m = api();
    const res = await m.fetch("/api/missing");
    expect(res.status).toBe(404);
    expect(await m.fetch("/api/x", { method: "DELETE" }).then((r) => r.status)).toBe(404);
    expect(m.unhandled).toEqual(["GET /api/missing", "DELETE /api/x"]);
    expect(m.calls).toHaveLength(2);
  });
});

describe("specimen host", () => {
  it("installs fetch / storage / WebSocket once and restores them after the LAST release", async () => {
    const before = { fetch: globalThis.fetch, ws: globalThis.WebSocket, storage: window.localStorage };
    const a = acquireSpecimenHost([mockRoute("GET", "/api/a", { a: 1 })], "en");
    const installed = globalThis.fetch;
    const b = acquireSpecimenHost([mockRoute("GET", "/api/b", { b: 1 })], "en");
    expect(globalThis.fetch).toBe(installed);
    // The union of every holder's routes answers; the real storage is replaced by an in-memory one.
    expect(await (await fetch("/api/a")).json()).toEqual({ a: 1 });
    expect(await (await fetch("/api/b")).json()).toEqual({ b: 1 });
    expect(specimenNetworkLog().inflight).toBe(0);
    window.localStorage.setItem("k", "v");
    expect(window.localStorage.getItem("k")).toBe("v");
    expect(window.localStorage.getItem("pi-dashboard-language")).toBe("en");
    expect(() => new WebSocket("ws://x")).toThrow(/no network/);
    a();
    expect(globalThis.fetch).toBe(installed);
    b();
    expect(globalThis.fetch).toBe(before.fetch);
    expect(globalThis.WebSocket).toBe(before.ws);
    expect(window.localStorage).toBe(before.storage);
    b();
  });

  it("warns when two mounted specimens mock the same endpoint", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const a = acquireSpecimenHost([mockRoute("GET", "/api/shared", 1)], "en");
    const b = acquireSpecimenHost([mockRoute("GET", "/api/shared", 2)], "en");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"GET /api/shared'));
    a();
    b();
    warn.mockRestore();
  });
});

describe("SpecimenProvider", () => {
  it("renders the component in the frame language (core catalog loaded before first paint)", async () => {
    const def = CLIENT_SPECIMENS["ask-user"];
    const { default: Specimen } = await def.load();
    render(<Specimen fixture={def.fixtures.dox} mode="dark" themeName="base" lang="hu" />);
    expect(await screen.findByRole("button", { name: "Mégse" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Igen" })).toBeTruthy();
  });

  it("falls back to English for an unknown language", async () => {
    const def = CLIENT_SPECIMENS["ask-user"];
    const { default: Specimen } = await def.load();
    render(<Specimen fixture={def.fixtures.dox} mode="light" themeName="base" lang="xx" />);
    expect(await screen.findByRole("button", { name: "Cancel" })).toBeTruthy();
  });
});

describe("lite markdown", () => {
  it("renders the subset agents use: paragraphs, bullets, bold, italic, code", () => {
    const { container } = render(<MarkdownContent content={"Hello **bold** and `code` and *em*\n\n- one\n- two"} />);
    expect(container.querySelector("strong")?.textContent).toBe("bold");
    expect(container.querySelector("code")?.textContent).toBe("code");
    expect(container.querySelector("em")?.textContent).toBe("em");
    expect([...container.querySelectorAll("li")].map((l) => l.textContent)).toEqual(["one", "two"]);
  });

  it("never injects HTML: markup stays text, links collapse to their label", () => {
    const { container } = render(<MarkdownContent content={'<img src=x onerror=alert(1)> [site](javascript:alert(1))'} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(container.textContent).toContain("site");
    expect(container.textContent).not.toContain("javascript:");
  });

  it("inline variant keeps one run unless block is set", () => {
    const flat = render(<div data-testid="a"><InlineMarkdown content={"a\nb"} /></div>);
    expect(flat.container.querySelector("br")).toBeNull();
    cleanup();
    const block = render(<div><InlineMarkdown block content={"a\nb"} /></div>);
    expect(block.container.querySelector("br")).not.toBeNull();
  });
});
