// @vitest-environment jsdom
/**
 * Manifest of the board (test-plan E30). The release wiring has its own repo-wide tests.
 * @structural-pin reads this package's package.json; the manifest is the contract under test
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateManifest } from "@blackbelt-technology/dashboard-plugin-runtime/manifest-validator";
import { expect, it } from "vitest";
import * as client from "../client/index.js";

const { "pi-dashboard-plugin": manifest, ...pkg } = JSON.parse(readFileSync(join(import.meta.dirname, "../../package.json"), "utf8"));

it("is valid, detects tickets/ and needs no tool", () => {
  expect(validateManifest(manifest).id).toBe("ticket-boardui");
  expect(manifest.projectTypes).toEqual([{ type: "tix-tickets", markers: ["tickets"] }]);
  expect(manifest).not.toHaveProperty("requires");
  expect(pkg.dependencies).toHaveProperty("@blackbelt-technology/tix-api");
});

it("names components and a predicate the client exports", () => {
  const names = manifest.claims.flatMap((claim: { component: string; predicate?: string }) => [claim.component, claim.predicate ?? []].flat());
  expect(names).toEqual(["TicketsFolderEntry", "isTicketFolder", "TicketBoardRoute"]);
  for (const name of [...names, manifest.i18nCatalog]) expect(client).toHaveProperty(name);
});
