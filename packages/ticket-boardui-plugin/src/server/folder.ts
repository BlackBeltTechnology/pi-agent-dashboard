/** Is a folder a ticket folder? Metadata only: nothing under `tickets/` is opened, no symlink is followed. */
import type { Stats } from "node:fs";
import { lstat, realpath } from "node:fs/promises";
import path from "node:path";

const lstatOrNull = (p: string): Promise<Stats | null> => lstat(p).catch(() => null);

/** The folder's canonical path when `tickets/` is a real directory with a regular `config.yaml`, else `null`. */
export async function ticketRoot(cwd: string): Promise<string | null> {
  const root = await realpath(cwd).catch(() => null);
  if (root === null) return null;
  const tickets = path.join(root, "tickets");
  if (!(await lstatOrNull(tickets))?.isDirectory()) return null;
  return (await lstatOrNull(path.join(tickets, "config.yaml")))?.isFile() ? root : null;
}
