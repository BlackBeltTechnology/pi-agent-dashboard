/**
 * Provider completion test — asks one model of a "Connected" row for a tiny reply through the
 * dashboard's own model runtime, to tell "a credential is stored" from "the model answers".
 *
 * One module owns: target resolution, the egress allowlist, stage 0 (answers that spend no token),
 * the model pick, the guarded single-attempt call, outcome mapping, flight / queue / limits, the
 * seq-based supersede rule and the in-memory result cache. Routes only call into it.
 *
 * Invariants:
 *  - A credential goes only to a host the dashboard can vet: a built-in provider's default host
 *    through an adapter it can bound, or any other Base URL through an adapter in
 *    `VETTED_FETCH_APIS` with every request passing `guardedFetch` (D1).
 *  - Reply text is never inspected, returned, stored or logged; a completed stream is a pass (D4).
 *  - An Environment row is tested with the server's variable value for that one call only; it is
 *    never added to the registry, the credential store or the proxy (D3).
 *  - A result is stored only while its target's `seq` is unchanged; `testing` always clears (D7).
 *
 * See change: add-provider-completion-test (D1, D3-D8).
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ProviderBlock } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import type {
  CompletionHealth,
  CompletionOutcome,
  ProviderAuthStatus,
  ProviderTestBody,
  ProviderTestModelsResponse,
  ProviderTestResponse,
} from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { parseRoleConfig, resolveModelRef } from "@blackbelt-technology/pi-dashboard-shared/role-schema.js";
import { type AuthData, getAuthStatus, resolveAuthJsonKey, tryReadAuthJson } from "../auth/provider-auth-storage.js";
import {
  readProvidersFromDisk,
  redactErrorText,
  resolveProbeApiKey,
  vetProbeTarget,
} from "../package/provider-probe.js";
import { createGuardedFetch, type GuardedFetchVet } from "./guarded-fetch.js";
import type { InternalRegistry } from "./internal-registry.js";
import {
  getModelRegistry,
  getTestStreamFn,
  readBlocks,
  registryIdle,
  type TestStreamFn,
} from "./registry-singleton.js";

// ── Constants ─────────────────────────────────────────────────────────────────

/**
 * Adapters verified (task 1.1 spike) to send every request through `options.fetch` over HTTP, so a
 * non-default Base URL can be vetted per request. Anything else on a non-default host is `not-testable`.
 */
const VETTED_FETCH_APIS: ReadonlySet<string> = new Set([
  "openai-completions",
  "openai-responses",
  "anthropic-messages",
  "google-generative-ai",
]);

const BEDROCK_API = "bedrock-converse-stream";
/** Azure's host comes from `AZURE_OPENAI_BASE_URL` / resource name before the catalogue, so it is never "the default host". */
const AZURE_API = "azure-openai-responses";
const CODEX_API = "openai-codex-responses";
const TEST_PROMPT = "Reply with the single word OK.";
const MAX_TOKENS = 16;
/** One call's ceiling: the stream's own timeout and the abort signal. */
export const CALL_TIMEOUT_MS = 15_000;
/** How long a request waits for the registry to be complete before answering `pending`. */
export const MANUAL_IDLE_BOUND_MS = 15_000;
export const AUTO_IDLE_BOUND_MS = 30_000;
/** An automatic test retries once after the pending refresh completes, waiting at most this long. */
const AUTO_RETRY_BOUND_MS = 5 * 60_000;
/** A reader of the picker data does not wait long for the registry. */
const PICKER_IDLE_BOUND_MS = 3_000;
export const QUEUE_WAIT_MS = 15_000;
const COOLDOWN_MS = 10_000;
const MAX_CONCURRENT = 2;
const MAX_MANUAL_PER_MINUTE = 6;
const MINUTE_MS = 60_000;
const ERROR_CAP = 500;
/** Embedding / rerank / speech / image ids a custom endpoint may list next to its chat models. */
const NON_CHAT_MODEL = /embed|rerank|whisper|tts|dall-e|moderation/i;
const UNKNOWN_MODEL = /unknown model|no such model|model[^.]{0,80}(not found|does not exist|not exist|is not available)|not[_ ]found.{0,40}model/i;
/** Secrets shorter than this would redact common words out of an error text. */
const MIN_SECRET_LENGTH = 3;

// ── Types ─────────────────────────────────────────────────────────────────────

export type CompletionSource = "auth" | "custom";

export interface CompletionTarget {
  source: CompletionSource;
  id: string;
}

