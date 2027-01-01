/**
 * OpenSpec readiness in the git fixture. The server reports a project without its `openspec-explore`
 * skill as STALE, and the client then replaces every OpenSpec control (Attach change…, workflow items)
 * with a "skills are missing" notice. The fixture ships no skill, so a spec that attaches a change
 * seeds one and removes it afterwards.
 */
import { execFileSync } from "node:child_process";
import { resolveContainer } from "./container-proc.js";
import { FIXTURE_GIT } from "./index.js";

const SKILL_DIR = `${FIXTURE_GIT}/.pi/skills/openspec-explore`;

function sh(script: string): void {
  execFileSync("docker", ["exec", resolveContainer(), "sh", "-c", script], { timeout: 60_000 });
}

export function seedOpenSpecSkill(): void {
  sh(
    `mkdir -p "${SKILL_DIR}" && ` +
      `printf -- '---\\nname: openspec-explore\\ndescription: e2e readiness fixture.\\n---\\n' > "${SKILL_DIR}/SKILL.md"`,
  );
}

export function removeOpenSpecSkill(): void {
  sh(`rm -rf "${SKILL_DIR}"`);
}
