/** Small ticket folders on disk, written with the fixtures of the ticket API. */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { type Files, type Json, tree, type TreeSpec } from "../../../../tix-api/src/format/__tests__/helpers/fixture.js";
import { testConfig } from "../../../../tix-api/test-support/config.js";
import { writeTree } from "../../../../tix-api/test-support/generator.js";

export { type Event, type Files, type Json, move } from "../../../../tix-api/src/format/__tests__/helpers/fixture.js";
export { testConfig, writeTree };

const made: string[] = [];
export function tempDir(prefix = "tickets-"): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  made.push(dir);
  return dir;
}
export function removeTempDirs(): void {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
}

/** A ticket folder with the template workflow. */
export function ticketFolder(spec: Omit<TreeSpec, "config"> & { config?: (config: Json) => void } = {}): string {
  const root = tempDir();
  const files: Files = tree({ ...spec, config: testConfig(spec.config) });
  writeTree(root, files);
  return root;
}

export const ticketFile = (root: string, key: string, name = "ticket.md"): string => join(root, "tickets", key, name);

/** Change text that must be there, on disk. */
export function editFile(path: string, from: string | RegExp, to: string): void {
  const before = readFileSync(path, "utf8");
  const after = before.replace(from, () => to);
  if (after === before) throw new Error(`${path} does not hold ${from}`);
  writeFileSync(path, after);
}

export const rawTicket = (key: string, frontmatter: string): string => `---\nschema: ticket\nkey: ${key}\n${frontmatter}\n---\n# ${key}\n`;

export function writeTicket(root: string, key: string, content: string): void {
  mkdirSync(join(root, "tickets", key), { recursive: true });
  writeFileSync(ticketFile(root, key), content);
}

/** The scriptable ticket API, for `workerData.apiUrl`. */
export function fakeApi(script: Json): { url: string; script: (next: Json) => void; calls: () => Json[] } {
  const dir = tempDir("fake-api-");
  const write = (next: Json) => writeFileSync(join(dir, "script.json"), JSON.stringify(next));
  write(script);
  writeFileSync(join(dir, "calls.jsonl"), "");
  return {
    url: `${pathToFileURL(fileURLToPath(new URL("./fake-ticket-api.mjs", import.meta.url)))}?dir=${encodeURIComponent(dir)}`,
    script: write,
    calls: () =>
      readFileSync(join(dir, "calls.jsonl"), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Json),
  };
}

export const BOARD_CONFIG = {
  states: [
    { name: "backlog", category: "todo" },
    { name: "todo", category: "todo" },
    { name: "in-progress", category: "in-progress" },
    { name: "in-review", category: "in-progress" },
    { name: "done", category: "done" },
    { name: "not-planned", category: "done" },
    { name: "duplicate", category: "done" },
  ],
  initial: "backlog",
  start: "in-progress",
  ready: "todo",
  stateRank: { backlog: 0, todo: 1, "in-progress": 2, "in-review": 3, done: 4, "not-planned": 4, duplicate: 4 },
  priorities: ["High", "Medium", "Low"],
  formerNames: { status: {}, type: {}, priority: {} },
};

/** One record of the API's `board`. */
export const boardTicket = (key: string, more: Json = {}): Json => ({
  key,
  title: `Ticket ${key}`,
  status: "todo",
  type: "Task",
  priority: "High",
  assignee: "",
  rank: null,
  created: "2026-11-01",
  resolved: "",
  components: [],
  labels: [],
  modules: [],
  parent: "",
  relationCount: 0,
  commentCount: 0,
  ...more,
});

export const boardResult = (tickets: Json[] = [boardTicket("T-1"), boardTicket("T-2")], more: Json = {}): Json => ({
  config: BOARD_CONFIG,
  tickets,
  unreadable: [],
  missing: [],
  ...more,
});
