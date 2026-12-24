/**
 * Agent-facing model tool (capability `agent-role-model-tools`).
 *
 * Core registers ONE tool via `pi.registerTool` at bridge activation:
 *   - `list_models`  — Never writes config. Resyncs the IN-PROCESS session
 *                      registry from global config (providers.json re-apply +
 *                      local refresh), then reads the ModelSelector source
 *                      (`cachedModelRegistry.getAvailable()`), roles-independent.
 *                      See change: list-models-auto-resync.
 *
 * `list_roles` / `update_roles` live in the roles plugin bridge entry
 * (`packages/roles-plugin/src/bridge/role-tools.ts`): with that plugin off a
 * session has no role tools. See change: extract-roles-from-core (P7).
 *
 * Cwd-independence (change: update-pi-core-0-85-adopt-apis, task 5.1): these
 * tools are intentionally cwd-independent — they read the in-process session
 * registry and the machine-wide `~/.pi/agent/providers.json` (an absolute
 * path), and resolve no session-relative path or spawn a process. `ctx.cwd` is
 * never consulted.
 *
 * See change: add-agent-role-model-tools.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { resyncForListModels, toRefreshErrors } from "./model-refresh.js";
import { getCustomProviderNames } from "./provider-register.js";

export interface RoleModelToolsDeps {
  /** Returns the in-process session ModelRegistry (bridge's cachedModelRegistry). */
  getRegistry: () => any;
  /**
   * Returns the session's resolved model scope (`ctx.scopedModels`, pi ≥ 0.83.0)
   * read from the LIVE ctx at call time (the scope is dynamic — Ctrl+P cycling).
   * Absent on older pi, or an empty array when no scoping is configured; in both
   * cases `list_models` output is byte-identical to the pre-adoption behavior.
   * See change: update-pi-core-0-83-adopt-apis.
   */
  getScopedModels?: () => unknown;
  /**
   * Re-diff `~/.pi/agent/providers.json` into the session (bridge wires
   * `reloadProviders(pi)`). Absent → `list_models` runs only the local refresh.
   * See change: list-models-auto-resync (design D2).
   */
  reloadProviders?: () => Promise<unknown>;
}

// ── list_models row shape ───────────────────────────────────────────────────

export interface ModelRow {
  ref: string;
  provider: string;
  id: string;
  custom?: boolean;
  reasoning?: boolean;
  input?: string[];
  contextWindow?: number;
  cost?: unknown;
  excludedReason?: "no-credential" | "oauth-incompatible" | null;
}

function rowFromModel(m: any, custom: boolean): ModelRow {
  return {
    ref: `${m?.provider ?? ""}/${m?.id ?? ""}`,
    provider: m?.provider ?? "",
    id: m?.id ?? "",
    ...(custom ? { custom: true } : {}),
    reasoning: typeof m?.reasoning === "boolean" ? m.reasoning : undefined,
    input: Array.isArray(m?.input) ? m.input : undefined,
    contextWindow: typeof m?.contextWindow === "number" ? m.contextWindow : undefined,
    cost: m?.cost,
  };
}

/**
 * Build the model rows from the session registry. Default = reachability-
 * filtered (`getAvailable()`, the ModelSelector source). `annotated` = every
 * known model (`getAll()`) with an `excludedReason` for those not reachable
 * (pi's ModelRegistry has no `getAllAnnotated()`, so we derive it here).
 * Roles-independent: reads only the registry, never the role slice.
 */
export function buildModelRows(registry: any, annotated: boolean): ModelRow[] {
  if (!registry) return [];
  const custom = getCustomProviderNames();
  if (!annotated) {
    const avail: any[] = registry.getAvailable?.() ?? [];
    return avail.map((m) => rowFromModel(m, custom.has(m?.provider)));
  }
  const all: any[] = registry.getAll?.() ?? [];
  const avail: any[] = registry.getAvailable?.() ?? [];
  const availKeys = new Set(avail.map((m) => `${m?.provider}/${m?.id}`));
  return all.map((m) => {
    const row = rowFromModel(m, custom.has(m?.provider));
    row.excludedReason = availKeys.has(`${m?.provider}/${m?.id}`) ? null : "no-credential";
    return row;
  });
}

