/**
 * Drift checks between the shared provider settings catalogue and the pi-ai
 * copy the installed pi-coding-agent resolves. Each check takes the catalogue
 * as data so tests can feed a mutated copy and see it fail.
 *
 * pi-ai's `exports` map is import-only and omits `env-api-keys.js`, so no
 * package specifier is used: the pi-ai directory is found by Node's lookup walk
 * from pi-coding-agent's package directory, `dist/**\/*.js` is read as text
 * (names), and `dist/providers/*.js` is loaded by file URL (logins, resolve).
 * See change: add-provider-env-config (D2).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { EnvField, ProviderEnvEntry } from "@blackbelt-technology/pi-dashboard-shared/provider-env-catalog.js";

export interface CatalogueData {
  catalog: Readonly<Record<string, ProviderEnvEntry>>;
  keyEnv: Readonly<Record<string, readonly string[]>>;
  common: readonly EnvField[];
}

/**
 * Names pi-ai reads that the catalogue deliberately does not list.
 * - OAuth-flow hosts (not provider settings): PI_OAUTH_CALLBACK_HOST, KIMI_*_OAUTH_HOST.
 * - ALL_PROXY: derived proxy name; settable under Advanced like any name.
 */
const DRIFT_EXCLUSIONS: readonly string[] = [
  "PI_OAUTH_CALLBACK_HOST",
  "KIMI_CODE_OAUTH_HOST",
  "KIMI_OAUTH_HOST",
  "ALL_PROXY",
];

/** pi-coding-agent dir, then pi-ai by Node's lookup walk from it. */
export function locatePiAi(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const findUp = (from: string, rel: string): string | null => {
    let dir = from;
    for (;;) {
      const candidate = path.join(dir, "node_modules", rel);
      if (fs.existsSync(path.join(candidate, "package.json"))) return candidate;
      const parent = path.dirname(dir);
      if (parent === dir) return null;
      dir = parent;
    }
  };
  const agent = findUp(here, "@earendil-works/pi-coding-agent");
  if (!agent) throw new Error("pi-coding-agent not found");
  // Node's walk starts INSIDE the package dir (its own node_modules first).
  const ai = findUp(agent, "@earendil-works/pi-ai");
  if (!ai) throw new Error("pi-ai not found from pi-coding-agent");
  return fs.realpathSync(ai);
}

function jsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...jsFiles(p));
    else if (e.name.endsWith(".js")) out.push(p);
  }
  return out;
}

