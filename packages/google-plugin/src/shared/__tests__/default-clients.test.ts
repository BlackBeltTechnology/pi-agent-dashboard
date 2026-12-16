/**
 * Release guard for the built-in pi-dashboard.dev clients (design D2, D3): `BUILT_IN` holds `null` or a
 * real-shaped Google client — never a placeholder; `remote` requires `local`; the two come from distinct
 * Google Cloud projects. Desktop-vs-Web type and "In production" are checked by hand (release checklist).
 * See change: ship-google-builtin-app.
 */
import { describe, expect, it } from "vitest";
import { BUILT_IN, type BuiltInClient, type BuiltInClients } from "../default-clients.js";

const ID_RE = /^(\d+)-[a-z0-9]+\.apps\.googleusercontent\.com$/;
const MARKER_RE = /todo|placeholder|example/i;
const MIN_SECRET = 20;

function clientProblems(field: "local" | "remote", c: BuiltInClient): string[] {
  const out: string[] = [];
  if (!ID_RE.test(c.clientId)) out.push(`${field}.clientId is not a real-shaped Google client id`);
  if (MARKER_RE.test(c.clientId)) out.push(`${field}.clientId contains a placeholder marker`);
  if (MARKER_RE.test(c.clientSecret)) out.push(`${field}.clientSecret contains a placeholder marker`);
  if (c.clientSecret.length < MIN_SECRET) out.push(`${field}.clientSecret is shorter than ${MIN_SECRET} characters`);
  return out;
}

/** Every reason `clients` must not ship; empty = shippable. */
function builtInProblems(clients: BuiltInClients): string[] {
  const out: string[] = [];
  if (clients.local) out.push(...clientProblems("local", clients.local));
  if (clients.remote) out.push(...clientProblems("remote", clients.remote));
  if (clients.remote && !clients.local) out.push("remote requires local");
  if (clients.local && clients.remote) {
    const a = ID_RE.exec(clients.local.clientId)?.[1];
    const b = ID_RE.exec(clients.remote.clientId)?.[1];
    if (a !== undefined && a === b) out.push("local and remote must come from distinct projects");
  }
  return out;
}

const REAL: BuiltInClient = {
  clientId: "123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com",
  clientSecret: "GOCSPX-Abcdefghijklmnopqrstuvwx",
};
const REMOTE: BuiltInClient = {
  clientId: "222222222222-bcdefghijklmnopqrstuvwxyz0123456.apps.googleusercontent.com",
  clientSecret: "GOCSPX-Bcdefghijklmnopqrstuvwx",
};

describe("built-in client shape guard (E1)", () => {
  it("accepts a real-shaped client", () => {
    expect(builtInProblems({ local: REAL, remote: null })).toEqual([]);
  });

  it.each([
    ["TODO_LOCAL_CLIENT_ID", REAL.clientSecret, "local.clientId"],
    ["123456789012-placeholder.apps.googleusercontent.com", REAL.clientSecret, "local.clientId"],
    ["abc-x.apps.googleusercontent.com", REAL.clientSecret, "local.clientId"],
    [REAL.clientId, "TODO_SECRET_xxxxxxxxxxxxx", "local.clientSecret"],
    [REAL.clientId, "GOCSPX-abcdefghijkl", "local.clientSecret"],
  ])("rejects id %s / secret %s naming %s", (clientId, clientSecret, field) => {
    const problems = builtInProblems({ local: { clientId, clientSecret }, remote: null });
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.every((p) => p.startsWith(field))).toBe(true);
  });

  it("the 19-char secret case is exactly one short", () => {
    expect("GOCSPX-abcdefghijkl").toHaveLength(MIN_SECRET - 1);
  });
});

describe("shipped BUILT_IN constants (E2)", () => {
  it("pass the guard (null until production, else real-shaped)", () => {
    expect(builtInProblems(BUILT_IN)).toEqual([]);
  });

  it("the same check would fail if the export were edited to a non-real-shaped value", () => {
    expect(builtInProblems({ ...BUILT_IN, local: { clientId: "TODO", clientSecret: "x" } })).not.toEqual([]);
  });
});

describe("remote requires local (E3)", () => {
  it.each([
    [null, null, true],
    [REAL, null, true],
    [REAL, REMOTE, true],
    [null, REMOTE, false],
  ] as const)("local=%o remote=%o accepted=%s", (local, remote, ok) => {
    const problems = builtInProblems({ local, remote });
    if (ok) expect(problems).toEqual([]);
    else expect(problems).toEqual(["remote requires local"]);
  });
});

describe("distinct projects (E4)", () => {
  const local = { ...REAL, clientId: "111111111111-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.apps.googleusercontent.com" };
  it("rejects the same numeric project prefix", () => {
    const remote = { ...REMOTE, clientId: "111111111111-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.apps.googleusercontent.com" };
    expect(builtInProblems({ local, remote })).toEqual(["local and remote must come from distinct projects"]);
  });
  it("accepts different prefixes", () => {
    const remote = { ...REMOTE, clientId: "222222222222-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.apps.googleusercontent.com" };
    expect(builtInProblems({ local, remote })).toEqual([]);
  });
});
