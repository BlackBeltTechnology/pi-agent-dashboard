/** Loads the extension on a fake pi and calls `ticket_handling` as pi does. Test files mock `openTickets` themselves. */
import type { SearchHit, SearchResult, Tickets } from "@blackbelt-technology/tix-api/api";
import { openTickets } from "@blackbelt-technology/tix-api/api";
import { type Mock, vi } from "vitest";
import ticketCycleExtension from "../../index.js";
import type { ToolResult } from "../../tool-result.js";

export interface Tool {
  name: string;
  description: string;
  promptSnippet?: string;
  promptGuidelines?: string[];
  parameters: { type: string; properties: Record<string, { type: string }> };
  execute(id: string, params: unknown, signal: AbortSignal | undefined, onUpdate: undefined, ctx: { cwd: string }): Promise<ToolResult>;
}

export function loadTool(): Tool {
  const tools: Tool[] = [];
  ticketCycleExtension({ registerTool: (tool: Tool) => tools.push(tool) } as unknown as Parameters<typeof ticketCycleExtension>[0]);
  if (tools.length !== 1) throw new Error(`${tools.length} tools registered`);
  return tools[0];
}

export const call = (params: unknown, cwd = "/no/such/repo", signal?: AbortSignal): Promise<ToolResult> => loadTool().execute("id", params, signal, undefined, { cwd });

export const search = (args: unknown, cwd?: string, signal?: AbortSignal): Promise<ToolResult> => call({ submodule: "ticket_search", args }, cwd, signal);

export const textOf = (result: ToolResult): string => result.content.map((c) => c.text).join("\n");

export const linesOf = (result: ToolResult): string[] => textOf(result).split("\n");

/** A hit as the API returns it. */
export const hit = (fields: Partial<SearchHit> = {}): SearchHit => ({
  key: "JNG-1",
  title: "A title",
  status: "todo",
  statusCategory: "todo",
  assignee: "",
  rank: null,
  field: "title",
  snippet: "A title",
  ...fields,
});

export const found = (fields: Partial<SearchResult> = {}): SearchResult => ({ hits: [], notices: [], warnings: [], ...fields });

/** The next `openTickets` gives a handle with this `search`. Needs `vi.mock` of the API in the test file. */
export function stubSearch(answer: Tickets["search"] = async () => found()): Mock<Tickets["search"]> {
  const stub = vi.fn(answer);
  vi.mocked(openTickets).mockResolvedValue({ search: stub } as unknown as Tickets);
  return stub;
}
