/**
 * Plugin capability routes: a TRUSTED plugin admits token-bearing anonymous GET/HEAD requests under its own
 * `/api/plugins/<id>/…` namespace, and every admission check agrees by construction.
 *
 * One registry, one onRequest hook (registered right after the host gate). The hook evaluates each request
 * ONCE: on GET/HEAD, when both the raw and the dot-resolved target lie under one registered prefix, it calls
 * that prefix's verifier a single time and records the outcome (`request.capability`, see
 * `capability-stamp.ts`). The identity floor, auth plugin, universal network guard, per-route network guard
 * and identity road gate read only that stamp, so a verifier is never judged twice or differently.
 *
 * Verifier contract: `verify(request): boolean`, synchronous, pure and cheap (a header read plus a lookup),
 * no reply access. A throw (or any non-`true` result) is a refusal. Credentials belong in headers: a denial
 * under a registered prefix logs the prefix only.
 *
 * Trust (bundled, `auth.trustedPlugins`, `auth.capabilityRoutePlugins`) is decided by the caller that binds
 * `ctx.registerCapabilityRoute`; this module owns the shape rules and the per-plugin ledger. API guardrails
 * against accidents, not a boundary against a malicious in-process plugin.
 *
 * See change: add-plugin-capability-routes (D1, D2, D3).
 */
import type { CapabilityRouteRegistration } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import type { FastifyReply, FastifyRequest } from "fastify";
import { type CapabilityScope, recordCapability } from "./capability-stamp.js";
import { parseGuardTarget } from "./localhost-guard.js";

interface Entry {
  readonly pluginId: string;
  readonly prefix: string;
  readonly verify: (request: FastifyRequest) => boolean;
}

const ID_RE = /^[a-z0-9-]+$/;
const SEGMENT_RE = /^[a-z0-9-]+$/;
const NAMESPACE = "/api/plugins/";

/** Throws with the reason a prefix is not acceptable for `pluginId`; returns normally when it is. */
function assertValidPrefix(pluginId: string, prefix: unknown): asserts prefix is string {
  if (typeof prefix !== "string") throw new Error(`[capability] plugin '${pluginId}': prefix must be a string`);
  // Literal check (no regex interpolation of the id): `/api/plugins/ab/` never satisfies plugin `a`.
  if (!prefix.startsWith(`${NAMESPACE}${pluginId}/`)) {
    throw new Error(`[capability] plugin '${pluginId}': prefix must start with ${NAMESPACE}${pluginId}/`);
  }
  if (!prefix.endsWith("/")) throw new Error(`[capability] plugin '${pluginId}': prefix must end with '/'`);
  const segments = prefix.slice(1, -1).split("/");
  if (!segments.every((s) => SEGMENT_RE.test(s))) {
    throw new Error(`[capability] plugin '${pluginId}': prefix segments must match [a-z0-9-]+`);
  }
}

export class CapabilityRegistry {
  private readonly entries = new Map<string, Entry>();

  /** Number of registered prefixes (the hook's cheap "nothing registered" exit). */
  get size(): number {
    return this.entries.size;
  }

  /** Registered prefixes, for diagnostics and tests. */
  list(): ReadonlyArray<{ pluginId: string; prefix: string }> {
    return [...this.entries.values()].map(({ pluginId, prefix }) => ({ pluginId, prefix }));
  }

  /**
   * Register `reg` for `pluginId`. Throws on an id or prefix outside the rules, or a prefix nested in or
   * containing a registered one (so selection is unambiguous). Returns an unregister handle.
   */
  register(pluginId: string, reg: CapabilityRouteRegistration): () => void {
    if (typeof pluginId !== "string" || !ID_RE.test(pluginId)) {
      throw new Error(`[capability] plugin id '${String(pluginId)}' must match ^[a-z0-9-]+$`);
    }
    if (!reg || typeof reg.verify !== "function") {
      throw new Error(`[capability] plugin '${pluginId}': verify must be a function`);
    }
    assertValidPrefix(pluginId, reg.prefix);
    const prefix = reg.prefix;
    for (const existing of this.entries.keys()) {
      if (existing.startsWith(prefix) || prefix.startsWith(existing)) {
        throw new Error(`[capability] plugin '${pluginId}': prefix ${prefix} overlaps registered prefix ${existing}`);
      }
    }
    const entry: Entry = { pluginId, prefix, verify: reg.verify };
    this.entries.set(prefix, entry);
    return () => {
      if (this.entries.get(prefix) === entry) this.entries.delete(prefix);
    };
  }

  /** Remove every prefix of `pluginId` (disable, teardown, failed activation). Returns the removed prefixes. */
  releasePlugin(pluginId: string): string[] {
    const removed: string[] = [];
    for (const [prefix, entry] of this.entries) {
      if (entry.pluginId !== pluginId) continue;
      this.entries.delete(prefix);
      removed.push(prefix);
    }
    return removed;
  }

