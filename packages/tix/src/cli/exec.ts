/** The only place that starts processes: `$EDITOR` and the update check. Never a shell, never `git`. */
import { spawn } from "node:child_process"; // ban:child_process-ok (published on its own; no pi-dashboard-shared dependency)

export interface Exec {
  /** Run a program in the terminal of this one. `error` is set when it could not be started. */
  interactive(file: string, args: readonly string[]): Promise<{ code: number | null; error?: string }>;
  /** Start a Node script that outlives this process, and do not wait for it. */
  background(script: string, args: readonly string[], cwd: string): void;
}

export const systemExec: Exec = {
  interactive: (file, args) =>
    new Promise((finish) => {
      // Ctrl-C belongs to the program in the terminal; this process still has its result to write.
      const ignore = (): void => {};
      process.on("SIGINT", ignore);
      const resolve = (result: { code: number | null; error?: string }): void => {
        process.off("SIGINT", ignore);
        finish(result);
      };
      try {
        const child = spawn(file, args, { stdio: "inherit", shell: false });
        child.on("error", (error) => resolve({ code: null, error: error.message }));
        child.on("close", (code) => resolve({ code }));
      } catch (error) {
        resolve({ code: null, error: (error as Error).message });
      }
    }),
  background(script, args, cwd) {
    const child = spawn(process.execPath, [script, ...args], { cwd, detached: true, stdio: "ignore", shell: false, windowsHide: true });
    // The check is best effort: nobody is told that it could not start.
    child.on("error", () => {});
    child.unref();
  },
};
