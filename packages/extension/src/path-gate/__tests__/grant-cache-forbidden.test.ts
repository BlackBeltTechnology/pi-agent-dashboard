/**
 * A persisted grant the server refuses (forbidden by this build) stays in the store file on purpose.
 * The gate reads the same file, so it must refuse the same rows: otherwise an agent reads `~/.aws`
 * without a card while Settings lists no such grant.
 * Spec: path-anchor-grants, "A persisted grant that now matches is neither admitted nor lost".
 */
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GrantCache } from "../grant-cache.js";

let home: string;
let file: string;
const write = (subjects: string[]) =>
  fs.writeFileSync(file, JSON.stringify({ version: 1, grants: subjects.map((subject) => ({ subject, scope: "project", grantedAt: 1 })) }));

beforeEach(() => {
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "grant-cache-")));
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  fs.mkdirSync(path.join(home, ".aws"));
  file = path.join(home, "access-grants.json");
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});

describe("GrantCache — rows this build forbids", () => {
  it("admits an ordinary folder and drops credential folders and anything containing one", () => {
    const ok = path.join(home, "work", "other");
    write([path.join(home, ".aws"), path.join(home, ".aws", "sso"), path.join(home, ".ssh"), home, path.parse(home).root, ok]);
    expect(new GrantCache({ file }).get()).toEqual([ok]);
  });

  it("applies the filter again when the store changes", () => {
    const ok = path.join(home, "work", "other");
    write([ok]);
    const cache = new GrantCache({ file });
    expect(cache.get()).toEqual([ok]);
    write([ok, path.join(home, ".aws")]);
    expect(cache.get()).toEqual([ok]);
  });
});
