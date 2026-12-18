/**
 * Recorded fixture alias provider (change: extract-roles-from-core, design
 * "Testing strategy" 1, task 1.2). A test double for the `@` alias prefix whose
 * answers are the layer-(a) resolver goldens (`goldens/resolver.json`), so core
 * seam tests never load the roles plugin (C2) yet see today's resolution.
 *
 * `alias-fixture.recorded.json` (configs + case rows) is written from the parity
 * corpus by the roles-plugin resolver golden test under `UPDATE_GOLDENS=1`.
 * Until the core alias seam exists, core tests drive today's disk path with
 * `writeProvidersJson`; later phases register `createFixtureAliasProvider`
 * instead — the goldens they compare against do not change.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AliasExpansion, AliasPurpose } from "@blackbelt-technology/pi-dashboard-shared/model-alias.js";
import { GOLDEN_DIR } from "./assert-golden.js";
import { setFixtureHome } from "./fixture-home.js";

const here = dirname(fileURLToPath(import.meta.url));
export const ALIAS_FIXTURE_RECORDED = join(here, "alias-fixture.recorded.json");

export interface AliasFixtureRecorded {
  registry: Array<{ provider: string; id: string; reasoning: boolean }>;
  configs: Record<string, string | null>;
  cases: Record<string, { config: string; ref: string }>;
  defaults: { configs: string[]; models: string[]; thinkingLevels: string[] };
  naming: { configs: string[] };
}

/** One resolver answer, exactly as recorded in `goldens/resolver.json`. */
interface AliasFixtureAnswer {
  resolveModelRef: Record<string, unknown>;
  resolveDefaultModel: Record<string, unknown>;
  lookupRole: { literal?: string; reason?: string; throws?: string };
  legacyProbe: Record<string, unknown>;
}

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, "utf8")) as T;
}

export function loadAliasFixture(): AliasFixtureRecorded {
  return readJson<AliasFixtureRecorded>(ALIAS_FIXTURE_RECORDED);
}

/**
 * Read a recorded golden value (never compares — use `assertGolden` for that).
 * Lets a core test feed a recorded plugin answer (e.g. the `GET /api/roles`
 * body of a corpus config, `roles-read/<config>|GET /api/roles`) into its own
 * seam without loading the plugin.
 */
export function readRecordedGolden<T = unknown>(caseId: string): T {
  const surface = caseId.slice(0, caseId.indexOf("/"));
  const goldens = readJson<Record<string, T>>(join(GOLDEN_DIR, `${surface}.json`));
  if (!Object.hasOwn(goldens, caseId)) throw new Error(`no recorded golden "${caseId}"`);
  return goldens[caseId] as T;
}

/** Case id of a corpus row in the `resolver` golden surface. */
export const resolverCaseId = (config: string, ref: string): string => `resolver/${config}|${ref}`;

export interface FixtureAliasProvider {
  prefix: "@";
  config: string;
  /** Raw `providers.json` text of the config (null = file absent). */
  providersJson: string | null;
  /** Recorded answer for `ref`; undefined when the ref is not under `@` or not in the corpus. */
  expand(ref: string): AliasFixtureAnswer | undefined;
}

export function createFixtureAliasProvider(config: string): FixtureAliasProvider {
  const recorded = loadAliasFixture();
  if (!Object.hasOwn(recorded.configs, config)) throw new Error(`unknown alias fixture config "${config}"`);
  const answers = readJson<Record<string, AliasFixtureAnswer>>(join(GOLDEN_DIR, "resolver.json"));
  return {
    prefix: "@",
    config,
    providersJson: recorded.configs[config] ?? null,
    expand(ref) {
      if (!ref.startsWith("@")) return undefined;
      return answers[resolverCaseId(config, ref)];
    },
  };
}

/**
 * The provider-contract answer (`AliasExpansion`: `{literal}` or
 * `{error, reason, available?}`) for the BARE alias `ref` under `config`,
 * derived from the recorded `lookupRole` answer + today's verbatim core error
 * texts (the strings the roles plugin takes over in P3). Undefined = silent
 * (not under `@`, not in the corpus, or today's resolver threw).
 */
