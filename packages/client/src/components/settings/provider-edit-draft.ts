/**
 * Pure helpers for the provider Edit dialog's draft: the `Name: value`
 * headers text, positive-integer model fields, per-model override access on a
 * block, copy ids. No React, no fetch.
 *
 * See change: add-provider-advanced-settings (D1, D7).
 */

import type { ProviderBlock, ProviderModelOverride } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";

/** Deep copy of plain JSON data (a block). */
export function cloneBlock<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? {})) as T;
}

export function blocksEqual(a: ProviderBlock, b: ProviderBlock): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// ── Headers ──────────────────────────────────────────────────────────────────

export function formatHeaders(headers: Record<string, string> | undefined): string {
  return Object.entries(headers ?? {}).map(([k, v]) => `${k}: ${v}`).join("\n");
}

export interface HeadersParse {
  headers: Record<string, string>;
  /** Names the first offending line; `null` when every line is valid. */
  error: string | null;
}

/** One `Name: value` per line; blank lines skipped; a missing colon, empty value or case-insensitive duplicate name is an error. */
export function parseHeaders(text: string): HeadersParse {
  const headers: Record<string, string> = {};
  const seen = new Set<string>();
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, "");
    if (line.trim() === "") continue;
    const n = i + 1;
    const colon = line.indexOf(":");
    const name = colon > 0 ? line.slice(0, colon).trim() : "";
    if (!name) {
      return { headers, error: i18nT("providerAdvanced.headers.noColon", { line: n }, `Line ${n}: write the header as Name: value.`) };
    }
    const value = line.slice(colon + 1).trim();
    if (value === "") {
      return { headers, error: i18nT("providerAdvanced.headers.emptyValue", { line: n, name }, `Line ${n}: ${name} has no value.`) };
    }
    const key = name.toLowerCase();
    if (seen.has(key)) {
      return { headers, error: i18nT("providerAdvanced.headers.duplicate", { line: n, name }, `Line ${n}: ${name} is already set.`) };
    }
    seen.add(key);
    headers[name] = value;
  }
  return { headers, error: null };
}

// ── Model numbers ────────────────────────────────────────────────────────────

/** `""` → `undefined` (remove the key); a positive integer → number; anything else → `"invalid"`. */
export function parsePositiveInt(text: string): number | undefined | "invalid" {
  const v = text.trim();
  if (v === "") return undefined;
  return /^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : "invalid";
}

// ── Models inside a block ────────────────────────────────────────────────────

/** The object that holds a model's settings: its `models[]` entry, else `modelOverrides[id]`. */
export function modelSettings(block: ProviderBlock, id: string): ProviderModelOverride | undefined {
  return block.models?.find((m) => m.id === id) ?? block.modelOverrides?.[id];
}

/** Every model id the block mentions (added models first, then overrides). */
export function blockModelIds(block: ProviderBlock): string[] {
  return [...new Set([...(block.models ?? []).map((m) => m.id), ...Object.keys(block.modelOverrides ?? {})])];
}

/** New block with `patch` applied to model `id` (`undefined` value removes the key; empty override objects vanish). */
export function patchModel(block: ProviderBlock, id: string, patch: Record<string, unknown>): ProviderBlock {
  const next = cloneBlock(block);
  const added = next.models?.find((m) => m.id === id);
  let target: Record<string, unknown>;
  if (added) target = added as Record<string, unknown>;
  else {
    next.modelOverrides ??= {};
    next.modelOverrides[id] ??= {};
    target = next.modelOverrides[id] as Record<string, unknown>;
  }
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete target[k];
    else target[k] = v;
  }
  if (!added && Object.keys(target).length === 0) delete next.modelOverrides?.[id];
  if (next.modelOverrides && Object.keys(next.modelOverrides).length === 0) delete next.modelOverrides;
  return next;
}

/** New block with `id` added as a model (kept when it already exists). */
export function addModel(block: ProviderBlock, id: string): ProviderBlock {
  const next = cloneBlock(block);
  next.models ??= [];
  if (!next.models.some((m) => m.id === id)) next.models.push({ id });
  return next;
}

// ── Copies ───────────────────────────────────────────────────────────────────

/** Lower-case, non-alphanumerics → `-`, trimmed. Empty when nothing usable is left. Runs collapse first, so at most one `-` trims per end (linear; no `-+$` backtracking). */
export function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** Copy id: `<base>-<slug(name)>`, or `null` for an empty slug. */
export function copyId(base: string, name: string): string | null {
  const slug = slugify(name);
  return slug ? `${base}-${slug}` : null;
}
