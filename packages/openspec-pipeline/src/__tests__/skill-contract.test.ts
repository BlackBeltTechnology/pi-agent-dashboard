/**
 * Skill-text contract for the packaged OpenSpec pipeline skills (SEAM-K).
 *
 * The skills ARE the implementation of the orchestration — they are prose an agent
 * follows, not code it calls — so the prose is what these assertions pin. Without
 * them the wiring can be silently deleted and every other test would still pass.
 *
 * Part 1 (relocated from `.pi/skills/ship-it/scripts/__tests__/skill-contract.test.ts`,
 * test-plan #E19, #E20, #F1, #F2, #P1, #X3–#X11, #S28, #S29): the ship-it step-4.4/4.5
 * contract, repointed to the package skill and to the config-driven wording.
 * Part 2 (S6, S65, S66, S101–S115, S117): the portability contract — resolver first,
 * no repo literals, exec for config commands, mode references, remote-review gating.
 *
 * Exemplars: packages/eng-disciplines/src/__tests__/skill-text.test.ts.
 * See change: wire-local-review-gate, harden-review-and-fix-loop, add-portable-openspec-pipeline.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFECT_CLASSES } from "../review-gate.ts";
import { ensureDist } from "./helpers/dist.ts";
import {
  flat,
  matchLines,
  ORCHESTRATOR_SKILLS,
  PIPELINE_SKILLS,
  PKG_DIR,
  REPO_ROOT,
  readSkill,
  type SkillName,
  scanRepoLiterals,
  skillDir,
  skillFiles,
  stepSection,
  stripExampleFences,
} from "./helpers/skill-text.ts";

const SKILL = readSkill("ship-it");
const AGENT_SKILL = readSkill("ship-it", "SKILL.agent.md");
const REPO_CONFIG = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, ".pi", "openspec-pipeline.json"), "utf8")) as {
  gates: { enforcers: string[] };
};

const indexOfStep = (heading: string) => {
  const i = SKILL.indexOf(heading);
  expect(i, `missing section: ${heading}`).toBeGreaterThan(-1);
  return i;
};
const section44 = () => SKILL.slice(indexOfStep("### 4.4."), indexOfStep("### 4.4b."));

// ─── Part 1 — ship-it step ordering, enforcers and the 4.5 review checkpoint ─────────────

describe("#F1 step ordering", () => {
  it("places enforcers and review between the test gate and ship-change", () => {
    const gate = indexOfStep("### 3. Test gate");
    const enforcers = indexOfStep("### 4.4.");
    const review = indexOfStep("### 4.5.");
    const shipChange = indexOfStep("### 6. Drive ship-change INLINE");

    expect(gate).toBeLessThan(enforcers);
    expect(enforcers).toBeLessThan(review);
    expect(review).toBeLessThan(shipChange);
  });

  it("#P1 states that a 4.4 failure prevents 4.5 from running", () => {
    const s = flat(SKILL.slice(indexOfStep("### 4.4."), indexOfStep("### 4.5.")));
    expect(s).toMatch(/step 4\.5\*{0,2} \*{0,2}does not run/i);
    expect(s).toMatch(/never spend a model call|before any model call/i);
  });
});

describe("#E20 the enforcers wired at 4.4", () => {
  it("runs every configured enforcer through `exec gates.enforcers.<i>`, in order", () => {
    const s = flat(section44());
    expect(s).toMatch(/in the configured order/);
    expect(s).toContain("cli exec gates.enforcers.<i>");
    expect(s).toMatch(/len\(cfg\.gates\.enforcers\) - 1/);
  });

  // The enforcer COMMANDS moved out of the skill text into this repo's config (the skill is portable);
  // the original assertions (#E20, #E10) now pin the config that supplies them.
  it("this repo's enforcers: check-conventions with an explicit --base, then the plugin-boundary gate (#E10)", () => {
    const list = REPO_CONFIG.gates.enforcers;
    const conventions = list.findIndex((c) => /check-conventions\.mjs --base \{baseRef\}/.test(c));
    expect(conventions).toBeGreaterThan(-1);
    expect(list[conventions + 1]).toMatch(/^node scripts\/check-plugin-boundary\.mjs\b/);
  });

  it("this repo's enforcers: the dox byte-arm gate, not raw `kb dox lint`", () => {
    const list = REPO_CONFIG.gates.enforcers;
    expect(list.some((c) => /dox-byte-gate\.mjs/.test(c))).toBe(true);
    expect(list.some((c) => /^\s*(npx )?kb dox lint\s*$/.test(c))).toBe(false);
  });

  it("#E20 this repo's enforcers: i18n-lint with --strict, since it exits 0 otherwise; and i18n-parity", () => {
    const list = REPO_CONFIG.gates.enforcers;
    expect(list.some((c) => /i18n-lint\.mjs --strict/.test(c))).toBe(true);
    expect(list.some((c) => /i18n-parity\.mjs/.test(c))).toBe(true);
  });

  it("keeps the enforcers out of the project's inner-loop quality script", () => {
    expect(flat(section44())).toMatch(/do not move into the project's inner-loop quality script/i);
  });

  it("the codeql baseline-diff check is invoked at 4.4 with the resolved base ref", () => {
    expect(flat(section44())).toContain("cli exec gates.codeql.script -- --check-baseline-diff <baseRef>");
  });

  it("exposes the root npm script of the plugin-boundary gate (#E10)", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));
    expect(pkg.scripts["check:plugin-boundary"]).toBe("node scripts/check-plugin-boundary.mjs");
  });

  it("adds no dependency: the boundary script imports only node builtins and the existing typescript dep (#E10)", () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, "scripts/check-plugin-boundary.mjs"), "utf8");
    const specs = [...src.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
    expect(specs.length).toBeGreaterThan(0);
    for (const s of specs) expect(s.startsWith("node:") || s === "typescript", s).toBe(true);
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));
    expect({ ...pkg.dependencies, ...pkg.devDependencies }.typescript).toBeTruthy();
    expect(fs.readFileSync(path.join(REPO_ROOT, "pnpm-lock.yaml"), "utf8")).not.toMatch(/check-plugin-boundary/);
  });
});

describe("the review checkpoint at 4.5", () => {
  const section = () => SKILL.slice(indexOfStep("### 4.5."), indexOfStep("### 5. Boundary-reverse"));

  it("#E19 declares no triviality escape", () => {
    const s = section();
    expect(s).toMatch(/no triviality escape/i);
    expect(s).toMatch(/every.{0,20}invocation/i);
  });

  it("#X3 spawns an isolated subagent on the configured review model, never an inline self-review", () => {
    const s = flat(section());
    expect(s).toMatch(/`Agent` call with `model` = `cfg\.review\.local\.model`/);
    expect(s).toContain('`subagent_type: "CodeReviewer"`');
    expect(s).toMatch(/never review inline/);
    expect(s).toMatch(/never by this orchestrator in its own context/);
  });

  it("#X3 does not delegate to the remote PR-gate service's CLI", () => {
    expect(flat(section())).toMatch(/never by the remote PR-gate service's CLI/i);
  });

  it("requires the review model with no fallback to the session default", () => {
    const s = flat(section());
    expect(s).toMatch(/`cfg\.review\.local\.model` is REQUIRED/);
    expect(s).toMatch(/no fallback to the session default model/i);
    expect(s).toMatch(/hard fail naming `review\.local\.model`/);
  });

  it("scopes the diff three-dot so the 2.5 integration is not attributed", () => {
    expect(flat(section())).toMatch(/git diff \{baseRef\}\.\.\.HEAD/);
  });

  it("bounds the call by the configured timeout", () => {
    expect(section()).toMatch(/cfg\.review\.local\.timeoutMs/);
  });

  it("routes only issue(blocking) into the fix loop", () => {
    expect(section()).toMatch(/only `issue\(blocking\)`/);
  });

  it("#F2 states the hard round cap and rejects a no-progress bound", () => {
    const s = flat(section());
    expect(s).toMatch(/base cap is `cfg\.review\.local\.maxRounds` rounds \(default two, never more than two\)/);
    expect(s).toMatch(/hard numeric cap/i);
    expect(s).toMatch(/no-progress bound would never fire/i);
  });

  it("routes an unsatisfiable finding to the escape hatch without relaxing the guardrail", () => {
    const s = section();
    expect(s).toMatch(/assertNoWeakening/);
    expect(s).toMatch(/never relaxed/i);
  });
});

describe("#F2 guardrails and composed skills", () => {
  it("names review-code as a composed skill", () => {
    expect(SKILL.slice(indexOfStep("## Composed skills"))).toMatch(/`review-code`/);
  });

  it("carries the new invariants in Guardrails", () => {
    const g = flat(SKILL.slice(indexOfStep("## Guardrails"), indexOfStep("## Composed skills")));
    expect(g).toMatch(/Enforcers \(4\.4\) before the reviewer \(4\.5\)/);
    expect(g).toMatch(/Two review rounds, hard cap/);
    expect(g).toMatch(/never fall back to the session default model/i);
  });

  it("shows 4.4 and 4.5 in the flowchart", () => {
    const chart = SKILL.slice(SKILL.indexOf("```mermaid"), SKILL.indexOf("```", SKILL.indexOf("```mermaid") + 3));
    expect(chart).toMatch(/4\.4/);
    expect(chart).toMatch(/4\.5/);
  });

  it("points at review-gate.ts as unit-tested decision logic", () => {
    expect(SKILL).toMatch(/src\/review-gate\.ts/);
    expect(SKILL).toMatch(/reviewRoundDecision/);
  });
});

// ─── harden-review-and-fix-loop (test-plan #X4-#X11) ─────────────────────────

const step45 = () => SKILL.slice(indexOfStep("### 4.5."), indexOfStep("### 5. Boundary-reverse"));
const step1 = () => SKILL.slice(indexOfStep("### 1. Orient"), indexOfStep("### 2. Run apply"));
const guardrails = () => SKILL.slice(indexOfStep("## Guardrails"), indexOfStep("## Composed skills"));

function frontmatter(file: string): Record<string, string> {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(fs.readFileSync(file, "utf8"));
  expect(m, `no frontmatter in ${file}`).not.toBeNull();
  const out: Record<string, string> = {};
  for (const line of m![1].split("\n")) {
    const kv = /^([\w-]+):\s*(.*)$/.exec(line);
    if (kv) out[kv[1]] = kv[2].trim();
  }
  return out;
}

describe("#X4 the CodeReviewer agent definition", () => {
  const fm = () => frontmatter(path.join(PKG_DIR, "agents", "CodeReviewer.md"));

  it("runs on @review with context inheritance disabled", () => {
    expect(fm().model).toBe('"@review"');
    expect(fm().inherit_context).toBe("false");
  });

  it("has exactly the read-only tool set, in YAML array form", () => {
    const tools = /^\[(.*)\]$/.exec(fm().tools);
    expect(tools, "tools must be YAML array form").not.toBeNull();
    expect(tools![1].split(",").map((t) => t.trim())).toEqual(["read", "grep", "find", "ls", "bash"]);
  });
});

describe("#X5-#X7, #X11 step 4.5 procedure", () => {
  it("#X5 spawns only the CodeReviewer agent type", () => {
    const types = [...step45().matchAll(/subagent_type:\s*"([^"]+)"/g)].map((m) => m[1]);
    expect(types.length).toBeGreaterThan(0);
    expect(new Set(types)).toEqual(new Set(["CodeReviewer"]));
  });

  it("#X6 generates the prompt with the CLI and passes it verbatim", () => {
    const s = flat(step45());
    expect(s).toMatch(/`CLI` below is `cli review-prompt`/);
    expect(s).toMatch(/--change <change> --round 1/);
    expect(s).toMatch(/\*\*verbatim\*\*/);
    expect(s).toMatch(/never hand-write/i);
  });

  it("#X6 derives state and validates the ledger through the CLI", () => {
    const s = step45();
    expect(s).toMatch(/--state "\$RUN"/);
    expect(s).toMatch(/--validate-ledger --prior/);
    expect(s).toMatch(/No verification round while validation fails/);
  });

  it("#X6 commits before each round and re-runs the test gate + enforcers after a review fix", () => {
    const s = flat(step45());
    expect(s).toMatch(/Commit the isolation before each round/);
    expect(s).toMatch(/re-run the test gate \(step 3\) and the step-4\.4 enforcers/i);
  });

  it("commits only the change's own paths before a round — never unrelated local edits", () => {
    const s = flat(step45());
    expect(s).not.toMatch(/git add -A/);
    expect(s).toMatch(/stage the change's own paths explicitly/);
    expect(s).toMatch(/unrelated local edits[\s\S]{0,80}stay unstaged/);
    // `git commit` alone takes everything already staged — commit the path list only.
    expect(s).toMatch(/git commit -- <paths>/);
    expect(s).toMatch(/already staged[\s\S]{0,60}stay out/);
  });

  it("#X6 retries a malformed reply once, then halts like a timeout", () => {
    const s = flat(step45());
    expect(s).toMatch(/Retry once/);
    expect(s).toMatch(/second malformed reply halts like a timeout/i);
  });

  it("#X7 preserves the safety clauses", () => {
    const s = flat(step45());
    expect(s).toMatch(/`Agent` call with `model` = `cfg\.review\.local\.model`/);
    expect(s).toMatch(/cfg\.review\.local\.timeoutMs/);
    expect(s).toMatch(/never by the remote PR-gate service's CLI/i);
    expect(s).toMatch(/assertNoWeakening/);
  });

  it("#X11 a failing ask_user call is treated as headless and escapes", () => {
    expect(flat(step45())).toMatch(/If the `ask_user` call fails, treat the run as headless and take the escape hatch/);
  });

  it("asks with exactly the two continuation options and records approvals", () => {
    const s = flat(step45());
    expect(s).toMatch(/one more verification round\*\* \/ \*\*hand back to planning/);
    expect(s).toMatch(/approvals\.log/);
  });
});

