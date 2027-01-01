/**
 * Contract: Windows Authenticode signing through SignPath
 * (change: windows-authenticode-signing).
 *  - _electron-build.yml: sign app exe → ZIP + NSIS → sign installer → refresh
 *    metadata + verify → upload, for every win32 leg, only with a policy.
 *  - publish.yml signs stable releases only; nightly.yml never signs.
 *  - ci-electron.yml signs only in its own Windows-only job.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..", "..", "..");
const load = (f: string) => parseYaml(fs.readFileSync(path.join(ROOT, ".github", "workflows", f), "utf8"));

interface Step {
  id?: string; name?: string; if?: string; uses?: string; shell?: string; run?: string;
  env?: Record<string, string>; with?: Record<string, string | number | boolean>;
}
const build = load("_electron-build.yml");
const publish = load("publish.yml");
const ci = load("ci-electron.yml");
const nightly = load("nightly.yml");
const steps: Step[] = build.jobs.build.steps;
const idx = (name: string) => steps.findIndex((s) => s.name === name);

const GUARD = "Check Windows signing configuration";
/** Exit code of a guard step's script, run by bash as on the ubuntu runner. */
const runGuard = (wf: { jobs: { resolve: { steps: Step[] } } }, env: Record<string, string>) => {
  const script = wf.jobs.resolve.steps.find((s) => s.name === GUARD)?.run ?? "exit 99";
  return spawnSync("bash", ["-e", "-c", script], { env: { PATH: process.env.PATH ?? "", ...env }, encoding: "utf8" }).status;
};

const SIGNING_STEPS = [
  "Prepare the Windows app for signing",
  "Upload the Windows app for signing",
  "Sign the Windows app (SignPath)",
  "Apply the signed Windows app",
  "Prepare the Windows installer for signing",
  "Upload the Windows installer for signing",
  "Sign the Windows installer (SignPath)",
  "Apply the signed Windows installer",
];
const GATE = "matrix.platform == 'win32' && inputs.windows_signing_policy != ''";