export function fixtureExpansion(config: string, ref: string): AliasExpansion | undefined {
  const answer = createFixtureAliasProvider(config).expand(ref);
  if (!answer) return undefined;
  const { literal, reason } = answer.lookupRole;
  if (literal) return { literal };
  if (!reason) return undefined;
  if (ref === "@") return { error: `Invalid role alias "${ref}": empty role name.`, reason };
  const roles = (answer.legacyProbe.available as Record<string, string> | undefined) ?? {};
  return {
    error: `Role "${ref}" is not assigned in ~/.pi/agent/providers.json#roles.`,
    reason,
    available: { roles },
  };
}

/** Minimal pi bus surface (`pi.events` / `createEventBus()`). */
export interface FixtureBus {
  on(channel: string, handler: (data: unknown) => unknown): (() => void) | undefined | void;
}

/**
 * Attach the recorded fixture alias provider to a pi bus as the `@` provider:
 * pushes `@` on `model:alias-providers`, answers `model:expand-alias` from
 * {@link fixtureExpansion} (never overwrites an answered probe) and
 * `model:alias-defaults` with the roles plugin's defaults over the config's
 * role map. `config` is a getter so a test can switch the corpus config per
 * case. `onExpand` sees each offered probe (spy hook). Returns a detach fn.
 */
export function attachFixtureBusProvider(
  bus: FixtureBus,
  config: () => string,
  onExpand?: (probe: { ref: string }) => void,
): () => void {
  const offs = [
    bus.on("model:alias-providers", (data) => {
      (data as { prefixes: string[] }).prefixes.push("@");
    }),
    bus.on("model:expand-alias", (data) => {
      const probe = data as { ref: string } & AliasExpansion;
      if (!probe.ref.startsWith("@") || probe.literal !== undefined || probe.error !== undefined) return;
      onExpand?.(probe);
      const answer = fixtureExpansion(config(), probe.ref);
      if (answer) Object.assign(probe, answer);
    }),
    bus.on("model:alias-defaults", (data) => {
      const probe = data as { purpose: AliasPurpose; refs?: string[] };
      if (probe.refs === undefined) probe.refs = mapAliasDefaultRefs(probe.purpose, fixtureRoleMap(config()));
    }),
  ];
  return () => {
    for (const off of offs) if (typeof off === "function") off();
  };
}

/** Write (or remove, for null) `<home>/.pi/agent/providers.json` verbatim. */
export function writeProvidersJson(home: string, raw: string | null): void {
  const dir = join(home, ".pi", "agent");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "providers.json");
  // Always a FRESH file: `writeFileSync` onto an existing file keeps its mode,
  // so a 0600 left by a previous case's write would leak into the next case.
  rmSync(file, { force: true });
  if (raw !== null) writeFileSync(file, raw);
}

/**
 * Point `os.homedir()` (and `process.env.HOME`) at a fresh tmp dir for one test
 * file, so files never race on a shared `providers.json`. Requires the file's
 * `vi.mock("node:os", … mockOsHomedir …)` (see `fixture-home.ts`).
 * Returns the dir + a restore fn.
 */
export function useTmpHome(): { home: string; restore: () => void } {
  const prevEnv = process.env.HOME;
  const home = mkdtempSync(join(tmpdir(), "alias-fixture-home-"));
  process.env.HOME = home;
  setFixtureHome(home);
  return {
    home,
    restore() {
      process.env.HOME = prevEnv;
      setFixtureHome(undefined);
      rmSync(home, { recursive: true, force: true });
    },
  };
}

// ── Provider-contract test doubles (P4: core consumers read the seams) ──────

/** Server provider shape (`ServerAliasProvider`), restated to keep this module import-light. */
export interface TestServerAliasProvider {
  prefix: string;
  expand(ref: string): AliasExpansion;
  defaultRefs(purpose: AliasPurpose): string[];
}

const assigned = (roles: Record<string, string>, name: string): boolean =>
  typeof roles[name] === "string" && roles[name].trim() !== "";

/**
 * Provider-contract answer for a BARE alias over an in-memory alias map, with
 * the roles plugin's verbatim texts (a test double: core tests never load the
 * plugin).
 */
export function mapAliasExpansion(ref: string, roles: Record<string, string>): AliasExpansion {
  const name = ref.slice(1);
  if (!name) return { error: `Invalid role alias "${ref}": empty role name.`, reason: "empty role name" };
  if (assigned(roles, name)) return { literal: roles[name].trim() };
  return {
    error: `Role "${ref}" is not assigned in ~/.pi/agent/providers.json#roles.`,
    reason: `role '${name}' not configured yet`,
    available: { roles },
  };
}

