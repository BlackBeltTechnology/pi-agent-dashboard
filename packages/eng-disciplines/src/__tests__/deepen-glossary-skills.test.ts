/**
 * deepen-modules + domain-glossary skills: registration, wiring and the
 * load-bearing rules in the skill TEXT (the literal tokens are fixed in the
 * change's design.md "Asserted tokens"). Whether a model *follows* the skills is
 * manual-only.
 * See change: add-deepen-modules-and-domain-glossary-skills
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { PKG, read, REPO } from "./files";

const SKILLS = join(PKG, ".pi", "skills");
const DEEPEN = join(SKILLS, "deepen-modules");
const GLOSSARY = join(SKILLS, "domain-glossary");

/** Whitespace-normalised, lower-cased text: tokens are asserted case-insensitively. */
const norm = (s: string): string => s.replace(/\s+/g, " ").toLowerCase();
const text = (path: string): string => norm(read(path));

const BANNED_VERBS = /\b(spec|plan|build|ship|review)\b/i;
const isWithinBudget = (d: string): boolean => d.length <= 400;

function description(skillMd: string): string {
  const m = /^---\n([\s\S]*?)\n---/.exec(read(skillMd));
  if (!m) throw new Error(`no frontmatter in ${skillMd}`);
  const fm = parseYaml(m[1]) as { description?: unknown };
  if (typeof fm.description !== "string") throw new Error(`no description in ${skillMd}`);
  return fm.description;
}

function pkgJson(): { pi: { skills: string[] }; keywords: string[]; description: string } {
  return JSON.parse(read(join(PKG, "package.json")));
}

function readmeSkillRows(): string[] {
  return read(join(PKG, "README.md"))
    .split("\n")
    .filter((l) => l.startsWith("|"));
}

