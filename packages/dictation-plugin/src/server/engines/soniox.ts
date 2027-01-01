/**
 * Soniox server half: turns the long-lived key into a single-use key for one
 * connection. See change: add-dictation-plugin (design D7).
 */
import { type EngineProblem, type EngineServer, type EngineServerHost, type EngineStatus, PrepareError } from "../../shared/contract.js";
import type { SonioxTicket } from "../../shared/engines/soniox.js";
import { soniox } from "../../shared/engines/soniox.js";

const KEY_URL = "https://api.soniox.com/v1/auth/temporary-api-key";
const TIMEOUT_MS = 8_000;
/** The 10-minute dictation limit plus time to connect and finish. */
const MAX_SESSION_S = 660;

function problemOf(httpStatus: number): EngineProblem {
  if (httpStatus === 401) return "key-refused";
  if (httpStatus === 403) return "key-lacks-permission";
  if (httpStatus === 402 || httpStatus === 429) return "quota-exceeded";
  return "provider-unreachable";
}

export function createSonioxServer(host: EngineServerHost): EngineServer<SonioxTicket> {
  /** Why the last attempt with this key failed; shown in settings until an attempt succeeds. */
  let lastProblem: { key: string; reason: EngineProblem } | undefined;

  async function status(): Promise<EngineStatus> {
    let secret: Awaited<ReturnType<EngineServerHost["secret"]>>;
    try {
      secret = await host.secret("apiKey");
    } catch (err) {
      if (err instanceof PrepareError && err.reason !== "needs-key") return { state: "error", reason: err.reason };
      throw err;
    }
    if (!secret) return { state: "needs-key" };
    if (lastProblem?.key === secret.value) return { state: "error", reason: lastProblem.reason, keySource: secret.source };
    return { state: "ready", keySource: secret.source };
  }

  async function mint(key: string): Promise<SonioxTicket> {
    let res: Response;
    let body: unknown;
    try {
      res = await host.fetch(KEY_URL, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({
          usage_type: "transcribe_websocket",
          single_use: true,
          expires_in_seconds: 60,
          max_session_duration_seconds: MAX_SESSION_S,
        }),
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      body = res.ok ? await res.json() : undefined;
    } catch {
      throw new PrepareError("provider-unreachable");
    }
    if (!res.ok) throw new PrepareError(problemOf(res.status));
    const minted = (body as { api_key?: unknown } | null)?.api_key;
    if (typeof minted !== "string" || !minted) throw new PrepareError("provider-unreachable");
    return { key: minted };
  }

  return {
    id: soniox.id,
    status,
    async prepare() {
      const secret = await host.secret("apiKey");
      if (!secret) throw new PrepareError("needs-key");
      try {
        const ticket = await mint(secret.value);
        lastProblem = undefined;
        return ticket;
      } catch (err) {
        if (err instanceof PrepareError && err.reason !== "needs-key") lastProblem = { key: secret.value, reason: err.reason };
        throw err;
      }
    },
  };
}
