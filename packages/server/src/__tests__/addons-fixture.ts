/**
 * Shared fixture for the Add-ons hub route tests (catalog + toggle).
 * Builds a throwaway $HOME with a global settings file, plugin config, plugin
 * packages (discovered through `repoRoot`) and installed package directories,
 * and mounts `registerAddonsRoutes` with a fake package-manager wrapper.
 *
 * See change: addons-hub-feature-catalog.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { clearDiscoveryCache, clearStatusStore } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import Fastify, { type FastifyInstance } from "fastify";
import { registerAddonsRoutes } from "../routes/addons-routes.js";
import { registerPluginActivationRoutes, setPluginsEnabled } from "../routes/plugin-activation-routes.js";

export interface RawRow {
  source: string;
  scope: "user" | "project";
  filtered: boolean;
  installedPath?: string;
}

export interface PluginSpec {
  id: string;
  displayName?: string;
  packageName?: string;
  requires?: string[];
  dependsOn?: string[];
  bridge?: boolean;
  enabled?: boolean;
}

export interface AppOptions {
  /** Fastify `connectionTimeout` (socket idle timeout); default Fastify's. */
  connectionTimeout?: number;
  knownDirs?: string[];
  /** The shared known-folder set (sessions ∪ pins ∪ workspace folders); preferred over `knownDirs` when set. */
  knownCwds?: string[];
  setPluginsEnabled?: typeof setPluginsEnabled;
  writeSettingsText?: (file: string, text: string) => void;
  lookupNpm?: (name: string) => Promise<{ version?: string } | null>;
  /** Also mount the plain plugin routes (for the concurrency test). */
  withPluginRoutes?: boolean;
  /** Folder toggle trust gate; default proceeds (the real gate reads the real `~/.pi/agent`). */
  resolveTrust?: (cwd: string) => Promise<import("../pi/resource-toggle-trust.js").TrustGateResult>;
}

export class AddonsEnv {
  readonly home: string;
  readonly repoRoot: string;
  readonly agentDir: string;
  readonly settingsFile: string;
  readonly restoreFile: string;
  readonly configFile: string;
  readonly rows: RawRow[] = [];
  /** Folders created by `makeFolder`; they are admitted by the shared `admitCwd` guard. */
  readonly folders: string[] = [];
  readonly logs = { info: [] as string[], warn: [] as string[], error: [] as string[] };
  readonly broadcasts: unknown[] = [];
  /** A running package job: exclusive jobs wait for it (the real queue is FIFO, never busy 409). */
  private gate: Promise<void> = Promise.resolve();
  /** Make the queue busy until the returned function is called (a running install). */
  holdQueue(): () => void {
    let release!: () => void;
    const prev = this.gate;
    this.gate = new Promise<void>((r) => {
      release = r;
    }).then(() => undefined);
    void prev;
    return release;
  }
  app?: FastifyInstance;
  private originalHome: string | undefined;
  private pluginConfig: Record<string, { enabled: boolean }> = {};

  constructor(name: string) {
    this.home = path.join(os.tmpdir(), `addons-hub-${name}-${process.pid}-${Date.now()}`);
    this.repoRoot = path.join(this.home, "repo");
    this.agentDir = path.join(this.home, ".pi", "agent");
    this.settingsFile = path.join(this.agentDir, "settings.json");
    this.restoreFile = path.join(this.home, ".pi", "dashboard", "addon-toggle-restore.json");
    this.configFile = path.join(this.home, ".pi", "dashboard", "config.json");
    fs.rmSync(this.home, { recursive: true, force: true });
    fs.mkdirSync(this.agentDir, { recursive: true });
    fs.mkdirSync(path.join(this.repoRoot, "packages"), { recursive: true });
    this.originalHome = process.env.HOME;
    process.env.HOME = this.home;
    clearDiscoveryCache();
    clearStatusStore();
  }

  /** Write `~/.pi/agent/settings.json`. */
  writeSettings(json: unknown): void {
    fs.writeFileSync(this.settingsFile, typeof json === "string" ? json : `${JSON.stringify(json, null, 2)}\n`);
  }

  readSettings(): { packages: unknown[]; [k: string]: unknown } {
    return JSON.parse(fs.readFileSync(this.settingsFile, "utf-8"));
  }

  readRestore(): { records: Record<string, { original: unknown; filtered: unknown; identity: string }> } | undefined {
    try {
      return JSON.parse(fs.readFileSync(this.restoreFile, "utf-8"));
    } catch {
      return undefined;
    }
  }

  readPluginConfig(): Record<string, { enabled?: boolean }> {
    try {
      return JSON.parse(fs.readFileSync(this.configFile, "utf-8")).plugins ?? {};
    } catch {
      return {};
    }
  }

