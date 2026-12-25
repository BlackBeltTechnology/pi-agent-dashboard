// Forked from pi-blackhole v0.6.0 src/core/recall-service.ts (MIT, © 2026 k0valik).
/**
 * Shared recall service.
 *
 * Owns ref resolution, scoped search, pagination, response budgeting, and the
 * identical text returned by the `recall` tool and `/blackhole-recall`.
 */
import type { Message } from "@earendil-works/pi-ai";
import {
  buildAliasMap,
  type Entry,
  foldLedger,
  type MemoryDetails,
  memoryDetailsFromCompaction,
  recallMemorySources,
} from "../om/ledger/index.js";
import { supersededIds } from "../om/ledger/types.js";
import {
  clipBody,
  findObservationsForEntryIds,
  findReflectionsForEntryIds,
  formatRelatedObservations,
} from "../om/reverse-recall.js";
import { renderRecallSourceEntries } from "../om/serialize.js";
import { clip } from "./content.js";
import {
  type ContextWindowDetection,
  contextIndicesFromEntryIds,
  contextOmittedNote,
  contextOnlyMessage,
} from "./context-window.js";
import {
  type DrillDownCoverage,
  type DrillDownResult,
  expandEntryFileDetailed,
} from "./drill-down.js";
import { formatRecallEntry, formatTouchedFile, plural } from "./format-recall.js";
import { loadAllMessages } from "./load-messages.js";
import {
  capDrillDownText,
  capRecallBlocks,
  DEFAULT_RECALL_RESPONSE_MAX_CHARS,
  expandAllocation,
} from "./recall-budget.js";
import {
  type ParsedRef,
  parseLeadingRefs,
  parseRefsInput,
  type RecallSource,
} from "./recall-refs.js";
import type { RenderedEntry } from "./render-entries.js";
import {
  getTouchedFiles,
  type SearchHit,
  searchEntriesDetailed,
  type TouchedFile,
} from "./search-entries.js";
import { formatAnchorIndices, visibleSourceIndices } from "./source-anchors.js";

const SEARCH_PAGE_SIZE = 5;
const REF_PAGE_SIZE = 10;
const DEFAULT_RECENT = 25;
const LARGE_RUN_THRESHOLD = 100;

// Keep a refs-only page below the host's tool-result display cap (~32k chars).
// A wide range used to return ~34k and the middle of the page was truncated by
// the host, so the agent saw #11/#12 and then page 3. Inline bodies are capped
// here; `#N:text:full` / `#N:path:full` remain the unbounded escape hatch.
const REF_MULTI_ENTRY_BUDGET = 25_000;
const REF_SINGLE_ENTRY_BUDGET = 10_000;

export type { RecallSource };

export interface RecallRequest {
  query?: string;
  refs?: string | string[];
  source?: RecallSource;
  page?: number;
}

export interface RecallServiceContext {
  sessionFile: string;
  branchEntries: Entry[];
  lineageEntryIds: Set<string>;
  maxChars?: number;
  /**
   * Compaction-aware model-context detection. Omitted/unavailable means the
   * guard is disabled and recall behaves exactly as before.
   */
  contextWindow?: ContextWindowDetection;
}

interface EntryAt {
  entry: RenderedEntry;
  message: Message;
}

interface ResolvedMemoryBlock {
  kind: "memory";
  body: string;
  evidence?: string;
}

interface ResolvedDrilldownBlock {
  kind: "drilldown";
  index: number;
  pathPattern: string;
  expanded: DrillDownResult;
}

type ResolvedOutputBlock = ResolvedMemoryBlock | ResolvedDrilldownBlock;

interface ResolvedRefs {
  scope: Set<number>;
  /** Valid referenced entries searched by refs+query, including live-context refs. */
  searchScope: Set<number>;
  blocks: ResolvedOutputBlock[];
  entryIndices: Set<number>;
  drilldownIndices: Set<number>;
  invalid: string[];
  /** Invalid tokens that are ordinary text, not malformed refs. */
  invalidText: string[];
  /** Range coverage notes for partially off-lineage ranges. */
  rangeNotes: string[];
  /** Entries omitted because they are already live model context. */
  contextOmitted: Set<number>;
  /** An mN alias was requested while this session has no sticky aliases. */
  noAliasesReferenced: boolean;
  /** Valid refs that produced output (memory or non-context entries). */
  visibleCount: number;
  validCount: number;
}

function pageError(page: unknown): string | undefined {
  if (page === undefined) return undefined;
  if (typeof page !== "number" || !Number.isFinite(page) || !Number.isInteger(page) || page < 1) {
    return `page must be a positive integer (1, 2, ...); got ${String(page)}.`;
  }
  return undefined;
}

const searchTextTeaching =
  'Refs accepts only refs; pass search text in query (e.g. query:"#1 please").';

function invalidAll(
  invalid: string[],
  invalidText: string[] = [],
  options: { noAliases?: boolean } = {},
): string {
  const detail = invalid.length > 0 ? ` Invalid refs: ${invalid.join(", ")}.` : "";
  const teaching = invalidText.length > 0 ? ` ${searchTextTeaching}` : "";
  const refForms = options.noAliases
    ? "#123, #123-147, #123:text, #123:path, or a 12-hex memory id"
    : "#123, #123-147, #123:text, #123:path, mN, or a 12-hex memory id";
  return `No valid references.${detail} Use ${refForms}.${teaching}`;
}

function invalidRefsLine(invalid: string[], invalidText: string[] = []): string {
  if (invalid.length === 0) return "";
  const base = `Invalid refs ignored: ${invalid.join(", ")}`;
  return invalidText.length > 0 ? `${base}\n\n${searchTextTeaching}` : base;
}

function clipFullEntry(entry: RenderedEntry, alloc: number): RenderedEntry {
  if (alloc <= 0 || entry.summary.length <= alloc) return entry;
  return {
    ...entry,
    summary: `${clip(entry.summary, alloc)}\n… [entry #${entry.index} truncated — use recall #${entry.index}:text:full for the full body, #${entry.index}:path:full for tool file content]`,
  };
}

