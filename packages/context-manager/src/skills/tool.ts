// The `skill_search(query, limit?, load?)` tool (design D2, D8).
// The catalogue is read at call time from the `systemPromptOptions` object the session bound at its latest
// `before_agent_start` (so a later guard's filtering is seen), minus `disable-model-invocation` skills.
// Never throws: every failure is a one-line result. `load` reads only the top hit's catalogue file path,
// capped at 2000 lines / 50 KB like pi's `read`.
// See change: add-context-manager-skill-search (tasks 5.1, 5.2).
import { readFileSync } from "node:fs";
import { Type } from "typebox";
import { bodySnippet, rank, type Skill } from "./rank.js";
import { visibleSkills } from "./section.js";
import { peekSession } from "./session.js";

export const SKILL_SEARCH = "skill_search";
export const DEFAULT_LIMIT = 5;
export const MAX_LIMIT = 15;
export const LOAD_MAX_LINES = 2000;
export const LOAD_MAX_BYTES = 50 * 1024;
const QUERY_ECHO_MAX = 200;

interface ToolResult {
  content: { type: "text"; text: string }[];
  details: Record<string, unknown>;
}
const result = (text: string, details: Record<string, unknown>): ToolResult => ({ content: [{ type: "text", text }], details });

const oneLine = (s: string | undefined): string => (s ?? "").replace(/\s+/g, " ").trim();
const echo = (q: string): string => JSON.stringify(q.length > QUERY_ECHO_MAX ? `${q.slice(0, QUERY_ECHO_MAX)}…` : q);

/** `limit` clamped to 1..15; absent or non-numeric → 5. */
export function clampLimit(limit: unknown): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.max(1, Math.floor(limit)));
}

/** A file's text capped at LOAD_MAX_LINES lines and LOAD_MAX_BYTES bytes; a truncation line names what was cut. */
export function capText(text: string): string {
  let out = text;
  let cut: string | undefined;
  const lines = (out.endsWith("\n") ? out.slice(0, -1) : out).split("\n"); // a trailing newline is not another line
  if (lines.length > LOAD_MAX_LINES) {
    out = lines.slice(0, LOAD_MAX_LINES).join("\n");
    cut = `lines: first ${LOAD_MAX_LINES} of ${lines.length} shown`;
  }
  if (Buffer.byteLength(out) > LOAD_MAX_BYTES) {
    out = Buffer.from(out).subarray(0, LOAD_MAX_BYTES).toString("utf8").replace(/\uFFFD$/, "");
    cut = `bytes: first ${LOAD_MAX_BYTES} of ${Buffer.byteLength(text)} shown`;
  }
  return cut ? `${out}\n[truncated — ${cut}]` : out;
}

/** Parameters object: one shared instance, so a registration of this tool is identifiable by identity. */
export const skillSearchParameters = Type.Object({
  query: Type.String({ description: "A short description of the task or the skill you need (keywords)" }),
  limit: Type.Optional(Type.Number({ description: `Maximum hits (1-${MAX_LIMIT}, default ${DEFAULT_LIMIT})` })),
  load: Type.Optional(Type.Boolean({ description: "Also return the full SKILL.md text of the top hit" })),
});

function execute(params: Record<string, unknown>, sessionManager: object): ToolResult {
  const query = typeof params.query === "string" ? params.query : String(params.query ?? "");
  try {
    const session = peekSession(sessionManager);
    const visible = session?.options ? visibleSkills(session.options) : [];
    const cache = session?.snippets;
    const catalogue: Skill[] = visible.map((s) => ({ name: s.name, description: s.description ?? "", filePath: s.filePath, body: cache ? bodySnippet(s.filePath, cache) : "" }));
    const hits = rank(query.slice(0, 1000), catalogue, clampLimit(params.limit));
    if (hits.length === 0) return result(`No skill matched ${echo(query)} (catalogue: ${catalogue.length} skills).`, { hits: 0, catalogue: catalogue.length });
    const lines = hits.map((h, i) => `${i + 1}. ${h.skill.name} — ${oneLine(h.skill.description)} (${h.skill.filePath})`);
    let text = `${hits.length} skill${hits.length === 1 ? "" : "s"} for ${echo(query)} (catalogue: ${catalogue.length} skills):\n${lines.join("\n")}`;
    if (params.load === true) {
      const top = hits[0]?.skill;
      if (top) {
        try {
          text += `\n\n--- ${top.name} (${top.filePath}) ---\n${capText(readFileSync(top.filePath, "utf8"))}`;
        } catch (err) {
          text += `\n\nCould not load ${top.filePath}: ${err instanceof Error ? err.message : String(err)}`;
        }
      }
    }
    return result(text, { hits: hits.length, catalogue: catalogue.length, names: hits.map((h) => h.skill.name) });
  } catch (err) {
    return result(`skill_search failed for ${echo(query)}: ${err instanceof Error ? err.message : String(err)}`, { hits: 0, failed: true });
  }
}

/** Fresh definition per registration; `parameters` is the shared identity object. */
export function skillSearchDefinition() {
  return {
    name: SKILL_SEARCH,
    label: "Skill Search",
    description:
      "Find a skill for the current task. The system prompt lists only a few pinned skills; the rest of this session's skills are searched here by keyword over name, description and the start of the file. " +
      "Returns up to `limit` hits (default 5, max 15) with name, description and file path. With `load: true` the top hit's SKILL.md text is appended. Only skills visible in this session are returned.",
    parameters: skillSearchParameters,
    execute: (_id: string, params: Record<string, unknown>, _signal: AbortSignal | undefined, _onUpdate: unknown, ctx: { sessionManager: object }) => execute(params, ctx.sessionManager),
  };
}
