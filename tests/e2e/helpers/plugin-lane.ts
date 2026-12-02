import type { APIRequestContext } from "@playwright/test";
import { DASHBOARD_PORT } from "../lifecycle.js";
import { containerSh, type PluginClientRow, pluginRow } from "./runtime-canary.js";

/**
 * Shared plumbing for the plugin lanes (change: externalize-flows-and-subagents, tasks 6.2–6.14).
 *
 * `scripts/e2e-plugin-lane.sh runtime|absent` boots the docker harness from the REMOVAL TREE (no workspace copy of
 * the flows / subagents plugins) and exports `PW_E2E_LANE`. In the `runtime` lane both plugin tarballs are installed
 * as `pi-package` plugins, UNTRUSTED; the wrapper grants trust, specs flip it through the same trust endpoints
 * (`POST /api/plugins/:id/trust` is local-only, so it is issued from INSIDE the container — see runtime-canary.ts).
 */

export const FLOWS_ID = "flows";
export const SUBAGENTS_ID = "subagents";
export const LANE_PLUGIN_IDS = [FLOWS_ID, SUBAGENTS_ID] as const;
export const LANE = process.env.PW_E2E_LANE ?? "";

export const SKIP_NOT_RUNTIME_LANE = "needs the runtime plugin lane (scripts/e2e-plugin-lane.sh runtime)";
export const SKIP_NOT_ABSENT_LANE = "needs the absent plugin lane (scripts/e2e-plugin-lane.sh absent)";

/**
 * A request issued from INSIDE the container (loopback, "genuinely local") carrying the harness operator token
 * (`~/.pi/dashboard/local/token`, the same-host credential): the strict `requireLocalProof` default refuses a bare
 * loopback curl. Local-only routes (`POST /api/plugins/:id/trust`, `/api/restart`, `/api/packages/*`) go through here.
 */
export function localFetch(method: string, path: string, body?: string): { status: number; body: string } {
  const data = body === undefined ? "" : `-H 'content-type: application/json' --data-binary '${body.replace(/'/g, "'\\''")}'`;
  const out = containerSh(
    `curl -s -w '\\n%{http_code}' -X ${method} -H "x-pi-local-token: $(cat /home/pi/.pi/dashboard/local/token)" ${data} http://127.0.0.1:${DASHBOARD_PORT}${path}`,
  );
  const cut = out.lastIndexOf("\n");
  return { status: Number(out.slice(cut + 1)), body: out.slice(0, cut) };
}

export interface LanePluginRow extends PluginClientRow {
  source?: string;
  status?: PluginClientRow["status"] & { source?: string };
}

export async function laneRow(request: APIRequestContext, id: string): Promise<LanePluginRow | undefined> {
  return (await pluginRow(request, id)) as LanePluginRow | undefined;
}

/** Whether the plugin's client is admitted (runtime-delivered) right now. */
export async function isAdmitted(request: APIRequestContext, id: string): Promise<boolean> {
  return (await laneRow(request, id))?.status?.client?.delivery === "runtime";
}

/**
 * Grant server trust, then pin the CURRENT client hash (both through the real trust endpoints). A `pi-package` server
 * entry that registers HTTP routes cannot be added to a running server, so after a server grant the helper restarts
 * when the entry is not loaded yet — the pin (and its content hash) only exists once the entry runs.
 */
export async function trustLanePlugin(request: APIRequestContext, id: string, opts: { server?: boolean; client?: boolean } = {}): Promise<void> {
  const { server = true, client = true } = opts;
  if (server) {
    const res = localFetch("POST", `/api/plugins/${id}/trust`, JSON.stringify({ server: true }));
    if (res.status !== 200) throw new Error(`server trust ${id} failed: ${res.status} ${res.body}`);
    if (!(await laneRow(request, id))?.status?.loaded) await restartServer(request);
  }
  if (client) {
    const sha = (await laneRow(request, id))?.status?.client?.sha256;
    if (!sha) throw new Error(`no client hash on the "${id}" row (is the plugin installed in the lane and its server entry loaded?)`);
    const res = localFetch("POST", `/api/plugins/${id}/trust`, JSON.stringify({ sha256: sha }));
    if (res.status !== 200) throw new Error(`client pin ${id} failed: ${res.status} ${res.body}`);
  }
}