/** Refusal of a request that names no Connected row (404) or an unusable model (400). */
export class CompletionTestHttpError extends Error {
  readonly status: 400 | 404;
  constructor(status: 400 | 404, message: string) {
    super(message);
    this.name = "CompletionTestHttpError";
    this.status = status;
  }
}

/** The registry slice the module reads. */
type CompletionRegistry = Pick<InternalRegistry, "getAllAnnotated" | "getMissingOAuthProviders" | "getBuiltinIds" | "getCatalogueModelKinds">;

type ProviderEntries = ReturnType<typeof readProvidersFromDisk>;

export interface CompletionTestDeps {
  getRegistry: () => Promise<CompletionRegistry>;
  /** Resolves when the runtime answers from complete data (see `registryIdle`). */
  registryIdle: () => Promise<void>;
  getTestStreamFn: () => TestStreamFn | null;
  /** Status rows of Settings → Providers → Connected. */
  getRows: () => Promise<ProviderAuthStatus[]>;
  readProviders: () => ProviderEntries;
  /** Stored credentials (`auth.json`) only. */
  readAuth: () => AuthData;
  /** `models.json` provider blocks (overrides). */
  readBlocks: () => Record<string, ProviderBlock>;
  /** Role → `provider/model[:level]`, from `providers.json`. */
  readRoles: () => Record<string, string>;
  /** UI row id → `auth.json` key (strips the `-api` twin suffix). */
  resolveAuthKey: (id: string) => string;
  vet: GuardedFetchVet;
  env: () => NodeJS.ProcessEnv;
  log: (line: string) => void;
}

function readRolesFromDisk(): Record<string, string> {
  try {
    const raw = JSON.parse(readFileSync(join(homedir(), ".pi", "agent", "providers.json"), "utf-8"));
    return parseRoleConfig(raw).roles;
  } catch {
    return {};
  }
}

// Every default is a call-time wrapper, so importing this module never touches the model runtime
// (and a test that stubs only part of those modules is not tripped at import).
const defaultDeps: CompletionTestDeps = {
  getRegistry: () => getModelRegistry(),
  registryIdle: () => registryIdle(),
  getTestStreamFn: () => getTestStreamFn(),
  getRows: () => getAuthStatus(),
  readProviders: () => readProvidersFromDisk(),
  readAuth: () => tryReadAuthJson() ?? {},
  readBlocks: () => readBlocks(),
  readRoles: readRolesFromDisk,
  resolveAuthKey: (id) => resolveAuthJsonKey(id),
  vet: (url, signal) => vetProbeTarget(url, signal),
  env: () => process.env,
  log: (line) => console.log(line),
};

let deps: CompletionTestDeps = defaultDeps;

// ── State (memory only) ───────────────────────────────────────────────────────

interface Job {
  key: string;
  model: string;
  seq: number;
  auto: boolean;
  plan: Plan;
  waiters: Array<(r: ProviderTestResponse) => void>;
  timer?: ReturnType<typeof setTimeout>;
}

interface TargetState {
  seq: number;
  running?: Job;
  waiting?: Job;
  /** Start times of manual tests, for the per-minute limit. */
  manualStamps: number[];
}

interface LastResult {
  endedAt: number;
  seq: number;
  response: ProviderTestResponse;
}

const cache = new Map<string, CompletionHealth>();
const lastByModel = new Map<string, LastResult>();
const targetStates = new Map<string, TargetState>();
const waitingJobs: Job[] = [];
/** Scheduled tests whose answer is still due, per key (marks `testing` from schedule to end). */
const scheduledMarks = new Map<string, number>();
const testing = new Set<string>();
let runningCount = 0;

const keyOf = (source: CompletionSource, id: string): string => `${source}:${id}`;

function stateOf(key: string): TargetState {
  let s = targetStates.get(key);
  if (!s) {
    s = { seq: 0, manualStamps: [] };
    targetStates.set(key, s);
  }
  return s;
}

function syncTesting(key: string): void {
  const s = targetStates.get(key);
  const active = (scheduledMarks.get(key) ?? 0) > 0 || !!s?.running || !!s?.waiting;
  if (active) testing.add(key);
  else testing.delete(key);
}

function bumpSeq(key: string): void {
  stateOf(key).seq += 1;
}

/** Forget one target's stored result and its cooldown entries. */
function dropResult(key: string): void {
  cache.delete(key);
  for (const k of [...lastByModel.keys()]) if (k.startsWith(`${key}\u0000`)) lastByModel.delete(k);
}

