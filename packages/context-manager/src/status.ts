// `/context status` and `/context purge` (K11). `statusReport` renders the state and, while `active`, the scopes
// (chunk count, `empty` or `unavailable`; git disabled by config is `unavailable (disabled)`), the consumers per hook with their owners, the active abstention floors
// with their normalisation and a drift indicator (calibration chunk count against the current one) and the registry
// version. Reads only: no scope is built or refreshed. `purgeCommand` runs the lessons purge (scopes.ts) for the
// session's `<root>`. See change: context-manager-kernel (task 11.2).
import { CHASSIS_HOOKS, type ChassisHook, listConsumers } from "./chassis.js";
import { resolveFloor } from "./config.js";
import { type Floor, floorDrift } from "./floor.js";
import { REGISTRY_VERSION } from "./registry.js";
import { docsCount, gitCount, lessonsCount, purgeLessons, resolveRoot, type ScopeCount, type ScopeName } from "./scopes.js";
import { type ActivationState, getSessionRefusal, type KernelCtx } from "./state.js";

const FLOOR_SCOPES = ["docs", "lessons", "git"] as const;
const CALIBRATE_HINT = "packages/context-manager/eval/calibrate-floor.ts";

/** One of the three specified states: a chunk count, `empty` or `unavailable`; git disabled by config is `unavailable` with the reason in brackets. */
const countLine = (c: ScopeCount): string => (c.state === "chunks" ? `${c.chunks} chunks` : c.state === "disabled" ? "unavailable (disabled)" : c.state);

/** The consumers of a hook in dispatch order: the kernel's own handler first, then the bound entries by `order` (ties in bind order). */
function ownersOf(hook: ChassisHook, sessionManager: object, own: readonly ChassisHook[]): string[] {
  const bound = listConsumers(sessionManager)
    .filter((c) => c.hook === hook)
    .sort((a, b) => a.order - b.order)
    .map((c) => c.owner);
  return [...(own.includes(hook) ? ["kernel"] : []), ...bound];
}

function floorLine(scope: ScopeName, floor: Floor, count: ScopeCount | undefined): string {
  const head = `${scope}: ${floor.norm} ${floor.value}`;
  if (floor.chunks === undefined) return `${head} — no calibration chunk count`;
  if (count?.state !== "chunks") return `${head} — calibrated at ${floor.chunks} chunks, current count ${count ? countLine(count) : "unavailable"}`;
  const d = floorDrift(floor, count.chunks);
  if (!d) return `${head} — no calibration chunk count`;
  const pct = `${d.growth >= 0 ? "+" : ""}${Math.round(d.growth * 100)}%`;
  const base = `${head} — calibrated at ${d.calibrated} chunks, now ${d.current} (${pct})`;
  return d.drifted ? `${base}: drift — re-run ${CALIBRATE_HINT}` : base;
}

/** The report text of `/context status` for a session in `state`; `own` = the hooks the kernel handles itself. */
export async function statusReport(ctx: KernelCtx, state: ActivationState | undefined, own: readonly ChassisHook[]): Promise<string> {
  const head = `[context-manager] state: ${state ?? "disabled"}`;
  const registry = `registry: ${REGISTRY_VERSION}`;
  if (state === "refused") {
    const r = getSessionRefusal(ctx.sessionManager);
    const detail = r ? `  tool "${r.tool}" from ${r.source}${r.path ? ` (${r.path})` : ""} belongs to ${r.pkg}` : "  an old context package is registered";
    return [head, detail, registry].join("\n");
  }
  if (state !== "active") return [head, registry].join("\n");

  const call = { cwd: ctx.cwd, owner: ctx.sessionManager };
  const [docs, lessons, git] = await Promise.all([docsCount(call), lessonsCount(call), gitCount(call)]);
  const counts: Partial<Record<ScopeName, ScopeCount>> = { docs, lessons, git };

  const hooks = CHASSIS_HOOKS.map((h) => ({ hook: h, owners: ownersOf(h, ctx.sessionManager, own) })).filter((h) => h.owners.length);
  const floors = FLOOR_SCOPES.map((s) => ({ scope: s, floor: resolveFloor(ctx.cwd, s) })).filter((f) => f.floor.value > 0);
  return [
    head,
    "scopes:",
    `  docs: ${countLine(docs)}`,
    `  lessons: ${countLine(lessons)}`,
    `  git: ${countLine(git)}`,
    "  sessions: empty",
    "  web: empty",
    "consumers:",
    ...hooks.map((h) => `  ${h.hook}: ${h.owners.join(", ")}`),
    ...(floors.length ? ["floors:", ...floors.map((f) => `  ${floorLine(f.scope, f.floor, counts[f.scope])}`)] : ["floors: none"]),
    registry,
  ].join("\n");
}

/** `/context purge`: the lessons purge (deletion barrier, then removal) for the session's root; the text it printed and whether it removed anything. */
export async function purgeCommand(ctx: KernelCtx): Promise<{ text: string; purged: boolean }> {
  const r = await purgeLessons(await resolveRoot(ctx.cwd));
  return { text: r.text, purged: r.purged };
}
