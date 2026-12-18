/**
 * What a persisted alias Default model (`@name[:level]`) resolves to, read from
 * the browser alias registry (D3) — no `GET /api/roles` fetch. Drives the
 * Default model page (selector level, dangling notice) and the pi-settings
 * drift baseline; both re-render on the registry's `subscribe` (#1358).
 * See change: default-model-follows-role (D3), extract-roles-from-core (D3, D4).
 */
import {
  type AliasResolution,
  aliasScope,
  aliasTabVisible,
  resolveAlias,
  useAliasRegistryVersion,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { parseModelRef } from "@blackbelt-technology/pi-dashboard-shared/model-ref.js";
import { useMemo } from "react";

export interface AliasDefaultView {
  /** Alias name without the prefix. */
  alias: string;
  /** `:level` suffix written into the ref by hand. */
  suffix?: string;
  /** Concrete `provider/id`; absent when unresolved / without `provider/` / no provider. */
  model?: string;
  /** Suffix, else the literal's level (only when resolved). */
  level?: string;
  /** `pending` while the provider has not answered (no notice); `unresolved` covers no provider after load. */
  status: "pending" | "resolved" | "unresolved";
  /** Provider's alias-set name (e.g. the active named preset), when unresolved. */
  scope?: string;
}

/**
 * `null` for a concrete (non-alias) value. `resolve` defaults to the registry;
 * `providerGone` = no provider will answer (plugins loaded, none registered).
 */
export function aliasDefaultView(
  value: string | undefined,
  resolve: (ref: string) => AliasResolution = resolveAlias,
  providerGone: () => boolean = () => !aliasTabVisible(),
  scope: () => string | null = () => aliasScope(),
): AliasDefaultView | null {
  const p = parseModelRef(value ?? "");
  if (p.kind !== "role") return null;
  const r = resolve(`@${p.role}`);
  const model = r.state === "resolved" && r.model.indexOf("/") > 0 ? r.model : undefined;
  const level = p.level ?? (model && r.state === "resolved" ? r.level : undefined);
  const pending = r.state === "resolving" || (r.state === "no-provider" && !providerGone());
  const status: AliasDefaultView["status"] = model ? "resolved" : pending ? "pending" : "unresolved";
  const s = status === "unresolved" && r.state !== "no-provider" ? scope() : null;
  return {
    alias: p.role,
    ...(p.level ? { suffix: p.level } : {}),
    ...(model ? { model } : {}),
    ...(level ? { level } : {}),
    status,
    ...(s ? { scope: s } : {}),
  };
}

/** Live {@link aliasDefaultView} (re-renders on every registry change). */
export function useAliasDefaultView(value: string | undefined): AliasDefaultView | null {
  const v = useAliasRegistryVersion();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `v` is the registry cache key
  return useMemo(() => aliasDefaultView(value), [value, v]);
}

/**
 * Dashboard defaults as the server mirror would derive them: an alias default
 * becomes its resolved `provider/id` + effective level (explicit > suffix >
 * literal level). Unresolved / pending / no provider → no model and no level,
 * so the pi settings page reports no drift for it.
 */
export function resolvedMirrorDefaults(
  d: { defaultModel?: string; defaultThinkingLevel?: string } | undefined,
  resolve: (ref: string) => AliasResolution = resolveAlias,
): { defaultModel?: string; defaultThinkingLevel?: string } | undefined {
  const view = aliasDefaultView(d?.defaultModel, resolve);
  if (!d || !view) return d;
  if (!view.model) return { defaultModel: "", defaultThinkingLevel: "" };
  return { defaultModel: view.model, defaultThinkingLevel: d.defaultThinkingLevel || view.level || "" };
}

/** Live drift baseline: {@link resolvedMirrorDefaults} recomputed on every registry change. */
export function useResolvedMirrorDefaults(
  d: { defaultModel?: string; defaultThinkingLevel?: string } | undefined,
): { defaultModel?: string; defaultThinkingLevel?: string } | undefined {
  const v = useAliasRegistryVersion();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `v` is the registry cache key
  return useMemo(() => resolvedMirrorDefaults(d), [d, v]);
}
