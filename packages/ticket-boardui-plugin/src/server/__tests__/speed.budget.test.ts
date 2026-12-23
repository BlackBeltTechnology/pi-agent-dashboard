/** Budgets on a tree of the size of the public JNG project (test-plan P1–P7). */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { boardTree } from "../../__tests__/fixtures/generate-tree.js";
import { boardResult, editFile, fakeApi, removeTempDirs, tempDir, ticketFile, ticketFolder, writeTree } from "../../__tests__/fixtures/tickets.js";
import { createWorkerSource } from "../board-source.js";
import { boardServer, closeBoards, until } from "./harness.js";

const TICKETS = 6_322;
let big: string;

beforeAll(() => {
  big = tempDir();
  writeTree(big, boardTree({ tickets: TICKETS, open: 1_000 }));
}, 120_000);
afterEach(closeBoards);
afterAll(removeTempDirs);

const timed = async (run: () => Promise<unknown>) => {
  const start = performance.now();
  await run();
  return performance.now() - start;
};

/** Longest pause of the main thread while something runs. */
async function longestPause(run: () => Promise<unknown>): Promise<number> {
  const delay = monitorEventLoopDelay({ resolution: 5 });
  delay.enable();
  await run();
  delay.disable();
  return delay.max / 1e6;
}

it("P1, P2, P3, P4: builds, answers and stays responsive", { timeout: 60_000 }, async () => {
  const server = boardServer({ known: [big] });
  let build = 0;
  const pause = await longestPause(async () => {
    build = await timed(() => server.get("board", { cwd: big }));
  });
  const warm: number[] = [];
  for (let i = 0; i < 5; i++) warm.push(await timed(() => server.get("board", { cwd: big })));
  const board = await server.get("board", { cwd: big });
  const closed = await server.get("board", { cwd: big, closed: "1" });
  const median = warm.sort((a, b) => a - b)[2];
  console.info(`build ${Math.round(build)} ms, pause ${Math.round(pause)} ms, warm ${Math.round(median)} ms, board ${board.size} B, closed ${closed.size} B`);
  expect(board.body.cards).toHaveLength(1_000);
  expect(closed.body.cards).toHaveLength(TICKETS);
  expect(build).toBeLessThan(3_000);
  expect(pause).toBeLessThan(100);
  expect(median).toBeLessThan(300);
  expect(board.size).toBeLessThan(1024 * 1024);
  expect(closed.size).toBeLessThan(5 * 1024 * 1024);
});

/** Time from a write to its message. */
async function changeShown(server: ReturnType<typeof boardServer>, cwd: string, key: string): Promise<number> {
  const title = `Changed ${Math.random()}`;
  const seen = server.messages.length;
  return timed(async () => {
    editFile(ticketFile(cwd, key), /^title: .*$/m, `title: ${title}`);
    await until(() => server.messages.slice(seen).some((m) => m.cwd === cwd && m.keys !== "*" && m.keys.includes(key)));
    const { body } = await server.get("board", { cwd, keys: key });
    expect(body.cards[0].title).toBe(title);
  });
}

it("P6: a change is shown within a second while another folder is built", { timeout: 60_000 }, async () => {
  const cwd = ticketFolder();
  const server = boardServer({ known: [cwd, big] });
  await server.get("board", { cwd });
  const building = server.get("board", { cwd: big });
  const shown = await changeShown(server, cwd, "T-1");
  await building;
  console.info(`change during a build ${Math.round(shown)} ms`);
  expect(shown).toBeLessThan(1_000);
});

it("P5: a detail that holds its thread slows nothing else", { timeout: 60_000 }, async () => {
  const cwd = ticketFolder();
  const api = fakeApi({ board: { result: boardResult() }, show: { "T-1": { block: 5_000 } } });
  const server = boardServer({ known: [cwd], apiUrl: api.url });
  await server.get("board", { cwd });
  const stuck = server.get("ticket", { cwd, key: "T-1" });
  await until(() => api.calls().some((c) => c.op === "show"));
  const requests: number[] = [];
  for (let i = 0; i < 10; i++) requests.push(await timed(() => server.get("summary", { cwd })));
  const shown = await timed(async () => {
    writeFileSync(join(cwd, "tickets/T-1/note.txt"), "x");
    await until(() => server.messages.length > 0);
  });
  expect(Math.max(...requests)).toBeLessThan(100);
  expect(shown).toBeLessThan(1_000);
  await stuck;
});

it("P7: attaching the watch does not hold up the main thread", { timeout: 60_000 }, async () => {
  const root = tempDir();
  for (let i = 1; i <= 6_300; i++) mkdirSync(join(root, "tickets", `T-${i}`), { recursive: true });
  const source = createWorkerSource();
  const pause = await longestPause(() => source.watch(root, { onChange() {}, onDown() {} }));
  source.close();
  expect(pause).toBeLessThan(100);
});
