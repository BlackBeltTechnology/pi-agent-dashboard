/**
 * No vulnerable copy of the MCP SDK tree returns to pnpm-lock.yaml.
 *
 * `@modelcontextprotocol/sdk` was only an optional peer of `@google/genai`; its
 * override forced the old copy (and the `express` tree below it) out of the
 * lockfile and was then dropped. The floors are fixed on purpose: a new advisory
 * must not turn CI red.
 *
 * See change: upgrade-ai-sdks (test-plan #E1; design D2).
 */
import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const REPO_ROOT = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), "..", "..", "..", "..");

/** First fixed version per package; it applies inside its own major only. */
const FLOORS: Record<string, [major: number, minor: number, patch: number]> = {
  // GHSA-22jm-h49p-29qw GHSA-46jr-4wx8-v453 GHSA-f897-62hf-6gxq GHSA-6qxp-vccf-f47h
  "@modelcontextprotocol/sdk": [1, 32, 0],
  // GHSA-27r3-jxmh-p828
  "body-parser": [2, 4, 0],
  // GHSA-jqcg-44mw-7w3h
  "proxy-addr": [2, 0, 8],
};

const lockfileWith = (...packages: string[]) =>
  ["lockfileVersion: '9.0'", "packages:", ...packages.map((key) => `  '${key}': {}`), ""].join("\n");

/** Keys of `packages` as `name@version`, without a peer suffix. */
function resolvedCopies(lockfileText: string): string[] {
  const keys = Object.keys(parse(lockfileText).packages ?? {});
  if (keys.length === 0) throw new Error("lockfile has no `packages` entries");
  return keys.map((key) => key.replace(/\(.*$/, ""));
}

/** Resolved copies below the floor of their own major. */
function vulnerableCopies(lockfileText: string): string[] {
  return resolvedCopies(lockfileText).filter((copy) => {
    const at = copy.indexOf("@", 1); // a git URL may hold a second `@`
    const name = copy.slice(0, at);
    if (!Object.hasOwn(FLOORS, name)) return false;
    const version = /^(\d+)\.(\d+)\.(\d+)(-.+)?$/.exec(copy.slice(at + 1));
    if (!version) return true; // a tarball or git copy cannot be compared: report it
    const [major, minor, patch] = version.slice(1, 4).map(Number);
    const [floorMajor, floorMinor, floorPatch] = FLOORS[name];
    if (major !== floorMajor) return false;
    const distance = minor - floorMinor || patch - floorPatch;
    return distance < 0 || (distance === 0 && version[4] !== undefined);
  });
}

describe("#E1 lockfile advisory floors", () => {
  it("the committed lockfile holds no vulnerable copy", () => {
    expect(vulnerableCopies(fs.readFileSync(path.join(REPO_ROOT, "pnpm-lock.yaml"), "utf8"))).toEqual([]);
  });

  it.each([
    "@modelcontextprotocol/sdk@1.30.0",
    "@modelcontextprotocol/sdk@1.32.0-beta.1",
    "body-parser@2.3.0",
    "proxy-addr@2.0.7",
    "body-parser@git+ssh://git@github.com/expressjs/body-parser.git#0123abc",
  ])("reports %s by package and version", (copy) => {
    expect(vulnerableCopies(lockfileWith("yaml@2.8.1", copy))).toEqual([copy]);
  });

  it.each(["@modelcontextprotocol/sdk@1.32.0", "body-parser@2.4.0", "proxy-addr@2.0.8"])("accepts %s", (copy) => {
    expect(vulnerableCopies(lockfileWith(copy))).toEqual([]);
  });

  it("checks every copy, and ignores other majors and similar names", () => {
    const lockfile = lockfileWith("body-parser@1.20.4", "body-parser@2.4.0", "body-parser@2.2.9", "@fastify/proxy-addr@2.0.1");
    expect(vulnerableCopies(lockfile)).toEqual(["body-parser@2.2.9"]);
  });

  it("does not pass on a lockfile it cannot read", () => {
    expect(() => vulnerableCopies("lockfileVersion: '9.0'\n")).toThrow(/no `packages` entries/);
  });
});
