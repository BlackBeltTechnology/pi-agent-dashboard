/** Trees and timing for the budgets of `tix` (design D17). Every run is the built command in a fresh process. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect } from "vitest";
import { type Event, eventId, folder, type TicketSpec } from "../../tix-api/src/format/__tests__/helpers/fixture.js";
import { testConfig } from "../../tix-api/test-support/config.js";
import { jngTree, writeTree } from "../../tix-api/test-support/generator.js";
import { type Finished, start } from "./bin.js";

const directories: string[] = [];
afterAll(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function scratch(): string {
  const directory = mkdtempSync(join(tmpdir(), "tix-budget-"));
  directories.push(directory);
  return directory;
}

/** The seeded tree of 6,324 tickets. */
export function fullTree(): string {
  const root = scratch();
  writeTree(root, jngTree());
  return root;
}

const TICKET_FILES = ["ticket.md", "events.jsonl", "relations.md", "comments.md", "attachments.md"];

/** Add `T-1` to a tree. */
export function addTicket(root: string, spec: TicketSpec): void {
  const files = folder("T-1", spec, testConfig());
  writeTree(root, new Map(TICKET_FILES.filter((name) => files[name] !== undefined).map((name) => [`tickets/T-1/${name}`, files[name] as string])));
}

/** A tree whose only ticket is `T-1`. */
export function singleTree(spec: TicketSpec): string {
  const root = scratch();
  const base = jngTree({ tickets: 1 });
  writeTree(root, new Map([...base].filter(([path]) => !path.startsWith("tickets/JNG-1/"))));
  addTicket(root, spec);
  return root;
}

const instant = (n: number): string => `${new Date(Date.parse("2024-01-01T08:00:00Z") + n * 60_000).toISOString().slice(0, 19)}Z`;
const prose = (length: number): string => "The login page waits for the server and shows no message.\n".repeat(Math.ceil(length / 58)).slice(0, length - 1);

/** `count` events, `links` of them relations, the rest edits. */
function history(count: number, links: Event[]): Event[] {
  const edits = Array.from({ length: count - 1 - links.length }, () => ({ op: "edit", fields: ["title"] }));
  return [{ op: "create", status: "backlog" }, ...links, ...edits].map((event, i) => ({ id: eventId(i + 1), ts: instant(i), actor: "Levente Kiss", ...event }));
}
const linksTo = (rel: string, count: number): Event[] => Array.from({ length: count }, (_, i) => ({ op: "link", rel, key: `T-${i + 2}` }));

/** 64 KB of description, 600 events, 500 relations, 20 comments of 32 KB in all, 30 attachments. */
export const LARGEST: TicketSpec = {
  events: history(600, linksTo("blocks", 500)),
  description: `${prose(64 * 1024)}\n`,
  comments: Array.from({ length: 20 }, (_, i) => `### 2024-02-01 08:${String(i).padStart(2, "0")} · Anna Szabó · c-${i + 1}\n\n${prose(1638)}\n`).join("\n"),
  attachments: Array.from({ length: 30 }, (_, i) => [`${i + 1}`, "s.png", `attachments/${i + 1}-s.png`, "10", "image/png", String(i).padStart(64, "0"), "Anna Szabó", instant(700 + i)]),
};
/** Mostly text, as JNG-3541. */
export const LONG_TEXT: TicketSpec = { events: history(20, linksTo("blocks", 3)), description: `${prose(32 * 1024)}\n` };
/** An epic with 221 children and 227 events, as JNG-3491. */
export const LARGE_EPIC: TicketSpec = { events: history(227, linksTo("child", 221)), static: { type: "Epic" } };

/** Wall times of `count` runs after two that are thrown away. Each must succeed. */
export async function times(root: string, line: readonly string[], count: number): Promise<number[]> {
  const measured: number[] = [];
  for (let i = 0; i < count + 2; i++) {
    const run = await start([...line, "--root", root], { cwd: root });
    succeeded(run);
    if (i >= 2) measured.push(run.ms);
  }
  return measured.sort((a, b) => a - b);
}

export function succeeded({ code, stderr }: Finished): void {
  expect([code, stderr.split("\n").filter((l) => l.startsWith("error")).slice(0, 5)]).toEqual([0, []]);
}

export const percentile = (sorted: readonly number[], p: number): number => sorted[Math.ceil(sorted.length * p) - 1];
