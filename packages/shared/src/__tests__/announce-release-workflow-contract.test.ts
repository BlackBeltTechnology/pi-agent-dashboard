/**
 * announce-release-workflow-contract.test.ts — static contract for
 * `.github/workflows/announce-release.yml`, the manual Discord re-announce of
 * an already-published release (test-plan #X17).
 *
 * Pins: dispatch-only trigger with a required `tag`; exactly
 * `permissions: {contents: read}`; no dependency cache and no
 * `continue-on-error` (a failed post must turn the dispatched run red); no
 * `${{ inputs.* }}`, `${{ github.event.inputs.* }}` or `${{ secrets.* }}`
 * inside any `run:` (the tag and the webhook reach the shell through `env`
 * only); the step runs `node scripts/announce-release.mjs`.
 *
 * NOT covered (live — test-plan manual-only M4): that a dispatch posts.
 *
 * See change: release-pipeline-followups-0-12 (D4).
 */

import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..", "..");
const WF_PATH = path.join(REPO_ROOT, ".github", "workflows", "announce-release.yml");

type Step = { name?: string; uses?: string; run?: string; with?: Record<string, unknown>; env?: Record<string, string> };
type Job = { permissions?: unknown; steps?: Step[]; "continue-on-error"?: unknown; "runs-on"?: string };

function violations(text: string): string[] {
  const out: string[] = [];
  const doc = parseYaml(text);
  const on = doc.on ?? doc[true as unknown as string];
  if (!on || typeof on !== "object" || Object.keys(on).join(",") !== "workflow_dispatch")
    out.push(`triggers must be exactly workflow_dispatch (got ${JSON.stringify(on && Object.keys(on))})`);
  const tag = on?.workflow_dispatch?.inputs?.tag;
  if (!tag || tag.required !== true) out.push("workflow_dispatch.inputs.tag must be required");
  if (doc.permissions !== undefined && JSON.stringify(doc.permissions) !== JSON.stringify({ contents: "read" }))
    out.push("top-level permissions must be absent or exactly {contents: read}");
  const jobs: Record<string, Job> = doc.jobs ?? {};
  for (const [name, job] of Object.entries(jobs)) {
    if (JSON.stringify(job.permissions) !== JSON.stringify({ contents: "read" }))
      out.push(`${name}: permissions must be exactly {contents: read}`);
    if (job["continue-on-error"] !== undefined) out.push(`${name}: continue-on-error is not allowed`);
    for (const s of job.steps ?? []) {
      const label = `${name}: step ${s.name ?? s.uses ?? "?"}`;
      if (String(s.uses ?? "").startsWith("actions/cache")) out.push(`${label}: dependency cache`);
      if (s.with && "cache" in s.with) out.push(`${label}: cache key with.cache`);
      const run = String(s.run ?? "");
      for (const bad of ["${{ inputs.", "${{ github.event.inputs.", "${{ secrets."])
        if (run.includes(bad)) out.push(`${label}: run: interpolates ${bad}…}} (use env)`);
    }
  }
  const runs = Object.values(jobs).flatMap((j) => (j.steps ?? []).map((s) => String(s.run ?? "")));
  if (!runs.some((r) => r.trim() === "node scripts/announce-release.mjs"))
    out.push("no step runs `node scripts/announce-release.mjs`");
  return out;
}

describe("announce-release.yml contract (X17)", () => {
  const text = fs.readFileSync(WF_PATH, "utf8");

  it("the real workflow holds the contract", () => {
    expect(violations(text)).toEqual([]);
  });

  it("each mutation is caught", () => {
    const doc = () => parseYaml(text);
    const jobName = Object.keys(doc().jobs)[0];
    const mut = (fn: (d: any) => void) => {
      const d = doc();
      fn(d);
      return violations(JSON.stringify(d));
    };
    expect(mut((d) => (d.on.push = { branches: ["develop"] })).join("\n")).toMatch(/workflow_dispatch/);
    expect(mut((d) => (d.on.workflow_dispatch.inputs.tag.required = false)).join("\n")).toMatch(/tag must be required/);
    expect(mut((d) => (d.jobs[jobName].permissions = { contents: "write" })).join("\n")).toMatch(/permissions/);
    expect(mut((d) => (d.jobs[jobName]["continue-on-error"] = true)).join("\n")).toMatch(/continue-on-error/);
    expect(
      mut((d) => d.jobs[jobName].steps.push({ uses: "actions/cache@v4", with: { path: "x", key: "k" } })).join("\n"),
    ).toMatch(/dependency cache/);
    expect(
      mut((d) => d.jobs[jobName].steps.push({ run: 'echo "${{ inputs.tag }}"' })).join("\n"),
    ).toMatch(/interpolates/);
    expect(
      mut((d) => d.jobs[jobName].steps.push({ run: 'curl "${{ secrets.DISCORD_RELEASE_WEBHOOK }}"' })).join("\n"),
    ).toMatch(/interpolates \$\{\{ secrets\./);
  });
});
