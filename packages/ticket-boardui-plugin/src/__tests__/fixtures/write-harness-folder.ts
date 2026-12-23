/**
 * Writes the ticket folder of the browser tests: `tsx write-harness-folder.ts <folder>`. Run by
 * `docker/test-entrypoint.sh`, so that a thousand tickets stay out of the repo.
 *
 * `T-1` … `T-9` cover every state and priority, `T-13` cannot be read, `T-1001` … `T-2000` fill the `todo` column.
 */
import { type Event, type TicketSpec, tree } from "../../../../tix-api/src/format/__tests__/helpers/fixture.js";
import { testConfig } from "../../../../tix-api/test-support/config.js";
import { writeTree } from "../../../../tix-api/test-support/generator.js";

const STATES = ["backlog", "todo", "in-progress", "in-review", "done", "not-planned", "duplicate"];
const PRIORITIES = ["Blocker", "High", "Medium", "Low"];

const config = testConfig((c) => {
  c.priorities = PRIORITIES;
  c.workflow.labels["in-review"] = "Ready for test";
});
const now = (offset: number) => `${new Date(Date.now() - offset * 60_000).toISOString().slice(0, 19)}Z`;
const PERSON = "Levente Kiss";

function ticket(status: string, priority: string, more: Record<string, string> = {}, events: Event[] = []): TicketSpec {
  const moved: Event[] = status === "backlog" ? [] : [{ op: "move", from: "backlog", to: status, ts: now(50), actor: PERSON }];
  return { events: [{ op: "create", status: "backlog", ts: now(60), actor: PERSON }, ...moved, ...events], static: { type: "Task", priority, reporter: PERSON, created: now(60).slice(0, 10), ...more } };
}

const tickets: Record<string, TicketSpec> = {};
for (let i = 1; i <= 9; i++) {
  const modules = i % 2 === 1 ? "[judo-tatami]" : "[judo-core]";
  tickets[`T-${i}`] = ticket(STATES[i % STATES.length], PRIORITIES[(i - 1) % PRIORITIES.length], { title: `Fixture ticket ${i}`, referenced_modules: modules, labels: "[ux, backend, infra, docs]", rank: String(i * 10) });
}
tickets["T-7"] = {
  ...ticket("in-progress", "High", { title: "The ticket with everything", rank: "5", referenced_modules: "[judo-tatami]" }, [
    { op: "assign", assignee: "Anna Szabó", ts: now(40), actor: PERSON },
    { op: "link", rel: "blocks", key: "T-1", ts: now(39), actor: PERSON },
    { op: "link", pr: "https://example.com/pull/1", ts: now(38), actor: PERSON },
  ]),
  description: "A **description** with `code`.\n\n- one\n- two\n",
  comments: "### 2026-11-02 10:00 · Anna Szabó · c-1\n\nA comment with **bold** text.\n",
};
for (let i = 1001; i <= 2000; i++) tickets[`T-${i}`] = ticket("todo", PRIORITIES[i % PRIORITIES.length], { title: `Column ticket ${i}`, rank: String(i * 100) });

const files = tree({ config, tickets });
files.set("tickets/T-13/ticket.md", "no frontmatter\n");
writeTree(process.argv[2], files);
