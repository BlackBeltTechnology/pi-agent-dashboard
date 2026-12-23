// @vitest-environment jsdom
/** The ticket panel (test-plan E36–E38, F23). */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarkdownContent } from "../../../../client/src/components/preview/MarkdownContent.js";
import { ThemeProvider } from "../../../../client/src/components/settings/ThemeProvider.js";
import type { TicketResponse } from "../../shared/types.js";
import { sectionsOf } from "../detail-sections.js";
import { boardOf, boardPath, card, dashboard, layOut } from "./harness.js";

beforeEach(() => layOut());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const HostMarkdown = ({ content }: { content: string }) => (
  <ThemeProvider>
    <MarkdownContent content={content} />
  </ThemeProvider>
);

const CARD = card("T-1", { commentCount: 4, parent: "T-9", status: "in-review" });
const SHOW = {
  description: "Some **text**",
  events: [
    { id: "a", ts: "2026-11-02T09:14:00Z", actor: "Réka", op: "create", status: "todo" },
    { id: "b", ts: "2026-11-03T09:14:00Z", actor: "Réka", op: "move", from: "todo", to: "in-review" },
  ],
  relations: [
    { rel: "blocks", key: "T-2" },
    { rel: "relates_to", key: "CLM-2", url: "https://example.com/CLM-2" },
    { rel: "blocks", key: "T-3" },
  ],
  changes: [{ change: "fix-docs", path: "openspec/changes/fix-docs" }],
  prs: ["https://example.com/pull/1"],
  commits: [{ commit: "3f9c2e1aaaaaaaaaaaaa", url: "https://example.com/commit/3f9c2e1" }],
  comments: [{ id: "c-1", author: "Gergő", created: "2026-11-04T08:41:00Z", themes: ["decision"], body: "A comment" }],
  attachments: [
    { id: "1", file: "one", location: "javascript:alert(1)", size: 10, type: "x" },
    { id: "2", file: "two", location: "https://ex.com/a", size: 10, type: "x" },
    { id: "3", file: "three", location: "attachments/58123-screenshot.png", size: 2048, type: "image/png" },
    { id: "4", file: "four", location: "gs://bucket/x", size: null, type: "" },
  ],
};

async function open(answer: TicketResponse | { status: number; body: unknown } | (() => TicketResponse | { status: number; body: unknown }), key = "T-1") {
  const page = dashboard({ path: boardPath(`/${key}`), board: () => boardOf([CARD]), ticket: typeof answer === "function" ? answer : () => answer });
  const panel = await screen.findByTestId("ticket-detail");
  await waitFor(() => expect(panel.querySelector('[aria-busy="true"]')).toBeNull());
  return { ...page, panel };
}

describe("sections", () => {
  it("shows everything the ticket API gives", async () => {
    const { panel, path } = await open({ card: CARD, show: SHOW });
    expect(document.activeElement?.id).toBe("ticket-detail-title");
    expect(within(panel).getByTestId("ticket-detail-status").textContent).toBe("in-review");
    expect(screen.getAllByTestId("markdown").map((m) => m.textContent)).toEqual(["Some **text**", "A comment"]);
    const relations = screen.getByTestId("ticket-relations");
    expect(relations.textContent).toBe("RelationsblocksT-2T-3relates_toCLM-2");
    expect(within(relations).getByText("CLM-2").getAttribute("href")).toBe("https://example.com/CLM-2");
    expect(screen.getByTestId("ticket-history").textContent).toContain("Réka moved todo → in-review");
    expect(within(screen.getByTestId("ticket-prs")).getAllByRole("link")).toHaveLength(2);
    fireEvent.click(within(relations).getByText("T-2"));
    expect(path()).toBe(boardPath("/T-2"));
    fireEvent.click(screen.getByTestId("ticket-detail-close"));
    await waitFor(() => expect(screen.queryByTestId("ticket-detail")).toBeNull());
  });

  it("E36: only http(s) is a link; other text of the ticket is text", async () => {
    const { panel } = await open({ card: { ...CARD, title: "<img src=x onerror=alert(1)>" }, show: SHOW });
    const rows = within(screen.getByTestId("ticket-attachments")).getAllByRole("listitem");
    expect(rows.map((row) => row.querySelector("a")?.getAttribute("href") ?? null)).toEqual([null, "https://ex.com/a", null, null]);
    expect(within(rows[2]).getByRole("button", { name: "Copy path attachments/58123-screenshot.png" })).toBeTruthy();
    for (const row of [rows[0], rows[3]]) expect(within(row).queryByRole("button")).toBeNull();
    expect(panel.querySelector("img, script")).toBeNull();
  });

  it("E36: ticket markdown goes through the host's sanitizing renderer", async () => {
    const description = "Fine\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[a](javascript:alert(1))";
    dashboard({ path: boardPath("/T-1"), Markdown: HostMarkdown, board: () => boardOf([CARD]), ticket: () => ({ card: CARD, show: { description, comments: [{ ...SHOW.comments[0], body: description }] } }) });
    const section = await screen.findByTestId("ticket-description");
    await waitFor(() => expect(section.textContent).toContain("Fine"));
    for (const part of [section, screen.getByTestId("ticket-comments")]) {
      expect(part.querySelector("script")).toBeNull();
      for (const element of part.querySelectorAll("*")) {
        for (const { name, value } of element.attributes) {
          expect(name).not.toMatch(/^on/);
          expect(value).not.toMatch(/^javascript:/i);
        }
      }
    }
  });

  it("E37: a missing or unknown section leaves the others", async () => {
    const { comments: _, ...rest } = SHOW;
    await open({ card: CARD, show: { ...rest, events: [{ surprise: true }], brandNew: 1 } });
    expect(screen.queryByTestId("ticket-history")).toBeNull();
    expect(screen.getByTestId("ticket-comments").textContent).toContain("Comments4");
    expect(screen.getByTestId("ticket-comments").textContent).toContain("tix show T-1");
    for (const id of ["ticket-description", "ticket-relations", "ticket-prs", "ticket-attachments", "ticket-changes", "ticket-detail-fields"]) expect(screen.getByTestId(id)).toBeTruthy();
    for (const show of [undefined, {}, { events: 5, prs: [1], comments: [null], relations: { blocks: ["T-1"] } }]) expect(Object.values(sectionsOf(show)).every((v) => v === undefined)).toBe(true);
  });
});