// ── Public read API ───────────────────────────────────────────────────────────

/** Latest stored result of a row, if any. */
export function getCompletion(source: CompletionSource, id: string): CompletionHealth | undefined {
  return cache.get(keyOf(source, id));
}

/** True while a test of the row is running, queued or scheduled. */
export function isCompletionTesting(source: CompletionSource, id: string): boolean {
  return testing.has(keyOf(source, id));
}

/** `{ completion, testing }` maps of one source, keyed by row id / custom name (only tested / testing rows). */
export function completionMaps(source: CompletionSource): { completion: Record<string, CompletionHealth>; testing: Record<string, true> } {
  const prefix = `${source}:`;
  const completion: Record<string, CompletionHealth> = {};
  const testingMap: Record<string, true> = {};
  for (const [key, value] of cache) if (key.startsWith(prefix)) completion[key.slice(prefix.length)] = value;
  for (const key of testing) if (key.startsWith(prefix)) testingMap[key.slice(prefix.length)] = true;
  return { completion, testing: testingMap };
}

/** Status rows with their `completion` / `testing` fields (additive). */
export function decorateWithCompletion<T extends ProviderAuthStatus>(rows: readonly T[]): T[] {
  return rows.map((row) => {
    const completion = getCompletion("auth", row.id);
    const isTesting = isCompletionTesting("auth", row.id);
    if (!completion && !isTesting) return row;
    return { ...row, ...(completion ? { completion } : {}), ...(isTesting ? { testing: true } : {}) };
  });
}

// ── Write-side hooks (called by the credential write routes) ─────────────────

/**
 * Mark the targets `testing` now and run one automatic test of each in the background. Each target's
 * `seq` bumps first, so a test already running with the old credential never stores its result and a
 * request after this call never joins it. Never awaited by the caller's response; never throws.
 */
export function scheduleCompletionTest(targets: readonly CompletionTarget[]): void {
  for (const target of targets) {
    const key = keyOf(target.source, target.id);
    bumpSeq(key);
    scheduledMarks.set(key, (scheduledMarks.get(key) ?? 0) + 1);
    syncTesting(key);
    void runCompletionTest({ source: target.source, id: target.id }, { automatic: true })
      .catch(() => {})
      .finally(() => {
        const left = (scheduledMarks.get(key) ?? 1) - 1;
        if (left > 0) scheduledMarks.set(key, left);
        else scheduledMarks.delete(key);
        syncTesting(key);
      });
  }
}

/** A credential / endpoint of these targets was removed or signed out: bump `seq` and drop the result. */
export function dropCompletionResults(targets: readonly CompletionTarget[]): void {
  for (const target of targets) {
    const key = keyOf(target.source, target.id);
    bumpSeq(key);
    dropResult(key);
  }
}

/** The key, key removal or override of a base provider changed: its copies' results are no longer true. */
export function invalidateCopiesOf(baseProviderId: string): void {
  for (const [name, entry] of Object.entries(deps.readProviders())) {
    if (entry?.copyOf !== baseProviderId) continue;
    const key = keyOf("custom", name);
    bumpSeq(key);
    dropResult(key);
  }
}

/** A whole-map write: forget every custom result whose name is no longer present. */
export function pruneCustomCompletion(keepNames: Iterable<string>): void {
  const keep = new Set(keepNames);
  const prefix = "custom:";
  const known = new Set([...cache.keys(), ...targetStates.keys()].filter((k) => k.startsWith(prefix)));
  for (const key of known) {
    if (keep.has(key.slice(prefix.length))) continue;
    bumpSeq(key);
    dropResult(key);
  }
}

// ── Stage 0: target resolution, answers that spend no token ──────────────────

type Kind = "oauth" | "stored-key" | "env" | "custom";

interface Candidate {
  model: TestModel;
}

interface Plan {
  key: string;
  source: CompletionSource;
  id: string;
  /** Runtime provider id of the model. */
  provider: string;
  model: TestModel;
  why: string;
  /** Explicit test-only key (Environment rows). */
  envKey?: string;
  /** Every request goes through `guardedFetch` (non-default host). */
  guard: boolean;
  transport?: "sse";
  /** Known secrets to scrub from error text. */
  secrets: string[];
}

type Prepared =
  | { kind: "answer"; answer: ProviderTestResponse }
  | { kind: "plan"; plan: Plan; candidates: Candidate[] };