/**
 * Constrain rows to a NON-EMPTY `ctx.scopedModels` scope. Each scoped entry is
 * `{ model, thinkingLevel? }` where `model` is a Model OBJECT (not a ref string);
 * the ref is derived as `provider/id` to match the row `ref` key `buildModelRows`
 * builds. Absent, non-array, or EMPTY scope → rows returned unchanged (the
 * empty-when-unscoped case must NOT empty the catalogue). A scope that yields no
 * parseable ref also returns rows unchanged (safe). Exported for unit tests.
 * See change: update-pi-core-0-83-adopt-apis.
 */
export function filterRowsByScope(rows: ModelRow[], scopedModels: unknown): ModelRow[] {
  if (!Array.isArray(scopedModels) || scopedModels.length === 0) return rows;
  const refs = new Set<string>();
  for (const entry of scopedModels) {
    const m = (entry as any)?.model ?? entry;
    const provider = (m as any)?.provider;
    const id = (m as any)?.id;
    if (provider != null && id != null) refs.add(`${provider}/${id}`);
  }
  if (refs.size === 0) return rows;
  return rows.filter((r) => refs.has(r.ref));
}

// ── list_models result envelope (registry-readiness discriminator) ──────────

export interface ModelsResult {
  models: ModelRow[];
  /** false iff the in-process registry is absent (not yet hydrated). */
  registryReady: boolean;
  /** Present only when registryReady === false. */
  reason?: string;
  /**
   * Per-provider errors of the pre-read refresh. Omitted (never `[]`) on
   * success or abort, mirroring `models_list.refreshErrors`.
   * See change: list-models-auto-resync (design D4).
   */
  refreshErrors?: { provider: string; message: string }[];
}

/**
 * Wrap `buildModelRows` in the readiness envelope. A falsy registry (the
 * spawn-before-discovery window) yields `registryReady: false` + a `reason`
 * instead of a silent empty catalogue, so an empty `models` is never ambiguous
 * between "registry not hydrated" (retry) and "registry hydrated, no reachable
 * models" (true answer). Additive/backward-compatible: consumers reading only
 * `models` are unaffected. See change: fix-list-models-empty-on-unhydrated-registry.
 */
export function buildModelsResult(
  registry: any,
  annotated: boolean,
  scopedModels?: unknown,
): ModelsResult {
  if (!registry) {
    return {
      models: [],
      registryReady: false,
      reason: "model registry not yet hydrated in this session; retry shortly",
    };
  }
  const rows = filterRowsByScope(buildModelRows(registry, annotated), scopedModels);
  return { models: rows, registryReady: true };
}

// ── list_models text format ─────────────────────────────────────────────────

const costOf = (r: ModelRow) => r.cost as Record<string, unknown> | undefined;

/** Text columns, in order. `provider`/`id` are omitted: `ref` is `provider/id`. */
const TEXT_COLUMNS: Record<string, (r: ModelRow) => unknown> = {
  ref: (r) => r.ref,
  contextWindow: (r) => r.contextWindow,
  reasoning: (r) => r.reasoning,
  input: (r) => r.input?.join(","),
  costInput: (r) => costOf(r)?.input,
  costOutput: (r) => costOf(r)?.output,
  costCacheRead: (r) => costOf(r)?.cacheRead,
  costCacheWrite: (r) => costOf(r)?.cacheWrite,
  costTiers: (r) => costOf(r)?.tiers,
  custom: (r) => r.custom,
  excludedReason: (r) => r.excludedReason,
};

/**
 * Render the result as compact columnar JSON, one model per line. Pretty-printed
 * rows cost ~48 KB of context for ~120 models; this form costs about a quarter.
 * context-mode still replaces any tool output over 4096 B, so with it installed
 * `list_models` must also be in the `contextMode.excludeTools` pi setting. A column no row defines is dropped; a value missing
 * from one row is `null`. The tool's `details` keeps the full `ModelRow` objects.
 */
