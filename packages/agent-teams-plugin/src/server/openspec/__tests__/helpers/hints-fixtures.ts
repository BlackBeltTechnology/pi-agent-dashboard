/**
 * Fixtures shared by the blocking `hints.test.ts` and its budget copy `hints.budget.test.ts`: the dashboard
 * server's tasks.md checkboxes as hint boxes, and a tasks.md line joiner.
 * See change: migrate-budget-assertions (B-teams-20).
 */
import type { HintBox } from "../../hints.js";
import { serverTasks } from "../server-src.js";

const { parseTasksMarkdown } = serverTasks;

export const boxesOf = (md: string): HintBox[] => parseTasksMarkdown(md).map((t) => ({ id: t.id, line: t.line, done: t.done }));
export const lines = (...l: string[]): string => `${l.join("\n")}\n`;