/** The slice of a registry model the module reads (the registry's models are untyped objects). */
interface TestModel {
  id: string;
  provider: string;
  api?: string;
  input?: string[];
  cost?: { input?: number; output?: number };
  [key: string]: unknown;
}

const now = (): number => Date.now();

function answerOf(outcome: CompletionOutcome, provider: string, reason?: string): ProviderTestResponse {
  return { ok: false, outcome, provider, ...(reason ? { reason } : {}), testedAt: now() };
}

const isTextModel = (model: TestModel): boolean => (Array.isArray(model.input) ? model.input.includes("text") : true);

function waitIdle(bound: number): Promise<"idle" | "timeout" | "failed"> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve("timeout"), bound);
    deps.registryIdle().then(
      () => {
        clearTimeout(timer);
        resolve("idle");
      },
      () => {
        clearTimeout(timer);
        resolve("failed");
      },
    );
  });
}

/** Resolve the target and run the checks that need no model call, in design order (D3). */
async function prepare(source: CompletionSource, id: string, requestedModel: string | undefined, idleBound: number): Promise<Prepared> {
  const key = keyOf(source, id);
  const env = deps.env();
  const authJson = deps.readAuth();
  const providers = deps.readProviders();

  // 1. A Connected row of that source, else 404.
  let kind: Kind;
  let provider: string;
  let row: ProviderAuthStatus | undefined;
  let envKey: string | undefined;
  const secrets: string[] = [];
  let notTestable: string | undefined;

  if (source === "auth") {
    row = (await deps.getRows()).find((r) => r.id === id && (r.configured ?? r.authenticated));
    if (!row) throw new CompletionTestHttpError(404, `No connected provider row "${id}"`);
    provider = deps.resolveAuthKey(id);
    if (row.flowType !== "api_key") {
      kind = "oauth";
    } else if (row.source === "stored") {
      kind = "stored-key";
      const cred = authJson[provider];
      const key0 = cred?.type === "api_key" ? cred.key : undefined;
      if (!key0) notTestable = "The stored credential has no key (key file or environment setup), so it can't be tested from the dashboard.";
      else if (key0.startsWith("!")) notTestable = "The key comes from a command, which the dashboard doesn't run.";
      else secrets.push(key0);
    } else if (row.source === "environment") {
      kind = "env";
      if (row.ambient) notTestable = "This credential comes from the environment (cloud profile or default credentials), which the dashboard can't test.";
      else if (!row.envVar) notTestable = "This environment credential names no variable, so the dashboard can't test it.";
      else if (!env[row.envVar]) notTestable = `${row.envVar} is not set on the dashboard server.`;
      else {
        envKey = env[row.envVar] as string;
        secrets.push(envKey);
      }
    } else {
      kind = "stored-key";
      notTestable = "The credential comes from a source the dashboard can't test.";
    }
  } else {
    kind = "custom";
    provider = id;
    const entry = providers[id];
    if (!entry) throw new CompletionTestHttpError(404, `No saved custom endpoint "${id}"`);
    if (entry.apiKey) {
      const resolved = resolveProbeApiKey({ apiKey: entry.apiKey, name: id, readProviders: deps.readProviders });
      if (!resolved.ok) throw new CompletionTestHttpError(404, `Custom endpoint "${id}" has no usable key`);
      if (resolved.key.startsWith("!")) notTestable = "The key comes from a command, which the dashboard doesn't run.";
      else secrets.push(resolved.key);
    } else {
      // A key-less copy shares its base's stored key (the registry's shared-copy rule).
      const base = entry.copyOf ? authJson[entry.copyOf] : undefined;
      const shared = base?.type === "api_key" && base.key && !base.key.startsWith("!") ? base.key : undefined;
      if (!shared) throw new CompletionTestHttpError(404, `Custom endpoint "${id}" has no key`);
      secrets.push(shared);
    }
  }

  // 2. not-testable: this credential can't be used here.
  if (notTestable) return { kind: "answer", answer: answerOf("not-testable", provider, notTestable) };

  let registry: CompletionRegistry;
  try {
    registry = await deps.getRegistry();
  } catch {
    return { kind: "answer", answer: answerOf("not-testable", provider, "The dashboard's model runtime is unavailable.") };
  }
  if (!deps.getTestStreamFn()) {
    return { kind: "answer", answer: answerOf("not-testable", provider, "The dashboard's model runtime is unavailable.") };
  }

  // 3. not-usable: a configuration the runtime would test wrongly.
  const builtin = registry.getBuiltinIds();
  if (source === "custom") {
    if (builtin.has(id) || authJson[id]) {
      return { kind: "answer", answer: answerOf("not-usable", provider, `The id "${id}" collides with a built-in or signed-in provider, so the dashboard can't tell them apart.`) };
    }
    const entry = providers[id];
    if (!entry.copyOf && (hasHeaders(entry.block?.headers) || entry.block?.authHeader)) {
      return { kind: "answer", answer: answerOf("not-usable", provider, "This endpoint authenticates with its own headers, which the dashboard's runtime doesn't send.") };
    }
  } else if (providers[provider]) {
    return { kind: "answer", answer: answerOf("not-usable", provider, `The id "${provider}" collides with a custom endpoint, so the dashboard can't tell them apart.`) };
  }

  // 4. The runtime must be complete before anything is read from it.
  const idle = await waitIdle(idleBound);
  if (idle === "timeout") return { kind: "answer", answer: answerOf("pending", provider, "The model runtime is still loading.") };
  if (idle === "failed") return { kind: "answer", answer: answerOf("not-testable", provider, "The dashboard's model runtime is unavailable.") };

  if (kind === "oauth" && registry.getMissingOAuthProviders().includes(provider)) {
    return { kind: "answer", answer: answerOf("not-usable", provider, "The dashboard can't refresh this subscription's sign-in, so it can't use it.") };
  }

  // 5. Candidates: env rows ignore the credential annotation (the test key stands in for it).
  const kinds = source === "custom" && !providers[id]?.copyOf ? registry.getCatalogueModelKinds() : undefined;
  const nonChatOnly = (modelId: string): boolean => {
    if (!kinds) return false;
    const parts = modelId.split("/");
    for (let i = 0; i < parts.length; i++) {
      const suffix = parts.slice(i).join("/");
      if (kinds.chat.has(suffix)) return false;
      if (kinds.nonChat.has(suffix)) return true;
    }
    return false;
  };
  let droppedNonChat = false;
  const candidates: Candidate[] = registry
    .getAllAnnotated()
    .filter(({ model, excludedReason }) => {
      if (model.provider !== provider) return false;
      if (kind === "env" ? excludedReason === "command_value" : excludedReason !== null) return false;
      if (!isTextModel(model)) return false;
      if (!builtin.has(provider) && NON_CHAT_MODEL.test(String(model.id))) return false;
      if (nonChatOnly(String(model.id))) {
        droppedNonChat = true;
        return false;
      }
      return true;
    })
    .map(({ model }) => ({ model }));
  if (candidates.length === 0 && droppedNonChat) {
    return { kind: "answer", answer: answerOf("not-testable", provider, "Decision and image models are not tested, and this endpoint has no other chat model to test.") };
  }
  if (candidates.length === 0) {
    return { kind: "answer", answer: answerOf("not-usable", provider, "No usable text model is available for this row.") };
  }

  // 6. Model pick.
  let picked: { model: TestModel; why: string } | undefined;
  if (requestedModel !== undefined) {
    const found = candidates.find((c) => c.model.id === requestedModel);
    if (!found) throw new CompletionTestHttpError(400, `"${requestedModel}" is not a usable model of this row`);
    picked = { model: found.model, why: "chosen model" };
  } else {
    picked = pickModel(provider, candidates);
  }

  // 7. Egress allowlist (D1).
  const api = String(picked.model.api ?? "");
  // A Base URL in `models.json` or on the credential itself (`auth.json[*].baseUrl`) overrides the catalogue default.
  const authBaseUrl = (authJson[provider] as { baseUrl?: unknown } | undefined)?.baseUrl;
  const defaultHost = builtin.has(provider) && !deps.readBlocks()[provider]?.baseUrl && !authBaseUrl;
  let guard = false;
  let transport: "sse" | undefined;
  if (api === AZURE_API) {
    return { kind: "answer", answer: answerOf("not-testable", provider, "Azure OpenAI's host is a per-resource setting outside the catalogue, so the dashboard doesn't test it.") };
  }
  if (api === BEDROCK_API) {
    return { kind: "answer", answer: answerOf("not-testable", provider, "Amazon Bedrock requests can't be restricted to a vetted host, so the dashboard doesn't test them.") };
  }
  if (defaultHost) {
    if (api === CODEX_API) transport = "sse"; // the default transport is a WebSocket a fetch guard can't cover
  } else if (VETTED_FETCH_APIS.has(api)) {
    guard = true;
  } else {
    return { kind: "answer", answer: answerOf("not-testable", provider, `Requests to a changed Base URL through the "${api}" adapter can't be restricted to a vetted host, so the dashboard doesn't test them.`) };
  }

  return {
    kind: "plan",
    candidates,
    plan: { key, source, id, provider, model: picked.model, why: picked.why, ...(envKey ? { envKey } : {}), guard, ...(transport ? { transport } : {}), secrets },
  };
}

