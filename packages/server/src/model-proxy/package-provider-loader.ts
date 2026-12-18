/**
 * Global package provider load (design D1, D2, D4.5-D4.7).
 *
 * Loads every enabled USER-scope pi extension (npm/git packages, top-level
 * `extensions[]`, `<agentDir>/extensions`) in-process on the selected import pi,
 * one `discoverAndLoadExtensions(entries, neutralDir, neutralDir)` call per
 * group, and records what each group registers with `pi.registerProvider()`.
 *
 * - Never writes the runtime's provider map: the internal registry reads this
 *   loader as a {@link PackageProviderSource} and is the only writer; the loader
 *   calls the injected `reconcile()` after every run and late registration.
 * - Never loads project-scope or dashboard-owned extensions, never installs,
 *   never executes a `!command` value.
 * - Runs are serialised: one in flight, at most one queued (coalesced).
 *
 * See change: package-registered-provider-loading.
 */
import fs from "node:fs";
import path from "node:path";
import { getDashboardConfigDir } from "@blackbelt-technology/pi-dashboard-shared/dashboard-paths.js";
import type {
  PackageLoadFailure,
  PackageLoadSkipped,
  PackageProviderLoadState,
  PackageProviderModel,
  PackageProvidersChangedMessage,
} from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import { listManagedPackageOwnership } from "@blackbelt-technology/pi-dashboard-shared/plugin-bridge-register.js";
import { getDefaultRegistry } from "@blackbelt-technology/pi-dashboard-shared/tool-registry/index.js";
import { AGENT_DIR } from "../pi/pi-resource-activation.js";
import { refreshPackageProviders } from "./package-model-refresh.js";
import type {
  NativeProviderLike,
  PackageGroupSnapshot,
  PackageProviderApplyState,
  PackageProviderConfig,
  PackageProviderSource,
  PackageRegistration,
} from "./package-provider-contract.js";
import {
  getPackageApplyStates,
  reconcilePackageProviders,
  setPackageProviderSource,
} from "./registry-singleton.js";
import { getServerModelRuntime } from "./server-model-runtime.js";

/** Per-group load budget (D1). */
export const PACKAGE_LOAD_BUDGET_MS = 20_000;

/** The dashboard's own bridge; never loaded by the server (D2). */
const DASHBOARD_BRIDGE_PACKAGE = "@blackbelt-technology/pi-dashboard-extension";

/**
 * Neutral cwd for every load: `~/.pi/dashboard/package-providers/`, kept empty (no
 * `.pi/settings.json`). Under the live config root, never the legacy managed dir
 * (eliminate-electron-runtime-install R3).
 */
const DEFAULT_NEUTRAL_DIR = path.join(getDashboardConfigDir(), "package-providers");

// ── Narrow typed slice of pi (a missing member is a reported failure, never a throw) ──

interface PiResolvedResource {
  path: string;
  enabled: boolean;
  metadata: { source: string; scope: string; origin: "package" | "top-level"; packageRoot?: string };
}
interface PiResolvedPaths {
  extensions?: PiResolvedResource[];
  skills?: PiResolvedResource[];
  prompts?: PiResolvedResource[];
  themes?: PiResolvedResource[];
}
interface PiPackageManagerSlice {
  resolve(onMissing: (source: string) => Promise<"skip">): Promise<PiResolvedPaths>;
  listConfiguredPackages?(): Array<{ source: string; scope: string }>;
}
type Fn = (...args: never[]) => void;
interface PiExtensionRuntimeSlice {
  pendingProviderRegistrations: Array<{ name: string; config: PackageProviderConfig }>;
  pendingNativeProviderRegistrations?: Array<{ provider: { id?: string } }>;
  pendingVirtualModelRegistrations?: Array<{ definition: { provider?: string; id?: string } }>;
  registerProvider: Fn;
  unregisterProvider: Fn;
  registerNativeProvider: Fn;
  registerVirtualModel: Fn;
}
interface PiLoaderSlice {
  SettingsManager: { create(cwd: string, agentDir: string, opts: { projectTrusted: boolean }): unknown };
  DefaultPackageManager: new (opts: { cwd: string; agentDir: string; settingsManager: unknown }) => PiPackageManagerSlice;
  discoverAndLoadExtensions(
    paths: string[],
    cwd: string,
    agentDir: string,
  ): Promise<{ errors?: Array<{ path: string; error: string }>; runtime?: unknown }>;
}

