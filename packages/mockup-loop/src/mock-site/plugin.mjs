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
import { CLIENT_ERROR_MAX_BYTES, createClientErrors, redactPaths } from "./client-errors.mjs";
import { readDecisions } from "./decisions.mjs";
import { discoverMocks, mockRoots } from "./discover.mjs";
import { DEFAULT_FRAMEWORK, FRAMEWORK_ADAPTERS } from "./frameworks.mjs";
import { createOptimizerWatch } from "./optimizer-watch.mjs";
import { cacheDirOf, rootIdOf } from "./root-id.mjs";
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

const BOOT_GUARD_FILE = fileURLToPath(new URL("./boot-guard.js", import.meta.url));
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
/** Proof files this process wrote, removed on exit (a SIGKILL leftover is ignored later by its dead pid). */
const proofFiles = new Set();
let exitHookInstalled = false;

export { redactPaths };

/**
 * A loopback peer = loopback SOCKET and no `X-Forwarded-For` / `Forwarded` header: a host's reverse proxy reaches the site from
 * 127.0.0.1 for every remote viewer but sets X-Forwarded-For (design D12). A spoofed header only lowers privilege.
 * @param {import("node:http").IncomingMessage} req
 */
function isLoopbackPeer(req) {
  return LOOPBACK.has(req.socket?.remoteAddress ?? "") && !req.headers["x-forwarded-for"] && !req.headers.forwarded;
}

/** Rate-limit key: the first `X-Forwarded-For` hop when present, else the socket address. @param {import("node:http").IncomingMessage} req */
function peerKey(req) {
  const xff = req.headers["x-forwarded-for"];
  const first = (Array.isArray(xff) ? xff[0] : xff)?.split(",", 1)[0]?.trim();
  return first || req.socket?.remoteAddress || "unknown";
}

/**
 * The `?v=` hash the optimizer CURRENTLY serves for one dep file. Vite compares PER-DEPENDENCY hashes (not the global
 * `metadata.browserHash`, which changes when discovery adds a dep). Vite 6: `environments.client.depsOptimizer`; older: `_depsOptimizer`.
 * undefined = unreachable on this Vite.
 * @param {any} srv @param {string} depPath
 */
function currentOptimizedHash(srv, depPath) {
  const m = (srv.environments?.client?.depsOptimizer ?? srv._depsOptimizer ?? srv.depsOptimizer)?.metadata;
  const name = depPath.split("/").pop();
  for (const group of [m?.optimized, m?.chunks, m?.discovered]) {
    for (const info of Object.values(group ?? {})) {
      const i = /** @type {any} */ (info);
      if (typeof i?.file === "string" && i.file.split(/[\\/]/).pop() === name && typeof i.browserHash === "string") return i.browserHash;
    }
  }
  return undefined;
}

/** @param {string} file @param {unknown} data */
function writeProofFile(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
  proofFiles.add(file);
  if (!exitHookInstalled) {
    exitHookInstalled = true;
    process.once("exit", () => { for (const f of proofFiles) { try { fs.rmSync(f, { force: true }); } catch { /* best-effort */ } } });
  }
}

/** @param {string} file */
function removeProofFile(file) {
  proofFiles.delete(file);
  try { fs.rmSync(file, { force: true }); } catch { /* best-effort */ }
}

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
 * True exactly for the package's optional `vite` peer range: it leaves out every
 * release with a known deny bypass (last: GHSA-p4f5-76q4-ffq7) and 8.0–8.3,
 * which the mock site does not support.
 * @param {string} version
 */
export function isLanSafeVite(version) {
  const [maj, min, pat] = version.split(/[.-]/).map(Number);
  const n = maj * 1e6 + min * 1e3 + pat;
  if (maj === 6) return n >= 6_004_006;
  if (maj === 7) return n >= 7_003_008;
  return n >= 8_004_000;
}

