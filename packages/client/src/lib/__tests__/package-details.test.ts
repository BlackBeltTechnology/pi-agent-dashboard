/**
 * buildPackageDetails / repoHref / safeHttpUrl — the only place field omission and link derivation
 * are decided. Test-plan rows E1–E11. See change: addons-package-details-dialog.
 */
import type { EnrichedRecommendedExtension } from "@blackbelt-technology/pi-dashboard-shared/recommended-extensions.js";
import type { NpmPackageResult, PackageMetaResponse } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { describe, expect, it } from "vitest";
import { buildPackageDetails, type InstalledTarget, repoHref } from "../package/package-details.js";

function rec(over: Partial<EnrichedRecommendedExtension> = {}): EnrichedRecommendedExtension {
  return {
    id: "pi-flows",
    source: "npm:@blackbelt-technology/pi-flows",
    displayName: "pi-flows",
    fallbackDescription: "fallback",
    description: "Flow engine",
    status: "optional",
    unlocks: [],
    installed: { scope: null },
    activeInPi: false,
    updateAvailable: false,
    ...over,
  };
}

function npm(over: Partial<NpmPackageResult> = {}): NpmPackageResult {
  return { name: "pi-x", version: "1.0.0", keywords: [], date: "2026-12-12T10:00:00Z", types: ["extension"], ...over };
}

const installed = (t: Partial<InstalledTarget> & { source: string }) =>
  buildPackageDetails({ kind: "installed", target: { sourceKind: "npm", ...t } });

const linkOf = (d: ReturnType<typeof buildPackageDetails>, kind: string) => d.links.find((l) => l.kind === kind)?.href;
const withMeta = (meta: PackageMetaResponse) => buildPackageDetails({ kind: "npm", pkg: npm() }, meta);