function asPiSlice(mod: unknown): PiLoaderSlice {
  const m = (mod ?? {}) as Record<string, unknown>;
  for (const name of ["SettingsManager", "DefaultPackageManager", "discoverAndLoadExtensions"]) {
    if (m[name] == null) throw new Error(`selected pi lacks export ${name}`);
  }
  return m as unknown as PiLoaderSlice;
}

function asRuntimeSlice(rt: unknown): PiExtensionRuntimeSlice {
  const r = (rt ?? {}) as Record<string, unknown>;
  if (!Array.isArray(r.pendingProviderRegistrations)) throw new Error("pi extension runtime lacks pendingProviderRegistrations");
  return r as unknown as PiExtensionRuntimeSlice;
}

// ── Public API ─────────────────────────────────────────────────────────────

export interface PackageProviderRunRequest {
  /** Why the run started (`startup`, `package_operation`, `activation`, `refresh`). Logged. */
  trigger: string;
  /** Package operation ids this run covers; echoed in `package_providers_changed`. */
  operationIds?: string[];
  /** End the run with `runtime.refresh({ allowNetwork: true })` (Refresh). */
  refresh?: boolean;
}

/** What a Refresh produced per provider id (D8). */
export interface PackageRefreshOutcome {
  /** Provider id → model list after a successful refresh. */
  models: Map<string, PackageProviderModel[]>;
  /** Provider id → error its `refreshModels` threw (previous models stay listed). */
  errors: Map<string, string>;
  /** A stored model list changed (coordinator runs). See change: refresh-session-models-on-provider-change. */
  changed?: boolean;
}

/** Per-provider refresh result kept for the route. */
export interface PackageRefreshState {
  models?: PackageProviderModel[];
  refreshError?: string;
}

/** The runtime slice a Refresh needs (pi `ModelRuntime.refresh` / `getModels`). */
export interface RefreshableRuntime {
  refresh?(opts: { allowNetwork: boolean; providers?: readonly string[]; force?: boolean }): Promise<{
    errors?: ReadonlyMap<string, unknown>;
  } | undefined>;
  getModels(providerId: string): readonly { id: string; name?: string }[];
}

/** Refresh package providers on the runtime; report models / errors per id. Never throws for a provider error. */
export async function refreshPackageModels(runtime: RefreshableRuntime, ids: string[]): Promise<PackageRefreshOutcome> {
  const outcome: PackageRefreshOutcome = { models: new Map(), errors: new Map() };
  if (ids.length === 0 || typeof runtime.refresh !== "function") return outcome;
  const result = await runtime.refresh({ allowNetwork: true, providers: ids, force: true });
  for (const id of ids) {
    const err = result?.errors?.get(id);
    if (err !== undefined) outcome.errors.set(id, errMsg(err));
    else outcome.models.set(id, modelsOf(runtime, id));
  }
  return outcome;
}

const modelsOf = (runtime: RefreshableRuntime, id: string): PackageProviderModel[] =>
  runtime.getModels(id).map((m) => (m.name ? { id: m.id, name: m.name } : { id: m.id }));

/**
 * Refresh through the package refresh coordinator (D2): per-id scoped network
 * refreshes that persist to the shared store. See change: refresh-session-models-on-provider-change.
 */
async function refreshPackageModelsShared(runtime: RefreshableRuntime, ids: string[]): Promise<PackageRefreshOutcome> {
  const run = await refreshPackageProviders(ids, "refresh");
  const outcome: PackageRefreshOutcome = { models: new Map(), errors: run.errors, changed: run.changed };
  for (const id of ids) if (!run.errors.has(id)) outcome.models.set(id, modelsOf(runtime, id));
  return outcome;
}

export interface PackageProviderLoadStatus {
  state: PackageProviderLoadState;
  finishedAt?: string;
  error?: string;
  failures: PackageLoadFailure[];
  skipped: PackageLoadSkipped[];
  timedOut: string[];
}

