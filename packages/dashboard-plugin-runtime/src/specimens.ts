/**
 * Specimen contract (subpath `@blackbelt-technology/dashboard-plugin-runtime/specimens`): how a package
 * contributes live, fixture-driven UI figures to the welcome tutorial WITHOUT the tutorial (or the client)
 * importing the package. A package ships `src/specimens.tsx` exporting `specimens: Record<string, ErasedSpecimenSpec>`
 * built with `definePluginSpecimen`; the welcome build discovers `packages/<name>/src/specimens.tsx` by glob and
 * wraps each spec in the client's `SpecimenProvider` (mock store, mock REST, in-memory storage, theme, language).
 *
 * Types + one helper only: no React runtime, no network. `mockRoute` is typed from the fixture the author passes
 * (`mockRoute<KbStats>(…)`), never `any`. See change: add-welcome-tutorial (tasks 5.2, 5.3).
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import type { ComponentType } from "react";

/** What a mock REST handler sees of the request. `body` is the parsed JSON request body (or `undefined`). */
export interface MockRequest {
  url: URL;
  method: string;
  body: unknown;
}

export type MockHandler<T> = (req: MockRequest) => T | Promise<T>;

export interface MockRouteOptions {
  status?: number;
  /** Every listed query param must be present with this value (lets two specimens share one endpoint by id/cwd). */
  query?: Readonly<Record<string, string>>;
}

export interface MockRoute {
  method: string;
  /** Exact pathname, or a pattern tested against the pathname. */
  path: string | RegExp;
  query?: Readonly<Record<string, string>>;
  status: number;
  respond: MockHandler<unknown>;
}

/** A route answering `T` (a literal fixture, or a function of the request). */
export function mockRoute<T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string | RegExp,
  response: T | MockHandler<T>,
  options: MockRouteOptions = {},
): MockRoute {
  const respond: MockHandler<unknown> = typeof response === "function" ? (response as MockHandler<T>) : () => response;
  return { method, path, query: options.query, status: options.status ?? 200, respond };
}

/** Plugin catalog as exported by a plugin (`catalog`): language → unprefixed key → text. */
export type SpecimenCatalog = Partial<Record<"en" | "hu" | "zh-CN", Record<string, string>>>;

/** What one fixture needs around its component. */
export interface SpecimenEnvSpec {
  /** REST calls the component makes, answered from fixtures. */
  routes?: readonly MockRoute[];
  /** Plugin id → config blob, as `usePluginConfig` reads it (module-level store: last write wins). */
  pluginConfigs?: Record<string, Record<string, unknown>>;
  /** Sessions the mock WS store exposes (`useAllSessions`, `useSessionState`). */
  sessions?: DashboardSession[];
  /** Initial in-memory router location (default `/`). */
  path?: string;
  /**
   * Render as plugin `<id>`'s slot contribution: `CurrentPluginLayer` (so `usePluginConfig` / the scoped `useT`
   * resolve) + `catalog` registered under `plugin.<id>.` for the active language.
   */
  plugin?: { id: string; catalog?: SpecimenCatalog };
}

export interface SpecimenSpec<F> {
  /** Named fixtures, typed from the shared / plugin API types by the author. */
  fixtures: Readonly<Record<string, F>>;
  /**
   * `true` when the component reads module-global state or ID-less endpoints (e.g. `/api/provider-auth/status`):
   * only ONE fixture of this specimen may be mounted per page (the gallery shows a picker). Specimens keyed by
   * `cwd` / id in their requests can coexist.
   */
  exclusive?: boolean;
  /** Environment per fixture (REST routes, plugin configs, sessions, URL). */
  env?: (fixture: F) => SpecimenEnvSpec;
  /** Lazy slot: `() => import("./client/specimen-entries")` whose default export renders the component for a fixture. */
  load: () => Promise<{ default: ComponentType<{ fixture: F }> }>;
}

/** Registry entry with the fixture type erased (the one cast, in `definePluginSpecimen`). */
export interface ErasedSpecimenSpec {
  fixtures: Readonly<Record<string, unknown>>;
  exclusive?: boolean;
  env?: (fixture: unknown) => SpecimenEnvSpec;
  load: () => Promise<{ default: ComponentType<{ fixture: unknown }> }>;
}

export function definePluginSpecimen<F>(spec: SpecimenSpec<F>): ErasedSpecimenSpec {
  return spec as unknown as ErasedSpecimenSpec;
}
