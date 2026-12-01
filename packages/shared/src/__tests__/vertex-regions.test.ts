/**
 * Vertex Project/Region helpers (test-plan #E48, #E49, #E51).
 * See change: add-provider-advanced-settings (D5).
 *
 * @structural-pin the region list must cite Google's source page in the source file itself (E51)
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildVertexBaseUrl,
  isVertexBaseUrl,
  parseVertexBaseUrl,
  VERTEX_REGIONS,
  VERTEX_REGIONS_SOURCE_URL,
  validateVertexProject,
  validateVertexRegion,
} from "../vertex-regions.js";

describe("validateVertexProject (E48)", () => {
  it.each([
    ["abcde", false],
    ["abcdef", true],
    [`a${"b".repeat(28)}1`, true],
    ["a".repeat(31), false],
    ["1project", false],
    ["project-", false],
    ["My Project", false],
    ["rackinspect-474512", true],
  ])("%s -> %s", (value, ok) => {
    expect(validateVertexProject(value)).toBe(ok);
  });
});

describe("validateVertexRegion", () => {
  it("accepts global, listed regions and Other-shaped ids; refuses multi-regions and prose", () => {
    for (const r of ["global", "us-central1", "me-central2", "europe-west4"]) expect(validateVertexRegion(r)).toBe(true);
    for (const r of ["us", "eu", "Europe West", ""]) expect(validateVertexRegion(r)).toBe(false);
  });
});

describe("build/parse (E49)", () => {
  it("round-trips both forms", () => {
    expect(buildVertexBaseUrl("p-12345", "global")).toBe("https://aiplatform.googleapis.com/v1/projects/p-12345/locations/global");
    expect(buildVertexBaseUrl("p-12345", "us-central1")).toBe("https://us-central1-aiplatform.googleapis.com/v1/projects/p-12345/locations/us-central1");
    for (const region of ["global", "us-central1", "me-central2"]) {
      expect(parseVertexBaseUrl(buildVertexBaseUrl("rackinspect-474512", region) as string)).toEqual({ project: "rackinspect-474512", region });
    }
  });
  it("refuses invalid input and foreign URLs", () => {
    expect(buildVertexBaseUrl("My Project", "global")).toBeNull();
    expect(buildVertexBaseUrl("rackinspect-474512", "us")).toBeNull();
    expect(parseVertexBaseUrl("https://llm-proxy.example/vertex/v1")).toBeNull();
    expect(parseVertexBaseUrl("https://us-central1-aiplatform.googleapis.com/v1/projects/p-12345/locations/europe-west4")).toBeNull();
    expect(isVertexBaseUrl("https://aiplatform.googleapis.com/v1")).toBe(true);
    expect(isVertexBaseUrl("https://llm-proxy.example/vertex/v1")).toBe(false);
  });
});

describe("region list (E51)", () => {
  it("holds no us or eu multi-region and names its source URL", () => {
    expect(VERTEX_REGIONS).not.toContain("us");
    expect(VERTEX_REGIONS).not.toContain("eu");
    expect(VERTEX_REGIONS).toContain("europe-west4");
    expect(VERTEX_REGIONS_SOURCE_URL).toMatch(/^https:\/\/cloud\.google\.com\//);
    expect(readFileSync(new URL("../vertex-regions.ts", import.meta.url), "utf8")).toContain(VERTEX_REGIONS_SOURCE_URL);
  });
});