/** The roles plugin's default refs by purpose, over an alias map. */
function mapAliasDefaultRefs(purpose: AliasPurpose, roles: Record<string, string>): string[] {
  if (purpose === "naming") return ["@naming", "@fast"];
  if (purpose === "brief") return ["@fast"];
  const names = Object.keys(roles).filter((n) => assigned(roles, n));
  const ordered = names.includes("fast") ? ["fast", ...names.filter((n) => n !== "fast")] : names;
  return ordered.map((n) => `@${n}`);
}

/** Server `@` provider double over a live alias map getter (read per call). */
export function createMapServerAliasProvider(roles: () => Record<string, string>): TestServerAliasProvider {
  return {
    prefix: "@",
    expand: (ref) => mapAliasExpansion(ref, roles()),
    defaultRefs: (purpose) => mapAliasDefaultRefs(purpose, roles()),
  };
}

/** Role map of a corpus config's raw `providers.json` (non-blank strings, trimmed; malformed/absent → `{}`). */
export function fixtureRoleMap(config: string): Record<string, string> {
  const raw = loadAliasFixture().configs[config];
  try {
    const roles = (JSON.parse(raw ?? "null") as { roles?: unknown } | null)?.roles;
    const out: Record<string, string> = {};
    if (roles && typeof roles === "object" && !Array.isArray(roles)) {
      for (const [k, v] of Object.entries(roles)) if (typeof v === "string" && v.trim() !== "") out[k] = v.trim();
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Server `@` provider double answering from the RECORDED corpus answers of
 * `config()` ({@link fixtureExpansion}; a ref outside the corpus answers `{}`),
 * default refs from the config's role map.
 */
export function createFixtureServerAliasProvider(config: () => string): TestServerAliasProvider {
  return {
    prefix: "@",
    expand: (ref) => fixtureExpansion(config(), ref) ?? {},
    defaultRefs: (purpose) => mapAliasDefaultRefs(purpose, fixtureRoleMap(config())),
  };
}

/** `GET /api/roles` body → live alias map (`role → ref`, unassigned → `""`), as the roles plugin client reads it. */
export function aliasMapFromRolesBody(body: {
  data?: Array<{ preset: string | null; roles?: Array<{ role: string; ref?: string | null }> }>;
}): Record<string, string> {
  const live = body.data?.find((g) => g.preset === null) ?? body.data?.[0];
  const out: Record<string, string> = {};
  for (const row of live?.roles ?? []) out[row.role] = row.ref ?? "";
  return out;
}

/** Browser `@` provider double: `undefined` map = first snapshot pending (`resolving`); `set` fires `subscribe`. */
export interface TestBrowserAliasProvider {
  prefix: string;
  list(): Array<{ name: string; literal?: string; reason?: string }> | undefined;
  resolve(ref: string):
    | { state: "resolving" }
    | { state: "resolved"; literal: string }
    | { state: "unresolved"; reason?: string; error?: string };
  subscribe(cb: () => void): () => void;
  set(roles: Record<string, string> | undefined): void;
  /** Override one answer (e.g. force `unresolved` for an assigned name). */
  override?: (ref: string) => ReturnType<TestBrowserAliasProvider["resolve"]> | undefined;
  /** Optional alias-set name (`BrowserAliasProvider.scope`), e.g. an active preset; assign to set. */
  scope?: () => string | null;
}

export function createMapBrowserAliasProvider(initial?: Record<string, string>): TestBrowserAliasProvider {
  let roles = initial;
  const listeners = new Set<() => void>();
  const p: TestBrowserAliasProvider = {
    prefix: "@",
    list: () =>
      roles === undefined
        ? undefined
        : Object.keys(roles).map((name) => {
            const { literal, reason } = mapAliasExpansion(`@${name}`, roles ?? {});
            return literal ? { name, literal } : { name, reason };
          }),
    resolve(ref) {
      const forced = p.override?.(ref);
      if (forced) return forced;
      if (roles === undefined) return { state: "resolving" };
      const { literal, reason, error } = mapAliasExpansion(ref, roles);
      return literal ? { state: "resolved", literal } : { state: "unresolved", reason, error };
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    set(next) {
      roles = next;
      for (const l of [...listeners]) l();
    },
  };
  return p;
}