function hasHeaders(headers: unknown): boolean {
  return !!headers && typeof headers === "object" && Object.keys(headers).length > 0;
}

/** A configured role's model (`@fast` first), else the lowest-cost candidate (stable on catalogue order). */
function pickModel(provider: string, candidates: Candidate[]): { model: TestModel; why: string } {
  const roles = deps.readRoles();
  const names = Object.keys(roles);
  const ordered = names.includes("fast") ? ["fast", ...names.filter((n) => n !== "fast")] : names;
  for (const role of ordered) {
    const ref = resolveModelRef(`@${role}`, { roles });
    if (ref.provider !== provider || !ref.id) continue;
    const found = candidates.find((c) => c.model.id === ref.id);
    if (found) return { model: found.model, why: `the model your @${role} role uses` };
  }
  const cost = (m: TestModel): number => (m.cost?.input ?? 0) + (m.cost?.output ?? 0);
  const best = [...candidates].sort((a, b) => cost(a.model) - cost(b.model))[0].model;
  return { model: best, why: candidates.length === 1 ? "its only usable text model" : "the usable text model with the lowest listed cost" };
}

// ── Picker data ───────────────────────────────────────────────────────────────

/** `GET /api/provider-auth/test-models`: the automatic pick and the row's usable text models. */
export async function listTestModels(source: CompletionSource, id: string): Promise<ProviderTestModelsResponse> {
  const prepared = await prepare(source, id, undefined, PICKER_IDLE_BOUND_MS);
  if (prepared.kind === "answer") return { auto: null, models: [] };
  return {
    auto: { model: prepared.plan.model.id, why: prepared.plan.why },
    models: prepared.candidates.map((c) => String(c.model.id)),
  };
}

