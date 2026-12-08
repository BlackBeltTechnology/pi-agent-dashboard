/**
 * Shared harness of `mock-site-serve.test.ts` (blocking) and `mock-site-serve.budget.test.ts` (timed copies): the fake pi
 * host, a free-port finder, a refused-port probe, and the fixture-root cleanup. Real launcher child; no Vite import.
 * See change: migrate-budget-assertions (B-mockup-04, B-mockup-05).
 */
import * as fs from "node:fs";
import * as net from "node:net";
import { afterEach } from "vitest";
import frontendMockupLoop from "../extension.js";
import { children, resetMockSites } from "../mock-site-serve.js";

type Tool = { name: string; execute: (id: string, p: any) => Promise<{ content: { text: string }[]; details: any }> };
export function fakePi() {
  const tools = new Map<string, Tool>();
  const handlers = new Map<string, () => Promise<void>>();
  const pi: any = { registerTool: (t: Tool) => tools.set(t.name, t), registerCommand() {}, on: (e: string, h: () => Promise<void>) => handlers.set(e, h) };
  frontendMockupLoop(pi);
  return { tools, handlers };
}
export const freePort = () => new Promise<number>((r) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = (s.address() as net.AddressInfo).port; s.close(() => r(p)); }); });
export const refused = (port: number) => new Promise<boolean>((r) => { const s = net.connect(port, "127.0.0.1"); s.on("connect", () => { s.destroy(); r(false); }); s.on("error", () => r(true)); });
export const roots: string[] = [];
/** Registers the per-test cleanup (kill launcher children, remove fixture roots) in the calling file. */
export function useServeCleanup(): void {
  afterEach(async () => {
    for (const c of children.values()) c.kill("SIGKILL");
    resetMockSites();
    for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
  });
}
