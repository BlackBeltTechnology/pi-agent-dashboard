/**
 * Pure index-drift checker for the settings search index (no DOM). The rendered drift guard
 * (`settings-index-drift.test.ts`) collects the field rows of every built-in Settings page and hands
 * them here; `index-drift-check.test.ts` feeds synthetic rows to pin each rule.
 * See change: settings-search-coverage (design D1, spec "Index coverage is enforced by a test").
 */
import type { SearchEntry } from "../settings-index-data.js";

/** One `data-field-row` element as rendered. */
export interface RenderedRow {
  /** `data-testid`; undefined when the row carries none. */
  id?: string;
  /** Rendered English label (`aria-label`). */
  label: string;
  /** Option labels the row renders (`<option>` text, `role="radio"` names). */
  options: string[];
  /** `data-block-title` of the enclosing collapsible block; undefined outside any block. */
  block?: string;
}

/** Everything collected from one rail page. */
export interface PageRows {
  page: string;
  rows: RenderedRow[];
  /** Every `data-testid` present on the page (an entry may point at an ItemRow or card). */
  testIds: ReadonlySet<string>;
  /** Set when expanding the page's blocks did not converge. */
  expandError?: string;
}

/** Named exception lists, each id → reason. */
export interface DriftLists {
  /** Entry rendered only under another configuration; asserted NOT rendered so the list cannot rot. */
  RENDERED_ONLY_WHEN: Readonly<Record<string, string>>;
  /** Entry with no static row (e.g. a provider key added at runtime). */
  NO_STATIC_ROW: Readonly<Record<string, string>>;
  /** Row whose options come from data; its options are not compared. */
  DYNAMIC_OPTIONS: Readonly<Record<string, string>>;
  /** Rail page that legitimately renders no field row. */
  PAGES_WITHOUT_FIELD_ROWS: Readonly<Record<string, string>>;
}

export type DriftRule =
  | "no-test-id"
  | "no-entry"
  | "label"
  | "option"
  | "block"
  | "orphan"
  | "stale-exception"
  | "empty-page"
  | "expand";

export interface Offender {
  page: string;
  rule: DriftRule;
  id?: string;
  label?: string;
  detail: string;
}

const skipOrphanCheck = (e: SearchEntry) => e.page === "setup" || e.id.startsWith("plugin-") || e.id.startsWith("embedded-plugin-");

/** Every way the index disagrees with the rendered pages; `[]` when it matches. */
export function checkIndexDrift(pages: ReadonlyArray<PageRows>, entries: ReadonlyArray<SearchEntry>, lists: DriftLists): Offender[] {
  const out: Offender[] = [];
  const byId = new Map(entries.map((e) => [e.id, e]));
  for (const p of pages) {
    if (p.expandError) out.push({ page: p.page, rule: "expand", detail: p.expandError });
    if (p.rows.length === 0 && !(p.page in lists.PAGES_WITHOUT_FIELD_ROWS)) {
      out.push({ page: p.page, rule: "empty-page", detail: `page "${p.page}" renders no field row` });
    }
    for (const r of p.rows) {
      if (!r.id) {
        out.push({ page: p.page, rule: "no-test-id", label: r.label, detail: `row "${r.label}" on "${p.page}" has no test id` });
        continue;
      }
      const e = byId.get(r.id);
      if (!e || e.page !== p.page) {
        out.push({ page: p.page, rule: "no-entry", id: r.id, label: r.label, detail: `row ${r.id} ("${r.label}") on "${p.page}" has no index entry` });
        continue;
      }
      if (r.label !== e.label && !e.altLabels?.includes(r.label)) {
        out.push({ page: p.page, rule: "label", id: r.id, label: r.label, detail: `row ${r.id} renders "${r.label}", index says "${e.label}"` });
      }
      if (!(r.id in lists.DYNAMIC_OPTIONS)) {
        for (const o of r.options) {
          if (!e.options?.includes(o)) out.push({ page: p.page, rule: "option", id: r.id, label: r.label, detail: `row ${r.id} renders option "${o}" not in its index entry` });
        }
      }
      if (r.block !== e.block) {
        out.push({ page: p.page, rule: "block", id: r.id, label: r.label, detail: `row ${r.id} ("${r.label}") renders in block "${r.block ?? "(none)"}", index says "${e.block ?? "(none)"}"` });
      }
    }
    for (const e of entries) {
      if (e.page !== p.page || skipOrphanCheck(e)) continue;
      const rendered = p.testIds.has(e.id);
      if (e.id in lists.RENDERED_ONLY_WHEN) {
        if (rendered) out.push({ page: p.page, rule: "stale-exception", id: e.id, detail: `${e.id} is listed as rendered only when ${lists.RENDERED_ONLY_WHEN[e.id]}, but it is rendered` });
      } else if (!rendered && !(e.id in lists.NO_STATIC_ROW)) {
        out.push({ page: p.page, rule: "orphan", id: e.id, detail: `index entry ${e.id} points at nothing on "${p.page}"` });
      }
    }
  }
  return out;
}
