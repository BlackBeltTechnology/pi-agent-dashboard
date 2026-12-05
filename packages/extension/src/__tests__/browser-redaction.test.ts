/**
 * Ticket redaction (test-plan #BX5). See change: add-dashboard-browser-tool.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { redactTickets } from "../browser-tool.js";
import { makeHarness, resetBrowserState } from "./browser-tool-harness.js";

const SECRET = "s3cr3tTicketAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
let tmp: string;
beforeEach(() => {
  resetBrowserState();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bt-red-"));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const everything = (...parts: unknown[]) => JSON.stringify(parts);

describe("redactTickets", () => {
  it("replaces every occurrence and preserves what follows", () => {
    expect(redactTickets(`a ticket=${SECRET} b ticket=${SECRET}&x=1`)).toBe("a ticket=*** b ticket=***&x=1");
  });
});

describe("no ticket leaks", () => {
  it("ok connect: argv carries the real ticket; result, details, logs, renderCall do not", async () => {
    const log = vi.fn();
    const h = makeHarness((argv) => (argv[0] === "--version" ? undefined : { stdout: `connected ws://h/ws/browser-cdp/g?ticket=${SECRET}&x=1 ticket=${SECRET}` }), { log, tmpdir: () => tmp });
    const r = await h.run(`connect ws://h/ws/browser-cdp/g?ticket=${SECRET}`);
    expect(h.calls.at(-1)?.join(" ")).toContain(SECRET);
    expect(everything(r, log.mock.calls)).not.toContain(SECRET);
    expect(h.text(r)).toContain("ticket=***&x=1");
    const rendered = (h.tool as NonNullable<typeof h.tool>).renderCall({ command: `connect ws://h/x?ticket=${SECRET}` }, { fg: (_c: string, t: string) => t, bold: (t: string) => t }) as { text?: string };
    expect(JSON.stringify(rendered)).not.toContain(SECRET);
  });

  it("403 failure, stderr-only and repair output are redacted", async () => {
    const log = vi.fn();
    const h = makeHarness((argv) => (argv[0] === "--version" ? undefined : { code: 1, stderr: `403 for ticket=${SECRET}` }), { log });
    const r = await h.run(`connect ws://h/ws/browser-cdp/g?ticket=${SECRET}`);
    expect(everything(r, log.mock.calls)).not.toContain(SECRET);
    const s = makeHarness((argv) => (argv[0] === "--version" || argv.includes("close") ? undefined : { code: 1, stderr: `Daemon failed to start ticket=${SECRET}` }), { log, homedir: () => tmp });
    const r2 = await s.run("open https://x");
    expect(everything(r2, log.mock.calls)).not.toContain(SECRET);
  });

  it("a missing file:// target carrying a ticket is redacted in the refusal", async () => {
    const h = makeHarness(undefined, { fs: { existsSync: () => false, readFileSync: vi.fn(), unlinkSync: vi.fn(), mkdtempSync: vi.fn(), writeFileSync: vi.fn(), chmodSync: vi.fn() } as never });
    const r = await h.run(`open file:///tmp/gone.html?ticket=${SECRET}`);
    expect(r.isError).toBe(true);
    expect(everything(r)).not.toContain(SECRET);
    expect(h.text(r)).toContain("ticket=***");
  });

  it("over-limit output: temp file holds ticket=***", async () => {
    const big = `${Array.from({ length: 5000 }, (_, i) => `l${i} ticket=${SECRET}`).join("\n")}`;
    const h = makeHarness((argv) => (argv.includes("snapshot") ? { stdout: big } : undefined), { tmpdir: () => tmp });
    const r = await h.run("snapshot");
    const file = h.text(r).match(/Full output saved to: ([^\]]+)\]/)?.[1] as string;
    expect(fs.readFileSync(file, "utf8")).not.toContain(SECRET);
    expect(h.text(r)).not.toContain(SECRET);
  });
});
