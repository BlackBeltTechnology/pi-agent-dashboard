/**
 * Pure derivation of the context-breakdown rows from a `context_breakdown`
 * message + live context usage. Tokens are estimated on the client:
 * `ceil(chars / 4)` (design D5). Messages / Free follow live usage.
 *
 * See change: add-context-breakdown-view.
 */
import type { ContextBreakdownMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";

/** 127000 → `127.0k`, 1_000_000 → `1.0M`, 1_020_000 → `1.02M`. The ring's formatter. */
export function formatTokens(n: number): string {
  if (n >= 1_000_000) {
    const m = (n / 1_000_000).toFixed(2);
    return `${m.endsWith("0") ? m.slice(0, -1) : m}M`;
  }
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

/** Estimate figure: `≈` + ring formatting; an exact zero stays `0`. */
export function approxTokens(n: number): string {
  return n === 0 ? "0" : `≈${formatTokens(n)}`;
}

export const tokensFromChars = (chars: number): number => Math.ceil(Math.max(0, chars) / 4);

export type CategoryKey = "system" | "tools" | "project" | "skills" | "messages" | "free";

export interface CategoryRow {
  key: CategoryKey;
  tokens: number;
  /** Share of `max(window, used)`; the six shares sum to 1. */
  share: number;
  /** Item count from the breakdown's `counts` (tools / project / skills only). */
  count?: number;
}

export interface ItemRow {
  name: string;
  /** Tools only: package for an extension tool, else the kind. */
  source?: string;
  tokens: number;
  /** Share of the section's category chars (0..1). */
  share: number;
  folded: boolean;
}

export interface Section {
  rows: ItemRow[];
  /** Category total in tokens (ceil of chars/4). */
  total: number;
  /** Header count (`counts.*`; block count for blocks). */
  count: number;
  /** `ceil((category chars − Σ item chars)/4)`, never negative. Undefined for blocks. */
  overhead?: number;
  overheadShare?: number;
}

export interface DerivedRows {
  windowTokens: number;
  usedTokens: number;
  baselineTokens: number;
  categories: CategoryRow[];
  tools: Section;
  contextFiles: Section;
  skills: Section;
  blocks: Section;
}

interface RawItem {
  name: string;
  chars: number;
  source?: string;
  folded?: boolean;
  last?: boolean;
}

function buildSection(items: RawItem[], categoryChars: number, count: number, withOverhead: boolean): Section {
  const rank = (i: RawItem) => (i.last ? 2 : i.folded ? 1 : 0);
  const sorted = items
    .map((it, idx) => ({ it, idx }))
    .sort((a, b) => rank(a.it) - rank(b.it) || (rank(a.it) === 0 ? b.it.chars - a.it.chars : 0) || a.idx - b.idx)
    .map((x) => x.it);
  const denom = categoryChars > 0 ? categoryChars : 1;
  const over = Math.max(0, categoryChars - items.reduce((a, i) => a + i.chars, 0));
  return {
    rows: sorted.map((i) => ({
      name: i.name,
      source: i.source,
      tokens: tokensFromChars(i.chars),
      share: i.chars / denom,
      folded: !!i.folded,
    })),
    total: tokensFromChars(categoryChars),
    count,
    ...(withOverhead ? { overhead: tokensFromChars(over), overheadShare: over / denom } : {}),
  };
}

export function deriveRows(
  b: ContextBreakdownMessage,
  usage: { tokens: number | null; contextWindow: number } | undefined | null,
): DerivedRows {
  const base = {
    system: tokensFromChars(b.chars.systemPrompt),
    tools: tokensFromChars(b.chars.tools),
    project: tokensFromChars(b.chars.projectContext),
    skills: tokensFromChars(b.chars.skills),
  };
  const baselineTokens = base.system + base.tools + base.project + base.skills;
  const windowTokens = usage?.contextWindow ?? 0;
  const usedTokens = Math.max(usage?.tokens ?? 0, baselineTokens);
  const denom = Math.max(windowTokens, usedTokens, 1);
  const messages = usedTokens - baselineTokens;
  const free = Math.max(0, windowTokens - usedTokens);
  const mk = (key: CategoryKey, tokens: number, count?: number): CategoryRow => ({ key, tokens, share: tokens / denom, ...(count !== undefined ? { count } : {}) });
  return {
    windowTokens,
    usedTokens,
    baselineTokens,
    categories: [
      mk("system", base.system),
      mk("tools", base.tools, b.counts.tools),
      mk("project", base.project, b.counts.contextFiles),
      mk("skills", base.skills, b.counts.skills),
      mk("messages", messages),
      mk("free", free),
    ],
    tools: buildSection(
      b.tools.map((t) => ({ name: t.name, chars: t.chars, folded: t.folded, source: t.kind === "extension" ? (t.package ?? t.kind) : t.kind })),
      b.chars.tools,
      b.counts.tools,
      true,
    ),
    contextFiles: buildSection(b.contextFiles.map((f) => ({ name: f.path, chars: f.chars, folded: f.folded })), b.chars.projectContext, b.counts.contextFiles, true),
    skills: buildSection(b.skills.map((s) => ({ name: s.name, chars: s.chars, folded: s.folded })), b.chars.skills, b.counts.skills, true),
    blocks: buildSection(
      b.systemBlocks.map((s) => ({ name: s.label, chars: s.chars, folded: s.folded, last: s.kind === "other" })),
      b.chars.systemPrompt,
      b.systemBlocks.length,
      false,
    ),
  };
}
