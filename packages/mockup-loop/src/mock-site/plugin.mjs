// @ts-check
// `mockSite(options)` — Vite plugin that turns a project's `mockups/` into the
// live-component mock site. No runtime `vite` import (types only), so the pi
// extension loads without Vite. Read-only: decisions are written by the
// `mock-decide` CLI only. See change: add-live-component-mock-site (D1-D5),
// add-mock-site-exact-env (D2, D6, D8).
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { discoverWorkspaces, tsPathAliases, workspaceFallback, workspaceOf } from "./aliases.mjs";
import { readDecisions } from "./decisions.mjs";
import { discoverMocks, mockRoots } from "./discover.mjs";
import { DEFAULT_FRAMEWORK, FRAMEWORK_ADAPTERS } from "./frameworks.mjs";
import { createThumbIndex, thumbDir, thumbFileHandler } from "./thumbs.mjs";

const SITE_DIR = fileURLToPath(new URL("../../site/", import.meta.url));
const V_CONFIG = "virtual:mock-site/config";
const V_APP = "virtual:mock-site/app";
const V_MOCKS = "virtual:mock-site/mocks";
/** Optional peers of fixture / script panes: pre-bundled only when the project has them. */
const LAZY_PEERS = ["@mswjs/interceptors/fetch", "@mswjs/interceptors/XMLHttpRequest", "@mswjs/interceptors/WebSocket", "@testing-library/user-event"];

/**
 * @typedef {{ id: string, label: string, attrs?: Record<string, string|null>, system?: { dark: string, light: string } }} ThemeSpec
 * @typedef {{
 *   projectRoot: string,
 *   app?: string,
 *   title?: string,
 *   themes?: ThemeSpec[],
 *   appRoot?: string,
 *   aliases?: Record<string, string>,
 *   port?: number,
 *   lan?: boolean,
 * }} MockSiteOptions
 */

/** @param {string} p */
const fsUrl = (p) => `/@fs/${p.replace(/\\/g, "/").replace(/^\/+/, "")}`;

/** @param {import("node:http").ServerResponse} res @param {number} code @param {unknown} body */
function send(res, code, body) {
  res.statusCode = code;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(body));
}

/**
 * @param {MockSiteOptions} options
 * @returns {any} Vite plugin
 */
/**
 * LAN mode exposes the project over the network and relies on `server.fs.deny`.
 * False for Vite releases with a known deny bypass: GHSA-8jhw-289h-jh2g (<5.2.6),
 * GHSA-93m4-6634-74q7 (<5.4.21, 6.0–6.4.0, 7.0.0–7.0.7, 7.1.0–7.1.10) and
 * GHSA-8g5g-mxqh-grgj (6.4.4).
 * Mirrors the package's optional `vite` peer range.
 * @param {string} version
 */
export function isLanSafeVite(version) {
  const [maj, min, pat] = version.split(/[.-]/).map(Number);
  const n = maj * 1e6 + min * 1e3 + pat;
  if (maj === 5) return n >= 5_004_021;
  if (maj === 6) return n >= 6_004_001 && n !== 6_004_004;
  if (maj === 7) return min === 0 ? n >= 7_000_008 : min === 1 ? n >= 7_001_011 : true;
  return maj > 7;
}

