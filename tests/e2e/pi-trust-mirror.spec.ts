import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, type Page, test } from "./fixtures.js";
import { gotoDashboard, pinDirectory } from "./helpers/index.js";
import { harnessProject } from "./lifecycle.js";

/**
 * L3 — dashboard trust mirrored into pi (change: mirror-dashboard-trust-to-pi;
 * test-plan F5, F6).
 *
 * Browser-real against the docker harness with REAL files: a unique `/fixtures`
 * folder with a `.pi/mcp.json` stdio server, pinned through the UI while pi's
 * `trust.json` records nothing for it. Proves the folder is trusted BY THE
 * DASHBOARD (folder MCP page + Folder access "Trusted in pi" list + the snapshot the
 * bridge decides from), and that unpinning withdraws it everywhere.
 *
 * Live trust (change: mirror-dashboard-trust-live-remote; test-plan F5 / F6, the "(live)" tests
 * below): a YOLO root appears in the Folder access list and disappears again WITHOUT a
 * reload, and "This session" on the setup-script prompt reaches the snapshot as a COUNT only and is gone
 * after a real dashboard restart. The bridge decision on top of it (a spawned session trusted
 * through the live query, then not after a restart) is proven end to end against a real server
 * by `packages/server/src/__tests__/pi-trust-live-integration.test.ts`; like the parent change,
 * this spec proves the server half in the real container.
 *
 * Scope note: the spawned-session tool-list assertion of test-plan F5/F6 is the
 * bridge decision itself, which the L1 suite proves branch by branch
 * (`packages/extension/src/__tests__/project-trust.test.ts`, incl. the
 * snapshot-without-server case); this spec proves the SERVER half — the durable
 * entry reaching the snapshot, the pages, and its withdrawal — against the real
 * container.
 */

function container(): string {
  const id = execFileSync("docker", ["ps", "-q", "--filter", `label=com.docker.compose.project=${harnessProject()}`], {
    encoding: "utf8",
    timeout: 30_000,
  })
    .trim()
    .split("\n")[0];
  if (!id) throw new Error("no running harness container");
  return id;
}

function inContainer(script: string): string {
  return execFileSync("docker", ["exec", container(), "sh", "-c", script], { encoding: "utf8", timeout: 90_000 }).trim();
}

const TOKEN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const CWD = `/fixtures/pi-trust-mirror-${TOKEN}`;
const ECHO = { command: "node", args: ["-e", "setInterval(() => {}, 1000)"], description: "e2e trust mirror" };

function snapshotKeys(): string[] {
  const raw = inContainer('cat "$HOME/.pi/dashboard/pi-trust-mirror.json" 2>/dev/null || echo "{}"');
  const parsed = JSON.parse(raw) as { entries?: Array<{ key: string }> };
  return (parsed.entries ?? []).map((e) => e.key);
}

/** Folder access › Trusted in pi, with its list loaded (the agent-directory row renders with the same answer). */
async function openTrustedInPi(page: Page): Promise<void> {
  await page.goto("/settings/folder-access");
  await expect(page.getByTestId("pi-trust").getByTestId("trust-agent-dir")).toBeVisible({ timeout: 30_000 });
}

const trustedRow = (page: Page) => page.getByTestId(`trusted-${path.basename(CWD)}`);

function liveCount(): number {
  const raw = inContainer('cat "$HOME/.pi/dashboard/pi-trust-mirror.json" 2>/dev/null || echo "{}"');
  return (JSON.parse(raw) as { liveCount?: number }).liveCount ?? 0;
}

/**
 * Send one message on a dashboard WebSocket opened by the page (its browser headers earn the prompt
 * capability) and resolve with the first frame of type `answer` that `match`es, once a capability is held.
 */
function askOverPageSocket(page: Page, msg: Record<string, unknown>, answer: { type: string; path?: string }): Promise<Record<string, unknown>> {
  return page.evaluate(
    ([m, a]) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
        const timer = setTimeout(() => { ws.close(); reject(new Error(`no ${a.type}`)); }, 20_000);
        ws.onmessage = (ev) => {
          const frame = JSON.parse(String(ev.data)) as Record<string, unknown>;
          if (frame.type === "grant_channel") ws.send(JSON.stringify(m));
          if (frame.type !== a.type || (a.path && !(frame.paths as string[]).includes(a.path))) return;
          clearTimeout(timer);
          ws.close();
          resolve(frame);
        };
      }),
    [msg, answer] as const,
  );
}