function indexMapForAll(sessionFile: string): Map<string, number> {
  const all = loadAllMessages(sessionFile, false);
  const map = new Map<string, number>();
  for (let i = 0; i < all.entryIds.length; i++) {
    const id = all.entryIds[i];
    const index = all.rendered[i]?.index;
    if (id && index !== undefined && !map.has(id)) map.set(id, index);
  }
  return map;
}

function latestDetails(branchEntries: Entry[]): MemoryDetails | undefined {
  for (let i = branchEntries.length - 1; i >= 0; i--) {
    const details = memoryDetailsFromCompaction(branchEntries[i]!);
    if (details) return details;
  }
  return undefined;
}

function retiredReflectionIds(branchEntries: Entry[]): Set<string> {
  const retired = new Set<string>();
  for (const reflection of foldLedger(branchEntries).reflections) {
    for (const id of supersededIds(reflection)) retired.add(id);
  }
  return retired;
}

function formatMemoryBlock(
  memoryId: string,
  branchEntries: Entry[],
  aliasMap: Map<string, string>,
  dropped: Set<string>,
  retired: Set<string>,
  latest: MemoryDetails | undefined,
): ResolvedMemoryBlock | undefined {
  const result = recallMemorySources(branchEntries, memoryId);
  if (result.status === "not_found") return undefined;
  const alias = aliasMap.get(memoryId) ?? memoryId;
  const inLatest = latest
    ? [...latest.observations, ...latest.reflections].some((record) => record.id === memoryId)
    : true;
  const marks: string[] = [];
  if (dropped.has(memoryId)) marks.push("[dropped]");
  if (retired.has(memoryId)) marks.push("[retired]");
  if (latest && !inLatest) marks.push("[not in current summary]");

  const bodyBlocks: string[] = [];
  for (const reflection of result.reflections) {
    bodyBlocks.push(
      `[${alias}]${marks.length ? ` ${marks.join(" ")}` : ""} ${clipBody(reflection.reflection.content, reflection.reflection.id)}`,
    );
  }
  for (const observation of result.observations) {
    const observationAlias = aliasMap.get(observation.observation.id) ?? observation.observation.id;
    const observationMarks: string[] = [];
    if (observation.status === "dropped") observationMarks.push("[dropped]");
    if (
      latest &&
      ![...latest.observations, ...latest.reflections].some(
        (record) => record.id === observation.observation.id,
      )
    ) {
      observationMarks.push("[not in current summary]");
    }
    bodyBlocks.push(
      `[${observationAlias}]${observationMarks.length ? ` ${observationMarks.join(" ")}` : ""} ${observation.observation.timestamp} [${observation.observation.relevance}] ${clipBody(observation.observation.content, observation.observation.id)}`,
    );
  }

  const evidence =
    result.sourceEntries.length > 0
      ? `Sources:\n\n${renderRecallSourceEntries(result.sourceEntries)}`
      : undefined;
  return {
    kind: "memory",
    body: bodyBlocks.join("\n\n"),
    ...(evidence ? { evidence } : {}),
  };
}

async function resolveRefs(
  refs: ParsedRef[],
  invalid: string[],
  invalidText: string[],
  contextIndices: Set<number> | undefined,
  context: RecallServiceContext,
  byIndex: Map<number, EntryAt>,
  aliasById: Map<string, string>,
  branchEntries: Entry[],
  indexByEntryId: Map<string, number>,
): Promise<ResolvedRefs> {
  const scope = new Set<number>();
  const searchScope = new Set<number>();
  const blocks: ResolvedOutputBlock[] = [];
  const entryIndices = new Set<number>();
  const drilldownIndices = new Set<number>();
  const rangeNotes: string[] = [];
  const contextOmitted = new Set<number>();
  const invalidRefs = [...invalid];
  let noAliasesReferenced = false;
  let validCount = 0;
  let visibleCount = 0;
  const dropped = foldLedger(branchEntries).droppedObservationIds;
  const retired = retiredReflectionIds(branchEntries);
  const latest = latestDetails(branchEntries);

  const aliasToId = new Map<string, string>();
  for (const [id, alias] of aliasById) aliasToId.set(alias, id);
  const activeIndices = new Set(byIndex.keys());

  for (const ref of refs) {
    if (ref.kind === "entry") {
      if (!byIndex.has(ref.index)) {
        invalidRefs.push(`#${ref.index} (not on active lineage)`);
        continue;
      }
      validCount++;
      searchScope.add(ref.index);
      if (contextIndices?.has(ref.index)) {
        contextOmitted.add(ref.index);
        continue;
      }
      entryIndices.add(ref.index);
      scope.add(ref.index);
      visibleCount++;
      continue;
    }
    if (ref.kind === "range") {
      const width = ref.end - ref.start + 1;
      const found = [...byIndex.keys()].filter((i) => i >= ref.start && i <= ref.end);
      if (found.length === 0) {
        invalidRefs.push(`${ref.raw} (not on active lineage)`);
        continue;
      }
      const visibleFound = contextIndices
        ? found.filter((index) => !contextIndices.has(index))
        : found;
      for (const index of found) {
        searchScope.add(index);
        if (contextIndices?.has(index)) contextOmitted.add(index);
      }
      for (const index of visibleFound) {
        entryIndices.add(index);
        scope.add(index);
      }
      if (found.length < width) {
        const skipped = width - found.length;
        rangeNotes.push(
          `${ref.raw}: ${found.length} of ${width} entries on the active lineage; ${plural(skipped, "entry", "entries")} skipped (off-lineage).`,
        );
      }
      validCount++;
      if (visibleFound.length > 0) visibleCount++;
      continue;
    }
    if (ref.kind === "drilldown") {
      if (!byIndex.has(ref.index)) {
        invalidRefs.push(`${ref.raw} (not on active lineage)`);
        continue;
      }
      validCount++;
      searchScope.add(ref.index);
      if (contextIndices?.has(ref.index)) {
        contextOmitted.add(ref.index);
        continue;
      }
      const expanded = expandEntryFileDetailed(
        context.sessionFile,
        ref.index,
        ref.pathPattern,
        ref.full,
        ref.offset,
        ref.limit,
        activeIndices,
      );
      blocks.push({
        kind: "drilldown",
        index: ref.index,
        pathPattern: ref.pathPattern,
        expanded,
      });
      drilldownIndices.add(ref.index);
      scope.add(ref.index);
      visibleCount++;
      continue;
    }

    const memoryId = ref.kind === "memory-alias" ? aliasToId.get(ref.alias) : ref.id.toLowerCase();
    if (!memoryId) {
      if (ref.kind === "memory-alias" && aliasToId.size === 0) {
        noAliasesReferenced = true;
        invalidRefs.push(`${ref.raw} (no sticky memory aliases exist in this session)`);
      } else {
        invalidRefs.push(`${ref.raw} (unknown alias)`);
      }
      continue;
    }
    const result = recallMemorySources(branchEntries, memoryId);
    if (result.status === "not_found") {
      invalidRefs.push(`${ref.raw} (not found on active lineage)`);
      continue;
    }
    const block = formatMemoryBlock(memoryId, branchEntries, aliasById, dropped, retired, latest);
    if (block) blocks.push(block);
    const sourceIds = result.observations.flatMap((observation) => observation.sourceEntryIds);
    const sourceIndices = visibleSourceIndices(sourceIds, {
      indexByEntryId,
      lineageEntryIds: context.lineageEntryIds,
    });
    for (const index of sourceIndices) {
      scope.add(index);
      searchScope.add(index);
    }
    validCount++;
    visibleCount++;
  }

  return {
    scope,
    searchScope,
    blocks,
    entryIndices,
    drilldownIndices,
    invalid: invalidRefs,
    invalidText,
    rangeNotes,
    contextOmitted,
    noAliasesReferenced,
    visibleCount,
    validCount,
  };
}