export interface PackageProviderLoaderDeps {
  /** Selected import pi (`ToolRegistry.resolveModule("pi-coding-agent")`). */
  loadPi: () => Promise<unknown>;
  agentDir: string;
  /** Created and kept empty; the extensions' cwd and agentDir. */
  neutralDir: string;
  /** Dashboard-managed plugin bridge paths (`listManagedPackageOwnership`). */
  listManagedOwnership: () => Record<string, string>;
  /** Registry reconcile (`reconcilePackageProviders`). */
  reconcile: () => Promise<void>;
  /** Registry per-name outcome of the last reconcile. */
  getApplyStates: () => readonly PackageProviderApplyState[] | Promise<readonly PackageProviderApplyState[]>;
  /** `runtime.refresh({ allowNetwork: true })` on the server runtime (Refresh runs). */
  refreshRuntime?: (providerIds: string[]) => Promise<PackageRefreshOutcome | undefined>;
  /** `credentials_updated` to bridges after a Refresh run whose stored lists changed (D3). */
  notifyBridges?: () => void;
  now?: () => number;
  budgetMs?: number;
  log?: (line: string) => void;
  broadcast?: (msg: PackageProvidersChangedMessage) => void;
}

interface GroupPlan {
  groupId: string;
  label: string;
  entries: string[];
  fingerprint: string;
}

interface GroupState extends GroupPlan {
  registrations: Map<string, PackageProviderConfig>;
  /** Complete provider objects it registered (shape-gated); win over a config of the same id. */
  natives: Map<string, NativeProviderLike>;
  /** Invalid native providers / virtual models it registered (not applied). */
  unapplied: PackageLoadSkipped[];
  /** Ever registered a provider → reloaded on every run (D1 reload policy). */
  hasProviders: boolean;
  /** Last load failed or timed out → retried on the next run. */
  failed: boolean;
  runtime?: PiExtensionRuntimeSlice;
}

const noop = () => {};

/**
 * Shape gate for a complete provider object (D15). Checks presence and type only; a provider
 * built against a different AI library copy cannot be detected (`Provider` carries no version).
 */
function isNativeProvider(p: unknown): p is NativeProviderLike {
  const o = p as Record<string, unknown> | null;
  if (!o || typeof o !== "object") return false;
  const auth = o.auth as Record<string, unknown> | null | undefined;
  return (
    typeof o.id === "string" &&
    o.id.length > 0 &&
    !!auth &&
    typeof auth === "object" &&
    (auth.oauth != null || auth.apiKey != null) &&
    typeof o.getModels === "function" &&
    typeof o.streamSimple === "function"
  );
}

function readPackageJson(dir: string | undefined): { name?: string; version?: string } | null {
  if (!dir) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  } catch {
    return null;
  }
}