test.describe("pi trust mirror (L3)", () => {
  test.beforeAll(() => {
    inContainer(
      [
        `mkdir -p '${CWD}/.pi'`,
        `(cd '${CWD}' && { [ -d .git ] || git init -q; })`,
        `printf '%s' '${JSON.stringify({ mcpServers: { echo: ECHO } })}' > '${CWD}/.pi/mcp.json'`,
      ].join(" && "),
    );
  });

  test.afterAll(() => {
    inContainer(`rm -rf '${CWD}'`);
  });

  test("F5: a folder added with Trust this folder is trusted by the dashboard (page, Folder access list, snapshot)", async ({ page }) => {
    await gotoDashboard(page);
    await pinDirectory(page, CWD, { trust: true });

    await page.goto(`/folder/${encodeURIComponent(CWD)}/mcp`);
    const banner = page.getByTestId("mcp-folder-trusted-dashboard");
    await expect(banner).toBeVisible({ timeout: 30_000 });
    await expect(banner).toContainText("trusted by the dashboard");
    await expect(banner).toContainText("pinned folder");
    await expect(page.getByTestId("mcp-folder-untrusted")).toHaveCount(0);

    await expect.poll(snapshotKeys, { timeout: 30_000 }).toContain(CWD);

    await openTrustedInPi(page);
    await expect(trustedRow(page)).toContainText("pinned folder", { timeout: 30_000 });
    await expect(trustedRow(page)).toContainText("until you stop trusting");
  });

  test("F6: unpinning withdraws the dashboard trust", async ({ page }) => {
    await gotoDashboard(page);
    await page.request.delete("/api/access/pinned-directory", { data: { subject: CWD } });

    await expect.poll(snapshotKeys, { timeout: 30_000 }).not.toContain(CWD);

    await openTrustedInPi(page);
    await expect(trustedRow(page)).toHaveCount(0);

    await page.goto(`/folder/${encodeURIComponent(CWD)}/mcp`);
    await expect(page.getByTestId("mcp-folder-trusted-dashboard")).toHaveCount(0);
  });

  test("F5 (live): a YOLO root appears in the Folder access list, then disappears, without a reload", async ({ page }) => {
    await gotoDashboard(page);
    await page.request.delete("/api/access/yolo").catch(() => undefined);
    await openTrustedInPi(page);
    await expect(trustedRow(page)).toHaveCount(0);

    const res = await page.request.post("/api/access/yolo", { data: { durationMinutes: 15, base: CWD, root: CWD } });
    expect(res.ok(), `YOLO activation: ${res.status()}`).toBe(true);
    try {
      // no navigation, no reload: the page converges by itself
      await expect(trustedRow(page)).toHaveCount(1, { timeout: 30_000 });
      await expect(trustedRow(page)).toContainText("YOLO until");
      await expect.poll(liveCount, { timeout: 30_000 }).toBe(1);
      // the snapshot never holds the live root
      expect(snapshotKeys()).not.toContain(CWD);
    } finally {
      await page.request.delete("/api/access/yolo").catch(() => undefined);
    }
    await expect(trustedRow(page)).toHaveCount(0, { timeout: 30_000 });
    await expect.poll(liveCount, { timeout: 30_000 }).toBe(0);
  });

  // Trust is confirmed over an operator WebSocket (change: worktree-init-confirm-over-ws, test-plan #F12).
  test("F6 (live): 'This session' is a count in the snapshot and is gone after a restart", async ({ page }) => {
    const hook = { gate: "true", run: { type: "script", command: "true" } };
    inContainer(`printf '%s' '${JSON.stringify({ worktreeInit: hook })}' > '${CWD}/.pi/settings.json'`);
    await gotoDashboard(page);
    // The init endpoints answer for known folders only; the pin itself must not lend pi trust.
    await askOverPageSocket(page, { type: "pin_directory", path: CWD, piTrust: false }, { type: "pinned_dirs_updated", path: CWD });
    try {
      await sessionTrustEndsWithRestart(page);
    } finally {
      await page.request.delete("/api/access/pinned-directory", { data: { subject: CWD } }).catch(() => undefined);
    }
  });
});

async function sessionTrustEndsWithRestart(page: Page): Promise<void> {
  const first = await page.request.post("/api/git/worktree/init", { data: { cwd: CWD } });
  const needed = (await first.json()) as { code?: string; data?: { hash?: string } };
  expect(needed.code).toBe("init_untrusted");
  const confirmed = await askOverPageSocket(
    page,
    { type: "worktree_init_confirm", cwd: CWD, hash: needed.data?.hash, scope: "session", piTrust: true, requestId: "e2e" },
    { type: "worktree_init_confirm_result" },
  );
  expect(confirmed).toMatchObject({ requestId: "e2e", ok: true });

  await expect.poll(liveCount, { timeout: 30_000 }).toBe(1);
  expect(snapshotKeys()).not.toContain(CWD);
  // A new process must answer: the old one keeps answering /api/health for a moment after the request.
  const serverPid = async () => {
    const res = await page.request.get("/api/health").catch(() => undefined);
    return res?.ok() ? ((await res.json()) as { pid?: number }).pid : undefined;
  };
  const before = await serverPid();
  expect(before).toBeTruthy();
  await page.request.post("/api/restart", { timeout: 10_000 }).catch(() => undefined);
  await expect
    .poll(async () => {
      const pid = await serverPid();
      return pid !== undefined && pid !== before;
    }, { timeout: 90_000 })
    .toBe(true);

  // restart: the snapshot count is back to 0 and the entry is gone
  await expect.poll(liveCount, { timeout: 30_000 }).toBe(0);
  expect(snapshotKeys()).not.toContain(CWD);
}
