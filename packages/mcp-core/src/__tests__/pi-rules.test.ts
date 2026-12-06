/**
 * `validatePiEntry` — mirror of pi 1.8.0 `validateMcpServerConfig`
 * (`pi-coding-agent/dist/core/mcp-servers.js` over `pi-mcp/dist/config.js`).
 * Expected messages are copied byte-for-byte from pi 1.8.0.
 *
 * See change: update-pi-core-1-8-adopt-apis (test-plan #E6–#E10).
 */

import { describe, expect, it } from "vitest";
import { validatePiEntry } from "../pi-rules.js";

const STDIO = { command: "npx", args: ["-y", "srv"] };
const HTTP = { url: "https://h/mcp" };

describe("protocol — valid partition (#E6)", () => {
  for (const [label, base] of [
    ["stdio", STDIO],
    ["http", HTTP],
  ] as const) {
    for (const protocol of ["auto", "2026-07-28", undefined]) {
      it(`${label} entry with protocol ${String(protocol)} is accepted`, () => {
        const entry = protocol === undefined ? { ...base } : { ...base, protocol };
        expect(validatePiEntry("srv", entry)).toBeNull();
      });
    }
  }
});

describe("protocol — invalid partition (#E7)", () => {
  for (const protocol of ["2025-06-18", "", "AUTO", null, 2026]) {
    it(`protocol ${JSON.stringify(protocol)} is rejected with pi's message`, () => {
      expect(validatePiEntry("srv", { ...HTTP, protocol })).toBe(
        'server "srv": protocol must be "auto" or "2026-07-28"',
      );
      expect(validatePiEntry("srv", { ...STDIO, protocol })).toBe(
        'server "srv": protocol must be "auto" or "2026-07-28"',
      );
    });
  }
});

describe("oauth.clientRegistration — decision table (#E8)", () => {
  const ENUM_ERROR = 'server "srv": oauth.clientRegistration must be "auto", "dcr", or "cimd"';
  const COMBINE_ERROR =
    'server "srv": oauth.clientRegistration "cimd" cannot be combined with oauth.clientId or oauth.clientName';
  const CALLBACK_ERROR =
    'server "srv": oauth.clientRegistration "cimd" requires oauth.callbackUrl on localhost or 127.0.0.1 with path /callback';

  const idents: Array<[string, Record<string, unknown>]> = [
    ["none", {}],
    ["clientId", { clientId: "abc" }],
    ["clientName", { clientName: "pi" }],
  ];
  const callbacks: Array<[string, Record<string, unknown>]> = [
    ["none", {}],
    ["127.0.0.1/callback", { callbackUrl: "http://127.0.0.1:8123/callback" }],
    ["[::1]/callback", { callbackUrl: "http://[::1]:8123/callback" }],
    ["localhost/other", { callbackUrl: "http://localhost:8123/other" }],
  ];

  function expected(reg: string, ident: string, callback: string): string | null {
    if (reg === "auto" || reg === "dcr") return null;
    if (reg !== "cimd") return ENUM_ERROR;
    if (ident !== "none") return COMBINE_ERROR;
    if (callback === "[::1]/callback" || callback === "localhost/other") return CALLBACK_ERROR;
    return null;
  }

  for (const reg of ["auto", "dcr", "cimd", "bogus"]) {
    for (const [identLabel, ident] of idents) {
      for (const [cbLabel, cb] of callbacks) {
        it(`${reg} × ${identLabel} × callback ${cbLabel}`, () => {
          const entry = { ...HTTP, oauth: { clientRegistration: reg, ...ident, ...cb } };
          expect(validatePiEntry("srv", entry)).toBe(expected(reg, identLabel, cbLabel));
        });
      }
    }
  }
});

describe("first error follows pi 1.8.0's order (#E9)", () => {
  it("enabled is checked before exposure", () => {
    expect(validatePiEntry("srv", { ...STDIO, exposure: "bogus", enabled: "yes" })).toBe(
      'server "srv": enabled must be a boolean',
    );
  });
  it("protocol is checked before url", () => {
    expect(validatePiEntry("srv", { protocol: "x", url: "ftp://h" })).toBe(
      'server "srv": protocol must be "auto" or "2026-07-28"',
    );
  });
  it("headers are checked before exposure", () => {
    expect(validatePiEntry("srv", { ...HTTP, headers: 1, exposure: "bogus" })).toBe(
      'server "srv": headers must map names to strings',
    );
  });
  it("exposure is checked before auth", () => {
    expect(validatePiEntry("srv", { ...HTTP, exposure: "bogus", auth: {} })).toBe(
      'server "srv": exposure must be one of "codemode", "deferred", "direct", "hidden"',
    );
  });
});

describe("unprefixed messages keep pi's wording (#E10)", () => {
  it("invalid server name", () => {
    expect(validatePiEntry("a b", STDIO)).toBe('invalid server name "a b" (use letters, digits, "_" and "-")');
  });
  it("non-object entry", () => {
    expect(validatePiEntry("srv", "x")).toBe('server "srv" must be an object');
  });
  it("entry with neither command nor url", () => {
    expect(validatePiEntry("srv", { enabled: true })).toBe(
      'server "srv" needs either "command" (stdio) or "url" (streamable HTTP)',
    );
  });
});
