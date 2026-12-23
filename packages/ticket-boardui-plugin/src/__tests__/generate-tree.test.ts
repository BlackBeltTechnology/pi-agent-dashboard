/** The generated board tree holds what it promises (task 3.10). */
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { check, errors } from "../../../tix-api/src/format/__tests__/helpers/fixture.js";
import { boardServer, closeBoards } from "../server/__tests__/harness.js";
import { boardTree, DAMAGED, damage } from "./fixtures/generate-tree.js";
import { type Json, removeTempDirs, tempDir, writeTree } from "./fixtures/tickets.js";

afterEach(async () => {
  await closeBoards();
  removeTempDirs();
});

it("is valid and has the asked number of open tickets", async () => {
  const files = boardTree({ tickets: 80, open: 30 });
  expect(errors(check(files))).toEqual([]);
  const cwd = tempDir();
  writeTree(cwd, files);
  const server = boardServer({ known: [cwd] });
  expect((await server.get("board", { cwd, closed: "1" })).body.cards).toHaveLength(80);
  expect((await server.get("summary", { cwd })).body.openCount).toBe(30);
});

it.skipIf(process.getuid?.() === 0)("damaged entries give one card and five diagnostics", async () => {
  const cwd = join(tempDir(), "tree");
  const files = boardTree({ tickets: 5, open: 5 });
  writeTree(cwd, files);
  damage(cwd, files);
  const { body } = await boardServer({ known: [cwd] }).get("board", { cwd });
  expect(body.configError).toBeUndefined();
  expect(body.diagnostics.map((d: Json) => d.key)).toEqual([DAMAGED.malformed, DAMAGED.retired, DAMAGED.linkedFile, DAMAGED.linkedFolder, DAMAGED.unreadable]);
  expect(body.cards).toHaveLength(6);
});