describe("buildPackageDetails", () => {
  it("E1: a pinned npm source links to npm by bare name", () => {
    const d = installed({ source: "npm:pi-web-access@0.49.0" });
    expect(linkOf(d, "npm")).toBe("https://www.npmjs.com/package/pi-web-access");
    expect(d.npmName).toBe("pi-web-access");
  });

  it("E2: git sources normalize to https://host/owner/repo, no npm link", () => {
    const cases: [string, string][] = [
      ["git:github.com/o/pi-tools@v1", "pi-tools"],
      ["git:github.com/o/r#main", "r"],
      ["https://github.com/o/my.repo.git", "my.repo"],
      ["git@github.com:o/my.repo.git", "my.repo"],
      ["ssh://git@github.com/o/r.git", "r"],
    ];
    for (const [source, repo] of cases) {
      const d = installed({ source, sourceKind: "git" });
      expect(linkOf(d, "repository"), source).toBe(`https://github.com/o/${repo}`);
      expect(linkOf(d, "npm"), source).toBeUndefined();
      expect(d.npmName).toBeUndefined();
    }
  });

  it("E3: metadata repository forms", () => {
    expect(linkOf(withMeta({ repository: { url: "github:o/r" } }), "repository")).toBe("https://github.com/o/r");
    expect(linkOf(withMeta({ repository: { url: "o/r" } }), "repository")).toBe("https://github.com/o/r");
    expect(linkOf(withMeta({ repository: { url: "gitlab:o/r" } }), "repository")).toBe("https://gitlab.com/o/r");
    expect(
      linkOf(withMeta({ repository: { url: "git+https://github.com/o/r.git", directory: "packages/x y" } }), "repository"),
    ).toBe("https://github.com/o/r/tree/HEAD/packages/x%20y");
  });

  it("E4: a directory with an empty, . or .. segment is ignored", () => {
    for (const directory of ["../../x", "a/./b", "a//b"]) {
      expect(repoHref("https://github.com/o/r", directory), directory).toBe("https://github.com/o/r");
    }
    expect(repoHref("https://github.com/o/r", "packages/ok")).toBe("https://github.com/o/r/tree/HEAD/packages/ok");
  });

  it("E5: no /tree/HEAD/ outside github.com", () => {
    expect(linkOf(withMeta({ repository: { url: "https://gitlab.com/o/r.git", directory: "pkg" } }), "repository")).toBe(
      "https://gitlab.com/o/r",
    );
  });

  it("GitLab subgroups keep every namespace segment; GitHub stays owner/repo", () => {
    expect(linkOf(withMeta({ repository: { url: "git+https://gitlab.com/group/subgroup/pkg.git" } }), "repository")).toBe(
      "https://gitlab.com/group/subgroup/pkg",
    );
    expect(repoHref("https://gitlab.com/g/s/r/-/tree/main")).toBe("https://gitlab.com/g/s/r");
    expect(repoHref("https://github.com/o/r/tree/main/x")).toBe("https://github.com/o/r");
  });

  it("unwraps pi's git: prefix around a full transport", () => {
    for (const source of ["git:git@github.com:acme/tools.git", "git:https://github.com/acme/tools.git", "git:git+ssh://git@github.com/acme/tools.git"]) {
      expect(linkOf(installed({ source, sourceKind: "git" }), "repository"), source).toBe("https://github.com/acme/tools");
    }
  });

  it("E6: a homepage that is just the repository is dropped (segment boundary)", () => {
    const repository = { url: "https://github.com/o/r" };
    const dropped = ["https://github.com/o/r", "https://github.com/o/r#readme", "https://github.com/o/r/tree/x", "https://github.com/o/r?x=1"];
    for (const homepage of dropped) expect(linkOf(withMeta({ repository, homepage }), "homepage"), homepage).toBeUndefined();
    for (const homepage of ["https://github.com/o/r-docs", "https://o.dev"]) {
      expect(linkOf(withMeta({ repository, homepage }), "homepage"), homepage).toBe(homepage);
    }
  });

  it("E7: only credential-free http(s) URLs become links", () => {
    const values = [
      "javascript:alert(1)",
      "data:text/html,x",
      "//evil.example",
      "not a url",
      "https://github.com@evil.example/x",
      "https://u:p@h.example",
      "http://ok.example",
    ];
    const hrefs = values.flatMap((v) => {
      const d = buildPackageDetails({ kind: "installed", target: { source: "/local/x", sourceKind: "local" } }, { homepage: v, bugs: v });
      return d.links.map((l) => l.href);
    });
    expect(hrefs).toEqual(["http://ok.example", "http://ok.example"]);
  });

  it("E8: version rule", () => {
    const v = (version: string, metaVersion: string | undefined, updateAvailable: boolean, sourceKind: "npm" | "git" = "npm") =>
      buildPackageDetails(
        { kind: "installed", target: { source: sourceKind === "npm" ? "npm:pi-x" : "git:github.com/o/r", sourceKind, version, updateAvailable } },
        metaVersion ? { version: metaVersion } : undefined,
      ).version;
    expect(v("0.14.0", "0.15.0", false)).toBe("0.14.0 installed · 0.15.0 available");
    expect(v("0.14.0", "0.15.0", true)).toBe("0.14.0 installed · 0.15.0 available");
    expect(v("0.16.0", "0.15.0", false)).toBe("0.16.0");
    expect(v("0.15.0-rc.1", "0.15.0", true)).toBe("0.15.0-rc.1 · update available");
    expect(v("0.14.0", undefined, true)).toBe("0.14.0 · update available");
    expect(v("0.14.0", undefined, false)).toBe("0.14.0");
    expect(v("0.3.0", undefined, true, "git")).toBe("0.3.0 · update available");
  });

  it("E9: marks", () => {
    const labels = (d: ReturnType<typeof buildPackageDetails>) => d.marks.map((m) => m.label);
    expect(labels(buildPackageDetails({ kind: "recommended", entry: rec() }))).toEqual(["Recommended"]);
    expect(labels(buildPackageDetails({ kind: "recommended", entry: rec({ activeInPi: true, installed: { scope: "global" } }) }))).toEqual([
      "Global",
    ]);
    expect(labels(installed({ source: "/home/me/pkg", sourceKind: "local", scope: "user" }))).toEqual(["Global", "Local folder", "Installed"]);
    expect(labels(installed({ source: "git:github.com/o/r", sourceKind: "git", scope: "project" }))).toEqual(["Local", "Git", "Installed"]);
    expect(labels(buildPackageDetails({ kind: "npm", pkg: npm({ types: ["extension", "skill"] }) }))).toEqual(["skill"]);
  });

  it("E10: absent facts stay absent; npm facts line", () => {
    expect(buildPackageDetails({ kind: "recommended", entry: rec() }).facts).toBeUndefined();
    const d = buildPackageDetails(
      { kind: "npm", pkg: npm({ downloads: { weekly: 84200, monthly: 1 }, date: "2026-12-12T08:00:00.000Z", publisher: { username: "x" } }) },
      { license: "MIT" },
    );
    expect(d.facts).toBe("MIT · 84.2k/wk · 2026-12-12 · by x");
  });

  it("E11: provides", () => {
    const a = buildPackageDetails({ kind: "recommended", entry: rec({ skillsRegistered: ["s1", "s2", "s3", "s4"] }) }, { parts: ["skills"] });
    expect(a.skills).toHaveLength(4);
    expect(a.parts).toBeUndefined();

    const b = buildPackageDetails({ kind: "npm", pkg: npm() }, { skills: ["a"], parts: ["extension", "skills"] });
    expect(b.parts).toEqual(["extension"]);
    expect(b.skills).toEqual(["a"]);

    const c = installed({ source: "npm:pi-x", contents: { extensions: 1, skills: 0, prompts: 0, themes: 0 } });
    expect(c.parts).toEqual(["extension"]);
    expect(c.skills).toBeUndefined();

    const d = buildPackageDetails({
      kind: "recommended",
      entry: rec({
        dashboardPlugin: "flows",
        dashboardPluginInstalled: true,
        requirements: { piExtensions: [], binaries: [], services: [], paths: [{ name: "~/x", satisfied: false }] },
      }),
    });
    expect(d.requires).toEqual([{ name: "~/x", satisfied: false }]);
    expect(d.plugin).toEqual({ id: "flows", installed: true });
  });
});
