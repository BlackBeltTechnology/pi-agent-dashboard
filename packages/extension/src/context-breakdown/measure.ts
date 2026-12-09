/**
 * Pure measurement of pi's current system message into a context breakdown.
 * Sizes are JS string lengths (chars). No prompt/tool/skill text is returned.
 * See change: add-context-breakdown-view (design D2/D3/D4).
 */
import type { ContextBreakdownMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";

export type ToolKind = "builtin" | "sdk" | "extension" | "unknown";

/** Everything in a breakdown message except the envelope (type/sessionId/measuredAt/model). */
export type BreakdownBody = Omit<ContextBreakdownMessage, "type" | "sessionId" | "measuredAt" | "model">;

export interface MeasureInput {
  /** Full rendered prompt text (pi-ai `getSystemMessageText`). */
  rendered: string;
  /** System message `content` (base prompt, normally empty — pi uses `preamble`). */
  content: string;
  sections: Record<string, string | null | undefined>;
  tools: readonly unknown[];
  /** From the latest `before_agent_start` `systemPromptOptions`. */
  contextFiles: readonly { path: string; content: string }[];
  skills: readonly { name: string; description: string; filePath: string }[];
  homedir: string;
  /** Path semantics for home shortening; default `process.platform`. */
  platform?: NodeJS.Platform;
  /** Tool provenance lookup by tool name; default `unknown`. */
  toolInfo?: (name: string) => { kind: ToolKind; package?: string };
}

const sectionLen = (v: string | null | undefined): number => (typeof v === "string" ? v.length : 0);

/** Shorten a path under the home directory to `~/…` (boundary-safe; win32: case-insensitive, `\` → `/`). */
export function shortenHome(p: string, homedir: string, platform: NodeJS.Platform = process.platform): string {
  if (!homedir) return p;
  const win = platform === "win32";
  const norm = (s: string) => (win ? s.replace(/\\/g, "/") : s);
  const home = norm(homedir).replace(/\/+$/, "");
  if (!home) return p;
  const np = norm(p);
  const cmpHome = win ? home.toLowerCase() : home;
  const cmpPath = win ? np.toLowerCase() : np;
  if (cmpPath === cmpHome) return "~";
  if (cmpPath.startsWith(`${cmpHome}/`)) return `~${np.slice(home.length)}`;
  return p;
}

export function measureSystemMessage(input: MeasureInput): BreakdownBody {
  const { rendered, content, sections, tools, homedir, platform, toolInfo } = input;

  const blocks: BreakdownBody["systemBlocks"] = [];
  if (content.length > 0) blocks.push({ label: "content", kind: "content", chars: content.length });
  let sectionsTotal = 0;
  for (const [name, text] of Object.entries(sections)) {
    const n = sectionLen(text);
    sectionsTotal += n;
    if (typeof text !== "string" || name === "project_context" || name === "skills") continue;
    blocks.push({ label: name, kind: "section", chars: n });
  }
  blocks.push({ label: "other", kind: "other", chars: Math.max(0, rendered.length - content.length - sectionsTotal) });

  const projectContext = sectionLen(sections.project_context);
  const skillsSection = sectionLen(sections.skills);

  const toolItems: BreakdownBody["tools"] = tools.map((t) => {
    const name = String((t as { name?: unknown })?.name ?? "");
    const info = toolInfo?.(name) ?? { kind: "unknown" as const };
    return {
      name,
      kind: info.kind,
      ...(info.package !== undefined ? { package: info.package } : {}),
      chars: JSON.stringify(t).length,
    };
  });

  return {
    chars: {
      systemPrompt: Math.max(0, rendered.length - projectContext - skillsSection),
      tools: tools.length === 0 ? 0 : JSON.stringify(tools).length,
      projectContext,
      skills: skillsSection,
    },
    counts: { tools: toolItems.length, contextFiles: input.contextFiles.length, skills: input.skills.length },
    tools: toolItems,
    contextFiles: input.contextFiles.map((f) => ({ path: shortenHome(f.path, homedir, platform), chars: f.content.length })),
    skills: input.skills.map((s) => ({ name: s.name, chars: s.name.length + s.description.length + s.filePath.length })),
    systemBlocks: blocks,
  };
}
