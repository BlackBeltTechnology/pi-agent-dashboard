/**
 * Fake Google (authorize / token / revoke / minimal Gmail REST) for the
 * gmail-plugin L3 specs. See change: add-gmail-plugin (design D8, task 4b.2).
 *
 * Runs INSIDE the harness container, bound to 127.0.0.1 — the only place the
 * dashboard's loopback-only `PI_E2E_GOOGLE_BASE_URL` gate (set by
 * docker/test-up.sh) accepts. The workspace is path-identical in the container
 * and the image is Node 24, so this file runs directly via type stripping:
 * keep it ERASABLE TS (no enums / parameter properties / non-type imports of
 * .ts files). The spec side (`startFakeGoogle`, `fakeGoogle*`) drives it with
 * `docker exec`.
 *
 * Control API (POST JSON unless noted):
 *   GET  /_control/health           → {ok:true}
 *   GET  /_control/state            → {sends, drafts, calls, revokes, filters, authorizeScopes}
 *   POST /_control/config {nextEmail?, invalidGrant?, revokeDown?, expiresIn?, dropScopes?}
 *     dropScopes: substrings; a requested scope containing one is NOT granted (a narrower consent reply).
 *   POST /_control/reset
 */
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";

const FAKE_GOOGLE_PORT = 18090;
export const FAKE_GOOGLE_BASE = `http://127.0.0.1:${FAKE_GOOGLE_PORT}`;

// ── server (in-container) ───────────────────────────────────────────────────

interface Config {
  nextEmail: string;
  invalidGrant: boolean;
  revokeDown: boolean;
  expiresIn: number;
  dropScopes: string[];
}

interface CodeGrant {
  email: string;
  nonce: string;
  scope: string;
  clientId: string;
}

function defaultConfig(): Config {
  return { nextEmail: "a@fake.test", invalidGrant: false, revokeDown: false, expiresIn: 3600, dropScopes: [] };
}

const b64u = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const subOf = (email: string) => `sub-${createHash("sha256").update(email).digest("hex").slice(0, 16)}`;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let s = "";
    req.on("data", (c) => {
      s += c;
    });
    req.on("end", () => resolve(s));
  });
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

interface FakeState {
  config: Config;
  codes: Map<string, CodeGrant>;
  refreshTokens: Map<string, string>; // refresh → email
  log: {
    sends: unknown[];
    drafts: unknown[];
    calls: string[];
    revokes: number;
    /** Bodies POSTed to `settings/filters` (improve-gmail-plugin-setup-ux). */
    filters: unknown[];
    /** `scope` query of every authorization request. */
    authorizeScopes: string[];
  };
}

function freshState(): FakeState {
  return { config: defaultConfig(), codes: new Map(), refreshTokens: new Map(), log: { sends: [], drafts: [], calls: [], revokes: 0, filters: [], authorizeScopes: [] } };
}

type Handler = (st: FakeState, url: URL, body: string, res: ServerResponse) => void;

const control: Record<string, Handler> = {
  "/_control/health": (_st, _u, _b, res) => json(res, 200, { ok: true }),
  "/_control/state": (st, _u, _b, res) => json(res, 200, st.log),
  "/_control/config": (st, _u, body, res) => {
    st.config = { ...st.config, ...(JSON.parse(body || "{}") as Partial<Config>) };
    json(res, 200, st.config);
  },
  "/_control/reset": (st, _u, _b, res) => {
    Object.assign(st, freshState());
    json(res, 200, { ok: true });
  },
};

const authorize: Handler = (st, url, _body, res) => {
  const code = randomBytes(12).toString("hex");
  const q = url.searchParams;
  st.log.authorizeScopes.push(q.get("scope") ?? "");
  st.codes.set(code, {
    email: st.config.nextEmail,
    nonce: q.get("nonce") ?? "",
    scope: (q.get("scope") ?? "").split(" ")
      .filter((s) => s.startsWith("https://") && !st.config.dropScopes.some((d) => s.includes(d)))
      .join(" "),
    clientId: q.get("client_id") ?? "",
  });
  const to = new URL(q.get("redirect_uri") ?? "");
  to.searchParams.set("code", code);
  to.searchParams.set("state", q.get("state") ?? "");
  res.writeHead(302, { location: to.toString() });
  res.end();
};