describe("E38: errors", () => {
  it.each<[string, Partial<TicketResponse>, string, string[]]>([
    ["a too-large ticket", { detailError: "detail_too_large" }, "ticket-detail-error-detail_too_large", ["tix show T-1"]],
    ["a failed read", { detailError: "detail_failed", detailCode: "validation-failed" }, "ticket-detail-error-detail_failed", ["validation-failed", "tix show T-1"]],
  ])("%s keeps the fields and names the command", async (_name, error, testId, texts) => {
    await open({ card: CARD, ...error });
    for (const text of texts) expect(screen.getByTestId(testId).textContent).toContain(text);
    expect(screen.getByTestId("ticket-detail-fields").textContent).toContain("high");
  });

  it.each<[string, TicketResponse | { status: number; body: unknown }, string]>([
    ["a timeout", { card: CARD, detailError: "detail_timeout" }, "ticket-detail-error-detail_timeout"],
    ["busy", { status: 503, body: { code: "busy" } }, "ticket-detail-busy"],
  ])("%s offers one more try", async (_name, answer, testId) => {
    let first = true;
    const { requests } = await open(() => (first ? ((first = false), answer) : { card: CARD, show: SHOW }));
    expect(screen.getByTestId(testId)).toBeTruthy();
    expect(screen.getByTestId("ticket-detail-fields")).toBeTruthy();
    fireEvent.click(screen.getByTestId("ticket-detail-retry"));
    await screen.findByTestId("ticket-description");
    expect(requests.filter((r) => r.startsWith("ticket"))).toHaveLength(2);
  });

  it("a ticket that cannot be read says so instead of a detail", async () => {
    await open({ status: 404, body: { code: "unreadable_ticket", message: "line 4 is broken" } }, "T-3");
    expect(screen.getByTestId("ticket-unreadable").textContent).toContain("T-3 could not be read.line 4 is broken");
    expect(screen.queryByTestId("ticket-detail-fields")).toBeNull();
    cleanup();
    await open({ status: 404, body: { code: "unknown-key" } }, "T-404");
    expect(screen.getByTestId("ticket-unknown").textContent).toBe("This folder has no ticket T-404.");
  });
});

describe("F23: a partial detail", () => {
  const partial = (comments: { shown: number; total: number }): TicketResponse => ({
    card: CARD,
    detailError: "detail_too_large",
    show: { description: "The start", relations: SHOW.relations, comments: [{ ...SHOW.comments[0], shortened: true }] },
    partial: { description: { shown: 15979, total: 29116 }, comments, omitted: ["history", "changes", "prs", "commits", "attachments"] },
  });
  it("leads with what is shown and what is not, and marks each cut", async () => {
    const { panel } = await open(partial({ shown: 2, total: 2 }));
    const notice = screen.getByTestId("ticket-detail-partial");
    expect(notice.compareDocumentPosition(screen.getByTestId("ticket-detail-fields")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(notice.textContent).toContain("Not shown: history, OpenSpec changes, pull requests, commits and attachments.");
    expect(within(notice).getByRole("button", { name: "Copy command: tix show T-1" })).toBeTruthy();
    expect(screen.getByTestId("ticket-description-shortened").textContent).toContain("first 15,979 of 29,116 characters");
    expect(panel.textContent).toContain("Comment shortened here.");
    expect(screen.queryByTestId("ticket-comments-latest")).toBeNull();
    expect(screen.queryByTestId("ticket-detail-error-detail_too_large")).toBeNull();
  });
  it("counts the comments that are left out", async () => {
    await open(partial({ shown: 20, total: 25 }));
    expect(screen.getByTestId("ticket-comments-latest").textContent).toBe("Latest 20 of 25 comments.");
  });
});

it("asks only with GET", async () => {
  const { methods } = await open({ card: CARD, show: SHOW });
  await act(async () => {});
  expect([...methods]).toEqual(["GET"]);
});