/** An absolute path as a glob that matches only it: Vite 7+ reads every `optimizeDeps.entries` item as a glob. @param {string} p */
const literalGlob = (p) => p.split(path.sep).join("/").replace(/[\\()[\]{}*?!|]/g, "\\$&");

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
  /** Mock dirs the virtual module last listed (open or closed): an `unlinkDir` above one reloads. */
  let served = new Set(/** @type {string[]} */ ([]));
  const thumbIndex = createThumbIndex({ dir: thumbDir(projectRoot), themes: themes.filter((t) => !t.system).map((t) => t.id) });
  const rootId = rootIdOf(projectRoot);
  const cacheDir = cacheDirOf(projectRoot);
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
        if (!isLanSafeVite(version)) throw new Error(`mock-site: LAN mode refused on vite ${version} (not safe on a network); upgrade vite (>=6.4.6 <7, >=7.3.8 <8, >=8.4.0)`);
      }
      const { mocks } = current();
      deriveAliases(cfg);
      return {
        root: mockupsDir,
        // Per ROOT: roots sharing one symlinked node_modules must not re-bundle each other's `deps/` (design D6).
        cacheDir,
        appType: "custom",
        resolve: { dedupe: fw.dedupe },
        optimizeDeps: {
          entries: [path.join(siteDir, "main.tsx"), ...mocks.map((m) => m.file)].map(literalGlob),
          include: [...fw.include, ...peers],
        },
        server: {
          // Archived changes are never watched (243 MB of history on a big repo); see change: mock-site-load-budget (D3).
          watch: { ignored: ["**/openspec/changes/archive", "**/openspec/changes/archive/**"] },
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
        // Only OPEN mocks are imported; decided ones are listed by id / status / note (change: mock-site-load-budget, D1).
        const { mocks, errors } = current();
        const { decisions } = readDecisions(mocks);
        served = new Set(mocks.map((m) => m.dir));
        const open = mocks.filter((m) => !decisions[m.id]);
        const closed = mocks.filter((m) => decisions[m.id]).map((m) => {
          const d = decisions[m.id];
          return { id: m.id, status: d.status, by: d.by, ...(d.note ? { note: d.note } : {}) };
        });
        const imports = open.map((m, i) => `import m${i} from ${JSON.stringify(m.file)};`).join("\n");
        const list = open.map((m, i) => `{ id: ${JSON.stringify(m.id)}, mock: m${i} }`).join(",\n  ");
        return `${imports}\nexport const MOCKS = [\n  ${list}\n];\nexport const CLOSED = ${JSON.stringify(closed)};\nexport const ERRORS = ${JSON.stringify(errors)};\n`;
      }
      return null;
    },
    /**
     * Vite 6+: a created or deleted `mock.tsx` / `decision.json` is handled only by the coalesced update below (one
     * store update per mock-set change, never Vite's own add/unlink propagation as well).
     * @param {{ type: string, file: string }} o
     */
    hotUpdate(o) {
      const name = path.basename(o.file);
      if ((o.type === "create" || o.type === "delete") && (name === "mock.tsx" || name === "decision.json")) return [];
    },
    /** @param {any} srv */
    configureServer(srv) {
      for (const r of [mockupsDir, path.join(projectRoot, "openspec", "changes"), ...mockRoots(projectRoot)]) if (fs.existsSync(r)) srv.watcher.add(r);
      /**
       * The mock set changed (a mock or decision added / removed, a dir gone): hot-update the virtual module, accepted by
       * `site/mock-store.ts`, so open tabs update in place (no reload). Events within 300 ms are one update (a directory
       * move is `unlinkDir` + `add`). No-op when no page loaded the module. See change: fix-mock-site-stability (D1).
       */
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let pending;
      const reload = () => {
        // Invalidate at once (a page loading inside the burst window gets the current set); hot-update once per burst.
        const now = srv.moduleGraph.getModuleById("\0" + V_MOCKS);
        if (now) srv.moduleGraph.invalidateModule(now);
        clearTimeout(pending);
        pending = setTimeout(() => {
          const mod = srv.moduleGraph.getModuleById("\0" + V_MOCKS);
          if (mod) void srv.reloadModule(mod);
        }, 300);
      };
      /** @param {string} f */
      const onFs = (f) => {
        const name = path.basename(f);
        if (!f.startsWith(projectRoot) || f.includes(`${path.sep}archive${path.sep}`) || f.includes(`${path.sep}node_modules${path.sep}`)) return;
        if (name === "decision.json" || name === "mock.tsx") reload();
      };
      srv.watcher.on("add", onFs);
      srv.watcher.on("unlink", onFs);
      // A moved / deleted change or mock dir may be reported as the directory only.
      srv.watcher.on("unlinkDir", (/** @type {string} */ d) => {
        if ([...served].some((m) => m === d || m.startsWith(d + path.sep))) reload();
      });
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
      // ── lifecycle surface (change: harden-mock-site-lifecycle) ─────────────────────────────────────────────────────────────
      const startedAt = Date.now();
      const currentHash = (/** @type {string} */ depPath) => currentOptimizedHash(srv, depPath);
      const watch = createOptimizerWatch({ currentHash, cacheDir, restart: () => srv.restart(true) });
      const errors = createClientErrors();
      const ring = errors.ring;

      // Classify every `/deps/…?v=` answer by Vite's statusMessage, which is only reliable HERE (not over HTTP/2 or a proxy).
      srv.middlewares.use((/** @type {any} */ req, /** @type {any} */ res, /** @type {any} */ next) => {
        const url = String(req.url ?? "");
        if (url.includes("/deps/")) res.once("finish", () => watch.observe(url, res.statusCode, String(res.statusMessage ?? "")));
        next();
      });

      const address = () => { const a = srv.httpServer?.address(); return a && typeof a === "object" ? a.port : undefined; };
      srv.middlewares.use(`${base}__mock/health`, (/** @type {any} */ req, /** @type {any} */ res) => {
        if (req.method !== "GET" && req.method !== "HEAD") { res.statusCode = 404; return res.end(); }
        const optimizer = watch.snapshot();
        res.setHeader("cache-control", "no-store");
        // Full document for a loopback peer only; any other peer (LAN, proxied remote viewer) gets counters, no pid/paths/error text.
        const reduced = { mockSite: true, rootId, base, lan, optimizer: { ...optimizer, degraded: optimizer.degraded ? "degraded" : null }, pageErrorCount: ring.length };
        if (!isLoopbackPeer(req)) return send(res, 200, reduced);
        send(res, 200, { ...reduced, optimizer, pid: process.pid, port: address(), startedAt, pageErrors: ring.slice(-3) });
      });

      srv.middlewares.use(`${base}__mock/client-error`, (/** @type {any} */ req, /** @type {any} */ res) => {
        if (req.method !== "POST") { res.statusCode = 404; return res.end(); }
        /** Over the body cap: `413`, then drop the connection (a flood of bytes is not read). */
        const tooBig = () => { res.statusCode = 413; res.setHeader("connection", "close"); res.end(() => req.destroy()); };
        if (Number(req.headers["content-length"] ?? 0) > CLIENT_ERROR_MAX_BYTES) return tooBig();
        /** @type {Buffer[]} */
        const chunks = [];
        let size = 0;
        let refused = false;
        req.on("data", (/** @type {Buffer} */ c) => {
          size += c.length;
          if (size <= CLIENT_ERROR_MAX_BYTES) { chunks.push(c); return; }
          if (!refused) { refused = true; tooBig(); } // answer and drop the connection NOW: a streamed body cannot keep the socket busy
        });
        req.on("end", () => {
          if (refused) return;
          if (size > CLIENT_ERROR_MAX_BYTES) return tooBig();
          // Rate limited or malformed = still `204` with the ring untouched (the guard handles no response).
          errors.submit(peerKey(req), Buffer.concat(chunks));
          res.statusCode = 204;
          res.end();
        });
      });

      srv.middlewares.use(`${base}__mock/boot-guard.js`, (/** @type {any} */ req, /** @type {any} */ res) => {
        if (req.method !== "GET") { res.statusCode = 404; return res.end(); }
        try {
          res.setHeader("content-type", "text/javascript; charset=utf-8");
          res.setHeader("cache-control", "no-cache");
          res.end(fs.readFileSync(BOOT_GUARD_FILE));
        } catch { res.statusCode = 404; res.end(); }
      });

      // Proof file: `<cacheDir>/site-<port>.json` while this site listens (adoption + status discovery), removed on close.
      const http = srv.httpServer;
      if (http) {
        const writeProof = () => {
          const port = address();
          if (port === undefined) return;
          const file = path.join(cacheDir, `site-${port}.json`);
          try { writeProofFile(file, { pid: process.pid, port, startedAt, base, lan }); } catch { /* read-only tree: the site still serves, it just cannot be adopted */ }
          http.once("close", () => removeProofFile(file));
        };
        if (http.listening) writeProof(); else http.once("listening", writeProof);
      }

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
<body><div id="root"></div><script src="__mock/boot-guard.js"></script><script type="module" src="${fsUrl(path.join(siteDir, "main.tsx"))}"></script></body></html>`;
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