function codeGrant(st: FakeState, form: URLSearchParams, issuer: string, res: ServerResponse): void {
  const grant = st.codes.get(form.get("code") ?? "");
  if (!grant) return json(res, 400, { error: "invalid_grant" });
  st.codes.delete(form.get("code") ?? "");
  const refresh = `refresh-${randomBytes(8).toString("hex")}`;
  st.refreshTokens.set(refresh, grant.email);
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: issuer,
    aud: grant.clientId,
    sub: subOf(grant.email),
    email: grant.email,
    email_verified: true,
    nonce: grant.nonce,
    iat: now,
    exp: now + 3600,
  };
  json(res, 200, {
    access_token: `access-${randomBytes(8).toString("hex")}`,
    refresh_token: refresh,
    expires_in: st.config.expiresIn,
    token_type: "Bearer",
    scope: `openid https://www.googleapis.com/auth/userinfo.email ${grant.scope}`,
    id_token: `${b64u({ alg: "RS256", typ: "JWT" })}.${b64u(claims)}.c2ln`,
  });
}

function refreshGrant(st: FakeState, form: URLSearchParams, res: ServerResponse): void {
  if (st.config.invalidGrant || !st.refreshTokens.has(form.get("refresh_token") ?? "")) {
    return json(res, 400, { error: "invalid_grant", error_description: "Token has been expired or revoked." });
  }
  json(res, 200, { access_token: `access-${randomBytes(8).toString("hex")}`, expires_in: st.config.expiresIn, token_type: "Bearer" });
}

function token(st: FakeState, body: string, issuer: string, res: ServerResponse): void {
  const form = new URLSearchParams(body);
  const grant = form.get("grant_type");
  if (grant === "authorization_code") return codeGrant(st, form, issuer, res);
  if (grant === "refresh_token") return refreshGrant(st, form, res);
  json(res, 400, { error: "unsupported_grant_type" });
}

const revoke: Handler = (st, _url, body, res) => {
  if (st.config.revokeDown) return json(res, 503, { error: "unavailable" });
  st.log.revokes++;
  st.refreshTokens.delete(new URLSearchParams(body).get("token") ?? "");
  json(res, 200, {});
};

/** Minimal Gmail REST under `/gmail/v1/users/me/`. */
function gmail(st: FakeState, rest: string, body: string, res: ServerResponse): void {
  if (rest === "messages/send") {
    const msg = JSON.parse(body || "{}") as { raw?: string; threadId?: string };
    const raw = Buffer.from(msg.raw ?? "", "base64url").toString("utf8");
    const to = /^To: (.*)$/m.exec(raw)?.[1]?.trim() ?? "";
    st.log.sends.push({ to: to.split(",").map((s) => s.trim()), threadId: msg.threadId ?? null });
    return json(res, 200, { id: `sent-${st.log.sends.length}`, threadId: msg.threadId ?? "t-new" });
  }
  if (rest === "settings/filters") {
    if (body) {
      const f = JSON.parse(body) as Record<string, unknown>;
      st.log.filters.push(f);
      return json(res, 200, { id: `filter-${st.log.filters.length}`, ...f });
    }
    return json(res, 200, { filter: st.log.filters.map((f, i) => ({ id: `filter-${i + 1}`, ...(f as object) })) });
  }
  if (rest === "drafts") {
    st.log.drafts.push(JSON.parse(body || "{}"));
    return json(res, 200, { id: `draft-${st.log.drafts.length}` });
  }
  const canned: Record<string, unknown> = {
    messages: { messages: [{ id: "m1", threadId: "t1" }] },
    "messages/m1": {
      id: "m1",
      threadId: "t1",
      snippet: "fake message",
      payload: { headers: [{ name: "From", value: "bob@fake.test" }, { name: "Subject", value: "Fake" }] },
    },
    labels: { labels: [{ id: "INBOX", name: "INBOX" }] },
  };
  if (rest in canned) return json(res, 200, canned[rest]);
  json(res, 404, { error: { code: 404 } });
}