describe("Windows signing in _electron-build.yml", () => {
  it("runs the stages around the ZIP/NSIS build, before the metadata gate and the upload", () => {
    const order = [
      idx("Package Electron (Windows — no maker configured)"),
      ...SIGNING_STEPS.slice(0, 4).map(idx),
      idx("Build Windows ZIP and NSIS Setup.exe"),
      ...SIGNING_STEPS.slice(4).map(idx),
      idx("Verify the update-gate field is present and macOS-scoped"),
      idx("Upload artifacts"),
    ];
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it.each(SIGNING_STEPS)("gates '%s' on the policy, for every win32 arch", (name) => {
    expect(steps[idx(name)].if).toBe(GATE);
  });

  it("defaults to unsigned and declares the token as optional", () => {
    const call = build.on.workflow_call;
    expect(call.inputs.windows_signing_policy).toMatchObject({ type: "string", required: false, default: "" });
    expect(call.secrets.SIGNPATH_API_TOKEN.required).toBe(false);
  });

  it("fails in resolve when a policy is set without a token, or is unknown", () => {
    const guard = (build.jobs.resolve.steps as Step[]).find((s) => s.name === "Check Windows signing configuration");
    expect(guard?.env).toMatchObject({
      POLICY: "${{ inputs.windows_signing_policy }}",
      SIGNPATH_API_TOKEN: "${{ secrets.SIGNPATH_API_TOKEN }}",
    });
  });

  it.each([
    ["", "", 0],
    ["test-signing", "t", 0],
    ["release-signing", "t", 0],
    ["release-signing", "", 1],
    ["test-signing", "", 1],
    ["typo", "t", 1],
  ])("resolve guard: policy '%s', token '%s' → exit %i", (POLICY, SIGNPATH_API_TOKEN, code) => {
    expect(runGuard(build, { POLICY, SIGNPATH_API_TOKEN })).toBe(code);
  });

  it("keeps the unsigned inputs out of the release (`electron-*/**/*`)", () => {
    const names = [SIGNING_STEPS[1], SIGNING_STEPS[5]].map((n) => steps[idx(n)].with);
    for (const w of names) {
      expect(String(w?.name)).toMatch(/^signing-input-win32-\$\{\{ matrix\.arch \}\}-(app|installer)$/);
      expect(w?.overwrite).toBe(true);
    }
    expect(new Set(names.map((w) => w?.name)).size).toBe(2);
    const release = (publish.jobs["github-release"].steps as Step[]).find((s) => s.uses?.startsWith("softprops/"));
    expect(String(release?.with?.files).trim().split(/\s+/)).toEqual(["electron-*/**/*", "claude-plugin-dist/*.zip"]);
  });

  it("submits each upload to its own artifact configuration, with a pinned action", () => {
    for (const [step, config] of [[SIGNING_STEPS[2], "windows-app"], [SIGNING_STEPS[6], "windows-installer"]]) {
      const s = steps[idx(step)];
      expect(s.uses).toMatch(/^signpath\/github-action-submit-signing-request@[0-9a-f]{40}$/);
      expect(s.with?.["artifact-configuration-slug"]).toBe(config);
      expect(s.with?.["signing-policy-slug"]).toBe("${{ inputs.windows_signing_policy }}");
      const upload = steps[idx(step) - 1];
      expect(s.with?.["github-artifact-id"]).toBe(`\${{ steps.${upload.id}.outputs.artifact-id }}`);
      expect(fs.existsSync(path.join(ROOT, ".signpath", `${config}.xml`))).toBe(true);
    }
  });

  it("leaves room for both approvals inside the 6 h job limit", () => {
    const waits = [SIGNING_STEPS[2], SIGNING_STEPS[6]].map((n) =>
      Number(steps[idx(n)].with?.["wait-for-completion-timeout-in-seconds"]),
    );
    expect(waits[0] + waits[1]).toBeLessThanOrEqual(5 * 3600);
  });

  it("rebuilds the blockmap, refreshes latest.yml, then verifies", () => {
    const run = steps[idx("Apply the signed Windows installer")].run ?? "";
    const order = ["rebuild-blockmap.mjs", "merge-latest-yml.py --refresh", "verify-windows-signatures.ps1"].map((n) => run.indexOf(n));
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // The verify call is the LAST command of each step, so its exit code decides the step.
    expect(run.trim().replace(/\s*`\n\s*/g, " ").split("\n").at(-1)).toBe(
      "./packages/electron/scripts/verify-windows-signatures.ps1 -Policy $env:POLICY -Files $env:APP, $env:TARGET" +
        ' -Zip "packages/electron/out/make/zip/${{ matrix.arch }}/PI-Dashboard-win32-${{ matrix.arch }}.zip"',
    );
    expect((steps[idx("Apply the signed Windows app")].run ?? "").trim().split("\n").at(-1)).toBe(
      "./packages/electron/scripts/verify-windows-signatures.ps1 -Policy $env:POLICY -Files $env:TARGET",
    );
  });

  it("proves on every signed leg that the verifier rejects bad files, before trusting it", () => {
    const i = idx("Self-test the signature verifier");
    expect(steps[i].if).toBe(GATE);
    expect(i).toBeLessThan(idx("Apply the signed Windows app"));
    expect(steps[i].run).toContain("accepted an unsigned file");
    expect(steps[i].run).toContain("accepted a foreign signer");
  });
});

describe("Windows signing callers", () => {
  it("publish.yml signs stable versions only, from the repository variable", () => {
    expect(publish.jobs.electron.with.windows_signing_policy).toBe(
      "${{ needs.resolve.outputs.is_prerelease != 'true' && vars.WINDOWS_SIGNING_POLICY && 'release-signing' || '' }}",
    );
  });

  it("publish.yml checks the configuration in resolve, so before npm publish", () => {
    const guard = (publish.jobs.resolve.steps as Step[]).find((s) => s.name === "Check Windows signing configuration");
    expect(guard?.env?.POLICY).toBe("${{ vars.WINDOWS_SIGNING_POLICY }}");
    expect(publish.jobs.publish.needs).toContain("resolve");
  });

  it.each([
    ["false", "1.2.3", "", "", 0],
    ["false", "1.2.3", "release-signing", "t", 0],
    ["true", "1.2.3-rc.1", "test-signing", "", 0],
    ["false", "1.2.3", "release-signing", "", 1],
    ["false", "1.2.3", "test-signing", "t", 1],
    ["false", "1.2.3+b1", "release-signing", "t", 1],
  ])("publish guard: prerelease=%s %s policy '%s' token '%s' → exit %i", (IS_PRERELEASE, VERSION, POLICY, SIGNPATH_API_TOKEN, code) => {
    expect(runGuard(publish, { IS_PRERELEASE, VERSION, POLICY, SIGNPATH_API_TOKEN })).toBe(code);
  });

  it("nightly.yml passes no policy and no token", () => {
    expect(nightly.jobs.electron.with).not.toHaveProperty("windows_signing_policy");
    expect(JSON.stringify(nightly)).not.toContain("SIGNPATH");
  });

  it("ci-electron.yml signs only in an uncached, Windows-only job with one secret", () => {
    expect(ci.on.workflow_dispatch.inputs.windows_signing).toMatchObject({
      type: "choice",
      default: "none",
      options: ["none", "test-signing", "release-signing"],
    });
    expect(ci.jobs.build.if).toBe("inputs.windows_signing == 'none'");
    expect(ci.jobs.build.secrets).toBeUndefined();
    const signed = ci.jobs["build-signed"];
    expect(signed.if).toBe("inputs.windows_signing != 'none'");
    expect(signed.with).toMatchObject({
      legs: "win32",
      use_dependency_cache: false,
      windows_signing_policy: "${{ inputs.windows_signing }}",
    });
    expect(signed.secrets).toEqual({ SIGNPATH_API_TOKEN: "${{ secrets.SIGNPATH_API_TOKEN }}" });
  });
});