function frontmatterGuard(): { code: number | null; out: string } {
  const r = spawnSync(process.execPath, [join(REPO, "scripts", "check-skill-frontmatter.mjs")], {
    cwd: REPO,
    encoding: "utf8",
  });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

/** Text of the "When NOT to use" bullet block(s) of a skill file, lower-cased. */
function whenNotToUse(path: string): string {
  const raw = read(path);
  const lines = raw.split("\n");
  const out: string[] = [];
  let on = false;
  for (const line of lines) {
    if (/when not to use/i.test(line)) {
      on = true;
      out.push(line);
      continue;
    }
    if (on && /^(#{1,6} |\*\*[^*]+:\*\*)/.test(line)) on = false;
    if (on) out.push(line);
    else if (/^- not\b/i.test(line)) out.push(line); // SKILL.agent.md index form
  }
  return norm(out.join("\n"));
}

describe("deepen-modules", () => {
  const skill = join(DEEPEN, "SKILL.md");
  const reference = join(DEEPEN, "REFERENCE.md");
  const report = join(DEEPEN, "REPORT.md");

  it("S1 is registered and ships its three files", () => {
    const pkg = pkgJson();
    expect(pkg.pi.skills).toContain(".pi/skills/deepen-modules");
    expect(pkg.keywords).toContain("deepen-modules");
    for (const f of [skill, reference, report]) expect(existsSync(f)).toBe(true);
  });

  it("S2 has a README skills-table row", () => {
    expect(readmeSkillRows().some((l) => l.includes("deepen-modules"))).toBe(true);
  });

  it("S3 description stays within the 400-char budget", () => {
    expect(isWithinBudget("x".repeat(399))).toBe(true);
    expect(isWithinBudget("x".repeat(400))).toBe(true);
    expect(isWithinBudget("x".repeat(401))).toBe(false);
    expect(isWithinBudget(description(skill))).toBe(true);
  });

  it("S4 description has no trigger verbs and names no skill containing one", () => {
    expect(BANNED_VERBS.test("Speculative survey of OpenSpec projects")).toBe(false);
    expect(BANNED_VERBS.test("ship the plan")).toBe(true);
    expect(BANNED_VERBS.test("Review area")).toBe(true);
    expect(BANNED_VERBS.test("doubt-driven-review pointer")).toBe(true);
    expect(BANNED_VERBS.test(description(skill))).toBe(false);
  });

  it("S5 passes the frontmatter guard", () => {
    const { code, out } = frontmatterGuard();
    expect(code).toBe(0);
    expect(out.split("\n").filter((l) => /error/i.test(l) && l.includes("deepen-modules"))).toEqual([]);
  });

  it("S6 never edits code and continues a picked candidate", () => {
    const t = text(skill);
    for (const tok of ["no source files", "interview-me", "openspec", "change"]) expect(t).toContain(tok);
  });

  it("S7 reads glossary, ADRs and (durable) decisions before surveying", () => {
    const t = text(skill);
    expect(t.indexOf("glossary")).toBeGreaterThan(-1);
    expect(t.indexOf("glossary")).toBeLessThan(t.indexOf("git log"));
    expect(t.indexOf("docs/adr/")).toBeGreaterThan(-1);
    expect(t.indexOf("docs/adr/")).toBeLessThan(t.indexOf("deletion test"));
    expect(t).toContain("(durable)");
  });

  it("S8 uses the architecture vocabulary", () => {
    const ref = text(reference);
    for (const tok of [
      "module",
      "interface",
      "depth",
      "seam",
      "adapter",
      "leverage",
      "locality",
      "deletion test",
      "one adapter",
    ])
      expect(ref).toContain(tok);
    const t = text(skill);
    expect(t).toContain("reference.md");
    expect(t).toContain("glossary terms");
  });

  it("S9 flags a contradicting candidate only when the friction warrants it", () => {
    expect(text(skill)).toContain("only when the friction warrants revisiting it");
    expect(`${text(skill)} ${text(report)}`).toMatch(/warning callout/);
  });

  it("S10 scopes to hot spots when no area is named", () => {
    expect(text(skill)).toMatch(/names no area.{0,80}git log.{0,80}file frequency/);
  });

  it("S11 applies the deletion test with a verdict", () => {
    const t = text(skill);
    for (const tok of ["deletion test", "concentrates", "moves"]) expect(t).toContain(tok);
  });

  it("S12 explores through a fresh-context subagent when available, else inline", () => {
    const t = text(skill);
    expect(t).toContain("fresh-context subagent");
    expect(t).toMatch(/when (available|one is available)/);
    expect(t).toContain("inline");
  });

  it("S13 writes the report to a private mkdtemp dir outside the repo", () => {
    for (const f of [skill, report]) {
      const t = text(f);
      expect(t).toContain("mkdtemp");
      const a = t.indexOf("$tmpdir");
      const b = t.indexOf("/tmp");
      const c = t.indexOf("%temp%");
      expect(a).toBeGreaterThan(-1);
      expect(a).toBeLessThan(b);
      expect(b).toBeLessThan(c);
    }
    const t = text(skill);
    expect(t).toContain("never write the report inside the repository");
    expect(t).toMatch(/timestamp.{0,60}is not an acceptable file name/);
  });

  it("S14 opens via the OS opener, else prints the path only", () => {
    const raw = read(report);
    expect(raw).toMatch(/\|\s*`open`\s*\|\s*macOS/);
    expect(raw).toMatch(/\|\s*`xdg-open`\s*\|\s*Linux/);
    expect(raw).toMatch(/\|\s*`start`\s*\|\s*Windows/);
    const t = text(report);
    expect(t).toMatch(/(missing|no) opener/);
    expect(t).toContain("headless");
    expect(t).toContain("only print");
  });

  it("S15 report content contract", () => {
    const t = text(report);
    for (const tok of [
      "files",
      "problem",
      "solution",
      "benefits",
      "before/after",
      "strong",
      "worth exploring",
      "speculative",
      "top recommendation",
      "no interfaces proposed yet",
    ])
      expect(t).toContain(tok);
  });

  it("S16 pins CDN versions and falls back to raw Mermaid", () => {
    const raw = read(report);
    const urls = [...raw.matchAll(/<script[^>]*\ssrc="(https:\/\/[^"]+)"/g)].map((m) => m[1]);
    const cdn = urls.filter((u) => /tailwind|mermaid/i.test(u));
    expect(cdn.some((u) => /tailwind/i.test(u))).toBe(true);
    expect(cdn.some((u) => /mermaid/i.test(u))).toBe(true);
    for (const u of cdn) {
      expect(u).toMatch(/@\d+\.\d+\.\d+/);
      expect(u).not.toMatch(/@latest|@next/);
    }
    expect(text(report)).toContain("raw mermaid");
  });

  it("S17 escapes interpolated strings and carries names only", () => {
    expect(text(report)).toContain("html-escape");
    const t = text(skill);
    for (const tok of ["source code", "snippets", "secrets"]) expect(t).toContain(tok);
  });

  it("S18 never instructs calling the canvas tool", () => {
    for (const f of [skill, report]) {
      for (const line of read(f).split("\n")) {
        if (/canvas/i.test(line)) expect(line).toMatch(/do not|never|not use/i);
      }
    }
  });

  it("S19 hands a picked candidate to interview-me and domain-glossary", () => {
    const t = text(skill);
    expect(t).toContain("interview-me");
    expect(t).toContain("domain-glossary");
    expect(t).toMatch(/offered.{0,100}future survey/);
  });

  it("S20 code-simplification and deepen-modules point at each other", () => {
    const simp = join(SKILLS, "code-simplification");
    expect(whenNotToUse(join(simp, "SKILL.md"))).toContain("deepen-modules");
    expect(whenNotToUse(join(simp, "SKILL.agent.md"))).toContain("deepen-modules");
    expect(whenNotToUse(skill)).toContain("code-simplification");
  });
});

describe("domain-glossary", () => {
  const skill = join(GLOSSARY, "SKILL.md");
  const glossaryFormat = join(GLOSSARY, "GLOSSARY-FORMAT.md");
  const decisionFormat = join(GLOSSARY, "DECISION-FORMAT.md");

  it("S21 interview-me points at both skills", () => {
    const raw = read(join(SKILLS, "interview-me", "SKILL.md"));
    const i = raw.indexOf("## Interaction with Other Skills");
    expect(i).toBeGreaterThan(-1);
    const rest = raw.slice(i + 1);
    const j = rest.search(/\n## /);
    const sec = norm(j === -1 ? rest : rest.slice(0, j));
    expect(sec).toContain("deepen-modules");
    expect(sec).toContain("domain-glossary");
  });

  it("S22 is registered and ships its three files", () => {
    const pkg = pkgJson();
    expect(pkg.pi.skills).toContain(".pi/skills/domain-glossary");
    expect(pkg.keywords).toContain("domain-glossary");
    for (const f of [skill, glossaryFormat, decisionFormat]) expect(existsSync(f)).toBe(true);
  });

  it("S23 has a README skills-table row", () => {
    expect(readmeSkillRows().some((l) => l.includes("domain-glossary"))).toBe(true);
  });

  it("S24 description within budget, no trigger verbs, guard passes", () => {
    const d = description(skill);
    expect(isWithinBudget(d)).toBe(true);
    expect(BANNED_VERBS.test(d)).toBe(false);
    const { code, out } = frontmatterGuard();
    expect(code).toBe(0);
    expect(out.split("\n").filter((l) => /error/i.test(l) && l.includes("domain-glossary"))).toEqual([]);
  });

  it("S25 glossary location order: reuse, docs/GLOSSARY.md, root GLOSSARY.md", () => {
    const t = text(skill);
    const a = t.indexOf("reuse an existing");
    const b = t.indexOf("create `docs/glossary.md`");
    const c = t.indexOf("root `glossary.md`");
    expect(a).toBeGreaterThan(-1);
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
  });

  it("S25b prefers docs/GLOSSARY.md and warns when both exist", () => {
    expect(text(skill)).toMatch(/both.{0,120}exist.{0,60}prefer `docs\/glossary\.md`.{0,80}duplicate/);
  });

  it("S26 creates the glossary lazily at the first resolved term", () => {
    const t = text(skill);
    expect(t).toContain("lazily");
    expect(t).toMatch(/first (resolved )?term/);
  });

  it("S27 keeps implementation detail out; one glossary per repo", () => {
    for (const f of [skill, glossaryFormat]) expect(text(f)).toContain("no implementation detail");
    const t = text(skill);
    expect(t).toContain("one glossary per repo");
    expect(t).toMatch(/multi-context.{0,80}out of scope/);
  });

  it("S28 challenges term drift by naming the conflict", () => {
    const t = text(skill);
    expect(t).toMatch(/conflict/);
    expect(t).toMatch(/glossary, (the )?docs,? or (the )?code|glossary, (the )?docs or (the )?code/);
    expect(t).toContain("which meaning holds");
  });

  it("S29 GLOSSARY-FORMAT rules", () => {
    const raw = read(glossaryFormat);
    const t = norm(raw);
    expect(raw).toContain("**");
    expect(raw).toContain("_Avoid_:");
    for (const tok of [
      "other glossary terms",
      "bold",
      "project-specific",
      "general programming concepts",
      "subheading",
      "no implementation detail",
    ])
      expect(t).toContain(tok);
    expect(t).toMatch(/one.{0,6}two sentence/);
  });

  it("S30a follows a docs-delegation convention and batches at end of turn", () => {
    const t = text(skill);
    expect(t).toContain("agents.md");
    expect(t).toContain("claude.md");
    expect(t).toMatch(/before writing under `docs\/`/);
    expect(t).toContain("end of the turn");
  });

  it("S30b otherwise writes the glossary directly", () => {
    expect(text(skill)).toMatch(/otherwise.{0,40}write the glossary file directly/);
  });

  it("S31 carries the canonical decision-gate sentence verbatim", () => {
    const canonical = norm(
      "A decision gets full treatment only when it is hard to reverse, surprising without context, and the result of a real trade-off; mark it `(durable)`. Every other decision gets at most one line.",
    );
    expect(text(skill)).toContain(canonical);
  });

  it("S32 gate requires all three criteria and rejects a reversible choice", () => {
    for (const f of [skill, decisionFormat]) {
      const t = text(f);
      expect(t).toContain("all three");
      expect(t).toContain("easy to reverse");
      expect(t).toContain("at most one line");
    }
  });

  it("S33a a gated record in an active change goes to its design.md as (durable)", () => {
    expect(text(skill)).toMatch(/design\.md.{0,80}\(durable\)/);
  });

  it("S33b outside a change: docs/adr/NNNN-<slug>.md created lazily, next free number", () => {
    const t = text(skill);
    expect(t).toContain("docs/adr/nnnn-<slug>.md");
    expect(t).toContain("lazily");
    expect(t).toContain("next free number");
  });

  it("S33c several changes, none evident: ask which, else docs/adr/", () => {
    const t = text(skill);
    expect(t).toMatch(/ask which change/);
    expect(t).toContain("interview-me");
    expect(t).toContain("ask_user");
    expect(t).toMatch(/names none.{0,80}docs\/adr\/|docs\/adr\/.{0,80}names none/);
  });

  it("S33d ADR numbering and skeleton", () => {
    const raw = read(decisionFormat);
    const t = norm(raw);
    for (const tok of ["nnnn", "zero-padded", "highest existing", "0001", "0004", "title", "status", "context", "decision", "consequences"])
      expect(t).toContain(tok);
    expect(t).toMatch(/\bnnnn\b.{0,200}4 digits|4-digit/);
  });

  it("S34 offers a record and writes it only on a yes", () => {
    const t = text(skill);
    expect(t).toContain("offer");
    expect(t).toMatch(/only on a yes/);
  });
});

describe("package registration and attribution", () => {
  it("S35 NOTICE credits mattpocock/skills once and names both skills", () => {
    const raw = read(join(PKG, "NOTICE"));
    for (const tok of ["mattpocock/skills", "MIT", "f72828b", "deepen-modules", "domain-glossary"]) expect(raw).toContain(tok);
    expect(raw.split("https://github.com/mattpocock/skills").length - 1).toBe(1);
  });

  it("S36 package AGENTS.md has a row per new file", () => {
    const raw = read(join(PKG, "AGENTS.md"));
    for (const f of [
      "deepen-modules/SKILL.md",
      "deepen-modules/REFERENCE.md",
      "deepen-modules/REPORT.md",
      "domain-glossary/SKILL.md",
      "domain-glossary/GLOSSARY-FORMAT.md",
      "domain-glossary/DECISION-FORMAT.md",
    ])
      expect(raw).toMatch(new RegExp(`^\\| \`[^\`]*${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\``, "m"));
  });

  it("S37 docs/features.md lists both skills", () => {
    const line = read(join(REPO, "docs", "features.md"))
      .split("\n")
      .find((l) => l.includes("eng-disciplines skills:"));
    expect(line).toBeDefined();
    expect(line).toContain("deepen-modules");
    expect(line).toContain("domain-glossary");
  });

  it("package.json description mentions both skills", () => {
    const d = pkgJson().description;
    expect(d).toContain("deepen-modules");
    expect(d).toContain("domain-glossary");
  });
});