// ── The call ──────────────────────────────────────────────────────────────────

function outcomeForStatus(status: number): CompletionOutcome {
  if (status === 401 || status === 403) return "auth-rejected";
  if (status === 404) return "model-unavailable";
  if (status === 429) return "rate-limited";
  return "failed";
}

/** One single-attempt completion; never throws. */
async function performCall(plan: Plan): Promise<ProviderTestResponse> {
  const stream = deps.getTestStreamFn();
  if (!stream) return answerOf("not-testable", plan.provider, "The dashboard's model runtime is unavailable.");

  const controller = new AbortController();
  let timedOut = false;
  let abortedResolve!: () => void;
  const aborted = new Promise<"aborted">((resolve) => {
    abortedResolve = () => resolve("aborted");
  });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
    abortedResolve();
  }, CALL_TIMEOUT_MS);

  const guard = plan.guard ? createGuardedFetch({ vet: deps.vet }) : undefined;
  let statusFromHook: number | undefined;
  let completed = false;
  let errorText: string | undefined;
  const startedAt = now();

  const consume = async (): Promise<void> => {
    const events = stream(plan.model, { messages: [{ role: "user", content: TEST_PROMPT, timestamp: now() }] }, {
      signal: controller.signal,
      maxTokens: MAX_TOKENS,
      timeoutMs: CALL_TIMEOUT_MS,
      // Some providers route per conversation and reject calls without one (OpenCode Go:
      // pi-ai sends `x-opencode-session` only when a sessionId is given). One per attempt.
      sessionId: `provider-test-${randomUUID()}`,
      ...(plan.transport ? { transport: plan.transport } : {}),
      ...(guard ? { fetch: guard.fetch } : {}),
      onResponse: (response) => {
        statusFromHook = response.status;
      },
      ...(plan.envKey ? { apiKey: plan.envKey } : {}),
    });
    for await (const event of events) {
      // Only the event kind and stop reason are read; the reply text never is.
      if (event?.type === "done") {
        const reason = event.message?.stopReason ?? event.reason;
        if (reason === "error" || reason === "aborted") errorText = event.message?.errorMessage ?? "model stream ended with an error";
        else completed = true;
      } else if (event?.type === "error") {
        errorText = event.error?.errorMessage ?? "model stream error";
      }
    }
  };

  // A stream that ignores the abort must not hold the test past its ceiling: race it against the abort.
  const consuming = consume().then(
    () => undefined,
    (err: unknown) => {
      errorText = err instanceof Error ? err.message : String(err);
    },
  );
  try {
    await Promise.race([consuming, aborted]);
  } finally {
    clearTimeout(timer);
  }

  const latencyMs = now() - startedAt;
  const base = { provider: plan.provider, model: String(plan.model.id), latencyMs, testedAt: now() };
  const status = guard?.lastStatus ?? statusFromHook;
  const scrub = (text: string): string => {
    const secrets = [...plan.secrets, ...(guard?.secrets() ?? [])].filter((s) => s.length >= MIN_SECRET_LENGTH);
    return redactErrorText(text, secrets).slice(0, ERROR_CAP);
  };

  if (completed && !timedOut) return { ok: true, outcome: "ok", ...base };
  if (guard?.refusal) {
    const message = guard.refusal.message;
    return { ok: false, outcome: "failed", ...base, ...(status !== undefined ? { status } : {}), error: message, reason: message };
  }
  if (timedOut) {
    return { ok: false, outcome: "timeout", ...base, ...(status !== undefined ? { status } : {}), error: "No reply within 15 seconds." };
  }
  const error = scrub(errorText ?? (status !== undefined ? `HTTP ${status}` : "The model stream ended without a reply."));
  if (status !== undefined && status >= 400) return { ok: false, outcome: outcomeForStatus(status), ...base, status, error };
  const outcome: CompletionOutcome = UNKNOWN_MODEL.test(errorText ?? "") ? "model-unavailable" : "failed";
  return { ok: false, outcome, ...base, ...(status !== undefined ? { status } : {}), error };
}