export function formatModelsResult(result: ModelsResult): string {
  const { models, ...envelope } = result;
  const columns = Object.entries(TEXT_COLUMNS).filter(([, get]) => models.some((r) => get(r) !== undefined));
  const head = JSON.stringify({ ...envelope, columns: columns.map(([name]) => name) }).slice(0, -1);
  const rows = models.map((r) => JSON.stringify(columns.map(([, get]) => get(r))));
  return `${head},"models":[${rows.length > 0 ? `\n${rows.join(",\n")}\n` : ""}]}`;
}

// ── Registration ─────────────────────────────────────────────────────────────

export function registerRoleModelTools(pi: ExtensionAPI, deps: RoleModelToolsDeps): void {
  // ── list_models (read, roles-independent) ─────────────────────────────────
  pi.registerTool({
    name: "list_models",
    label: "List Models",
    description:
      "List the assignable model catalogue from this session's registry (including custom providers). Before reading, it automatically resyncs the registry from global config (~/.pi/agent/providers.json, models.json, stored credentials) so out-of-band changes are seen; it never writes config. This matches the human Model Selector except that the Selector also applies settings `enabledModels`. The text result is columnar JSON: `columns` names the fields and each `models` entry is an array in that order (costs are USD per million tokens). The `ref` column (\"provider/id\") is assignable via update_roles. Pass `annotated: true` to also include models excluded for lack of credentials (adds an `excludedReason` column). Independent of roles — works even when no roles are configured. The result also carries `registryReady`: when `false` the in-process registry is not yet hydrated (empty `models` + a `reason`) — retry shortly, do NOT conclude no models exist. When `registryReady` is `true` and `models` is unexpectedly empty, try `annotated: true` to reveal `no-credential`/`oauth-incompatible` exclusions. An optional `refreshErrors` ([{provider, message}]) names providers whose catalogue refresh failed; their models may be stale or missing.",
    parameters: Type.Object({
      annotated: Type.Optional(
        Type.Boolean({
          description:
            "When true, include every known model (not just reachable ones), each with an `excludedReason` (\"no-credential\" / \"oauth-incompatible\") or null when included.",
        }),
      ),
    }),
    async execute(_id: any, params: any, signal: any, _onUpdate: any, _ctx: any) {
      const annotated = params?.annotated === true;
      const reg = deps.getRegistry();
      let result: ModelsResult;
      if (!reg) {
        result = buildModelsResult(reg, annotated, deps.getScopedModels?.());
      } else {
        // Resync before read (design D3). The resync never passes the agent
        // signal into refresh, and its internal signal race only covers the
        // providers re-apply — so race the signal here too, or an abort would
        // still wait out the refresh bound.
        const sig: AbortSignal | undefined = signal instanceof AbortSignal ? signal : undefined;
        let onAbort: (() => void) | undefined;
        const refreshResult = await Promise.race([
          resyncForListModels(reg, { reloadProviders: deps.reloadProviders, signal: sig }),
          new Promise<undefined>((resolve) => {
            if (!sig) return;
            onAbort = () => resolve(undefined);
            if (sig.aborted) resolve(undefined);
            else sig.addEventListener("abort", onAbort, { once: true });
          }),
        ]);
        if (onAbort) sig?.removeEventListener("abort", onAbort);
        // Re-read after the await; fall back to the start-of-call instance if
        // it was cleared so the answer stays registryReady:true.
        result = buildModelsResult(deps.getRegistry() ?? reg, annotated, deps.getScopedModels?.());
        const refreshErrors = toRefreshErrors(refreshResult);
        if (refreshErrors.length > 0) result.refreshErrors = refreshErrors;
      }
      return {
        content: [{ type: "text", text: formatModelsResult(result) }],
        details: result,
      };
    },
  });
}
