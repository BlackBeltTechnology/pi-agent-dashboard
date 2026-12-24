/** What a command takes from the outside world. Tests replace single parts. */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { type initTickets, type openTickets, initTickets as systemInit, openTickets as systemOpen } from "@blackbelt-technology/tix-api/api";
import { type Exec, systemExec } from "./exec.js";

export interface Context {
  openTickets: typeof openTickets;
  initTickets: typeof initTickets;
  env: Readonly<Record<string, string | undefined>>;
  exec: Exec;
  /** Absolute. */
  cwd: string;
  home: string;
  platform: NodeJS.Platform;
  /** A person sits at both ends of the terminal. */
  interactive: boolean;
  version: string;
  now(): number;
  readStdin(): string;
  stdout(text: string): void;
  stderr(text: string): void;
}

/** `src/cli` and `dist/cli` are equally deep. */
export const packageVersion = (): string => (JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string }).version;

export function systemContext(): Context {
  // `tix list | head` closes the pipe early; that is no failure.
  process.stdout.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code !== "EPIPE") throw error;
  });
  return {
    openTickets: systemOpen,
    initTickets: systemInit,
    env: process.env,
    exec: systemExec,
    cwd: process.cwd(),
    home: homedir(),
    platform: process.platform,
    interactive: process.stdin.isTTY === true && process.stdout.isTTY === true,
    version: packageVersion(),
    now: Date.now,
    readStdin: () => readFileSync(0, "utf8"),
    stdout: (text) => void process.stdout.write(text),
    stderr: (text) => void process.stderr.write(text),
  };
}
