import { expect, it } from "vitest";
import { systemExec } from "../exec.js";

it("reports how a program ended, or that it did not start", async () => {
  expect(await systemExec.interactive(process.execPath, ["-e", "process.exit(3)"])).toEqual({ code: 3 });
  expect(await systemExec.interactive("no-such-editor", [])).toEqual({ code: null, error: expect.stringContaining("ENOENT") });
});

it("survives Ctrl-C while the program runs, and not after", async () => {
  const before = process.listenerCount("SIGINT");
  const running = systemExec.interactive(process.execPath, ["-e", "setTimeout(() => {}, 200)"]);
  expect(process.listenerCount("SIGINT")).toBe(before + 1);
  await running;
  expect(process.listenerCount("SIGINT")).toBe(before);
});
