/**
 * `guardedFetch` — the `fetch` a provider completion test hands to the model runtime so that a
 * credential only ever reaches a host the dashboard can vet.
 *
 * Per request, at send time: the request URL passes the same target check the `/models` probe
 * applies (`vetProbeTarget`); the request is sent with `redirect: "manual"` and any 3xx ends the
 * request itself ("redirect refused" — a redirect is never followed, so the credential cannot be
 * carried to the `Location`). It also records the last HTTP status and every outgoing header value
 * and URL query value, so the caller can scrub error text of anything that was sent.
 *
 * One instance per test call; not shared. See change: add-provider-completion-test (D1).
 */
import { vetProbeTarget } from "../package/provider-probe.js";

export type GuardedFetchRefusalKind = "target" | "redirect";

export interface GuardedFetchRefusalInfo {
  kind: GuardedFetchRefusalKind;
  message: string;
}

/** Thrown into the model runtime's HTTP client when a request is refused. */
export class GuardedFetchRefusal extends Error {
  readonly kind: GuardedFetchRefusalKind;
  constructor(kind: GuardedFetchRefusalKind) {
    super(kind === "target" ? "target refused" : "redirect refused");
    this.name = "GuardedFetchRefusal";
    this.kind = kind;
  }
}

export type GuardedFetchVet = (url: string, signal?: AbortSignal) => Promise<{ ok: true } | { ok: false; error: string }>;

export interface GuardedFetchOptions {
  /** Target check per request URL. Default: the probe's egress vet. */
  vet?: GuardedFetchVet;
  /** The real transport. Default: `globalThis.fetch`, read at call time. */
  baseFetch?: typeof fetch;
}

export interface GuardedFetch {
  fetch: typeof fetch;
  /** The last HTTP status a request received (any status, including a refused 3xx); `undefined` before one did. */
  readonly lastStatus: number | undefined;
  /** Why a request was refused; `undefined` while none was. */
  readonly refusal: GuardedFetchRefusalInfo | undefined;
  /** Every outgoing header value and URL query value seen so far (never benign transport headers). */
  secrets(): string[];
}

/** Headers whose values carry no credential; redacting them would only mangle error text. */
const BENIGN_HEADERS = new Set([
  "accept",
  "accept-encoding",
  "accept-language",
  "anthropic-beta",
  "anthropic-version",
  "cache-control",
  "connection",
  "content-length",
  "content-type",
  "host",
  "openai-beta",
  "user-agent",
]);
const BENIGN_HEADER_PREFIXES = ["x-stainless-"];
/** A shorter value would redact common words out of an error text. */
const MIN_SECRET_LENGTH = 3;

function isBenignHeader(name: string): boolean {
  const n = name.toLowerCase();
  return BENIGN_HEADERS.has(n) || BENIGN_HEADER_PREFIXES.some((p) => n.startsWith(p));
}

export function createGuardedFetch(options: GuardedFetchOptions = {}): GuardedFetch {
  const vet: GuardedFetchVet = options.vet ?? vetProbeTarget;
  const secrets = new Set<string>();
  let lastStatus: number | undefined;
  let refusal: GuardedFetchRefusalInfo | undefined;

  const remember = (value: string): void => {
    const v = value.trim();
    if (v.length >= MIN_SECRET_LENGTH) secrets.add(v);
  };

  const record = (url: string, headers: Headers): void => {
    for (const [name, value] of headers) {
      if (isBenignHeader(name)) continue;
      remember(value);
      // `Bearer <token>` / `Basic <blob>`: the part after the scheme is the secret on its own.
      const scheme = /^\S+\s+(\S.*)$/.exec(value.trim());
      if (scheme) remember(scheme[1]);
    }
    try {
      for (const value of new URL(url).searchParams.values()) remember(value);
    } catch {
      // not an absolute URL: the vet below refuses it
    }
  };

  const guarded = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request ? input : undefined;
    const url = request ? request.url : String(input);
    record(url, new Headers(init?.headers ?? request?.headers));

    const signal = init?.signal ?? request?.signal ?? undefined;
    const vetted = await vet(url, signal);
    if (!vetted.ok) {
      refusal = { kind: "target", message: "target refused" };
      throw new GuardedFetchRefusal("target");
    }

    const send = options.baseFetch ?? globalThis.fetch;
    const response = await send(input, { ...init, redirect: "manual" });
    lastStatus = response.status;
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => {});
      refusal = { kind: "redirect", message: "redirect refused" };
      throw new GuardedFetchRefusal("redirect");
    }
    return response;
  }) as typeof fetch;

  return {
    fetch: guarded,
    get lastStatus() {
      return lastStatus;
    },
    get refusal() {
      return refusal;
    },
    secrets: () => [...secrets],
  };
}
