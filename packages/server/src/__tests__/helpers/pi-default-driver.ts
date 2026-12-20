/**
 * Driver for the Default-model mirror goldens (tasks 1.10, 1.16): one
 * alias-default matrix row (design Testing strategy 4) saved through the real
 * `PUT /api/config` route, then the restart re-seed, drift repair
 * (`POST /api/pi-settings/sync-defaults`) and role changes through the host
 * re-mirror. Every step records pi `settings.json` bytes. Since P5 (task 5.2)
 * aliases resolve through the host `model.aliases` facade: a map `@` provider
 * double reads the fixture's providers.json per call (the roles plugin's disk
 * read), and the restart registers it AFTER the re-mirror exists (the first
 * `@` registration seeds; the first re-mirror never writes).
 * See change: extract-roles-from-core.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createAliasProviderRegistry } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { loadConfig } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import Fastify from "fastify";
import {
  type AliasFixtureRecorded,
  createMapServerAliasProvider,
  writeProvidersJson,
} from "../../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { setModelAliases } from "../../model-aliases.js";
import { createPiDefaultRemirror, seedOnFirstAtProvider } from "../../pi-default-remirror.js";
import { registerPiSettingsRoutes } from "../../routes/pi-settings-routes.js";
import { registerSystemRoutes } from "../../routes/system-routes.js";

const PI_SETTINGS_SEED = `${JSON.stringify({ defaultProvider: "picked", defaultModel: "in-pi", keep: 1 }, null, 2)}\n`;
const HAND_EDIT = `${JSON.stringify({ defaultProvider: "picked", defaultModel: "in-pi" }, null, 2)}\n`;

export interface DefaultRow {
  config: string;
  defaultModel: string;
  level: string;
}

export const defaultRowId = (r: DefaultRow): string => `${r.config}|${r.defaultModel}|${r.level}`;

export function defaultRows(fixture: AliasFixtureRecorded): DefaultRow[] {
  const out: DefaultRow[] = [];
  for (const config of fixture.defaults.configs)
    for (const defaultModel of fixture.defaults.models)
      for (const level of fixture.defaults.thinkingLevels) out.push({ config, defaultModel, level });
  return out;
}

function piFile(home: string): string {
  return join(home, ".pi", "agent", "settings.json");
}

function piBytes(home: string): string | null {
  return existsSync(piFile(home)) ? readFileSync(piFile(home), "utf8") : null;
}

function rolesOf(raw: string | null): Record<string, unknown> {
  try {
    return JSON.parse(raw ?? "") as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Role map of `<home>/.pi/agent/providers.json`, read per call (non-blank strings, trimmed; unreadable → `{}`). */
function diskRoles(home: string): Record<string, string> {
  let raw: string | null = null;
  try {
    raw = readFileSync(join(home, ".pi", "agent", "providers.json"), "utf8");
  } catch {
    /* absent / unreadable */
  }
  const roles = rolesOf(raw).roles;
  const out: Record<string, string> = {};
  if (roles && typeof roles === "object" && !Array.isArray(roles)) {
    for (const [k, v] of Object.entries(roles)) if (typeof v === "string" && v.trim() !== "") out[k] = v.trim();
  }
  return out;
}

/** Install a fresh host alias registry as the `model.aliases` facade and register the disk `@` provider. */
function installDiskAliasProvider(home: string, onFirstRegister?: (prefix: string) => void): void {
  const registry = createAliasProviderRegistry({ log: () => {}, warn: () => {}, onFirstRegister });
  setModelAliases(registry.facade);
  registry.register("roles", createMapServerAliasProvider(() => diskRoles(home)));
}

/** Fresh state for a row: providers.json from the fixture, seeded pi settings, empty dashboard config. */
export function resetRow(home: string, fixture: AliasFixtureRecorded, row: DefaultRow): void {
  writeProvidersJson(home, fixture.configs[row.config] ?? null);
  mkdirSync(join(home, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(home, ".pi", "dashboard", "config.json"), "{}\n");
  writeFileSync(piFile(home), PI_SETTINGS_SEED);
}

/** `PUT /api/config` with the row's default; returns status, mirror result and pi bytes. */
export async function saveDefault(home: string, row: DefaultRow) {
  installDiskAliasProvider(home);
  const app = Fastify();
  registerSystemRoutes(app, {
    sessionManager: {} as never,
    preferencesStore: { flush: () => {} } as never,
    metaPersistence: { flushAll: () => {} } as never,
    config: { port: 8000, piPort: 9999, dev: false } as never,
    networkGuard: (async () => {}) as never,
  } as never);
  const res = await app.inject({
    method: "PUT",
    url: "/api/config",
    payload: { defaultModel: row.defaultModel, defaultThinkingLevel: row.level },
  });
  await app.close();
  setModelAliases(undefined);
  const body = res.json() as { success?: boolean; piMirror?: unknown };
  return { status: res.statusCode, success: body.success, piMirror: body.piMirror ?? null, settings: piBytes(home) };
}

/** After a save: restart (provider registers after start → seed, no write), drift repair, then role changes through the re-mirror. */
export async function afterSave(home: string, fixture: AliasFixtureRecorded, row: DefaultRow) {
  const logs: string[] = [];
  const remirror = createPiDefaultRemirror({ readDashboardConfig: loadConfig, log: (m) => logs.push(m) });
  // Server restart: the provider registers after start; its first `@` registration seeds.
  installDiskAliasProvider(home, seedOnFirstAtProvider(remirror));
  await remirror.remirror();
  const restart = piBytes(home);

  writeFileSync(piFile(home), HAND_EDIT); // pi hand edit → drift
  const app = Fastify();
  registerPiSettingsRoutes(app, {
    networkGuard: (async () => {}) as never,
    reloadConnectedSessions: () => ({ reloadedSessions: 0, deferredSessions: 0 }),
    readDashboardConfig: loadConfig,
  });
  const sync = await app.inject({ method: "POST", url: "/api/pi-settings/sync-defaults" });
  await app.close();
  const syncBody = sync.json() as { success?: boolean; piMirror?: unknown; error?: string };
  const drift = { status: sync.statusCode, success: syncBody.success, piMirror: syncBody.piMirror ?? null, error: syncBody.error ?? null, settings: piBytes(home) };
  remirror.noteMirrorWrite();

  writeFileSync(piFile(home), HAND_EDIT);
  const base = rolesOf(fixture.configs[row.config] ?? null);
  const roles = (base.roles ?? {}) as Record<string, string>;
  writeProvidersJson(home, `${JSON.stringify({ ...base, roles: { ...roles, coding: "openai/gpt-5-mini" } }, null, 2)}\n`);
  await remirror.remirror();
  const unrelatedRoleChange = piBytes(home);

  writeProvidersJson(
    home,
    `${JSON.stringify({ ...base, roles: { ...roles, coding: "openai/gpt-5-mini", fast: "openai/gpt-5-mini", planning: "openai/gpt-5:low", reviewer: "anthropic/claude-opus-4-5" } }, null, 2)}\n`,
  );
  await remirror.remirror();
  const roleChange = piBytes(home);
  setModelAliases(undefined);
  return { restart, drift, unrelatedRoleChange, roleChange, logs, defaultModelRef: remirror.defaultModelRef() ?? null };
}