  /** Remove the prefixes of each plugin `isLoaded` rejects (disabled or failed at load); returns their ids. */
  releaseUnloaded(isLoaded: (pluginId: string) => boolean): string[] {
    const ids = new Set([...this.entries.values()].map((e) => e.pluginId));
    const released: string[] = [];
    for (const id of ids) {
      if (isLoaded(id)) continue;
      this.releasePlugin(id);
      released.push(id);
    }
    return released;
  }

  /** The single entry whose prefix holds BOTH views of the target, if any. */
  match(raw: string, resolved: string): Entry | undefined {
    for (const entry of this.entries.values()) {
      if (raw.startsWith(entry.prefix) && resolved.startsWith(entry.prefix)) return entry;
    }
    return undefined;
  }
}

export function createCapabilityRegistry(): CapabilityRegistry {
  return new CapabilityRegistry();
}

export interface HostCapabilityRouteDeps {
  registry: CapabilityRegistry;
  /** Manifest id of the plugin this binding belongs to. */
  pluginId: string;
  /** The shared trust decision (bundled, `auth.trustedPlugins`, `auth.capabilityRoutePlugins`). */
  isTrusted: () => boolean;
  warn?: (line: string) => void;
}

/**
 * The `deps.registerCapabilityRoute` binding for one plugin: trust gate, then the registry. An untrusted
 * plugin gets an inert handle and ONE warning (it registers nothing, so it cannot squat a prefix);
 * `manifest.priority` never confers trust.
 */
export function createHostCapabilityRoute(deps: HostCapabilityRouteDeps): (reg: CapabilityRouteRegistration) => () => void {
  const warn = deps.warn ?? ((line: string) => console.warn(line));
  let warned = false;
  return (reg) => {
    if (!deps.isTrusted()) {
      if (!warned) {
        warned = true;
        warn(
          `[capability] plugin '${deps.pluginId}' is not trusted to register a capability route (bundled plugin, auth.trustedPlugins or auth.capabilityRoutePlugins); ignoring`,
        );
      }
      return () => {};
    }
    return deps.registry.register(deps.pluginId, reg);
  };
}

const REJECT_WINDOW_MS = 60_000;

export interface CapabilityStamperOptions {
  /** Warn sink (default `console.warn`). Receives one finished line, never a header or query value. */
  warn?: (line: string) => void;
  /** Window of one rejection line per prefix (default 60 s). */
  windowMs?: number;
}

export interface CapabilityStamper {
  /** onRequest hook: register it right after the host gate. */
  hook: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  /** Emit any pending rejection line now (server close, tests). */
  flush: () => void;
}

/**
 * Build the onRequest hook. Rejections are aggregated per prefix and written as ONE `[capability] reject`
 * warn line per window carrying the count (trailing edge), so a probing burst is one line and a request
 * under a registered prefix can never put a credential in the log: the line holds the prefix and counts.
 */
export function createCapabilityStamper(registry: CapabilityRegistry, opts: CapabilityStamperOptions = {}): CapabilityStamper {
  const warn = opts.warn ?? ((line: string) => console.warn(line));
  const windowMs = opts.windowMs ?? REJECT_WINDOW_MS;
  const pending = new Map<string, { count: number; threw: number; timer: ReturnType<typeof setTimeout> }>();

  const emit = (prefix: string): void => {
    const p = pending.get(prefix);
    if (!p) return;
    pending.delete(prefix);
    clearTimeout(p.timer);
    warn(`[capability] reject prefix=${prefix} count=${p.count}${p.threw > 0 ? ` verifier-threw=${p.threw}` : ""}`);
  };

  const noteReject = (prefix: string, threw: boolean): void => {
    const p = pending.get(prefix);
    if (p) {
      p.count++;
      if (threw) p.threw++;
      return;
    }
    const timer = setTimeout(() => emit(prefix), windowMs);
    timer.unref?.();
    pending.set(prefix, { count: 1, threw: threw ? 1 : 0, timer });
  };

  const hook = async (request: FastifyRequest): Promise<void> => {
    if (registry.size === 0) return;
    const target = parseGuardTarget(request.url);
    if (!target) return;
    const entry = registry.match(target.raw, target.resolved);
    if (!entry) return;
    const scope = (refused: boolean): CapabilityScope => ({ prefix: entry.prefix, refused });
    if (request.method !== "GET" && request.method !== "HEAD") {
      recordCapability(request, null, scope(false));
      return;
    }
    let accepted = false;
    let threw = false;
    try {
      accepted = entry.verify(request) === true;
    } catch {
      threw = true;
    }
    if (accepted) {
      recordCapability(request, { pluginId: entry.pluginId, prefix: entry.prefix }, scope(false));
      request.log?.debug?.({ pluginId: entry.pluginId, prefix: entry.prefix }, "[capability] admit");
      return;
    }
    recordCapability(request, null, scope(true));
    noteReject(entry.prefix, threw);
  };

  const flush = (): void => {
    for (const prefix of [...pending.keys()]) emit(prefix);
  };

  return { hook, flush };
}