/** Drop the whole trust entry (server trust + pin). */
export async function revokeLanePlugin(_request: APIRequestContext, id: string): Promise<void> {
  const res = localFetch("DELETE", `/api/plugins/${id}/trust`);
  if (res.status !== 200) throw new Error(`revoke ${id} failed: ${res.status} ${res.body}`);
}

/** `custom-event-groups.json` content in the container (the file the server writes groups to), or "" when absent. */
export function eventGroupsFile(): string {
  return containerSh("cat /home/pi/.pi/dashboard/custom-event-groups.json 2>/dev/null || true");
}

/** Restart the server (local-only, from inside the container) and wait until `/api/health` answers again. */
export async function restartServer(request: APIRequestContext): Promise<void> {
  const res = localFetch("POST", "/api/restart");
  if (res.status >= 400) throw new Error(`restart failed: ${res.status} ${res.body}`);
  const deadline = Date.now() + 120_000;
  await new Promise((r) => setTimeout(r, 3_000));
  while (Date.now() < deadline) {
    const ok = await request.get("/api/health", { timeout: 3_000 }).then((r) => r.ok(), () => false);
    if (ok) return;
    await new Promise((r) => setTimeout(r, 1_000));
  }
  throw new Error("server did not come back after restart");
}

/** Tarball the lane staged for plugin `id` inside the container (`<HOST_CWD>/.pi-test-plugin-lane/tarballs`). */
export function stagedTarball(id: string): string {
  const out = containerSh(`ls "$HOST_CWD"/.pi-test-plugin-lane/tarballs/*-${id}-plugin-*.tgz | head -1`);
  if (!out) throw new Error(`no staged tarball for ${id}`);
  return out;
}

/** Installed package dir of lane plugin `id` (the `npm:` managed layout). */
export function installedDir(id: string): string {
  return `/home/pi/.pi/agent/npm/node_modules/@blackbelt-technology/pi-dashboard-${id}-plugin`;
}

/**
 * Build a "v+1" tarball of lane plugin `id` inside the container: version bumped to `<version>`, every client `.js`
 * suffixed with a comment (a different content hash). Returns the tarball path.
 */
export function buildNextVersionTarball(id: string, version: string): string {
  const out = `/tmp/lane-${id}-${version}.tgz`;
  containerSh(
    `set -e; W=$(mktemp -d); tar -xzf "${stagedTarball(id)}" -C "$W"; ` +
      `node -e 'const fs=require("fs"),p=require("path");const d=process.argv[1];const j=JSON.parse(fs.readFileSync(d+"/package.json","utf8"));j.version=process.argv[2];fs.writeFileSync(d+"/package.json",JSON.stringify(j,null,2));` +
      `const walk=(x)=>{for(const e of fs.readdirSync(x,{withFileTypes:true})){const f=p.join(x,e.name);if(e.isDirectory())walk(f);else if(f.endsWith(".js"))fs.appendFileSync(f,"\\n/* lane v+1 */\\n")}};walk(d+"/dist/client")' "$W/package" ${version}; ` +
      `tar -czf ${out} -C "$W" package; rm -rf "$W"`,
  );
  return out;
}

/** Extract `tarball` over the installed dir of `id` WITHOUT touching its linked `node_modules` (a terminal-style update). */
export function extractOverInstalled(id: string, tarball: string): void {
  containerSh(`tar -xzf ${tarball} -C "${installedDir(id)}" --strip-components=1`);
}

/** Open the first tool burst when the transcript shows it folded. */
export async function openFirstBurst(page: import("@playwright/test").Page): Promise<void> {
  if ((await page.getByTestId("tool-burst-body").count()) === 0 && (await page.getByTestId("tool-burst-header").count()) > 0) {
    await page.getByTestId("tool-burst-header").first().click();
  }
}
