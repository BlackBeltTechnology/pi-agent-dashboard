// Transcript fixtures in the reducer's `ChatMessage` shape (mock data, no server).
import type { ChatMessage } from "@app/lib/chat/event-reducer.ts";

const T0 = Date.parse("2026-12-25T08:00:00Z");

/** [prompt, reply, commands run before the reply] */
type Turn = [string, string, string[]?];

const TURNS: Turn[] = [
  ["Add a CSV export to the invoices page", "Added an **Export CSV** button to the invoices toolbar. It exports the rows that match the current filters.\n\n- `InvoiceToolbar.tsx`: new button\n- `export-csv.ts`: builds the file\n- 6 tests cover quoting, empty lists and dates", ["rg -n \"InvoiceToolbar\" src", "npm test -- export-csv"]],
  ["Does it handle amounts with a comma as decimal separator?", "Not yet. Amounts are written with a dot, so a Hungarian Excel reads them as text. I can add a locale option that also switches the column separator to `;`."],
  ["Yes, add the locale option", "Done. The separator and the decimal mark now follow the user's locale.\n\n| Locale | Separator | Decimal |\n|---|---|---|\n| en | `,` | `.` |\n| hu | `;` | `,` |\n| de | `;` | `,` |", ["npm test -- export-csv", "npx tsc --noEmit"]],
  ["The export freezes the page with 40k invoices, find out why", "The whole file is built in one synchronous loop. Formatting dates takes most of the time, because every cell creates a new `Intl.DateTimeFormat`.\n\nTwo fixes:\n\n1. Create the formatter once per export.\n2. Build the file on the server and stream it.\n\nThe first is a two-line change. The second also removes the memory spike.", ["node scripts/bench-export.mjs --rows 40000", "rg -n \"DateTimeFormat\" src"]],
  ["Do the first one now, open a ticket for the second", "The formatter is now shared across the export. I also drafted the ticket text for the streaming version in `docs/tickets/stream-export.md`.", ["node scripts/bench-export.mjs --rows 40000"]],
  ["Show progress while it is exporting", "The button now shows a spinner and the number of rows written. It is announced to screen readers when the export starts and when it ends."],
  ["Use the same button style as the import page", "Both pages now use the shared `ToolbarButton`. I removed the local copy from the invoices page.", ["rg -n \"ToolbarButton\" src"]],
  ["Write the release note", "Draft:\n\n> **Export invoices to CSV.** Export the filtered list from the invoices toolbar. Numbers and separators follow your language."],
  ["Run the full test suite", "All tests pass except one in `ImportPage.test.tsx`, which looked for the old button class. I updated it to find the button by its label.", ["npm test", "npm test -- ImportPage"]],
  ["Why did the import test depend on a CSS class?", "The button had no accessible name at the time, so the class was the only stable hook. It has a label now, so the test no longer depends on styling."],
  ["Check the other tests for the same problem", "I found 4 more tests that select by class. All 4 components already have labels, so I switched the tests to those.", ["rg -n \"querySelector\\(\\\"\\.\" src", "npm test"]],
  ["Commit and open a pull request", "Opened the pull request with 3 commits: the export, the shared button and the test cleanup.", ["git status --short", "git push -u origin invoice-export"]],
];

const HEAD: Turn[] = [
  ["Give me an overview of the invoices module", "The module has three parts: the list page, the detail drawer and the PDF renderer. The list page owns filtering and paging."],
  ["Which filters does the list support?", "Status, customer, date range and amount. They are kept in the URL, so a filtered list can be shared."],
];

const EARLIER: Turn[] = [
  ["Fix the date filter, it ignores the last day", "The end date was compared at midnight. It now covers the whole last day, with a test for the boundary.", ["npm test -- date-filter"]],
  ["Add an index on issued_at", "Added a migration with a concurrent index, so the table is not locked while it builds.", ["npm run migrate:check"]],
];

function rows(turns: Turn[], prefix: string, start: number, firstTurnIndex: number): ChatMessage[] {
  const out: ChatMessage[] = [];
  turns.forEach(([prompt, reply, commands = []], i) => {
    let at = start + i * 6 * 60_000;
    out.push({ id: `${prefix}-u${i}`, role: "user", content: prompt, timestamp: at, turnIndex: firstTurnIndex + i });
    commands.forEach((command, k) => {
      at += 20_000;
      out.push({
        id: `${prefix}-t${i}-${k}`, role: "toolResult", content: "", toolName: "bash", toolCallId: `${prefix}-call${i}-${k}`,
        args: { command }, result: "ok", toolStatus: "complete", startedAt: at, duration: 2400, timestamp: at,
      });
    });
    out.push({ id: `${prefix}-a${i}`, role: "assistant", content: reply, timestamp: at + 30_000 });
  });
  return out;
}

export const MESSAGES = rows(TURNS, "m", T0, 100);
/** Start of the session, loaded by default together with its end. */
export const HEAD_MESSAGES = rows(HEAD, "h", T0 - 120 * 60_000, 0);
/** The missing middle, inserted by the chat's own "Load earlier". */
export const EARLIER_MESSAGES = rows(EARLIER, "e", T0 - 60 * 60_000, 10);
/** 120 prompts: the rail has to group neighbours. */
export const LONG_MESSAGES = Array.from({ length: 10 }, (_, n) => rows(TURNS, `l${n}`, T0 + n * 90 * 60_000, n * 12)).flat();