// ── Flight, queue, limits ─────────────────────────────────────────────────────

function busyAnswer(provider: string): ProviderTestResponse {
  return { ok: false, outcome: "busy", provider, testedAt: now() };
}

/** Store a result only while its target is still at the `seq` it was started with; `pending` / `busy` never. */
function store(key: string, seq: number, response: ProviderTestResponse): void {
  if (response.outcome === "pending" || response.outcome === "busy") return;
  if (stateOf(key).seq !== seq) return;
  const { cached: _cached, ...health } = response as ProviderTestResponse & { cached?: true };
  cache.set(key, health);
}

function logFinished(plan: { source: CompletionSource; id: string }, response: ProviderTestResponse): void {
  deps.log(
    `[provider-test] source=${plan.source} id=${plan.id} model=${response.model ?? "-"} outcome=${response.outcome} ms=${response.latencyMs ?? 0}`,
  );
}

function settle(job: Job, response: ProviderTestResponse): void {
  for (const resolve of job.waiters.splice(0)) resolve(response);
}

function startJob(job: Job): void {
  const s = stateOf(job.key);
  const index = waitingJobs.indexOf(job);
  if (index >= 0) waitingJobs.splice(index, 1);
  if (s.waiting === job) s.waiting = undefined;
  if (job.timer) clearTimeout(job.timer);
  s.running = job;
  runningCount += 1;
  syncTesting(job.key);
  const jobRun = performCall(job.plan).then((response) => {
    s.running = undefined;
    runningCount -= 1;
    store(job.key, job.seq, response);
    if (response.outcome !== "pending") {
      lastByModel.set(`${job.key}\u0000${job.model}`, { endedAt: now(), seq: job.seq, response });
    }
    logFinished(job.plan, response);
    settle(job, response);
    syncTesting(job.key);
    pump();
  });
  void jobRun.catch((err) => console.error("[completion-test] unexpected job error:", err));
}

/** Start waiting jobs, oldest first, while a slot is free and their target is idle. */
function pump(): void {
  for (const job of [...waitingJobs]) {
    if (runningCount >= MAX_CONCURRENT) return;
    if (stateOf(job.key).running) continue;
    startJob(job);
  }
}