function runFakeGoogle(port: number): void {
  const base = `http://127.0.0.1:${port}`;
  const st = freshState();
  const GMAIL = "/gmail/v1/users/me/";
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", base);
    const p = url.pathname;
    const body = req.method === "POST" ? await readBody(req) : "";
    const ctl = control[p];
    if (ctl) return ctl(st, url, body, res);
    st.log.calls.push(`${req.method} ${p}`);
    if (p === "/o/oauth2/v2/auth") return authorize(st, url, body, res);
    if (p === "/revoke") return revoke(st, url, body, res);
    if (p === "/token") return token(st, body, base, res);
    if (p.startsWith(GMAIL)) return gmail(st, p.slice(GMAIL.length), body, res);
    if (p === "/calendar/v3/users/me/calendarList") {
      return json(res, 200, { items: [{ id: "primary", summary: "Primary (fake)", accessRole: "owner", timeZone: "UTC", primary: true }] });
    }
    json(res, 404, { error: "not_found" });
  });
  server.listen(port, "127.0.0.1");
}

const isMain = (() => {
  try {
    return import.meta.url === pathToFileURL(process.argv[1] ?? "").href;
  } catch {
    return false;
  }
})();
if (isMain) {
  const i = process.argv.indexOf("--port");
  runFakeGoogle(i > 0 ? Number(process.argv[i + 1]) : FAKE_GOOGLE_PORT);
}

// ── spec side (host) ────────────────────────────────────────────────────────

/** This file inside the container: see `containerRepoPath` (not imported: the fake runs standalone there). */
const CONTAINER_SELF = "/app/tests/e2e/helpers/fake-google.ts";

function dockerExec(containerId: string, args: string[], detach = false): string {
  return execFileSync("docker", ["exec", ...(detach ? ["-d"] : []), containerId, ...args], {
    encoding: "utf8",
    timeout: 30_000,
  });
}

/** Run a fetch INSIDE the container (the fake is loopback-only there). */
function inContainerFetch(containerId: string, url: string, init?: { method?: string; body?: unknown; manual?: boolean }): string {
  const script = `
    const i = ${JSON.stringify(init ?? {})};
    fetch(${JSON.stringify(url)}, {
      method: i.method ?? "GET",
      redirect: i.manual ? "manual" : "follow",
      headers: i.body ? { "content-type": "application/json" } : {},
      body: i.body ? JSON.stringify(i.body) : undefined,
    }).then(async (r) => process.stdout.write(i.manual ? (r.headers.get("location") ?? "") : await r.text()))
      .catch((e) => { process.stderr.write(String(e)); process.exit(1); });`;
  return dockerExec(containerId, ["node", "-e", script]);
}

/** Start the fake inside the container (idempotent) and wait for health. */
export async function startFakeGoogle(containerId: string): Promise<void> {
  const healthy = () => {
    try {
      return JSON.parse(inContainerFetch(containerId, `${FAKE_GOOGLE_BASE}/_control/health`)).ok === true;
    } catch {
      return false;
    }
  };
  if (!healthy()) dockerExec(containerId, ["node", CONTAINER_SELF, "--port", String(FAKE_GOOGLE_PORT)], true);
  for (let i = 0; i < 50; i++) {
    if (healthy()) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("fake-google did not become healthy inside the container");
}

export function fakeGoogleControl(containerId: string, path: "reset" | "config", body?: Record<string, unknown>): void {
  inContainerFetch(containerId, `${FAKE_GOOGLE_BASE}/_control/${path}`, { method: "POST", body: body ?? {} });
}

export interface FakeGoogleState {
  sends: Array<{ to: string[]; threadId: string | null }>;
  drafts: unknown[];
  calls: string[];
  revokes: number;
  filters: Array<{ criteria?: Record<string, unknown>; action?: { addLabelIds?: string[]; removeLabelIds?: string[] } }>;
  authorizeScopes: string[];
}

export function fakeGoogleState(containerId: string): FakeGoogleState {
  return JSON.parse(inContainerFetch(containerId, `${FAKE_GOOGLE_BASE}/_control/state`)) as FakeGoogleState;
}

/** Follow the auth URL inside the container; returns the redirect URL to paste. */
export function fakeGoogleConsent(containerId: string, authUrl: string): string {
  return inContainerFetch(containerId, authUrl, { manual: true });
}