function isDrilldownComplete(expanded: DrillDownResult): boolean {
  const paging = expanded.paging;
  return !!paging && paging.startLine === 0 && paging.shownLines >= paging.totalLines;
}

interface CappedDrilldown {
  index: number;
  block: string;
  complete: boolean;
  coverage?: DrillDownCoverage;
}

function capDrilldown(drilldown: ResolvedDrilldownBlock, maxChars: number): CappedDrilldown {
  if (maxChars <= 0) {
    const complete = isDrilldownComplete(drilldown.expanded);
    return {
      index: drilldown.index,
      block: drilldown.expanded.text,
      complete,
      ...(complete && drilldown.expanded.coverage ? { coverage: drilldown.expanded.coverage } : {}),
    };
  }
  const block = capDrillDownText({
    text: drilldown.expanded.text,
    paging: drilldown.expanded.paging,
    index: drilldown.index,
    pathPattern: drilldown.pathPattern,
    maxChars,
  });
  const complete = isDrilldownComplete(drilldown.expanded) && block === drilldown.expanded.text;
  return {
    index: drilldown.index,
    block,
    complete,
    ...(complete && drilldown.expanded.coverage ? { coverage: drilldown.expanded.coverage } : {}),
  };
}

/** Cap prefix drill-downs so they survive capRecallBlocks alongside the header. */
function capDrilldownsForHeader(
  drilldowns: ResolvedDrilldownBlock[],
  headerLength: number,
  budget: number,
): CappedDrilldown[] {
  if (budget <= 0) return drilldowns.map((drilldown) => capDrilldown(drilldown, 0));
  const capped: CappedDrilldown[] = [];
  let used = headerLength;
  for (const drilldown of drilldowns) {
    const joinCost = capped.length > 0 ? 2 : 0;
    const remaining = budget - used - joinCost;
    if (remaining <= 0) break;
    const rendered = capDrilldown(drilldown, remaining);
    if (!rendered.block) break;
    capped.push(rendered);
    used += joinCost + rendered.block.length;
  }
  return capped;
}

function coverageByEntry(capped: CappedDrilldown[]): Map<number, DrillDownCoverage[]> {
  const map = new Map<number, DrillDownCoverage[]>();
  for (const drilldown of capped) {
    if (!drilldown.complete || !drilldown.coverage) continue;
    const list = map.get(drilldown.index) ?? [];
    list.push(drilldown.coverage);
    map.set(drilldown.index, list);
  }
  return map;
}

function hitCoveredByDrilldowns(
  hit: SearchHit,
  coverage: DrillDownCoverage[] | undefined,
): boolean {
  const matched = hit.matchedBlocks;
  if (!matched || matched.length === 0 || !coverage || coverage.length === 0) return false;
  return matched.every((block) => {
    if (block.toolCall) {
      if (!block.path) return false;
      return coverage.some((entry) => entry.kind === "file" && entry.path === block.path);
    }
    return coverage.some((entry) => entry.kind === "text");
  });
}

function drilldownsFromBlocks(refs: ResolvedRefs): ResolvedDrilldownBlock[] {
  return refs.blocks.filter((block): block is ResolvedDrilldownBlock => block.kind === "drilldown");
}