function isWithin(p: string, dir: string): boolean {
  const rel = path.relative(dir, p);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** D2 filter: enabled user-scope non-builtin entries that are neither the bridge nor a managed plugin bridge. */
function loadableFilter(ownedPaths: string[], agentDir: string): (r: PiResolvedResource) => boolean {
  const owned = ownedPaths.map((p) => path.resolve(p));
  const isOwned = (r: PiResolvedResource) =>
    owned.some(
      (o) =>
        isWithin(path.resolve(r.path), o) ||
        (r.metadata.packageRoot != null && isWithin(path.resolve(r.metadata.packageRoot), o)) ||
        (r.metadata.origin === "package" && path.resolve(agentDir, r.metadata.source) === o),
    );
  const isBridge = (r: PiResolvedResource) => readPackageJson(r.metadata.packageRoot)?.name === DASHBOARD_BRIDGE_PACKAGE;
  return (r) => r.enabled && r.metadata.scope === "user" && r.metadata.source !== "builtin" && !isBridge(r) && !isOwned(r);
}

/** One group per npm/git package source; one per entry path for `local` / `auto` entries. */
function groupPlans(resources: PiResolvedResource[]): GroupPlan[] {
  const plans = new Map<string, GroupPlan>();
  for (const r of resources) {
    const { source, origin, packageRoot } = r.metadata;
    const groupId = origin === "package" ? source : r.path;
    let plan = plans.get(groupId);
    if (!plan) {
      const version = origin === "package" ? (readPackageJson(packageRoot)?.version ?? "") : "";
      plan = { groupId, label: groupId, entries: [], fingerprint: `${packageRoot ?? ""}@${version}` };
      plans.set(groupId, plan);
    }
    plan.entries.push(r.path);
  }
  for (const plan of plans.values()) plan.fingerprint += `|${plan.entries.join("|")}`;
  return [...plans.values()];
}

export class PackageProviderLoader implements PackageProviderSource {
  private readonly deps: PackageProviderLoaderDeps;

  private readonly groups = new Map<string, GroupState>();
  private status: PackageProviderLoadStatus = { state: "idle", failures: [], skipped: [], timedOut: [] };
  private resolveSkipped: PackageLoadSkipped[] = [];
  private readonly refreshState = new Map<string, PackageRefreshState>();
  private current: Promise<void> | null = null;
  private next: { req: PackageProviderRunRequest; promise: Promise<void>; resolve: () => void } | null = null;
  private lastBroadcastIds = new Set<string>();
  private lastBroadcastState: PackageProviderLoadState = "idle";

  constructor(deps: PackageProviderLoaderDeps) {
    this.deps = { ...deps };
  }

  /** Server wiring: where `package_providers_changed` goes (the browser gateway). */
  setBroadcast(broadcast: PackageProviderLoaderDeps["broadcast"]): void {
    this.deps.broadcast = broadcast;
  }

  setNotifyBridges(notifyBridges: PackageProviderLoaderDeps["notifyBridges"]): void {
    this.deps.notifyBridges = notifyBridges;
  }

  // ── PackageProviderSource ──

  getGroups(): readonly PackageGroupSnapshot[] {
    return [...this.groups.values()].map((g) => ({
      groupId: g.groupId,
      label: g.label,
      registrations: [
        ...[...g.registrations]
          .filter(([name]) => !g.natives.has(name))
          .map(([name, config]): PackageRegistration => ({ name, config })),
        ...[...g.natives].map(([name, native]): PackageRegistration => ({ name, config: {}, native })),
      ],
    }));
  }

  /** Registry per-name outcome of the last reconcile (warnings, lastGoodAt). Never throws. */
  async getApplyStates(): Promise<readonly PackageProviderApplyState[]> {
    try {
      return await this.deps.getApplyStates();
    } catch {
      return [];
    }
  }

  getStatus(): PackageProviderLoadStatus {
    const unapplied = [...this.groups.values()].flatMap((g) => g.unapplied);
    return { ...this.status, skipped: [...this.resolveSkipped, ...unapplied] };
  }

  // ── Runs ──

  /** Queue a run. One in flight, at most one queued; triggers during a run coalesce. Never rejects. */
  requestRun(req: PackageProviderRunRequest): Promise<void> {
    if (!this.current) return this.start(req);
    if (this.next) {
      const n = this.next.req;
      n.trigger = req.trigger;
      n.operationIds = [...new Set([...(n.operationIds ?? []), ...(req.operationIds ?? [])])];
      n.refresh = n.refresh || req.refresh;
      return this.next.promise;
    }
    let resolve!: () => void;
    const promise = new Promise<void>((r) => {
      resolve = r;
    });
    this.next = { req: { ...req, operationIds: [...(req.operationIds ?? [])] }, promise, resolve };
    return promise;
  }

  private start(req: PackageProviderRunRequest): Promise<void> {
    // A throwing hook (log/broadcast) must not reject a run or strand the queued one.
    const p = this.runOnce(req)
      .catch((err: unknown) => this.deps.log?.(`[package-providers] run failed: ${err instanceof Error ? err.message : String(err)}`))
      .finally(() => {
        this.current = null;
        const n = this.next;
        if (n) {
          this.next = null;
          void this.start(n.req)
            .then(n.resolve)
            .catch((err) => console.error("[package-provider-loader] queued run failed:", err));
        }
      });
    this.current = p;
    return p;
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  private async runOnce(req: PackageProviderRunRequest): Promise<void> {
    const started = this.now();
    const failures: PackageLoadFailure[] = [];
    const timedOut: string[] = [];
    this.status = { ...this.status, state: "loading" };
    let runError: string | undefined;
    try {
      await this.loadAll(failures, timedOut);
    } catch (err) {
      runError = errMsg(err);
    }

    try {
      await this.deps.reconcile();
      if (req.refresh && this.deps.refreshRuntime) {
        // Every applied package id, natives included (D2).
        const ids = (await this.getApplyStates()).filter((s) => s.applied).map((s) => s.name);
        const outcome = await this.deps.refreshRuntime(ids);
        this.recordRefresh(outcome);
        if (outcome?.changed) this.deps.notifyBridges?.();
        // The registry re-checks refreshed models for `!command` headers (D4.3).
        await this.deps.reconcile();
      }
    } catch (err) {
      failures.push({ source: "reconcile", error: errMsg(err) });
    }

    this.status = {
      state: runError ? "failed" : "ready",
      finishedAt: new Date(this.now()).toISOString(),
      ...(runError ? { error: runError } : {}),
      failures,
      skipped: [],
      timedOut,
    };
    await this.logRun(req, started, failures, timedOut, runError);
    // A Refresh always reports its outcome (models / refreshError may change without a set change).
    this.emitChanged(req.operationIds ?? [], req.refresh === true);
  }

  private async loadAll(failures: PackageLoadFailure[], timedOut: string[]): Promise<void> {
    const pi = asPiSlice(await this.deps.loadPi());
    const plans = await this.resolveGroups(pi);
    const planned = new Set(plans.map((p) => p.groupId));
    // D4.6: a group no longer resolved loses its names; its runtime goes inert.
    for (const [id, g] of this.groups) {
      if (planned.has(id)) continue;
      if (g.runtime) this.silence(g.runtime);
      this.groups.delete(id);
    }
    // D1 reload policy: new / changed / re-enabled / failed groups, and every group that registered a provider.
    for (const plan of plans) {
      const g = this.groups.get(plan.groupId);
      if (g && !g.failed && !g.hasProviders && g.fingerprint === plan.fingerprint) continue;
      await this.loadGroup(pi, plan, failures, timedOut);
    }
  }

  /** D2: user-scope enabled extensions, grouped, dashboard-owned entries removed. */
  private async resolveGroups(pi: PiLoaderSlice): Promise<GroupPlan[]> {
    const { agentDir, neutralDir } = this.deps;
    fs.mkdirSync(neutralDir, { recursive: true });
    const settingsManager = pi.SettingsManager.create(neutralDir, agentDir, { projectTrusted: false });
    const pm = new pi.DefaultPackageManager({ cwd: neutralDir, agentDir, settingsManager });
    const resolved = await this.withBudget(
      pm.resolve(async () => "skip"),
      "package resolution",
    );
    if (resolved === TIMED_OUT) throw new Error("package resolution timed out");

    const loadable = loadableFilter(Object.keys(this.deps.listManagedOwnership() ?? {}), agentDir);
    const plans = groupPlans((resolved.extensions ?? []).filter(loadable));

    // Skipped = configured user packages the resolver returned nothing for.
    const seenSources = new Set(
      (["extensions", "skills", "prompts", "themes"] as const).flatMap((k) =>
        (resolved[k] ?? []).filter((r) => r.metadata.origin === "package").map((r) => r.metadata.source),
      ),
    );
    this.resolveSkipped = (pm.listConfiguredPackages?.() ?? [])
      .filter((c) => c.scope === "user" && !seenSources.has(c.source))
      .map((c) => ({ source: c.source, reason: "not_installed" }));
    return plans;
  }

  /** D1 + D4.5: load one group under its budget, drain pending, bind. */
  private async loadGroup(
    pi: PiLoaderSlice,
    plan: GroupPlan,
    failures: PackageLoadFailure[],
    timedOut: string[],
  ): Promise<void> {
    const { neutralDir } = this.deps;
    const prev = this.groups.get(plan.groupId);
    const markFailed = () => {
      if (prev) {
        prev.failed = true;
        prev.entries = plan.entries;
        prev.fingerprint = plan.fingerprint;
      } else {
        this.groups.set(plan.groupId, {
          ...plan,
          registrations: new Map(),
          natives: new Map(),
          unapplied: [],
          hasProviders: false,
          failed: true,
        });
      }
    };

    let result: Awaited<ReturnType<PiLoaderSlice["discoverAndLoadExtensions"]>> | typeof TIMED_OUT;
    let runtime: PiExtensionRuntimeSlice;
    try {
      result = await this.withBudget(pi.discoverAndLoadExtensions(plan.entries, neutralDir, neutralDir), plan.label);
      if (result === TIMED_OUT) {
        // Abandoned: its runtime is never bound (pending calls just queue).
        timedOut.push(plan.label);
        markFailed();
        return;
      }
      runtime = asRuntimeSlice(result.runtime);
    } catch (err) {
      failures.push({ source: plan.label, error: errMsg(err) });
      markFailed();
      return;
    }
    if (result.errors && result.errors.length > 0) {
      for (const e of result.errors) failures.push({ source: plan.label, error: e.error });
      this.silence(runtime);
      markFailed(); // D4.6: a failed group keeps its last good registrations.
      return;
    }

    // Drain pending (latest config per name, first-registration order).
    const group: GroupState = {
      ...plan,
      registrations: new Map(),
      natives: new Map(),
      unapplied: [],
      hasProviders: prev?.hasProviders ?? false,
      failed: false,
    };
    for (const r of runtime.pendingProviderRegistrations) group.registrations.set(r.name, r.config);
    for (const n of runtime.pendingNativeProviderRegistrations ?? []) this.recordNative(group, n.provider);
    for (const v of runtime.pendingVirtualModelRegistrations ?? []) this.recordVirtual(group, v.definition);
    if (group.registrations.size > 0 || group.natives.size > 0) group.hasProviders = true;

    if (prev?.runtime) this.silence(prev.runtime);
    this.clearRefreshState(prev, group);
    this.bind(group, runtime);
    // Replace in place to keep first-load order.
    this.groups.set(plan.groupId, group);
  }

  /** D4.5: late registrations record into the group and trigger a reconcile. */
  private bind(group: GroupState, runtime: PiExtensionRuntimeSlice): void {
    group.runtime = runtime;
    const live = () => this.groups.get(group.groupId) === group && group.runtime === runtime;
    runtime.registerProvider = (name: string, config: PackageProviderConfig) => {
      if (!live()) return;
      group.registrations.set(name, config);
      group.hasProviders = true;
      this.refreshState.delete(name);
      this.afterLateChange();
    };
    runtime.unregisterProvider = (name: string) => {
      if (!live()) return;
      // Both maps: a name may be held as a config registration or a complete provider object.
      const removed = group.registrations.delete(name);
      if (!group.natives.delete(name) && !removed) return;
      this.refreshState.delete(name);
      this.afterLateChange();
    };
    runtime.registerNativeProvider = (provider: { id?: string }) => {
      if (!live() || !this.recordNative(group, provider)) return;
      // A late replacement's models supersede the last Refresh snapshot.
      if (typeof provider.id === "string") this.refreshState.delete(provider.id);
      this.afterLateChange();
    };
    runtime.registerVirtualModel = (definition: { provider?: string; id?: string }) => {
      if (live()) this.recordVirtual(group, definition);
    };
  }

  /** The previous runtime of a reloaded/removed group: no-ops (not invalidate(), which throws in package code). */
  private silence(runtime: PiExtensionRuntimeSlice): void {
    runtime.registerProvider = noop;
    runtime.unregisterProvider = noop;
    runtime.registerNativeProvider = noop;
    runtime.registerVirtualModel = noop;
  }

  /** Record a shape-valid native provider (true), else report it `native_invalid` (false). Never throws. */
  private recordNative(group: GroupState, provider: { id?: string }): boolean {
    if (!isNativeProvider(provider)) {
      this.pushUnapplied(group, "native_invalid", typeof provider?.id === "string" ? provider.id : "<unknown>");
      return false;
    }
    group.natives.set(provider.id, provider);
    group.hasProviders = true;
    return true;
  }

  private recordVirtual(group: GroupState, def: { provider?: string; id?: string }): void {
    this.pushUnapplied(group, "virtual_model", `${def?.provider}/${def?.id}`);
  }

  /** Record a skipped native provider / virtual model once per (reason, name). */
  private pushUnapplied(group: GroupState, reason: "native_invalid" | "virtual_model", name: string): void {
    if (group.unapplied.some((u) => u.reason === reason && u.name === name)) return;
    group.unapplied.push({ source: group.label, reason, name });
  }

  /** Last Refresh result for a provider id (models after a good refresh, or the error). */
  getRefreshState(name: string): PackageRefreshState | undefined {
    return this.refreshState.get(name);
  }

  /** A reloaded group re-registers its static list; earlier refresh results no longer apply. */
  private clearRefreshState(prev: GroupState | undefined, next: GroupState): void {
    // Natives too: Refresh records their snapshots (D2). See change: refresh-session-models-on-provider-change.
    for (const name of [
      ...(prev?.registrations.keys() ?? []),
      ...(prev?.natives.keys() ?? []),
      ...next.registrations.keys(),
      ...next.natives.keys(),
    ]) {
      this.refreshState.delete(name);
    }
  }

  private recordRefresh(outcome: PackageRefreshOutcome | undefined): void {
    if (!outcome) return;
    for (const [id, models] of outcome.models) this.refreshState.set(id, { models });
    for (const [id, error] of outcome.errors) {
      this.refreshState.set(id, { ...this.refreshState.get(id), refreshError: error });
    }
  }

  private afterLateChange(): void {
    void this.deps
      .reconcile()
      .catch(() => {})
      .then(() => this.emitChanged([]));
  }

  private withBudget<T>(p: Promise<T>, _label: string): Promise<T | typeof TIMED_OUT> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
      timer = setTimeout(() => resolve(TIMED_OUT), this.deps.budgetMs ?? PACKAGE_LOAD_BUDGET_MS);
      timer.unref?.();
    });
    p.catch(() => {}); // an abandoned promise must not surface as unhandled
    return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
  }

  private providerIds(): Set<string> {
    return new Set(this.getGroups().flatMap((g) => g.registrations.map((r) => r.name)));
  }

  private emitChanged(operationIds: string[], always = false): void {
    const ids = this.providerIds();
    const added = [...ids].filter((id) => !this.lastBroadcastIds.has(id));
    const removed = [...this.lastBroadcastIds].filter((id) => !ids.has(id));
    const state = this.status.state;
    const changed = added.length > 0 || removed.length > 0 || state !== this.lastBroadcastState;
    if (!changed && !operationIds.length && !always) return;
    this.lastBroadcastIds = ids;
    this.lastBroadcastState = state;
    this.deps.broadcast?.({ type: "package_providers_changed", state, added, removed, operationIds });
  }

  private async logRun(
    req: PackageProviderRunRequest,
    started: number,
    failures: PackageLoadFailure[],
    timedOut: string[],
    runError: string | undefined,
  ): Promise<void> {
    if (!this.deps.log) return;
    const duration = this.now() - started;
    const warnings = await this.getApplyStates();
    const nameTaken = warnings.filter((s) => s.warning?.kind === "name_taken").map((s) => s.name);
    const commandValue = warnings.filter((s) => s.warning?.kind === "command_value").map((s) => s.name);
    const parts = [
      `[package-providers] run trigger=${req.trigger}`,
      `duration=${duration}ms`,
      `state=${this.status.state}`,
      `providers=${this.providerIds().size}`,
      `name_taken=[${nameTaken.join(",")}]`,
      `command_value=[${commandValue.join(",")}]`,
      `failures=[${failures.map((f) => `${f.source}: ${f.error}`).join("; ")}]`,
      `timedOut=[${timedOut.join(",")}]`,
    ];
    if (runError) parts.push(`error=${runError}`);
    this.deps.log(parts.join(" "));
  }
}

