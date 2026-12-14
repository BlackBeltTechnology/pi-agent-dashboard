/**
 * `ctx.requestPrincipal(request)` decision table (add-plugin-capability-routes, test-plan #E11).
 */
import { describe, expect, it } from "vitest";
import { createLocalTrustContext } from "../auth/local-proof.js";
import { LOCAL_TOKEN_HEADER } from "../auth/local-token.js";
import { createPluginRequestPrincipal } from "../identity/plugin-request-principal.js";
import { markLocalOperator } from "../identity/session-access.js";
import { stampedHeaders } from "../test-support/local-credential-stamp.js";

interface FakeRequest {
  ip: string;
  headers: Record<string, string>;
  principal?: { iss: string; sub: string; name?: string };
  isAuthenticated?: boolean;
}

const request = (over: Partial<FakeRequest> = {}): FakeRequest => ({ ip: "203.0.113.5", headers: {}, ...over });

describe("requestPrincipal (E11)", () => {
  const read = (trusted: boolean, enforced = false) =>
    createPluginRequestPrincipal({ isTrusted: trusted, isEnforced: () => enforced });

  it("an untrusted plugin always gets null, whatever the request carries", () => {
    const untrusted = read(false);
    const op = request();
    markLocalOperator(op);
    expect(untrusted(request({ principal: { iss: "https://idp", sub: "u1" } }))).toBeNull();
    expect(untrusted(op)).toBeNull();
    expect(untrusted(request({ ip: "127.0.0.1" }))).toBeNull();
  });

  it("trusted: a resolved principal is reported with its claims (name only when present)", () => {
    const trusted = read(true, true);
    expect(trusted(request({ principal: { iss: "https://idp", sub: "u1", name: "Una" } }))).toEqual({
      kind: "principal",
      iss: "https://idp",
      sub: "u1",
      name: "Una",
    });
    expect(trusted(request({ principal: { iss: "https://idp", sub: "u2" } }))).toEqual({ kind: "principal", iss: "https://idp", sub: "u2" });
  });

  it("trusted: the D23 local operator (host-only token, marked by the floor) is local-operator", () => {
    const op = request();
    markLocalOperator(op);
    expect(read(true, true)(op)).toEqual({ kind: "local-operator" });
  });

  it("trusted + identity inert: a genuinely local request is local-operator", () => {
    expect(read(true, false)(request({ ip: "127.0.0.1" }))).toEqual({ kind: "local-operator" });
  });

  it("trusted + identity inert: loopback behind a forwarding header (tunnel relay) is null", () => {
    expect(read(true, false)(request({ ip: "127.0.0.1", headers: { "x-forwarded-for": "203.0.113.5" } }))).toBeNull();
  });

  it("trusted + identity inert: a remote browser authenticated only by the OAuth cookie is null", () => {
    expect(read(true, false)(request({ isAuthenticated: true }))).toBeNull();
  });

  it("trusted + identity enforced: loopback is not identity (D23), so no principal means null", () => {
    expect(read(true, true)(request({ ip: "127.0.0.1" }))).toBeNull();
  });

  // The production default is `requireLocalProof: true`: bare loopback is NOT proof of presence.
  describe("strict local proof (requireLocalProof) and the host-only local token", () => {
    const TOKEN = "local-token-for-principal-test";
    const strictCtx = createLocalTrustContext(TOKEN, () => true);
    const strictRead = createPluginRequestPrincipal({ isTrusted: true, isEnforced: () => false, localTrust: strictCtx });

    it("inert + bare loopback without proof is null under strict mode", () => {
      expect(strictRead(request({ ip: "127.0.0.1" }))).toBeNull();
    });

    it("inert + loopback carrying the host-only local token is local-operator under strict mode", () => {
      const headers = stampedHeaders({ [LOCAL_TOKEN_HEADER]: TOKEN }, TOKEN);
      expect(strictRead(request({ ip: "127.0.0.1", headers }))).toEqual({ kind: "local-operator" });
    });

    it("inert + a NON-loopback caller carrying the local token (same-user process via a bridge) is local-operator", () => {
      const headers = stampedHeaders({ [LOCAL_TOKEN_HEADER]: TOKEN }, TOKEN);
      expect(strictRead(request({ ip: "203.0.113.5", headers }))).toEqual({ kind: "local-operator" });
    });

    it("a wrong token is nobody", () => {
      const headers = stampedHeaders({ [LOCAL_TOKEN_HEADER]: "nope" }, TOKEN);
      expect(strictRead(request({ ip: "203.0.113.5", headers }))).toBeNull();
    });
  });

  it("trusted: nobody at all is null, and a non-object never throws", () => {
    expect(read(true)(request())).toBeNull();
    expect(read(true)(undefined)).toBeNull();
    expect(read(true)("not a request")).toBeNull();
  });
});
