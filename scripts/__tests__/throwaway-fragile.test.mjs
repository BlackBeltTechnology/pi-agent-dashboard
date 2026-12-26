import { spawn } from "node:child_process";
import { expect, it, vi } from "vitest";

// THROWAWAY: a 500 ms wait limit, to calibrate the stress check.
it("answers within a limit that is fine on an idle machine", async () => {
  let output = "";
  const child = spawn(process.execPath, ["-e", "let x = 0; for (let i = 0; i < 1e8; i++) x += i; console.log('ready', x)"]);
  child.stdout.on("data", (d) => {
    output += d;
  });
  await vi.waitFor(() => expect(output).toContain("ready"), { timeout: 500 });
});