function renderSearchPage(options: {
  header: string;
  query: string;
  page: number;
  totalPages: number;
  drilldowns: ResolvedDrilldownBlock[];
  pageHits: SearchHit[];
  branchEntries: Entry[];
  baseFooter: string;
  fullFooter: string;
  nextPageContinuation: string;
  maxChars: number;
}): string {
  const cappedDrilldowns = capDrilldownsForHeader(
    options.drilldowns,
    options.header.length,
    options.maxChars,
  );
  const coverage = coverageByEntry(cappedDrilldowns);
  const suppressedHits: SearchHit[] = [];
  const visibleHits: SearchHit[] = [];
  for (const hit of options.pageHits) {
    if (hitCoveredByDrilldowns(hit, coverage.get(hit.index))) suppressedHits.push(hit);
    else visibleHits.push(hit);
  }
  const suppressedNote =
    suppressedHits.length > 0
      ? `--- ${plural(suppressedHits.length, "hit", "hits")} shown as drill-down above: ${suppressedHits.map((hit) => `#${hit.index}`).join(", ")} ---`
      : "";
  const prefixBlocks = cappedDrilldowns.map((drilldown) => drilldown.block);
  const entryBlocks = [
    ...prefixBlocks,
    ...visibleHits.map((hit) => formatRecallEntry(hit, options.query)),
  ];
  const probe = capRecallBlocks({
    header: options.header,
    entryBlocks,
    budget: options.maxChars,
  });
  const keptEntries = entryBlocks.length - probe.omittedEntries;
  const keptHits = Math.max(0, keptEntries - prefixBlocks.length);
  const omittedHits = probe.omittedEntries > 0 ? visibleHits.slice(keptHits) : [];
  const omittedContinuation =
    omittedHits.length > 0
      ? `Use refs:"${formatAnchorIndices(omittedHits.map((hit) => hit.index))}" to open the omitted hits${options.page < options.totalPages ? ` (page:${options.page + 1} would skip them)` : ""}.`
      : "";
  const continuation =
    omittedContinuation || (options.page < options.totalPages ? options.nextPageContinuation : "");
  const footer = omittedHits.length > 0 ? options.baseFooter : options.fullFooter;
  const related = relatedBlock(options.branchEntries, visibleHits);
  const tailBlocks = [suppressedNote, footer, related].filter((block): block is string =>
    Boolean(block),
  );
  return capRecallBlocks({
    header: options.header,
    entryBlocks,
    tailBlocks,
    budget: options.maxChars,
    continuation,
  }).text;
}

function runIndices(indices: Iterable<number>): Array<[number, number]> {
  const sorted = [...new Set(indices)].sort((a, b) => a - b);
  const runs: Array<[number, number]> = [];
  for (const index of sorted) {
    const last = runs[runs.length - 1];
    if (last && index === last[1] + 1) last[1] = index;
    else runs.push([index, index]);
  }
  return runs;
}

function largeRangeNote(indices: Iterable<number>): string | undefined {
  const run = runIndices(indices).find(([start, end]) => end - start + 1 > LARGE_RUN_THRESHOLD);
  if (!run) return undefined;
  const count = run[1] - run[0] + 1;
  return `Large source range: ${plural(count, "entry", "entries")}; use refs+query to search within it, or page 10 at a time.`;
}

function scopeHeader(scope: Set<number>, notes: string[] = []): string {
  const header = `Scope: ${formatAnchorIndices([...scope]) || "(no visible entries)"} (${plural(scope.size, "entry", "entries")})`;
  return notes.length > 0 ? `${header}\n${notes.join("\n")}` : header;
}

const RECALL_TOOL_NAME = "recall";

/** Recall output is derived context, not session history worth re-reading. */
function isRecallNoise(message: Message | undefined): boolean {
  if (!message) return false;
  const role = (message as { role?: unknown }).role;
  if (role === "toolResult") {
    const toolName = (message as { toolName?: unknown }).toolName;
    return typeof toolName === "string" && toolName.toLowerCase() === RECALL_TOOL_NAME;
  }
  if (role !== "assistant" || !Array.isArray(message.content)) return false;
  let hasText = false;
  let hasRecallCall = false;
  let hasOtherCall = false;
  for (const part of message.content) {
    if (!part || typeof part !== "object") continue;
    const type = (part as { type?: unknown }).type;
    if (type === "text") {
      const text = (part as { text?: unknown }).text;
      if (typeof text === "string" && text.trim()) hasText = true;
    } else if (type === "toolCall") {
      const name = (part as { name?: unknown }).name;
      if (typeof name === "string" && name.toLowerCase() === RECALL_TOOL_NAME) hasRecallCall = true;
      else hasOtherCall = true;
    }
  }
  return hasRecallCall && !hasText && !hasOtherCall;
}

function searchPage(
  hits: SearchHit[],
  page: number,
  query: string,
  truncated: boolean,
  totalBeforeCap: number,
  scanned: number,
  terms: string[],
  scope?: Set<number>,
  fallback = false,
  scopeNotes: string[] = [],
): string {
  const totalPages = Math.ceil(hits.length / SEARCH_PAGE_SIZE);
  const capNote = truncated ? ` — showing ${hits.length} of ${totalBeforeCap} matches` : "";
  const scannedNote = plural(scanned, "entry", "entries");
  const termsNote = terms.length > 1 ? `, OR terms: ${terms.join(", ")}` : "";
  const count = `${plural(hits.length, "match", "matches")}${capNote} in ${scannedNote}${termsNote}`;
  const header =
    totalPages > 1
      ? `Page ${page}/${totalPages} (${count}) for "${query}":`
      : `${count} for "${query}":`;
  const prefix = scope && page === 1 ? `${scopeHeader(scope, scopeNotes)}\n\n` : "";
  const fallbackNote =
    fallback && page === 1
      ? "No matches within the referenced scope; showing global results.\n\n"
      : "";
  return `${prefix}${fallbackNote}${header}`;
}

/** Fork: see `literalFallback` in search-entries.ts. */
const LITERAL_FALLBACK_NOTE =
  "The pattern is too long, or too slow to match on this session; searched as literal text.";

function relatedBlock(branchEntries: Entry[], hits: SearchHit[]): string | undefined {
  const ids = hits.map((hit) => hit.id).filter(Boolean);
  if (ids.length === 0) return undefined;
  try {
    const observations = findObservationsForEntryIds(branchEntries, ids);
    const reflections = findReflectionsForEntryIds(branchEntries, ids);
    if (observations.length === 0 && reflections.length === 0) return undefined;
    return formatRelatedObservations(observations, reflections);
  } catch {
    return undefined;
  }
}