function submit(plan: Plan, seq: number, auto: boolean): Promise<ProviderTestResponse> {
  const s = stateOf(plan.key);
  const modelId = String(plan.model.id);
  const joinable = [s.running, s.waiting].find((j): j is Job => !!j && j.model === modelId && j.seq === seq);
  if (joinable) return new Promise((resolve) => joinable.waiters.push(resolve));

  if (!auto) {
    const cutoff = now() - MINUTE_MS;
    s.manualStamps = s.manualStamps.filter((t) => t > cutoff);
    if (s.manualStamps.length >= MAX_MANUAL_PER_MINUTE) return Promise.resolve(busyAnswer(plan.provider));
  }

  const replaced = s.waiting;
  if (replaced && !auto) return Promise.resolve(busyAnswer(plan.provider));

  const job: Job = { key: plan.key, model: modelId, seq, auto, plan, waiters: [] };
  const answer = new Promise<ProviderTestResponse>((resolve) => job.waiters.push(resolve));
  if (!auto) s.manualStamps.push(now());

  if (replaced) {
    // An automatic test is never refused: it takes the queue slot. A waiting manual request answers busy;
    // a waiting automatic one is superseded by this newer one and shares its answer.
    const index = waitingJobs.indexOf(replaced);
    if (index >= 0) waitingJobs.splice(index, 1);
    if (replaced.timer) clearTimeout(replaced.timer);
    if (replaced.auto) job.waiters.push(...replaced.waiters.splice(0));
    else settle(replaced, busyAnswer(plan.provider));
  }

  s.waiting = job;
  waitingJobs.push(job);
  if (!auto) {
    job.timer = setTimeout(() => {
      if (s.waiting !== job) return;
      s.waiting = undefined;
      const index = waitingJobs.indexOf(job);
      if (index >= 0) waitingJobs.splice(index, 1);
      settle(job, busyAnswer(plan.provider));
      syncTesting(plan.key);
    }, QUEUE_WAIT_MS);
  }
  syncTesting(plan.key);
  pump();
  return answer;
}

// ── Entry point ───────────────────────────────────────────────────────────────

export interface RunCompletionTestOptions {
  /** Started by a credential change: never `busy`, waits longer for the registry, retries a `pending` once. */
  automatic?: boolean;
  /** Internal: the one retry of a `pending` automatic test has been made. */
  retried?: boolean;
}

/**
 * Test one Connected row. Resolves to the answer (also for `not-testable`, `pending`, `busy`, failures);
 * rejects with `CompletionTestHttpError` (404 no such row, 400 model not usable) only.
 */
export async function runCompletionTest(body: ProviderTestBody, options: RunCompletionTestOptions = {}): Promise<ProviderTestResponse> {
  const auto = options.automatic === true;
  const key = keyOf(body.source, body.id);
  const seq = stateOf(key).seq;
  const prepared = await prepare(body.source, body.id, body.model, auto ? AUTO_IDLE_BOUND_MS : MANUAL_IDLE_BOUND_MS);

  if (prepared.kind === "answer") {
    const { answer } = prepared;
    if (auto && answer.outcome === "pending" && !options.retried) {
      // Retry once after the refresh in progress completes (bounded, so a stuck runtime ends the test).
      const idle = await Promise.race([
        deps.registryIdle().then(() => "idle" as const, () => "failed" as const),
        new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), AUTO_RETRY_BOUND_MS)),
      ]);
      if (idle === "idle") return runCompletionTest(body, { automatic: true, retried: true });
    }
    store(key, seq, answer);
    if (answer.outcome !== "pending") logFinished(body, answer);
    return answer;
  }

  const { plan } = prepared;
  const modelId = String(plan.model.id);
  if (!auto) {
    const s = stateOf(key);
    const running = [s.running, s.waiting].find((j): j is Job => !!j && j.model === modelId && j.seq === seq);
    const last = lastByModel.get(`${key}\u0000${modelId}`);
    if (!running && last && last.seq === seq && now() - last.endedAt < COOLDOWN_MS) {
      return { ...last.response, cached: true };
    }
  }
  return submit(plan, seq, auto);
}

// ── Test seams ────────────────────────────────────────────────────────────────

/** Replace some dependencies for a unit test (merged onto the current ones). `null` restores the defaults. */
export function _setCompletionDepsForTests(overrides: Partial<CompletionTestDeps> | null): void {
  deps = overrides ? { ...deps, ...overrides } : defaultDeps;
}

/** Forget every result, flight and mark (a fresh process, for a unit test). */
export function _resetCompletionForTests(): void {
  for (const job of waitingJobs) if (job.timer) clearTimeout(job.timer);
  cache.clear();
  lastByModel.clear();
  targetStates.clear();
  waitingJobs.length = 0;
  scheduledMarks.clear();
  testing.clear();
  runningCount = 0;
}