/** Variable name → pi-ai files (relative to dist/) that read it. */
export function scanPiAiNames(piAiDir: string): Map<string, Set<string>> {
  const dist = path.join(piAiDir, "dist");
  const found = new Map<string, Set<string>>();
  const add = (name: string, file: string) => {
    const rel = path.relative(dist, file).split(path.sep).join("/");
    const set = found.get(name) ?? new Set<string>();
    set.add(rel);
    found.set(name, set);
  };
  for (const file of jsFiles(dist)) {
    if (file.endsWith(".models.js") || file.includes(`${path.sep}bundle${path.sep}`)) continue;
    const text = fs.readFileSync(file, "utf-8");
    for (const m of text.matchAll(/getProviderEnvValue\(\s*"([A-Za-z_][A-Za-z0-9_]*)"/g)) add(m[1], file);
    if (file.endsWith(`${path.sep}env-api-keys.js`)) {
      for (const m of text.matchAll(/"([A-Z][A-Z0-9]*_[A-Z0-9_]+)"/g)) add(m[1], file);
    }
    if (file.includes(`${path.sep}providers${path.sep}`)) {
      for (const m of text.matchAll(/\benv\(\s*"([A-Z][A-Z0-9_]+)"\s*\)/g)) add(m[1], file);
      for (const m of text.matchAll(/\benv\??\.([A-Z][A-Z0-9_]+)\b/g)) add(m[1], file);
      for (const m of text.matchAll(/const ([A-Z][A-Z0-9_]+) = "([A-Z][A-Z0-9_]+)";/g)) if (m[1] === m[2]) add(m[2], file);
    }
  }
  // Protocol-derived proxy names (utils/node-http-proxy.js builds `<protocol>_proxy`).
  const proxyFile = path.join(dist, "utils", "node-http-proxy.js");
  const proxy = fs.readFileSync(proxyFile, "utf-8");
  if (!proxy.includes("`${protocol}_proxy`") || !proxy.includes('"no_proxy"') || !proxy.includes('"all_proxy"')) {
    throw new Error("utils/node-http-proxy.js no longer derives <protocol>_proxy / no_proxy / all_proxy — update the drift test");
  }
  for (const n of ["HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY"]) add(n, proxyFile);
  return found;
}

function catalogueNames(data: CatalogueData): Set<string> {
  const names = new Set<string>();
  for (const f of data.common) names.add(f.name.toUpperCase());
  for (const list of Object.values(data.keyEnv)) for (const n of list) names.add(n);
  for (const entry of Object.values(data.catalog)) {
    for (const m of entry.methods) for (const f of m.fields) if (!f.endpoint) names.add(f.name);
    for (const f of entry.extraFields ?? []) names.add(f.name);
  }
  return names;
}

/** Item 1: failures naming the variable (and, for an unlisted one, the files reading it). */
export function checkNames(data: CatalogueData, scanned: Map<string, Set<string>>): string[] {
  const failures: string[] = [];
  const catalogued = catalogueNames(data);
  const excluded = new Set(DRIFT_EXCLUSIONS);
  for (const [name, files] of scanned) {
    if (!catalogued.has(name) && !excluded.has(name)) failures.push(`pi-ai reads ${name} (${[...files].sort().join(", ")}) — not catalogued or excluded`);
  }
  for (const name of catalogued) {
    if (!scanned.has(name)) failures.push(`catalogue lists ${name}, which the installed pi-ai no longer reads`);
  }
  return failures;
}

interface PiApiKeyAuth {
  login?: (interaction: unknown) => Promise<unknown>;
  resolve?: (args: unknown) => Promise<{ env?: Record<string, string> } | undefined>;
}

/** The api-key auth of a pi-ai provider, loaded by file URL. */
async function loadPiApiKeyAuth(piAiDir: string, providerId: string): Promise<PiApiKeyAuth | undefined> {
  const file = path.join(piAiDir, "dist", "providers", `${providerId}.js`);
  if (!fs.existsSync(file)) return undefined;
  const mod = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
  for (const [name, fn] of Object.entries(mod)) {
    if (typeof fn !== "function" || !name.endsWith("Provider")) continue;
    const provider = (fn as () => { id?: string; auth?: { apiKey?: PiApiKeyAuth } })();
    if (provider?.id === providerId) return provider.auth?.apiKey;
  }
  return undefined;
}

const STOP = Symbol("stop");

/** Option ids of the login's first `select` prompt, or `null` when its first prompt is not a select. */
async function piLoginOptions(auth: PiApiKeyAuth): Promise<string[] | null> {
  let options: string[] | null = null;
  const interaction = {
    signal: new AbortController().signal,
    notify: () => {},
    prompt: async (p: { type: string; options?: { id: string }[] }) => {
      if (p.type === "select") options = (p.options ?? []).map((o) => o.id);
      throw STOP;
    },
  };
  try {
    await auth.login?.(interaction);
  } catch (err) {
    if (err !== STOP) throw err;
  }
  return options;
}

/** Item 2: catalogue `piLoginOption`s vs pi's login options. */
export async function checkMethods(data: CatalogueData, piAiDir: string, excludedOptions: Record<string, string[]> = {}): Promise<string[]> {
  const failures: string[] = [];
  for (const [id, entry] of Object.entries(data.catalog)) {
    const auth = await loadPiApiKeyAuth(piAiDir, id);
    if (!auth?.login) continue;
    const options = await piLoginOptions(auth);
    const mapped = entry.methods.map((m) => m.piLoginOption).filter((o): o is string => !!o);
    if (options === null) {
      if (mapped.length) failures.push(`${id}: pi's login has no method select, catalogue maps ${mapped.join(", ")}`);
      continue;
    }
    for (const o of mapped) if (!options.includes(o)) failures.push(`${id}: catalogue maps login option ${o}, which pi does not offer`);
    for (const o of options) {
      if (!mapped.includes(o) && !(excludedOptions[id] ?? []).includes(o)) failures.push(`${id}: pi offers login option ${o}, not mapped or excluded`);
    }
  }
  return failures;
}

const MARKER = "PI_DASHBOARD_DRIFT_MARKER";

/** Item 3: does pi's `resolve` return the stored env for each method? Empty ambient env, files exist. */
export async function checkPassthrough(data: CatalogueData, piAiDir: string): Promise<string[]> {
  const failures: string[] = [];
  for (const [id, entry] of Object.entries(data.catalog)) {
    const auth = await loadPiApiKeyAuth(piAiDir, id);
    if (!auth?.resolve) {
      failures.push(`${id}: no pi api-key resolve found`);
      continue;
    }
    for (const method of entry.methods) {
      const env: Record<string, string> = { [MARKER]: "1" };
      for (const f of method.fields) if (f.required) env[f.name] = f.kind === "file" ? "/tmp/drift-key.json" : (f.default ?? "x");
      const credential = { type: "api_key", ...(method.key !== "none" ? { key: "drift-key" } : {}), env };
      const ctx = { env: async () => undefined, fileExists: async () => true };
      let result: { env?: Record<string, string> } | undefined;
      try {
        result = await auth.resolve({ ctx, credential, signal: new AbortController().signal });
      } catch {
        result = undefined;
      }
      const passes = result?.env?.[MARKER] === "1";
      if (passes !== method.envPassthrough) {
        failures.push(`${id} / ${method.id}: pi ${passes ? "passes" : "does not pass"} the stored env, catalogue says envPassthrough=${method.envPassthrough}`);
      }
    }
  }
  return failures;
}

const SECRET_WORDS = new Set(["KEY", "SECRET", "TOKEN", "PASSWORD"]);

/** Item 4: secret-looking names are `secret`; `file` fields are exempt and never secret; key variables are not re-declared non-secret. */
export function checkSecrets(data: CatalogueData): string[] {
  const failures: string[] = [];
  const keyNames = new Set(Object.values(data.keyEnv).flat());
  const fields: EnvField[] = [...data.common];
  for (const entry of Object.values(data.catalog)) {
    for (const m of entry.methods) fields.push(...m.fields);
    fields.push(...(entry.extraFields ?? []));
  }
  for (const f of fields) {
    if (f.kind === "file") continue;
    const looksSecret = f.name.toUpperCase().split("_").some((w) => SECRET_WORDS.has(w));
    if ((looksSecret || keyNames.has(f.name)) && f.kind !== "secret") failures.push(`${f.name} looks secret but is catalogued as ${f.kind}`);
  }
  return failures;
}
