/**
 * E2E: credential directories in the grant store and the remote folder picker
 * (change: harden-agent-tool-guards, test-plan #F6 / #F7; T.103, T.104).
 *
 * WHAT ONLY THIS LEVEL CAN PROVE
 * ------------------------------
 * L1 pins the store reader (rejected rows preserved, now-forbidden subjects not admitted) and the
 * browse-roots list. Only a real server + real browser proves what an operator sees: an
 * older-build store holding `~/.aws` lists only the admitted grant on Settings ▸ Access, and
 * revoking it through the UI leaves the `~/.aws` row in the file on disk (never silently
 * dropped); and a REMOTE caller browsing `$HOME/.aws` or a browser profile is refused while an
 * ordinary `$HOME/.config/app` still lists.
 *
 * The store is seeded INSIDE the container (the grants route refuses non-loopback peers and
 * would also refuse `~/.aws`), the same out-of-band pattern as access-grants-revoke.spec.ts.
 *
 * Authored WITHOUT a runnable docker harness: first run happens in CI / ship-it.
 */
import { execSync } from "node:child_process";
import { expect, test } from "./fixtures.js";
import { gotoDashboard, sendPrompt, spawnFreshGitSession } from "./helpers/index.js";
import { rowMenuConfirmed } from "./helpers/settings-rows.js";
import { DASHBOARD_PORT } from "./lifecycle.js";

const STORE = "/home/pi/.pi/dashboard/access-grants.json";
const AWS = "/home/pi/.aws";
const OTHER = "/fixtures/__cred-dirs-e2e__/other";

function containerName(): string {
  return execSync(`docker ps --filter publish=${DASHBOARD_PORT} --format '{{.Names}}'`, { encoding: "utf8" })
    .trim()
    .split("\n")[0];
}
function inContainer(script: string): string {
  return execSync(`docker exec -i ${containerName()} node`, { input: script, encoding: "utf8" });
}

/**
 * The grant store is cached in memory and read once, so a file seeded behind the server's back is
 * only seen after a (re)load: restart the dashboard, exactly the upgrade path an older store takes.
 */
async function restartDashboard(): Promise<void> {
  await fetch(`http://localhost:${DASHBOARD_PORT}/api/restart`, { method: "POST" }).catch(() => undefined);
  await new Promise((r) => setTimeout(r, 2_000));
  const deadline = Date.now() + 150_000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`http://localhost:${DASHBOARD_PORT}/api/health`)).ok) return;
    } catch {
      /* still down */
    }
    await new Promise((r) => setTimeout(r, 1_000));
  }
  throw new Error("dashboard did not come back after POST /api/restart");
}

test.describe("credential directories (L3)", () => {
  test.describe.configure({ timeout: 240_000 });
  test("#F6 an older-build store with ~/.aws lists only the admitted grant; revoke keeps the ~/.aws row on disk", async ({
    page,
  }) => {
    inContainer(`
      const fs = require("node:fs");
      fs.mkdirSync(${JSON.stringify(OTHER)}, { recursive: true });
      const row = (subject) => ({ subject, scope: "project", grantedAt: Date.now(), origin: "e2e" });
      fs.mkdirSync(require("node:path").dirname(${JSON.stringify(STORE)}), { recursive: true });
      fs.writeFileSync(${JSON.stringify(STORE)}, JSON.stringify({ version: 1, grants: [row(${JSON.stringify(AWS)}), row(${JSON.stringify(OTHER)})] }));
    `);
    try {
      await restartDashboard();
      await gotoDashboard(page);
      await page.goto("/settings/folder-access");
      const other = page.getByTestId("grant-other");
      await expect(other).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId("grant-.aws")).toHaveCount(0);

      await rowMenuConfirmed(page, other, "Remove");
      await expect(other).toHaveCount(0, { timeout: 15_000 });

      // The refused row survives the rewrite: POSITIVE evidence read from the file itself.
      const onDisk = JSON.parse(inContainer(`process.stdout.write(require("node:fs").readFileSync(${JSON.stringify(STORE)}, "utf8"))`)) as {
        grants: Array<{ subject: string }>;
      };
      expect(onDisk.grants.map((g) => g.subject)).toEqual([AWS]);

      // The agent's gate reads that same file: the kept row must not let it in without a card.
      const card = await spawnFreshGitSession(page);
      await card.click();
      await sendPrompt(page, "[[faux:tool-read-aws-then-outside]] go");
      // The composer re-enables once the session has taken the prompt; the first pi of a cold container is slow to start.
      await expect(page.getByPlaceholder(/message/i).first()).toBeEnabled({ timeout: 90_000 });
      await expect(page.getByText("/.aws/credentials").filter({ hasText: /sensitive location/i }).first()).toBeVisible({ timeout: 30_000 });
    } finally {
      inContainer(`require("node:fs").rmSync(${JSON.stringify(STORE)}, { force: true })`);
    }
  });
});

// Variant harness: remote-peer confinement is opt-in (see remote-browse-confinement.spec.ts).
test.describe("remote folder browse (L3)", () => {
  test.skip(
    process.env.PI_E2E_BROWSE_CONFINEMENT !== "1",
    "variant harness: PI_E2E_BROWSE_CONFINEMENT=1 (e2e-bounds-variants CI leg)",
  );

  test("#F7 $HOME/.aws and a browser profile are refused; $HOME/.config/app lists", async ({ page }) => {
    const probe = await page.request.get("/api/browse?path=%2F");
    test.skip(probe.status() !== 403, "harness peer is classified local: confinement does not apply");

    inContainer(`
      const fs = require("node:fs");
      for (const d of ["/home/pi/.aws", "/home/pi/.config/google-chrome/Default", "/home/pi/.config/app"]) fs.mkdirSync(d, { recursive: true });
    `);
    const status = async (p: string) => (await page.request.get(`/api/browse?path=${encodeURIComponent(p)}`)).status();
    expect(await status("/home/pi/.aws")).toBe(403);
    expect(await status("/home/pi/.config/google-chrome/Default")).toBe(403);
    expect(await status("/home/pi/.config/app")).toBe(200);
  });
});
