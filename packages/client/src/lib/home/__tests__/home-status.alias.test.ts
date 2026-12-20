/**
 * test-plan #C29 (task 4.25): the Home status `roles` field built from the
 * browser alias registry. (a) a `@` provider serving a recorded corpus config
 * → `status.roles` = the 1.11 golden (`role-ui/home-status|<config>`); (b) no
 * provider → empty. Neither carries a URL or a path.
 * See change: extract-roles-from-core (D10).
 */
import { listAliases } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { afterEach, describe, expect, it } from "vitest";
import { installBrowserAliasProvider, installNoAliasProvider } from "../../../../../dashboard-plugin-runtime/src/test-support/alias-browser.js";
import { aliasMapFromRolesBody, loadAliasFixture, readRecordedGolden } from "../../../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { buildHomeStatus, rolesFromAliases } from "../home-status.js";

afterEach(() => installNoAliasProvider(false));

const noUrlOrPath = (v: unknown) => expect(JSON.stringify(v)).not.toMatch(/https?:\/\/|\/Users\/|\/home\/|providers\.json/);

describe("C29: Home status roles from the alias registry", () => {
  for (const cfg of loadAliasFixture().defaults.configs) {
    it(`(a) provider → golden role-ui/home-status|${cfg}`, () => {
      installBrowserAliasProvider(aliasMapFromRolesBody(readRecordedGolden<{ body: never }>(`roles-read/${cfg}|GET /api/roles`).body), { loaded: true });
      const roles = rolesFromAliases(listAliases());
      const status = buildHomeStatus({ roles });
      assertGolden(`role-ui/home-status|${cfg}`, { rolesFromRows: roles, status: status.roles ?? null });
      noUrlOrPath(status.roles);
    });
  }

  it("(b) no provider → empty roles", () => {
    installNoAliasProvider();
    const status = buildHomeStatus({ roles: rolesFromAliases(listAliases()) });
    expect(status.roles).toEqual({});
    noUrlOrPath(status.roles);
  });
});
