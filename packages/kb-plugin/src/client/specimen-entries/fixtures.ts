/**
 * Knowledge-base specimen fixtures (welcome tutorial), typed from the kb-plugin's own wire types (`KbStats`, `KbSourcesResponse`,
 * `KbConfigResponse`). Paths are invented. See change: add-welcome-tutorial (task 5.3).
 */
import type { KbConfigResponse, KbSourcesResponse, KbStaleSummary, KbStats } from "../../shared/kb-plugin-types.js";

/** Which placement of the row to show: sidebar folder card, or inside a session card. */
export interface KbRowFixture {
  cwd: string;
  label: string;
  placement: "sidebar" | "card";
  stats: KbStats;
}

const POPULATED: KbStats = { files: 412, chunks: 3180, indexed: true, staleCount: 0, indexing: false, jobStatus: "idle", sourceCount: 1 };

const cwd = (name: string) => `/Users/you/projects/${name}`;

export const KB_ROW_FIXTURES: Readonly<Record<string, KbRowFixture>> = {
  populated: { cwd: cwd("kb-populated"), label: "acme-shop", placement: "sidebar", stats: POPULATED },
  stale: { cwd: cwd("kb-stale"), label: "acme-shop", placement: "sidebar", stats: { ...POPULATED, staleCount: 7 } },
  indexing: {
    cwd: cwd("kb-indexing"),
    label: "acme-shop",
    placement: "sidebar",
    stats: { ...POPULATED, files: 180, chunks: 1204, indexing: true, jobStatus: "running", progress: { root: ".", done: 180, total: 412 } },
  },
  "not-indexed": { cwd: cwd("kb-new"), label: "acme-shop", placement: "sidebar", stats: { files: 0, chunks: 0, indexed: false, staleCount: 0, indexing: false, jobStatus: "idle", sourceCount: 1 } },
  error: { cwd: cwd("kb-error"), label: "acme-shop", placement: "sidebar", stats: { ...POPULATED, indexed: false, chunks: 0, jobStatus: "error", lastError: "sqlite: database is locked" } },
  "card-populated": { cwd: cwd("kb-card"), label: "acme-shop", placement: "card", stats: POPULATED },
};

/** What the settings page reads of `ResolvedConfig` (the engine type is far wider; the page reads these fields only). */
type ConfigFields = Pick<KbConfigResponse["config"], "sources" | "include" | "exclude" | "dbPath" | "allSourceSpecs">;

export interface KbSettingsFixture {
  cwd: string;
  stats: KbStats;
  config: { config: ConfigFields; origin: KbConfigResponse["origin"]; projectPath: string };
  sources: KbSourcesResponse;
  staleSummary: KbStaleSummary;
}

const sourceSpecs = [{ kind: "filesystem", ref: "." }] as const;

export const KB_SETTINGS_FIXTURES: Readonly<Record<string, KbSettingsFixture>> = {
  /** A configured project: one filesystem source, indexed. */
  configured: {
    cwd: cwd("kb-settings"),
    stats: POPULATED,
    config: {
      config: { sources: [...sourceSpecs], allSourceSpecs: [...sourceSpecs], include: ["**/*.md"], exclude: ["node_modules/**", ".git/**"], dbPath: ".pi/dashboard/kb/index.db" },
      origin: "project",
      projectPath: `${cwd("kb-settings")}/.pi/dashboard/knowledge_base.json`,
    },
    sources: { sources: [{ ref: ".", kind: "filesystem", files: 412, trusted: null, outside: false, lastStatus: "ok", lastAt: 1_768_000_000_000 }] },
    staleSummary: { stale: 0, withDiff: 0, noBaseline: 0, agentsFiles: 0, fastModel: "anthropic/claude-haiku-4", subagentsInstalled: true, subagentLimit: 4, running: null },
  },
};
