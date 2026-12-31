/**
 * Where the pinned OpenSpec CLI puts generated skills when the dashboard runs
 * init and update: into the project, never into the user's home unless the
 * project chose that. Real CLI and real routes; HOME is private per case.
 *
 * Not skipped without the CLI: a missing or other version fails the suite, so
 * the checks cannot silently stop covering the pin.
 *
 * See change: upgrade-openspec-cli-2 (test-plan #E7, #E8, #E9, #X3).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { registerOpenSpecRoutes } from "../routes/openspec-routes.js";
import { mkTmp, openspecSync, snapshotTree, write } from "./helpers/workflow-schema-fixtures.js";

const REPO = path.resolve(__dirname, "../../../..");
const PIN: string = JSON.parse(fs.readFileSync(path.join(REPO, "packages/server/package.json"), "utf8"))
  .dependencies["@fission-ai/openspec"];
const SKILL = "skills/openspec-explore/SKILL.md";

describe("OpenSpec init/update with the pinned real CLI", () => {
  let project: string;
  let home: string;
  let savedEnv: Record<string, string | undefined>;
  let fastify: FastifyInstance | undefined;
  const setSignature = vi.fn();

  beforeAll(() => {
    expect(openspecSync(["--version"], REPO).trim()).toBe(PIN);
  });

  beforeEach(() => {
    setSignature.mockClear();
    project = mkTmp("osx-real");
    home = mkTmp("osx-home");
    savedEnv = {};
    for (const [key, value] of Object.entries({
      HOME: home,
      USERPROFILE: home,
      XDG_CONFIG_HOME: undefined,
      XDG_DATA_HOME: undefined,
    })) {
      savedEnv[key] = process.env[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  afterEach(async () => {
    await fastify?.close();
    fastify = undefined;
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    for (const dir of [project, home]) fs.rmSync(dir, { recursive: true, force: true });
  });

  async function post(route: "init" | "update", body: Record<string, unknown>) {
    fastify = Fastify();
    registerOpenSpecRoutes(fastify, {
      sessionManager: { listAll: () => [{ id: "s1", cwd: project }] },
      preferencesStore: {
        getPinnedDirectories: () => [],
        getOpenSpecUpdateSignature: () => undefined,
        setOpenSpecUpdateSignature: setSignature,
      },
      directoryService: {
        refreshOpenSpec: async () => ({ initialized: true, changes: [] }),
        invalidateOpenSpecSignatureCache: () => {},
      },
      networkGuard: async () => {},
    } as never);
    await fastify.ready();
    const res = await fastify.inject({ method: "POST", url: `/api/openspec/${route}`, payload: { cwd: project, ...body } });
    return { status: res.statusCode, body: res.json() };
  }

  const has = (root: string, rel: string) => fs.existsSync(path.join(root, rel));
  const installGlobalSkills = () => {
    const seed = mkTmp("osx-seed");
    try {
      openspecSync(["init", seed, "--tools", "pi", "--scope", "global"], seed);
    } finally {
      fs.rmSync(seed, { recursive: true, force: true });
    }
    expect(has(home, `.agents/${SKILL}`)).toBe(true);
  };

  it("E7: a new project gets project skills; the home stays untouched", async () => {
    const res = await post("init", {});
    expect(res.body).toMatchObject({ success: true });
    expect(res.status).toBe(200);
    expect(has(project, `.agents/${SKILL}`)).toBe(true);
    expect(has(home, ".agents")).toBe(false);
  }, 60_000);

  it("E8: worktreeInit's command stays inside a checkout of this repo and leaves git clean", () => {
    installGlobalSkills();
    fs.appendFileSync(path.join(home, ".agents", SKILL), "\nmy edit\n");
    const homeBefore = snapshotTree(path.join(home, ".agents"));

    for (const rel of [".gitignore", ".pi/.gitignore", "openspec/config.yaml", "openspec/schemas"]) {
      fs.cpSync(path.join(REPO, rel), path.join(project, rel), { recursive: true });
    }
    write(project, "openspec/changes/archive/2026-01-01-old/proposal.md", "## Why\nOld.\n");
    write(project, "openspec/specs/demo/spec.md", "# demo Specification\n\n## Purpose\nDemo.\n\n## Requirements\n");
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.excludesFile=", ...args], {
        cwd: project,
        encoding: "utf8",
      });
    git("init", "-q");
    git("add", "-A");
    git("commit", "-qm", "seed");

    openspecSync(["init", "--tools", "pi", "--force"], project); // throws on a non-zero exit

    expect(has(project, `.agents/${SKILL}`)).toBe(true);
    expect(git("status", "--porcelain")).toBe("");
    expect(snapshotTree(path.join(home, ".agents"))).toEqual(homeBefore);
  }, 60_000);

  it("E9: update moves a 1.14.3 project's skills and keeps the user's own files", async () => {
    write(project, "openspec/changes/.gitkeep", "");
    write(project, "openspec/specs/.gitkeep", "");
    write(
      project,
      `.pi/${SKILL}`,
      '---\nname: openspec-explore\ndescription: Enter explore mode\nlicense: MIT\nmetadata:\n  author: openspec\n  version: "1.0"\n  generatedBy: "1.14.3"\n---\n\nEnter explore mode.\n',
    );
    const mine = [".pi/skills/openspec-shared/a.md", ".pi/skills/mine/SKILL.md", ".pi/prompts/mine.md"];
    for (const rel of mine) write(project, rel, `mine: ${rel}\n`);

    const res = await post("update", {});

    expect(res.body.data.results).toEqual([{ cwd: project, success: true }]);
    expect(has(project, `.agents/${SKILL}`)).toBe(true);
    expect(has(project, `.pi/${SKILL}`)).toBe(false);
    for (const rel of mine) expect(fs.readFileSync(path.join(project, rel), "utf8")).toBe(`mine: ${rel}\n`);
    expect(has(home, ".agents")).toBe(false);
  }, 60_000);

  it("X3: edited global skills are not discarded; init fails with the CLI's message", async () => {
    installGlobalSkills();
    const skill = path.join(home, ".agents", SKILL);
    fs.appendFileSync(skill, "\nmy edit\n");
    write(project, "openspec/config.yaml", "schema: spec-driven\nskillsScope: global\n");

    const res = await post("init", { confirm: true });

    expect(res.status).toBe(500);
    expect(res.body.stderr.replaceAll("\\", "/")).toContain("openspec-explore/SKILL.md");
    expect(fs.readFileSync(skill, "utf8")).toContain("\nmy edit\n");
    expect(fs.readFileSync(path.join(project, "openspec/config.yaml"), "utf8")).toMatch(/^skillsScope: global$/m);
    expect(setSignature).not.toHaveBeenCalled();
  }, 60_000);
});