describe("#X8 step-1 entry gate", () => {
  it("stops headless runs and asks interactive runs when SHIP_IT_BLOCKED.md exists", () => {
    const s = flat(step1());
    expect(s).toMatch(/SHIP_IT_BLOCKED\.md/);
    expect(s).toMatch(/\*\*Headless\*\* → exit non-zero naming `SHIP_IT_BLOCKED\.md`/);
    expect(s).toMatch(/`ask_user` \*\*resume \/ abort\*\*/);
    expect(s).toMatch(/copy `SHIP_IT_BLOCKED\.md` into it[\s\S]*remove the file/);
  });
});

describe("#X9 Guardrails — the continuation cap", () => {
  it("states the cap, the +1-per-approval rule, no self-renewal, and the escape hatch", () => {
    const g = flat(guardrails());
    expect(g).toMatch(/Two review rounds, hard cap/);
    expect(g).toMatch(/\+1 round per human approval/);
    expect(g).toMatch(/never renews its own budget/);
    expect(g).toMatch(/boundary-reverse \(step-5\) escape hatch/);
    expect(g).not.toMatch(/never a third round/i);
  });
});

describe("#X10 review-code rubric — defect classes and fix protocol", () => {
  const RC = fs.readFileSync(path.resolve(PKG_DIR, "../eng-disciplines/.pi/skills/review-code/SKILL.md"), "utf8");
  const between = (a: string, b: string) => {
    const i = RC.indexOf(a);
    const j = RC.indexOf(b, i + 1);
    expect(i, `missing ${a}`).toBeGreaterThan(-1);
    return RC.slice(i, j < 0 ? undefined : j);
  };

  it("names all eight defect classes", () => {
    for (const c of DEFECT_CLASSES) expect(RC).toContain(c);
  });

  it("states the four-step fix protocol inside The Review → Fix Loop", () => {
    const loop = between("## The Review → Fix Loop", "\n## ");
    for (const step of [/Reproducing test first/, /Smallest fix/, /Sibling sweep/, /Re-read the fix against the finding's class/]) {
      expect(loop).toMatch(step);
    }
  });

  it("asks for a per-class sweep summary in Verification", () => {
    expect(between("## Verification", "\n## ")).toMatch(/per-class sweep summary/);
  });
});

describe("refine-eng-disciplines-from-pocock — conformance block prose (#S28, #S29)", () => {
  it.each([
    ["SKILL.md", SKILL],
    ["SKILL.agent.md", AGENT_SKILL],
  ])("#S28 %s: a missing conformance block is recorded next to the sweep-table rule", (_f, text) => {
    const t = flat(text);
    const at = t.indexOf("missing `## Spec conformance` block");
    expect(at, "missing conformance rule").toBeGreaterThan(-1);
    const near = t.slice(Math.max(0, at - 120), at + 260);
    expect(near).toMatch(/sweep table/);
    expect(near).toMatch(/round record/);
    expect(near).toMatch(/step-4\.5 report/);
  });

  it("#S29 CodeReviewer.md states the conformance block before the sweep table (description and reply tail)", () => {
    const t = flat(fs.readFileSync(path.join(PKG_DIR, "agents", "CodeReviewer.md"), "utf8"));
    const description = t.slice(0, t.indexOf("model:"));
    const tail = t.slice(t.indexOf("Your reply MUST"));
    for (const part of [description, tail]) {
      expect(part.indexOf("Spec conformance")).toBeGreaterThan(-1);
      expect(part.indexOf("Spec conformance")).toBeLessThan(part.indexOf("sweep"));
    }
  });
});

// ─── Part 2 — the portability contract (S6, S65, S66, S101–S115, S117) ─────────────────────

const CLI_LITERAL = 'node "<skill directory>/../../../dist/cli.js"';

describe("S6 skills find the installed bin", () => {
  it("builds dist/cli.js (the file the skills point at exists after build)", () => {
    ensureDist();
    expect(fs.existsSync(path.join(PKG_DIR, "dist", "cli.js"))).toBe(true);
  });

  it.each(PIPELINE_SKILLS)("%s: `../../../dist/cli.js` resolved against its own directory is <pkg>/dist/cli.js", (name) => {
    const file = path.join(skillDir(name), "SKILL.md");
    expect(fs.existsSync(file), `${name}/SKILL.md exists`).toBe(true);
    const resolved = path.resolve(path.dirname(file), "../../../dist/cli.js");
    expect(resolved).toBe(path.join(PKG_DIR, "dist", "cli.js"));
    expect(fs.existsSync(resolved)).toBe(true);
    expect(fs.readFileSync(file, "utf8")).toContain(CLI_LITERAL);
  });
});

describe("S65 the CodeReviewer type does not resolve", () => {
  const s = () => flat(step45());

  it("uses the subprocess reviewer when there is no subagent tool OR the CodeReviewer type is unresolved", () => {
    expect(s()).toMatch(/\*\*Subprocess path\*\* — when there is no subagent tool, OR the `CodeReviewer`\s+type is unresolved/);
    expect(s()).toMatch(/cli review --subprocess/);
  });

  it("never reviews inline; the model comes from review.local.model", () => {
    expect(s()).toMatch(/the reviewer is isolated — pick the path, never review inline/i);
    expect(s()).toMatch(/never by this orchestrator in its own context/);
    expect(s()).toMatch(/`cfg\.review\.local\.model`/);
    expect(s()).toMatch(/resolves a role alias to a concrete model \(an alias is never passed on\)/);
  });
});

describe("S66 the local review is never inline and never the remote CLI", () => {
  it("the local-review step contains no coderabbit invocation and names the spawned reviewer", () => {
    const local = step45();
    expect(local.toLowerCase()).not.toContain("coderabbit");
    expect(flat(local)).toMatch(/performed by a spawned subagent or subprocess/);
  });
});

describe("S101 dependency gate disabled or crashing", () => {
  const s = () => flat(stepSection(SKILL, "1.5"));

  it("gates.deps.enabled false → skipped, recorded as 'dependencies not checked'", () => {
    expect(s()).toMatch(/When `cfg\.gates\.deps\.enabled` is false, skip it and record \*"dependencies not checked"\*/);
  });

  it("a crash, timeout or unparseable output records 'dependencies not checked' and the run continues", () => {
    expect(s()).toMatch(/Crash, timeout or unparseable output\*\* → record \*"dependencies not checked"\*[^.]*\*\*continue\*\*/);
    expect(s()).toMatch(/this gate never stops a run by failing/);
  });
});

describe("S102 the skills read their settings through the resolver", () => {
  /** The first numbered step of the Procedure (plan-proposal's is Step 0). */
  const firstStep = (text: string): string => {
    const proc = text.indexOf("\n## Procedure");
    expect(proc, "## Procedure heading").toBeGreaterThan(-1);
    const rest = text.slice(proc);
    const m = /^### \d+(?:\.\d+)?[a-z]?\. .*$/m.exec(rest);
    expect(m, "first numbered step").not.toBeNull();
    const start = m!.index;
    const bodyStart = start + m![0].length;
    const end = rest.slice(bodyStart).search(/^##+ /m);
    return rest.slice(start, end < 0 ? undefined : bodyStart + end);
  };
  const SUBCOMMAND = /(?:\bcli\b|\bCLI\b|dist\/cli\.js"?)\s+([a-z][\w-]*)/g;

  it.each(ORCHESTRATOR_SKILLS)("%s: the first numbered step runs `config --json` before any other command", (name) => {
    const text = readSkill(name);
    const step = firstStep(text);
    const subs = [...step.matchAll(SUBCOMMAND)].map((m) => ({ sub: m[1], at: m.index! }));
    expect(subs.length).toBeGreaterThan(0);
    expect(subs[0].sub, `${name}: first CLI subcommand of the first step`).toBe("config");
    expect(step.slice(0, subs[0].at + 80)).toMatch(/config --json/);
    // …and no other CLI subcommand anywhere in the Procedure precedes it.
    const proc = text.slice(text.indexOf("\n## Procedure"));
    const first = [...proc.matchAll(SUBCOMMAND)][0];
    expect(first?.[1], `${name}: first CLI subcommand of the Procedure`).toBe("config");
  });

  it.each(ORCHESTRATOR_SKILLS)("%s: no step reads .pi/openspec-pipeline.json directly (no cat/jq/grep of the file)", (name) => {
    const body = readSkill(name).replace(/^---\n[\s\S]*?\n---\n/, "");
    const visible = stripExampleFences(body);
    expect(visible).not.toMatch(/\b(?:cat|jq|sed|awk|grep|head|tail|less|python3?|node -e)\b[^\n]*openspec-pipeline\.json/);
    // The file may be named only to forbid reading it.
    for (const m of flat(visible).matchAll(/openspec-pipeline\.json/g)) {
      const before = flat(visible).slice(Math.max(0, m.index! - 120), m.index!);
      expect(before, `mention of openspec-pipeline.json must be a prohibition: …${before}`).toMatch(/never|Never|no `cat`|not read/i);
    }
  });
});

describe("S103 no repo literals in skill text", () => {
  it.each(PIPELINE_SKILLS)("%s: no repo literal outside example fences (SKILL.md, SKILL.agent.md, references/*)", (name) => {
    const files = skillFiles(name);
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const hits = scanRepoLiterals(fs.readFileSync(f, "utf8"));
      expect(hits, path.relative(PKG_DIR, f)).toEqual([]);
    }
  });

  it("scans the references of every skill that has them (guard against a vacuous scan)", () => {
    const all = PIPELINE_SKILLS.flatMap((n) => skillFiles(n)).map((f) => path.relative(PKG_DIR, f));
    for (const needle of ["ship-it/references/worktree.md", "ship-it/references/branch.md", "ship-it/references/in-place.md", "ship-it/SKILL.agent.md", "ship-change/SKILL.agent.md"]) {
      expect(all.some((f) => f.endsWith(needle)), needle).toBe(true);
    }
  });

  it("scanner self-test: an `example` fence hides a literal, a plain `sh` fence and prose do not", () => {
    const lit = "npm test";
    expect(scanRepoLiterals("```example sh\n" + lit + "\n```\n")).toEqual([]);
    expect(scanRepoLiterals("```sh\n" + lit + "\n```\n")).toEqual(["npm test"]);
    expect(scanRepoLiterals("run " + lit + " now")).toEqual(["npm test"]);
    expect(scanRepoLiterals("```example\ndocker/test-up.sh\n```\nthen docker/test-up.sh")).toEqual(["docker/test-up.sh"]);
    // an example fence ends at its own closing fence: text after it is scanned again
    expect(scanRepoLiterals("```example sh\n.worktrees\n```\n```\n.worktrees\n```\n")).toEqual([".worktrees"]);
  });
});

describe("S104 the `develop` match rule", () => {
  it("development / developer / developing / Develop pass; the word develop fails", () => {
    for (const ok of ["development", "developer", "developing", "Develop", "a development branch, a developer, developing"]) {
      expect(scanRepoLiterals(ok), ok).toEqual([]);
    }
    expect(scanRepoLiterals("merge into develop now")).toEqual(["develop"]);
    expect(scanRepoLiterals("origin/develop")).toEqual(["develop"]);
  });

  it("the other literals stay plain substrings: `.worktrees` inside `development-.worktrees` still matches", () => {
    expect(scanRepoLiterals("development-.worktrees")).toEqual([".worktrees"]);
    expect(scanRepoLiterals("xnpm testx")).toEqual(["npm test"]);
    expect(scanRepoLiterals("a coderabbitai[bot] login")).toEqual(["coderabbitai"]);
  });
});

describe("S105 no npx", () => {
  it.each(PIPELINE_SKILLS)("%s: `npx` appears only inside example fences", (name) => {
    for (const f of skillFiles(name)) {
      expect(matchLines(fs.readFileSync(f, "utf8"), /\bnpx\b/), path.relative(PKG_DIR, f)).toEqual([]);
    }
  });

  it("ship-it shows the forbidden package-runner form only in an `example` fence", () => {
    expect(SKILL).toMatch(/```example sh\n[^`]*npx openspec-pipeline/);
    expect(stripExampleFences(SKILL)).not.toMatch(/\bnpx\b/);
  });
});

describe("S106 config commands run through exec", () => {
  const KEY =
    /(?:tests\.levels\.[\w<>*-]+\.cmd|verify\.(?:test|build)|harness\.(?:up|down)|gates\.enforcers\.[\w<>]+|gates\.specCollateral|gates\.codeql\.(?:cmd|script)|forge\.ciTools\.\w+|mockups\.cli|postShip\.faqMine)/g;
  const CLI_CALL = /(?:\bcli\b|\bCLI\b|dist\/cli\.js)/;

  /** Fence lines and inline code spans of the prose outside `example` fences. */
  function codeUnits(text: string): string[] {
    const units: string[] = [];
    const prose: string[] = [];
    let inFence = false;
    for (const line of stripExampleFences(text).split("\n")) {
      if (/^\s*(`{3,}|~{3,})/.test(line)) {
        inFence = !inFence;
        continue;
      }
      if (inFence) units.push(line);
      else prose.push(line);
    }
    for (const m of prose.join("\n").matchAll(/`([^`]+)`/g)) units.push(m[1]);
    return units;
  }

  /** A command unit (it invokes the CLI) that names a config command key without `exec` right before it. */
  function violations(text: string): string[] {
    const out: string[] = [];
    for (const u of codeUnits(text)) {
      if (!CLI_CALL.test(u)) continue;
      for (const m of u.matchAll(KEY)) {
        if (!/\bexec\s+$/.test(u.slice(0, m.index))) out.push(u.trim());
      }
    }
    return out;
  }

  it.each(PIPELINE_SKILLS)("%s: every CLI call naming a config command key is `exec <key>`", (name) => {
    expect(violations(readSkill(name))).toEqual([]);
  });

  it("scanner self-test: a bare `cli verify.test` is flagged, `cli exec verify.test` is not", () => {
    expect(violations("run `cli verify.test` now")).toHaveLength(1);
    expect(violations("run `cli exec verify.test` now")).toEqual([]);
    expect(violations("```sh\ncli exec harness.up\ncli harness.down\n```")).toHaveLength(1);
    expect(violations("a value `cfg.verify.test` read")).toEqual([]);
  });

  it("the skills actually show exec for the key families they run (guard against a vacuous scan)", () => {
    const ship = flat(SKILL);
    for (const k of ["exec harness.up", "exec harness.down", "exec tests.levels.<name>.cmd", "exec verify.build", "exec verify.test", "exec gates.enforcers.<i>", "exec gates.codeql.cmd", "exec gates.codeql.script"]) {
      expect(ship, k).toContain(k);
    }
    const plan = flat(readSkill("plan-proposal"));
    for (const k of ["exec gates.specCollateral", "exec mockups.cli"]) expect(plan, k).toContain(k);
    const change = flat(readSkill("ship-change"));
    for (const k of ["exec verify.test", "exec verify.build", "exec forge.ciTools.showFailedRun", "exec forge.ciTools.listRuns", "exec gates.specCollateral"]) {
      expect(change, k).toContain(k);
    }
  });

  it.each(["ship-it", "ship-change"] as const)("%s: the `trust --check` step comes before the first exec", (name) => {
    const text = readSkill(name);
    const trust = text.search(/trust --check/);
    const exec = text.search(/\bexec\s+\S/);
    expect(trust, "trust --check present").toBeGreaterThan(-1);
    expect(exec, "exec present").toBeGreaterThan(-1);
    expect(trust).toBeLessThan(exec);
  });
});

describe("S107 missing config and untrusted config", () => {
  it.each(ORCHESTRATOR_SKILLS)("%s: resolver exit 3 → stop, naming setup-openspec-pipeline", (name) => {
    expect(flat(readSkill(name))).toMatch(/Exit 3\*{0,2}[^]{0,260}(?:STOP|stop)[^]{0,200}`?setup-openspec-pipeline`?/);
  });

  it("ship-it: headless + untrusted (exit 4) → write SHIP_IT_BLOCKED.md and run nothing", () => {
    const s = flat(stepSection(SKILL, "1"));
    expect(s).toMatch(/Exit 4 = untrusted\*\*:[^]{0,80}\*\*Headless\*\* → write `[^`]*SHIP_IT_BLOCKED\.md`[^]{0,260}\*\*run nothing else\*\*/);
  });

  it.each(["plan-proposal", "ship-change"] as const)("%s: untrusted → stop and run nothing", (name) => {
    expect(flat(readSkill(name))).toMatch(/trust --grant`? in a terminal/);
  });
});

describe("E29 trust step: interactive `trust --request`, exit-0-only continue, headless unchanged", () => {
  it.each(["plan-proposal", "ship-it", "ship-change"] as const)("%s: interactive runs `trust --request`; continue only on exit 0; else STOP with the terminal instruction", (name) => {
    const t = flat(readSkill(name));
    expect(t, "names --request").toMatch(/Interactive[^]{0,300}trust --request/);
    expect(t, "continue only on exit 0").toMatch(/trust --request`?[^]{0,300}continue only on exit 0/i);
    expect(t, "any other exit / killed → STOP + terminal instruction").toMatch(
      /any other exit[^]{0,80}killed[^]{0,200}STOP[^]{0,200}trust --grant`? in a terminal/i,
    );
  });

  it.each(["plan-proposal", "ship-it", "ship-change"] as const)("%s: headless runs never call `trust --request`", (name) => {
    const t = flat(readSkill(name));
    expect(t).toMatch(/Headless[^]{0,200}never (?:call|run)s? `?(?:CLI |cli )?trust --request/i);
  });

  it("ship-it: the headless trust path still writes SHIP_IT_BLOCKED.md and runs nothing else", () => {
    const s = flat(stepSection(SKILL, "1"));
    expect(s).toMatch(/Exit 4 = untrusted\*\*:[^]{0,80}\*\*Headless\*\* → write `[^`]*SHIP_IT_BLOCKED\.md`[^]{0,260}\*\*run nothing else\*\*/);
  });
});

describe("S108 each mode reference names its steps", () => {
  const ref = (m: string) => fs.readFileSync(path.join(skillDir("ship-it"), "references", `${m}.md`), "utf8");
  const bareForgeCmd = /\b(?:gh|glab)\s+(?:pr|mr|api|auth|run|ci|repo)\b/;

  it("worktree.md: reported git worktree add, worktree remove, harness down before removal", () => {
    const t = flat(ref("worktree"));
    expect(t).toContain("git worktree add");
    expect(t).toMatch(/\*{0,2}reports\*{0,2} the creation command and never runs it/);
    expect(t).toContain("worktree remove");
    expect(t).toMatch(/Harness down first[^]{0,200}before\*{0,2} the worktree is removed/);
    expect(t.indexOf("Harness down first")).toBeLessThan(t.indexOf("git worktree remove"));
  });

  it("branch.md: git switch, branch -D, rebase --onto, planningRef, detached HEAD refusal", () => {
    const t = flat(ref("branch"));
    for (const needle of ["git switch", "branch -D", "rebase --onto", "planningRef"]) expect(t, needle).toContain(needle);
    expect(t).toMatch(/Refuses\*{0,2} on a \*{0,2}detached HEAD/);
  });

  it("in-place.md: startRef, archive commit, pushInPlace, and no forge command outside example fences", () => {
    const t = ref("in-place");
    for (const needle of ["startRef", "archive commit", "pushInPlace"]) expect(flat(t), needle).toContain(needle);
    expect(stripExampleFences(t)).not.toMatch(bareForgeCmd);
    expect(flat(t)).toMatch(/No forge command is executed in this mode/);
  });
});

describe("S109 plan-proposal stops at the isolation boundary per mode", () => {
  const s = () => flat(readSkill("plan-proposal"));

  it("worktree: reports git worktree add (or the dashboard start-work) and does not run it", () => {
    expect(s()).toMatch(/`worktree` \|[^|]*\|[^|]*dashboard start-work action[^|]*`git worktree add`[^|]*\*\*does not run it\*\*/);
  });

  it("branch: run ship-it in this checkout; creates no branch", () => {
    expect(s()).toMatch(/`branch` \|[^|]*\|[^|]*run `ship-it` in \*\*this checkout\*\*; plan-proposal creates no branch and switches nothing/);
  });

  it("in-place: ask_user confirm to continue; nothing further without an explicit yes", () => {
    expect(s()).toMatch(/`in-place` \|[^|]*\|[^|]*`ask_user` whether to continue into `ship-it`[^|]*Nothing further happens without an explicit yes/);
  });

  it("the planning commit lands on git.baseBranch (in-place: the current branch); no worktree or branch is ever created", () => {
    expect(s()).toMatch(/on the base branch `git\.baseBranch` \(in `in-place` mode, the current branch\)/);
    expect(s()).toMatch(/`plan-proposal` itself creates no worktree and no branch in any mode/);
  });
});

describe("S110 planning questions fall back to chat", () => {
  it("without ask_user the question is printed in chat and the skill STOPs, never assuming — incl. mockup adoption and doubt-review", () => {
    const s = flat(readSkill("plan-proposal"));
    expect(s).toMatch(/When the `ask_user` tool is \*\*unavailable\*\*, print the question in the chat[^.]*and \*\*STOP\*\* until the user replies/);
    expect(s).toMatch(/Never proceed on an assumed or defaulted answer/);
    expect(s).toMatch(/This applies to mockup adoption and to every doubt-review decision alike/);
  });
});

describe("S111 the test level comes from config", () => {
  it("the fold step reads tests.levels category/glob, states the remap rule, and carries the Triple only without an exemplar", () => {
    const s = flat(stepSection(readSkill("plan-proposal"), "3"));
    expect(s).toMatch(/read `tests\.levels` and pick the entry whose `category` is the row's manifest category/);
    expect(s).toMatch(/names a file path matching that level's `glob`/);
    expect(s).toMatch(/\*\*Remap rule\.\*\*[^]*nearest configured level/);
    expect(s).toMatch(/When no file matches the level's glob, omit the exemplar: the task carries the scenario Triple only/);
  });
});

describe("S112 the ship-it test gate comes from config", () => {
  it("names tests.levels, gates.enforcers, verify, needsHarness and harness.enabled", () => {
    for (const k of ["tests.levels", "gates.enforcers", "verify", "needsHarness", "harness.enabled"]) expect(SKILL, k).toContain(k);
  });

  it("contains no default runner (npm, pnpm, pytest, vitest) outside example fences", () => {
    expect(matchLines(SKILL, /\b(?:npm|pnpm|pytest|vitest)\b/)).toEqual([]);
    expect(matchLines(AGENT_SKILL, /\b(?:npm|pnpm|pytest|vitest)\b/)).toEqual([]);
  });

  it("with harness.enabled false the level commands run directly and no harness command runs", () => {
    expect(flat(stepSection(SKILL, "3"))).toMatch(/with `harness\.enabled` false every level command runs \*\*directly\*\* and neither `harness\.up` nor `harness\.down` is run/);
  });
});

describe("S113 the remote review is gated", () => {
  const s = () => flat(stepSection(readSkill("ship-change"), "7"));

  it("runs only when review.remote.engine is coderabbit AND review.remote.enabled", () => {
    expect(s()).toMatch(/only\*\* when `review\.remote\.engine` is `coderabbit` \*\*and\*\*\s*`review\.remote\.enabled` is true/);
  });

  it("engine none skips with a one-line note, queries no review thread and waits for no bot", () => {
    expect(s()).toMatch(/With engine `none`[^.]*skip it with a one-line note\*\*: perform \*\*no review-thread query\*\*, wait for no review bot/);
  });

  it("bot logins come from review.remote.botLogins", () => {
    expect(s()).toContain("`review.remote.botLogins`");
  });
});

describe("S114 the forge CLI comes from forge.kind", () => {
  const text = () => readSkill("ship-change");

  it("no literal gh / glab command outside example fences", () => {
    expect(matchLines(text(), /(?:^|[\s`(|])(?:gh|glab)\s/)).toEqual([]);
    expect(matchLines(readSkill("ship-change", "SKILL.agent.md"), /(?:^|[\s`(|])(?:gh|glab)\s/)).toEqual([]);
  });

  it("forge commands go through forge.cli (the CLI of forge.kind)", () => {
    const s = flat(text());
    expect(s).toMatch(/Forge commands use \*\*only\*\* the CLI of `forge\.kind` \(`<forge\.cli>`\)/);
    expect(s).toContain("<forge.cli> pr create");
  });

  it("the in-place section says to execute no forge command", () => {
    const s = flat(text());
    expect(s).toMatch(/In-place mode: skipped — push nothing, open no PR, execute no forge command/);
  });
});

describe("S115 base integration ordering", () => {
  it("ship-it integrates {baseRef} before the test gate", () => {
    expect(indexOfStep("### 2.5. Integrate `{baseRef}`")).toBeLessThan(indexOfStep("### 3. Test gate"));
  });

  it("ship-it states integration is skipped in in-place mode (no remote, no PR)", () => {
    expect(flat(stepSection(SKILL, "2.5"))).toMatch(/In `in-place` mode integration is \*\*skipped\*\* \(no remote, no PR\)/);
  });

  it("ship-change merges the base before verify.test / verify.build", () => {
    const t = readSkill("ship-change");
    const integrate = t.indexOf("isolate integrate --change <change>");
    expect(t.indexOf("### 1.5. Integrate `{baseRef}`")).toBeGreaterThan(-1);
    expect(t.indexOf("### 1.5. Integrate `{baseRef}`")).toBeLessThan(t.indexOf("### 2. Verify gate"));
    expect(integrate).toBeGreaterThan(-1);
    expect(integrate).toBeLessThan(t.indexOf("exec verify.test --change <change>"));
    expect(integrate).toBeLessThan(t.indexOf("exec verify.build --change <change>"));
  });

  it("ship-change: in-place mode skips integration and opens no PR", () => {
    const s = flat(readSkill("ship-change"));
    expect(s).toMatch(/In-place mode: skipped — no integration, no PR\*\*/);
    expect(s).toMatch(/\| 1\.5 integrate `\{baseRef\}` \| merge \| merge \| \*\*skipped\*\* \(no integration\) \|/);
  });
});

describe("S117 one copy of each skill", () => {
  /** frontmatter `name` → repo-relative paths, over the repo's `.pi/skills` and every package's `.pi/skills`. */
  function collectNames(): Map<string, string[]> {
    const out = new Map<string, string[]>();
    const roots = [path.join(REPO_ROOT, ".pi", "skills")];
    const pkgs = path.join(REPO_ROOT, "packages");
    for (const e of fs.readdirSync(pkgs, { withFileTypes: true })) {
      if (e.isDirectory()) roots.push(path.join(pkgs, e.name, ".pi", "skills"));
    }
    const walk = (dir: string): void => {
      if (!fs.existsSync(dir)) return;
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === "node_modules") continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name === "SKILL.md") {
          const m = /^---\n[\s\S]*?^name:\s*["']?([\w-]+)["']?\s*$/m.exec(fs.readFileSync(p, "utf8"));
          if (m) out.set(m[1], [...(out.get(m[1]) ?? []), path.relative(REPO_ROOT, p)]);
        }
      }
    };
    for (const r of roots) walk(r);
    return out;
  }

  it.each(ORCHESTRATOR_SKILLS)("`%s` appears exactly once, under packages/openspec-pipeline/", (name) => {
    const found = collectNames().get(name) ?? [];
    expect(found).toEqual([`packages/openspec-pipeline/.pi/skills/${name}/SKILL.md`]);
  });

  it("the former repo-local skill dirs no longer exist", () => {
    for (const name of ORCHESTRATOR_SKILLS) {
      expect(fs.existsSync(path.join(REPO_ROOT, ".pi", "skills", name)), `.pi/skills/${name}`).toBe(false);
    }
  });

  it("ship-change's mode references resolve: ../ship-it/references/<mode>.md exist", () => {
    const text = readSkill("ship-change");
    expect(text).toContain("../ship-it/references/");
    for (const mode of ["worktree", "branch", "in-place"]) {
      expect(fs.existsSync(path.join(skillDir("ship-change"), "..", "ship-it", "references", `${mode}.md`)), mode).toBe(true);
    }
  });
});

describe("SKILL.agent.md mirrors carry the same contract", () => {
  it.each(["ship-it", "ship-change"] as const)("%s SKILL.agent.md names the resolver-first rule and the CLI by path", (name: SkillName) => {
    const t = flat(readSkill(name, "SKILL.agent.md"));
    expect(t).toMatch(/config --json/);
    expect(t).toMatch(/exec/);
    expect(t).toContain("dist/cli.js");
  });
});