  addPlugin(spec: PluginSpec): void {
    const dir = path.join(this.repoRoot, "packages", spec.id);
    fs.mkdirSync(dir, { recursive: true });
    const manifest: Record<string, unknown> = { id: spec.id, displayName: spec.displayName ?? spec.id, claims: [] };
    if (spec.requires) manifest.requires = { piExtensions: spec.requires };
    if (spec.dependsOn) manifest.dependsOn = spec.dependsOn;
    if (spec.bridge) {
      manifest.bridge = "bridge.ts";
      fs.writeFileSync(path.join(dir, "bridge.ts"), "export default {};\n");
    }
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: spec.packageName ?? `@test/${spec.id}`,
        version: "0.0.0",
        "pi-dashboard-plugin": manifest,
      }),
    );
    this.pluginConfig[spec.id] = { enabled: spec.enabled ?? true };
    fs.mkdirSync(path.dirname(this.configFile), { recursive: true });
    fs.writeFileSync(this.configFile, JSON.stringify({ plugins: this.pluginConfig }, null, 2));
  }

  bridgePath(id: string): string {
    return path.join(this.repoRoot, "packages", id, "bridge.ts");
  }

  /** Register an installed global package (row + on-disk package.json). */
  addPackage(source: string, opts: { name?: string; dir?: string } = {}): string {
    const dir = opts.dir ?? path.join(this.home, "pkgs", (opts.name ?? source).replace(/[^\w.@-]/g, "_"));
    fs.mkdirSync(dir, { recursive: true });
    if (opts.name) fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: opts.name, version: "1.0.0" }));
    this.rows.push({ source, scope: "user", filtered: false, installedPath: dir });
    return dir;
  }

  /** Write a known folder's `.pi/settings.json`. */
  writeFolderSettings(dir: string, json: unknown): void {
    fs.mkdirSync(path.join(dir, ".pi"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".pi", "settings.json"), typeof json === "string" ? json : JSON.stringify(json));
  }

  /** A real folder (admitted as a known cwd). */
  makeFolder(name: string): string {
    const dir = path.join(this.home, "folders", name);
    fs.mkdirSync(dir, { recursive: true });
    this.folders.push(dir);
    return dir;
  }

  /** Register an installed folder-scope package row (`<cwd>/.pi` install). */
  addFolderPackage(source: string, opts: { name?: string; dir?: string } = {}): string {
    const dir = opts.dir ?? path.join(this.home, "pkgs", `project-${(opts.name ?? source).replace(/[^\w.@-]/g, "_")}`);
    fs.mkdirSync(dir, { recursive: true });
    if (opts.name) fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: opts.name, version: "1.0.0" }));
    this.rows.push({ source, scope: "project", filtered: false, installedPath: dir });
    return dir;
  }

  readFolderSettings(dir: string): { packages?: unknown[]; [k: string]: unknown } {
    return JSON.parse(fs.readFileSync(path.join(dir, ".pi", "settings.json"), "utf-8"));
  }

  folderSettingsRaw(dir: string): string | undefined {
    try {
      return fs.readFileSync(path.join(dir, ".pi", "settings.json"), "utf-8");
    } catch {
      return undefined;
    }
  }

  async makeApp(opts: AppOptions = {}): Promise<FastifyInstance> {
    const app = Fastify({ logger: false, maxParamLength: 1024, ...(opts.connectionTimeout !== undefined ? { connectionTimeout: opts.connectionTimeout } : {}) }); // mirrors server.ts
    const logs = this.logs;
    registerAddonsRoutes(app, {
      networkGuard: async () => undefined,
      packageManagerWrapper: {
        listInstalled: async () => this.rows as never,
        runExclusive: async (fn) => {
          while (true) {
            const g = this.gate;
            await g;
            if (g === this.gate) break;
          }
          return fn();
        },
      },
      broadcast: (m) => this.broadcasts.push(m),
      repoRoot: this.repoRoot,
      knownDirectories: () => [...(opts.knownDirs ?? []), ...this.folders],
      ...(opts.knownCwds ? { knownCwds: () => opts.knownCwds as string[] } : {}),
      lookupNpm: opts.lookupNpm ?? (async () => null),
      agentDir: () => this.agentDir,
      setPluginsEnabled: opts.setPluginsEnabled ?? setPluginsEnabled,
      writeSettingsText: opts.writeSettingsText,
      resolveTrust: opts.resolveTrust ?? (async () => ({ outcome: "proceed" as const })),
      log: {
        info: (m) => logs.info.push(m),
        warn: (m) => logs.warn.push(m),
        error: (m) => logs.error.push(m),
      },
    });
    if (opts.withPluginRoutes) {
      registerPluginActivationRoutes(app, {
        networkGuard: async () => undefined,
        broadcast: (m) => this.broadcasts.push(m),
        repoRoot: this.repoRoot,
      });
    }
    await app.ready();
    this.app = app;
    return app;
  }

  async toggle(featureId: string, body: Record<string, unknown>) {
    const res = await (this.app as FastifyInstance).inject({
      method: "POST",
      url: `/api/addons/${encodeURIComponent(featureId)}/toggle`,
      payload: body,
    });
    return { status: res.statusCode, body: res.json() as Record<string, any> };
  }

  async catalog() {
    const res = await (this.app as FastifyInstance).inject({ method: "GET", url: "/api/addons/catalog" });
    return { status: res.statusCode, body: res.json() as { success: boolean; features: any[] } };
  }

  async folderCatalog(cwd: string) {
    const res = await (this.app as FastifyInstance).inject({
      method: "GET",
      url: `/api/addons/catalog?scope=local&cwd=${encodeURIComponent(cwd)}`,
    });
    return { status: res.statusCode, body: res.json() as { success: boolean; features: any[]; folder?: any; error?: string } };
  }

  async folderToggle(featureId: string, cwd: string, enabled: boolean, extra: Record<string, unknown> = {}) {
    return this.toggle(featureId, { scope: "local", cwd, enabled, ...extra });
  }

  async cleanup(): Promise<void> {
    await this.app?.close();
    if (this.originalHome !== undefined) process.env.HOME = this.originalHome;
    else delete process.env.HOME;
    fs.rmSync(this.home, { recursive: true, force: true });
    clearDiscoveryCache();
    clearStatusStore();
  }
}

export const FILTERED = (source: string) => ({ source, extensions: [], skills: [], prompts: [], themes: [] });