function fitBlocks(
  header: string,
  blocks: string[],
  tail: string[],
  budget: number,
): { text: string; kept: number; omitted: number } {
  if (budget <= 0) {
    return {
      text: [header, ...blocks, ...tail].filter(Boolean).join("\n\n"),
      kept: blocks.length,
      omitted: 0,
    };
  }
  let total = header.length;
  const kept: string[] = [];
  for (const block of blocks) {
    const cost = block.length + (kept.length > 0 ? 2 : 0);
    if (total + cost > budget) break;
    kept.push(block);
    total += cost;
  }
  const keptTail: string[] = [];
  for (const block of tail) {
    const cost = block.length + (kept.length + keptTail.length > 0 ? 2 : 0);
    if (total + cost > budget) break;
    keptTail.push(block);
    total += cost;
  }
  return {
    text: [header, ...kept, ...keptTail].filter(Boolean).join("\n\n"),
    kept: kept.length,
    omitted: blocks.length - kept.length,
  };
}

function touchedPageLayout(
  touched: TouchedFile[],
  budget: number,
  teaching: string,
  pageHeader: (page: number) => string,
): { starts: number[]; kept: number[] } {
  const starts: number[] = [];
  const kept: number[] = [];
  let start = 0;
  while (start < touched.length) {
    const header = pageHeader(starts.length + 1);
    const fitted = fitBlocks(
      header,
      touched.slice(start).map(formatTouchedFile),
      [teaching],
      budget,
    );
    starts.push(start);
    kept.push(fitted.kept);
    if (fitted.kept === 0) break;
    start += fitted.kept;
  }
  return { starts, kept };
}

function formatTouchedAggregate(
  touched: TouchedFile[],
  page: number,
  budget: number,
  prefix: string,
  emptyMessage = "No file operations found in session history.",
): string {
  if (touched.length === 0) {
    return `${prefix}${emptyMessage}`;
  }
  const teaching =
    "Search again with an additional query term to search write/edit content for these files. Only write/edit tool calls are tracked; bash-applied changes are not.";
  const pageHeader = (current: number): string =>
    current === 1
      ? `${prefix}${plural(touched.length, "file", "files")} touched:`
      : `Page ${current} (${plural(touched.length, "file", "files")} touched):`;
  const layout = touchedPageLayout(touched, budget, teaching, pageHeader);
  const totalPages = Math.max(1, layout.kept.filter((count) => count > 0).length);
  if (page > totalPages) {
    return `Page ${page} is outside the available range 1-${totalPages} (${plural(touched.length, "file", "files")} touched). Use a page between 1 and ${totalPages}.`;
  }
  const start = layout.starts[page - 1] ?? 0;
  const fitted = fitBlocks(
    pageHeader(page),
    touched.slice(start).map(formatTouchedFile),
    [teaching],
    budget,
  );
  const recovery = "Increase recallResponseMaxChars or narrow the scope with refs.";
  if (fitted.kept === 0) {
    const note = `--- No file row fits within the ${budget}-character recall budget. ${recovery} ---`;
    return [fitted.text, note].filter(Boolean).join("\n\n");
  }
  const omitted = Math.max(0, touched.length - start - fitted.kept);
  const nextCanFit = (layout.kept[page] ?? 0) > 0;
  const footer =
    omitted > 0
      ? nextCanFit
        ? `--- ${plural(omitted, "more file omitted", "more files omitted")}; use page:${page + 1} to continue at the first omitted file ---`
        : `--- ${plural(omitted, "more file omitted", "more files omitted")}; the next file does not fit the response budget — ${recovery} ---`
      : "";
  return [fitted.text, footer].filter(Boolean).join("\n\n");
}