const TIMED_OUT = Symbol("timed-out");

// ── Singleton ──────────────────────────────────────────────────────────────

let singleton: PackageProviderLoader | null = null;

/**
 * Server startup: hand the loader to the registry as its package source, then
 * start the first run in the background. Never awaited by startup; never rejects.
 */
export function startPackageProviderLoad(loader: PackageProviderLoader = getPackageProviderLoader()): Promise<void> {
  setPackageProviderSource(loader);
  return loader.requestRun({ trigger: "startup" });
}

/** Build the default loader against the selected import pi and the registry singleton. */
function createDefaultPackageProviderLoader(
  overrides: Partial<PackageProviderLoaderDeps> = {},
): PackageProviderLoader {
  return new PackageProviderLoader({
    loadPi: async () => (await getDefaultRegistry().resolveModule("pi-coding-agent")).module,
    agentDir: AGENT_DIR,
    neutralDir: DEFAULT_NEUTRAL_DIR,
    listManagedOwnership: () => {
      try {
        return listManagedPackageOwnership();
      } catch {
        return {};
      }
    },
    reconcile: async () => {
      await reconcilePackageProviders();
    },
    getApplyStates: getPackageApplyStates,
    refreshRuntime: async (ids) =>
      refreshPackageModelsShared((await getServerModelRuntime()).runtime as unknown as RefreshableRuntime, ids),
    log: (line) => console.log(line),
    ...overrides,
  });
}

/** The process-wide loader (created on first use). */
export function getPackageProviderLoader(): PackageProviderLoader {
  singleton ??= createDefaultPackageProviderLoader();
  return singleton;
}

/** Test seam: install (or clear) the process-wide loader. */
export function _setPackageProviderLoaderForTests(loader: PackageProviderLoader | null): void {
  singleton = loader;
}