export function mockSite(options) {
  const projectRoot = path.resolve(options.projectRoot);
  const mockupsDir = path.join(projectRoot, "mockups");
  const appFile = options.app ? path.resolve(mockupsDir, options.app) : null;
  const fw = FRAMEWORK_ADAPTERS[DEFAULT_FRAMEWORK];
  const req = createRequire(path.join(projectRoot, "package.json"));
  const peers = LAZY_PEERS.filter((p) => { try { req.resolve(p); return true; } catch { return false; } });
  const lan = options.lan ?? process.env.MOCK_SITE_LAN === "1";
  const siteDir = fs.existsSync(SITE_DIR) ? SITE_DIR : path.join(path.dirname(fileURLToPath(import.meta.url)), "../../site/");
  const themes = options.themes ?? [
    { id: "system", label: "System", system: { dark: "dark", light: "light" } },
    { id: "dark", label: "Dark", attrs: { "data-theme": "dark" } },
    { id: "light", label: "Light", attrs: { "data-theme": "light" } },
  ];
  const current = () => discoverMocks(projectRoot);
  const thumbIndex = createThumbIndex({ dir: thumbDir(projectRoot), themes: themes.filter((t) => !t.system).map((t) => t.id) });
  /** The resolved Vite `base` (always ends with `/`). The plugin mounts BEFORE Vite's base middleware, so paths arrive unstripped. */
  let base = "/";
  const workspaces = [...new Map([options.projectRoot, options.appRoot].flatMap((r) => (r ? discoverWorkspaces(path.resolve(r)) : [])).map((p) => [p.name, p])).values()];
  let logged = false;
  /** Options aliases first, then the app's and other plugins' entries, then TypeScript `paths`; logged once. @param {any} cfg */
  const deriveAliases = (cfg) => {
    const opt = [{ find: /^mock-site\/kit$/, replacement: path.join(siteDir, "kit.tsx") }, ...Object.entries(options.aliases ?? {}).map(([find, replacement]) => ({ find, replacement }))];
    const cur = cfg.resolve?.alias ?? [];
    const rest = Array.isArray(cur) ? cur : Object.entries(cur).map(([find, replacement]) => ({ find, replacement }));
    const ts = tsPathAliases(options.appRoot ? path.resolve(options.appRoot) : projectRoot);
    cfg.resolve = { ...cfg.resolve, alias: [...opt, ...rest, ...ts] };
    if (!logged) {
      logged = true;
      console.log(`mock-site: derived ${ts.length} TypeScript path alias(es)${ts.length ? ` (${ts.map((e) => String(e.find)).join(", ")})` : ""}, ${workspaces.length} workspace package(s) for subpath fallback`);
    }
  };

  return {
    name: "mock-site",
    enforce: "pre",
    /** @param {any} c */
    configResolved(c) {
      base = typeof c.base === "string" && c.base.startsWith("/") ? c.base.replace(/\/*$/, "/") : "/";
    },
    // Post order: this hook MUTATES `cfg.resolve.alias` so the final first-match order is options aliases, the app
    // build config's aliases, other plugins' entries, TypeScript paths (a returned list would merge in FRONT).
    config: { order: "post", async handler(/** @type {any} */ cfg) {
      if (lan) {
        const { version } = await import("vite");
        if (!isLanSafeVite(version)) throw new Error(`mock-site: LAN mode refused on vite ${version} (known server.fs.deny bypass); upgrade vite (>=5.4.21 <6, >=6.4.1 except 6.4.4, >=7.0.8, >=7.1.11)`);
      }
      const { mocks } = current();
      deriveAliases(cfg);
      return {
        root: mockupsDir,
        cacheDir: path.join(projectRoot, "node_modules", ".vite-mock-site"),
        appType: "custom",
        resolve: { dedupe: fw.dedupe },
        optimizeDeps: {
          entries: [path.join(siteDir, "main.tsx"), ...mocks.map((m) => m.file)],
          include: [...fw.include, ...peers],
        },
        server: {
          host: lan ? "0.0.0.0" : "127.0.0.1",
          ...(options.port ? { port: options.port, strictPort: true } : {}),
          fs: {
            allow: [siteDir, projectRoot, ...(options.appRoot ? [path.resolve(options.appRoot)] : [])],
            // LAN mode REPLACES Vite's deny list, so restate its defaults (and newer
            // Vite ones) before adding ours.
            ...(lan ? { deny: [".env", ".env.*", "*.{crt,cer,der,pem,key,p12,pfx}", "**/.git/**", "**/.yarnrc.yml", "**/.npmrc", "**/.pi/**",
              // secret DATA files by extension only — a bare *secret* glob would also block app modules (SecretsPanel.tsx)
              "**/.secrets", "**/.secrets/**", "**/*.secret", "**/*secret*.{json,yaml,yml,env,txt,ini,toml}", "**/.secrets*.{json,yaml,yml,env,txt}"] } : {}),
          },
        },
      };
    } },
    /**
     * Virtual modules; then a workspace subpath fallback: a `<package>/<sub>` import normal resolution (incl. the
     * package's `exports`) misses maps into the package directory when that file exists.
     * @this {any} @param {string} id @param {string} [importer]
     */
    async resolveId(id, importer) {
      if (id === V_CONFIG || id === V_APP || id === V_MOCKS) return "\0" + id;
      if (!workspaceOf(workspaces, id)) return null;
      if (await this.resolve(id, importer, { skipSelf: true })) return null;
      return workspaceFallback(workspaces, id);
    },
    /** @param {string} id */
    load(id) {
      if (id === "\0" + V_CONFIG) return `export const MOCK_CONFIG = ${JSON.stringify({ title: options.title ?? "Mocks", themes })};`;
      if (id === "\0" + V_APP) return appFile ? `export * from ${JSON.stringify(appFile)};` : "export const setup = undefined;\nexport const Providers = (p) => p.children;\n";
      if (id === "\0" + V_MOCKS) {
        const { mocks, errors } = current();
        const imports = mocks.map((m, i) => `import m${i} from ${JSON.stringify(m.file)};`).join("\n");
        const list = mocks.map((m, i) => `{ id: ${JSON.stringify(m.id)}, mock: m${i} }`).join(",\n  ");
        return `${imports}\nexport const MOCKS = [\n  ${list}\n];\nexport const ERRORS = ${JSON.stringify(errors)};\n`;
      }
      return null;
    },
    /** @param {any} srv */
    configureServer(srv) {
      for (const r of [mockupsDir, path.join(projectRoot, "openspec", "changes"), ...mockRoots(projectRoot)]) if (fs.existsSync(r)) srv.watcher.add(r);
      /** @param {string} f */
      const onFs = (f) => {
        const name = path.basename(f);
        if (!f.startsWith(projectRoot) || f.includes(`${path.sep}archive${path.sep}`) || f.includes(`${path.sep}node_modules${path.sep}`)) return;
        if (name === "decision.json") srv.ws.send({ type: "custom", event: "mock:decisions" });
        if (name === "mock.tsx") {
          const mod = srv.moduleGraph.getModuleById("\0" + V_MOCKS);
          if (mod) srv.moduleGraph.invalidateModule(mod);
          srv.ws.send({ type: "full-reload" });
        }
      };
      srv.watcher.on("add", onFs);
      srv.watcher.on("unlink", onFs);
      srv.watcher.on("change", (/** @type {string} */ f) => { if (path.basename(f) === "decision.json") onFs(f); });

      srv.middlewares.use(`${base}__mock/decisions`, (/** @type {any} */ _req, /** @type {any} */ res) => {
        const { mocks, errors } = current();
        const { decisions, warnings } = readDecisions(mocks);
        send(res, 200, { mockSite: true, decisions, warnings, errors });
      });

      // Play-placeholder thumbnails (`mock-thumbs`): the current-only index (cached per mock, dropped on any
      // watcher change) and the PNGs (hardened: one decoded segment, pattern, inside the dir, regular file).
      srv.middlewares.use(`${base}__mock/thumbs`, (/** @type {any} */ req, /** @type {any} */ res) => {
        try {
          const q = new URL(req.url ?? "/", "http://x").searchParams;
          const id = q.get("mock") ?? "";
          /** @type {Record<string, number> | undefined} */
          let widths;
          try { widths = q.get("widths") ? JSON.parse(/** @type {string} */ (q.get("widths"))) : undefined; } catch { widths = undefined; }
          send(res, 200, { thumbs: thumbIndex.get(id, widths) });
        } catch (e) {
          send(res, 500, { error: String(/** @type {Error} */ (e)?.message ?? e) });
        }
      });
      srv.middlewares.use(`${base}__mock/thumb`, thumbFileHandler(() => thumbDir(projectRoot)));
      for (const ev of ["add", "change", "unlink"]) srv.watcher.on(ev, () => thumbIndex.invalidate());

      // HTML entry (the package ships no index.html): `/` and `/?pane=…`.
      srv.middlewares.use(async (/** @type {any} */ req, /** @type {any} */ res, /** @type {any} */ next) => {
        // Path only: `new URL("//…", base)` reads `//` as an authority and throws, killing the site.
        const pathname = (req.url ?? "/").split(/[?#]/, 1)[0];
        // `<base minus the slash>` redirects to the base (Vite only does so for some `Accept` headers).
        if (req.method === "GET" && base !== "/" && pathname === base.slice(0, -1)) {
          res.statusCode = 302;
          res.setHeader("location", base + (req.url ?? "").slice(pathname.length));
          return res.end();
        }
        if (req.method !== "GET" || (pathname !== base && pathname !== `${base}index.html`)) return next();
        const html = `<!doctype html>
<html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>${(options.title ?? "Mocks").replace(/[<&]/g, "")}</title></head>
<body><div id="root"></div><script type="module" src="${fsUrl(path.join(siteDir, "main.tsx"))}"></script></body></html>`;
        try {
          const out = await srv.transformIndexHtml(req.url, html);
          res.statusCode = 200;
          res.setHeader("content-type", "text/html");
          res.end(out);
        } catch (e) {
          next(e);
        }
      });
    },
  };
}

