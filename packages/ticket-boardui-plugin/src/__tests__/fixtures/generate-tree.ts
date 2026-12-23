/** The board's trees on top of the ticket API's seeded generator: a set number of open tickets and damaged entries. */
import { chmodSync, mkdirSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Json, text } from "../../../../tix-api/src/format/__tests__/helpers/fixture.js";
import { JNG_TICKETS, jngTexts, jngTree } from "../../../../tix-api/test-support/generator.js";
import { parse, stringify } from "yaml";
import type { Files } from "./tickets.js";

export interface BoardTreeOptions {
  tickets?: number;
  /** Tickets not in a `done`-category state. */
  open?: number;
  seed?: number;
}

/** Files of a tree `JNG-1` …, valid by the format core. */
export function boardTree({ tickets = JNG_TICKETS, open = 1000, seed = 1 }: BoardTreeOptions = {}): Files {
  const sample = jngTexts();
  // Open tickets spread evenly over the keys.
  const texts = Array.from({ length: tickets }, (_, i) => ({
    ...sample[i % sample.length],
    closed: Math.floor(((i + 1) * open) / tickets) === Math.floor((i * open) / tickets),
  }));
  return jngTree({ tickets, seed, texts });
}

/** Keys of the damaged entries {@link damage} adds. */
export const DAMAGED = { malformed: "JNG-90001", retired: "JNG-90002", former: "JNG-90003", linkedFile: "JNG-90004", linkedFolder: "JNG-90005", unreadable: "JNG-90006" };

/** Adds to a written tree: broken frontmatter, a retired and a former status, symlinks, an unreadable file, entries that are no tickets. */
export function damage(root: string, files: Files): void {
  const config = parse(text(files, "tickets/config.yaml")) as Json;
  config.workflow.states = [...config.workflow.states.filter((s: string) => s !== "in-review"), { name: "review", formerly: ["in-review"] }, { name: "blocked", retired: true }];
  config.workflow.category = { ...config.workflow.category, review: "in-progress", blocked: "todo" };
  delete config.workflow.category["in-review"];
  delete config.workflow.labels;
  writeFileSync(join(root, "tickets/config.yaml"), stringify(config));
  const ticket = (key: string, status: string) => {
    mkdirSync(join(root, "tickets", key));
    writeFileSync(join(root, "tickets", key, "ticket.md"), `---\nschema: ticket\nkey: ${key}\ntitle: Damaged\ntype: Task\npriority: High\nstatus: ${status}\n---\n# Damaged\n`);
  };
  ticket(DAMAGED.malformed, "[");
  ticket(DAMAGED.retired, "blocked");
  ticket(DAMAGED.former, "in-review");
  ticket(DAMAGED.unreadable, "todo");
  chmodSync(join(root, "tickets", DAMAGED.unreadable, "ticket.md"), 0o000);
  ticket(DAMAGED.linkedFile, "todo");
  renameSync(join(root, "tickets", DAMAGED.linkedFile, "ticket.md"), join(root, "outside.md"));
  symlinkSync(join(root, "outside.md"), join(root, "tickets", DAMAGED.linkedFile, "ticket.md"));
  mkdirSync(join(root, "outside"));
  symlinkSync(join(root, "outside"), join(root, "tickets", DAMAGED.linkedFolder));
  writeFileSync(join(root, "tickets/README.md"), "no ticket\n");
}