async function globalSearch(
  query: string,
  page: number,
  source: RecallSource,
  byIndex: Map<number, EntryAt>,
  rendered: RenderedEntry[],
  rawMessages: Message[],
  branchEntries: Entry[],
  maxChars: number,
  contextIndices?: Set<number>,
  scope?: Set<number>,
  fallback = false,
  drilldowns: ResolvedDrilldownBlock[] = [],
  scopeNotes: string[] = [],
  literalTerms = false,
): Promise<string> {
  void byIndex;
  const result = searchEntriesDetailed(
    rendered,
    rawMessages,
    query,
    {
      cap: Number.POSITIVE_INFINITY,
      ...(contextIndices ? { floorExcludeIndices: contextIndices } : {}),
      literalTerms,
    },
    source === "file" ? "file" : undefined,
  );
  const contextHits = contextIndices
    ? result.hits.filter((hit) => contextIndices.has(hit.index))
    : [];
  const hits = contextIndices
    ? result.hits.filter((hit) => !contextIndices.has(hit.index))
    : result.hits;
  if (hits.length === 0 && contextHits.length > 0) {
    return contextOnlyMessage(
      contextHits.map((hit) => hit.index),
      "matches",
    );
  }
  const totalPages = Math.ceil(hits.length / SEARCH_PAGE_SIZE);
  if (hits.length > 0 && page > totalPages) {
    return `Page ${page} is outside the available range 1-${totalPages} (${plural(hits.length, "match", "matches")}). Use a page between 1 and ${totalPages}.`;
  }
  if (hits.length === 0) {
    const literalNote = result.literalFallback ? ` ${LITERAL_FALLBACK_NOTE}` : "";
    if (scope) {
      return source === "file"
        ? `No matches within refs or in write/edit content for "${query}".${literalNote}`
        : `No matches within refs or globally for "${query}".${literalNote}`;
    }
    return source === "file"
      ? `No matches for "${query}" in write/edit content.${literalNote}`
      : `No matches for "${query}" in session history.${literalNote}`;
  }
  const pageHits = hits.slice((page - 1) * SEARCH_PAGE_SIZE, page * SEARCH_PAGE_SIZE);
  const header = [
    searchPage(
      hits,
      page,
      query,
      false,
      hits.length,
      result.scanned,
      result.terms,
      scope,
      fallback,
      scopeNotes,
    ),
    contextOmittedNote(
      contextHits.map((hit) => hit.index),
      "matches",
    ),
    result.literalFallback ? LITERAL_FALLBACK_NOTE : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return renderSearchPage({
    header,
    query,
    page,
    totalPages,
    drilldowns,
    pageHits,
    branchEntries,
    baseFooter: "",
    fullFooter:
      page < totalPages
        ? `--- ${plural(hits.length, "match", "matches")}${scope ? " globally" : ""}; use page:${page + 1} for more ---`
        : "",
    nextPageContinuation: `Use page:${page + 1} for more results`,
    maxChars,
  });
}

async function scopedSearch(
  query: string,
  page: number,
  source: RecallSource,
  refs: ResolvedRefs,
  byIndex: Map<number, EntryAt>,
  rendered: RenderedEntry[],
  rawMessages: Message[],
  branchEntries: Entry[],
  maxChars: number,
  contextIndices?: Set<number>,
): Promise<string> {
  const scoped: EntryAt[] = [];
  for (const entry of rendered) {
    const at = byIndex.get(entry.index);
    if (at && refs.searchScope.has(entry.index)) scoped.push(at);
  }
  const scopedResult = searchEntriesDetailed(
    scoped.map((at) => at.entry),
    scoped.map((at) => at.message),
    query,
    {
      cap: Number.POSITIVE_INFINITY,
      ...(contextIndices ? { floorExcludeIndices: contextIndices } : {}),
    },
    source === "file" ? "file" : undefined,
  );
  const drilldowns = drilldownsFromBlocks(refs);
  if (scopedResult.hits.length === 0) {
    return globalSearch(
      query,
      page,
      source,
      byIndex,
      rendered,
      rawMessages,
      branchEntries,
      maxChars,
      contextIndices,
      refs.scope.size > 0 ? refs.scope : refs.searchScope,
      true,
      drilldowns,
      [...refs.rangeNotes, contextOmittedNote(refs.contextOmitted, "refs")].filter(Boolean),
      scopedResult.literalFallback === true,
    );
  }

  const contextHits = contextIndices
    ? scopedResult.hits.filter((hit) => contextIndices.has(hit.index))
    : [];
  const scopedHits = contextIndices
    ? scopedResult.hits.filter((hit) => !contextIndices.has(hit.index))
    : scopedResult.hits;
  if (scopedHits.length === 0 && contextHits.length > 0) {
    if (refs.scope.size === 0) {
      return contextOnlyMessage(
        refs.contextOmitted.size > 0 ? refs.contextOmitted : contextHits.map((hit) => hit.index),
        "refs",
      );
    }
    return contextOnlyMessage(
      contextHits.map((hit) => hit.index),
      "matches",
    );
  }

  const totalPages = Math.ceil(scopedHits.length / SEARCH_PAGE_SIZE);
  if (page > totalPages) {
    return `Page ${page} exceeds ${totalPages} scoped pages; drop refs to search globally.`;
  }
  const pageHits = scopedHits.slice((page - 1) * SEARCH_PAGE_SIZE, page * SEARCH_PAGE_SIZE);
  const scopeNotes = [...refs.rangeNotes, contextOmittedNote(refs.contextOmitted, "refs")].filter(
    Boolean,
  );
  const matchContextOmitted = contextHits
    .map((hit) => hit.index)
    .filter((index) => !refs.contextOmitted.has(index));
  const header = [
    searchPage(
      scopedHits,
      page,
      query,
      false,
      scopedHits.length,
      scopedResult.scanned,
      scopedResult.terms,
      refs.scope,
      false,
      scopeNotes,
    ),
    contextOmittedNote(matchContextOmitted, "matches"),
    scopedResult.literalFallback ? LITERAL_FALLBACK_NOTE : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const baseFooter = `--- ${plural(scopedHits.length, "match", "matches")} within refs; drop refs to search globally.`;
  const fullFooter = baseFooter + (page < totalPages ? ` Use page:${page + 1} for more.` : "");
  return renderSearchPage({
    header,
    query,
    page,
    totalPages,
    drilldowns,
    pageHits,
    branchEntries,
    baseFooter,
    fullFooter,
    nextPageContinuation: `Use page:${page + 1} for more scoped results`,
    maxChars,
  });
}

type RefsPageItem =
  | { kind: "memory"; body: string; evidence?: string }
  | { kind: "drilldown"; drilldown: ResolvedDrilldownBlock }
  | { kind: "entry"; index: number };

function refsOnly(
  context: RecallServiceContext,
  page: number,
  refs: ResolvedRefs,
  byIndex: Map<number, EntryAt>,
  maxChars: number,
): string {
  if (refs.validCount === 0) return invalidAll(refs.invalid, refs.invalidText);
  const entries = [...refs.entryIndices]
    .filter((index) => !refs.drilldownIndices.has(index))
    .sort((a, b) => a - b);
  const items: RefsPageItem[] = [
    ...refs.blocks.map((block): RefsPageItem =>
      block.kind === "memory"
        ? {
            kind: "memory",
            body: block.body,
            ...(block.evidence ? { evidence: block.evidence } : {}),
          }
        : { kind: "drilldown", drilldown: block },
    ),
    ...entries.map((index) => ({ kind: "entry" as const, index })),
  ];
  const singleDrilldown =
    items.length === 1 && items[0]?.kind === "drilldown" ? items[0].drilldown : undefined;
  if (singleDrilldown) {
    if (page > 1) {
      return `Page ${page} is outside the available range 1-1 (${plural(items.length, "ref item", "ref items")}). Use page 1.`;
    }
    const prefix = [
      invalidRefsLine(refs.invalid, refs.invalidText),
      contextOmittedNote(refs.contextOmitted, "refs"),
    ]
      .filter(Boolean)
      .join("\n\n");
    if (maxChars <= 0) {
      const block = capDrilldown(singleDrilldown, 0).block;
      return prefix ? `${prefix}\n\n${block}` : block;
    }
    const remaining = maxChars - (prefix ? prefix.length + 2 : 0);
    if (remaining <= 0) return clip(prefix || "Recall response budget too small.", maxChars);
    const block = capDrilldown(singleDrilldown, remaining).block;
    const text = prefix ? `${prefix}\n\n${block}` : block;
    return text.length <= maxChars ? text : clip(text, maxChars);
  }
  const totalPages = Math.max(1, Math.ceil(items.length / REF_PAGE_SIZE));
  if (page > totalPages) {
    return `Page ${page} is outside the available range 1-${totalPages} (${plural(items.length, "ref item", "ref items")}). Use a page between 1 and ${totalPages}.`;
  }
  const pageItems = items.slice((page - 1) * REF_PAGE_SIZE, page * REF_PAGE_SIZE);
  const entryItems = pageItems.filter(
    (item): item is { kind: "entry"; index: number } => item.kind === "entry",
  );
  const full =
    entryItems.length > 0
      ? loadAllMessages(context.sessionFile, true, context.lineageEntryIds)
      : undefined;
  const fullByIndex = full
    ? new Map(full.rendered.map((entry) => [entry.index, entry]))
    : undefined;
  const inlineBudget = Math.min(
    maxChars,
    entryItems.length > 1 ? REF_MULTI_ENTRY_BUDGET : REF_SINGLE_ENTRY_BUDGET,
  );
  const alloc = entryItems.length > 0 ? expandAllocation(entryItems.length, inlineBudget) : 0;
  const preparedBlocks = pageItems.map((item): string | undefined => {
    if (item.kind === "memory") return item.body;
    if (item.kind === "drilldown") return undefined;
    const entry = fullByIndex?.get(item.index) ?? byIndex.get(item.index)?.entry;
    return entry
      ? formatRecallEntry(clipFullEntry(entry, alloc))
      : `#${item.index} is not available.`;
  });
  const invalidLine = invalidRefsLine(refs.invalid, refs.invalidText);
  const contextNote = contextOmittedNote(refs.contextOmitted, "refs");
  const note = largeRangeNote(refs.entryIndices);
  const header = [
    invalidLine,
    ...refs.rangeNotes,
    contextNote,
    note,
    totalPages > 1
      ? `Refs (page ${page}/${totalPages}, ${plural(items.length, "item", "items")}):`
      : `Refs (${plural(items.length, "item", "items")}):`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const blocks: string[] = [];
  const keptItems: RefsPageItem[] = [];
  let used = header.length;
  let breakIndex = pageItems.length;
  let breakBlock = " ";
  for (let index = 0; index < pageItems.length; index++) {
    const item = pageItems[index]!;
    const joinCost = blocks.length > 0 ? 2 : 0;
    const remaining = maxChars > 0 ? maxChars - used - joinCost : Number.POSITIVE_INFINITY;
    if (maxChars > 0 && remaining <= 0) {
      breakIndex = index;
      breakBlock =
        item.kind === "drilldown" ? item.drilldown.expanded.text : (preparedBlocks[index] ?? " ");
      break;
    }
    if (item.kind === "drilldown") {
      if (maxChars > 0 && remaining <= 0) {
        breakIndex = index;
        breakBlock = item.drilldown.expanded.text;
        break;
      }
      const rendered = capDrilldown(item.drilldown, maxChars > 0 ? remaining : 0);
      if (!rendered.block) {
        breakIndex = index;
        breakBlock = item.drilldown.expanded.text;
        break;
      }
      blocks.push(rendered.block);
      keptItems.push(item);
      used += joinCost + rendered.block.length;
      continue;
    }
    const block = preparedBlocks[index] ?? "";
    if (maxChars > 0 && (remaining <= 0 || block.length > remaining)) {
      breakIndex = index;
      breakBlock = block || " ";
      break;
    }
    blocks.push(block);
    keptItems.push(item);
    used += joinCost + block.length;
  }
  const allBlocks = [...blocks];
  if (breakIndex < pageItems.length) {
    allBlocks.push(breakBlock || " ");
    for (let index = breakIndex + 1; index < pageItems.length; index++) allBlocks.push(" ");
  }
  const evidenceBlocks = keptItems.flatMap((item) =>
    item.kind === "memory" && item.evidence ? [item.evidence] : [],
  );
  const capped = capRecallBlocks({
    header,
    entryBlocks: allBlocks,
    tailBlocks: evidenceBlocks,
    budget: maxChars,
  });
  if (capped.omittedEntries > 0) {
    const omittedItems = pageItems.slice(keptItems.length);
    const omittedEntryIndices = omittedItems
      .filter((item): item is { kind: "entry"; index: number } => item.kind === "entry")
      .map((item) => item.index);
    const firstOmittedItem = omittedItems[0];
    const continuation =
      firstOmittedItem?.kind === "entry" && omittedEntryIndices.length > 0
        ? `Use refs:"${formatAnchorIndices(omittedEntryIndices)}" to open the omitted entries${page < totalPages ? ` (page:${page + 1} would skip them)` : ""}.`
        : "Use a narrower refs request; the next page would skip the omitted blocks.";
    return capRecallBlocks({
      header,
      entryBlocks: allBlocks,
      tailBlocks: evidenceBlocks,
      budget: maxChars,
      continuation,
    }).text;
  }
  const footer = page < totalPages ? `--- Use page:${page + 1} for more refs ---` : "";
  return [capped.text, footer].filter(Boolean).join("\n\n");
}

export async function runRecall(
  request: RecallRequest,
  context: RecallServiceContext,
): Promise<string> {
  const maxChars = context.maxChars ?? DEFAULT_RECALL_RESPONSE_MAX_CHARS;
  const source: RecallSource =
    typeof request.source === "string" && request.source.toLowerCase() === "file" ? "file" : "all";
  const pageFailure = pageError(request.page);
  if (pageFailure) return pageFailure;
  const page = request.page ?? 1;

  const leading = parseLeadingRefs(request.query?.trim() ?? "");
  const structured = request.refs
    ? parseRefsInput(request.refs)
    : { refs: [], invalid: [], invalidText: [] };
  const refs = [...structured.refs, ...leading.refs];
  const invalid = [...structured.invalid, ...leading.invalid];
  const invalidText = structured.invalidText;
  const query = leading.query;

  if (refs.length === 0 && invalid.length > 0) {
    return invalidAll(invalid, invalidText);
  }

  const { rendered, rawMessages } = loadAllMessages(
    context.sessionFile,
    false,
    context.lineageEntryIds,
  );
  const byIndex = new Map<number, EntryAt>();
  for (let i = 0; i < rendered.length; i++) {
    const entry = rendered[i]!;
    const message = rawMessages[i];
    if (message) byIndex.set(entry.index, { entry, message });
  }

  const branchEntries = context.branchEntries;
  const aliasMap = buildAliasMap(branchEntries);
  const indexByEntryId = indexMapForAll(context.sessionFile);
  const contextIndices = contextIndicesFromEntryIds(context.contextWindow, indexByEntryId);

  const resolved = await resolveRefs(
    refs,
    invalid,
    invalidText,
    contextIndices,
    context,
    byIndex,
    new Map(aliasMap.byId),
    branchEntries,
    indexByEntryId,
  );

  if (refs.length > 0 && resolved.validCount === 0) {
    return invalidAll(resolved.invalid, resolved.invalidText, {
      noAliases: resolved.noAliasesReferenced,
    });
  }
  if (
    !query &&
    refs.length > 0 &&
    resolved.visibleCount === 0 &&
    resolved.contextOmitted.size > 0
  ) {
    const invalid = invalidRefsLine(resolved.invalid, resolved.invalidText);
    const teaching = contextOnlyMessage(resolved.contextOmitted, "refs");
    return invalid ? `${invalid}\n\n${teaching}` : teaching;
  }

  // Refs-only output: memory/drill-down blocks first, then exact entries.
  if (!query) {
    if (source === "file") {
      const allTouched = getTouchedFiles(rawMessages, rendered);
      const touched =
        refs.length > 0
          ? allTouched
              .map((file) => ({
                ...file,
                entries: file.entries.filter((touch) => resolved.scope.has(touch.index)),
              }))
              .filter((file) => file.entries.length > 0)
          : allTouched;
      const prefixParts = [
        resolved.scope.size > 0 ? scopeHeader(resolved.scope, resolved.rangeNotes) : "",
        invalidRefsLine(resolved.invalid, resolved.invalidText),
        contextOmittedNote(resolved.contextOmitted, "refs"),
      ].filter(Boolean);
      return formatTouchedAggregate(
        touched,
        page,
        maxChars,
        prefixParts.length ? `${prefixParts.join("\n\n")}\n\n` : "",
        refs.length > 0 ? "No file operations found in the referenced scope." : undefined,
      );
    }
    if (refs.length > 0) {
      return refsOnly(context, page, resolved, byIndex, maxChars);
    }
    const recentEntries = rendered.filter((_entry, index) => !isRecallNoise(rawMessages[index]));
    const recentTotalPages = Math.max(1, Math.ceil(recentEntries.length / DEFAULT_RECENT));
    if (page > recentTotalPages) {
      return `Page ${page} is outside the available range 1-${recentTotalPages} (${plural(recentEntries.length, "entry", "entries")}). Use a page between 1 and ${recentTotalPages}.`;
    }
    const end = recentEntries.length - (page - 1) * DEFAULT_RECENT;
    const start = Math.max(0, end - DEFAULT_RECENT);
    const recentWindow = recentEntries.slice(start, end);
    const recent = recentWindow.map((entry) => formatRecallEntry(entry));
    const header =
      recentTotalPages > 1
        ? `Session history (page ${page}/${recentTotalPages}, ${plural(recent.length, "entry", "entries")}):`
        : `Session history (${plural(recent.length, "entry", "entries")}):`;
    const footer = page < recentTotalPages ? `--- Use page:${page + 1} for older entries ---` : "";
    const probe = capRecallBlocks({ header, entryBlocks: recent, budget: maxChars });
    if (probe.omittedEntries > 0) {
      const kept = recent.length - probe.omittedEntries;
      const omittedIndices = recentWindow.slice(kept).map((entry) => entry.index);
      const continuation = `Use refs:"${formatAnchorIndices(omittedIndices)}" to open the omitted entries${page < recentTotalPages ? ` (page:${page + 1} would skip them)` : ""}.`;
      return capRecallBlocks({
        header,
        entryBlocks: recent,
        budget: maxChars,
        continuation,
      }).text;
    }
    const capped = capRecallBlocks({
      header,
      entryBlocks: recent,
      tailBlocks: footer ? [footer] : undefined,
      budget: maxChars,
      continuation:
        page < recentTotalPages
          ? `Use page:${page + 1} for older entries`
          : "Refine the query or use refs for specific entries",
    });
    return capped.text;
  }

  // Query-only search.
  if (refs.length === 0) {
    return globalSearch(
      query,
      page,
      source,
      byIndex,
      rendered,
      rawMessages,
      branchEntries,
      maxChars,
      contextIndices,
    );
  }

  const scoped = await scopedSearch(
    query,
    page,
    source,
    resolved,
    byIndex,
    rendered,
    rawMessages,
    branchEntries,
    maxChars,
    contextIndices,
  );
  if (resolved.invalid.length > 0) {
    return `${invalidRefsLine(resolved.invalid, resolved.invalidText)}\n\n${scoped}`;
  }
  return scoped;
}
