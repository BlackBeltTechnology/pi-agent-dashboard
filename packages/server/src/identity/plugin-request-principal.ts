/**
 * `ctx.requestPrincipal(request)` — who is asking, for a trusted plugin (design D4).
 *
 *   `{ kind: "principal", iss, sub, name? }`  the identity plane resolved a principal
 *   `{ kind: "local-operator" }`              the D23 local operator, or — identity INERT — a genuinely
 *                                             local request or one carrying the local token
 *   `null`                                    anybody else, including a remote caller authenticated only by
 *                                             the OAuth session cookie (admission, not identity)
 *
 * Trust-gated: it exposes principal claims, so an untrusted plugin always gets `null`. Pure over injected
 * deps so the table is unit-testable without a server.
 * See change: add-plugin-capability-routes (D4).
 */
import type { PluginRequestPrincipal } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import type { FastifyRequest } from "fastify";
import { hasLocalCredential } from "../auth/local-credential.js";
import type { LocalTrustContext } from "../auth/local-proof.js";
import { isLocallyTrusted } from "../auth/localhost-guard.js";
import { isLocalOperator, sessionPrincipalOf } from "./session-access.js";

export interface PluginRequestPrincipalDeps {
  /** The shared plugin trust decision; evaluated once, when the binding is created (activation). */
  isTrusted: boolean;
  /** D21 enforcement latch: while enforced, loopback is not identity (D23). */
  isEnforced: () => boolean;
  localTrust?: LocalTrustContext;
}

/** The principal the identity plane resolved (or the D23 local operator), as a plugin sees it. */
function resolvedPrincipalOf(request: object): PluginRequestPrincipal {
  const principal = sessionPrincipalOf(request);
  if (!principal) return null;
  if (isLocalOperator(principal)) return { kind: "local-operator" };
  const name = (principal as { name?: unknown }).name;
  return { kind: "principal", iss: principal.iss, sub: principal.sub, ...(typeof name === "string" ? { name } : {}) };
}

/** Identity inert: a genuinely local caller, or the host-only local token, is the local operator. */
function inertLocalOperatorOf(request: FastifyRequest, localTrust?: LocalTrustContext): PluginRequestPrincipal {
  const headers = request.headers as Record<string, unknown>;
  const local = isLocallyTrusted({ ip: request.ip, headers }, localTrust) || hasLocalCredential(headers);
  return local ? { kind: "local-operator" } : null;
}

export function createPluginRequestPrincipal(deps: PluginRequestPrincipalDeps): (request: unknown) => PluginRequestPrincipal {
  return (request) => {
    if (!deps.isTrusted || !request || typeof request !== "object") return null;
    try {
      return resolvedPrincipalOf(request) ?? (deps.isEnforced() ? null : inertLocalOperatorOf(request as FastifyRequest, deps.localTrust));
    } catch {
      return null; // a malformed request is "nobody", never a throw into plugin code
    }
  };
}
