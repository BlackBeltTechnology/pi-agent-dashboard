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
export interface AliasFixtureAnswer {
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
  const goldens = readJson<Record<string, T>>(join(here, "goldens", `${surface}.json`));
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
  const answers = readJson<Record<string, AliasFixtureAnswer>>(join(here, "goldens", "resolver.json"));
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

/** Write (or remove, for null) `<home>/.pi/agent/providers.json` verbatim. */
export function writeProvidersJson(home: string, raw: string | null): void {
  const dir = join(home, ".pi", "agent");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "providers.json");
  if (raw === null) rmSync(file, { force: true });
  else writeFileSync(file, raw);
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
