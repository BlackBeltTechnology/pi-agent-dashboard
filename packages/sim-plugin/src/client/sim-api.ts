/**
 * Thin REST client for `/api/sim/*` (same-origin relative URLs; plain JSON
 * bodies, `{ error }` on refusal). See change: add-self-improvement-memory.
 */
import { folderRouteHref } from "@blackbelt-technology/dashboard-plugin-runtime/sdk";
import type {
  OutcomeResult,
  SimAgentKind,
  SimDraft,
  SimGlobalConfig,
  SimProblemDetail,
  SimProblemsResponse,
  SimProjectConfig,
  SimScope,
} from "../shared/types.js";

export const simPageUrl = (cwd: string): string => folderRouteHref(cwd, "/sim");

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const type = res.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) throw new Error(`unexpected response (${res.status})`);
  const json = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? `request failed (${res.status})`);
  return json;
}

const q = (scope: SimScope, cwd?: string): string =>
  `scope=${scope}${cwd ? `&cwd=${encodeURIComponent(cwd)}` : ""}`;

const send = (url: string, method: string, body?: unknown) =>
  fetch(url, {
    method,
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });

export async function fetchProblems(scope: SimScope, cwd: string, signal?: AbortSignal): Promise<SimProblemsResponse> {
  return parse(await fetch(`/api/sim/problems?${q(scope, cwd)}`, { signal }));
}

export async function fetchProblem(scope: SimScope, cwd: string, id: string, signal?: AbortSignal): Promise<SimProblemDetail> {
  const r = await parse<{ problem: SimProblemDetail }>(await fetch(`/api/sim/problems/${encodeURIComponent(id)}?${q(scope, cwd)}`, { signal }));
  return r.problem;
}

export async function fetchDrafts(cwd: string, signal?: AbortSignal): Promise<SimDraft[]> {
  const r = await parse<{ drafts: SimDraft[] }>(await fetch(`/api/sim/unlinked?cwd=${encodeURIComponent(cwd)}`, { signal }));
  return r.drafts;
}

export type EventInput =
  | { type: "manual-outcome"; attempt: string; prediction: number; result: OutcomeResult }
  | { type: "revert"; attempt: string }
  | { type: "review"; attempt: string; decision: "approve" | "decline" }
  | { type: "merge"; from: string; into: string };

export async function postEvent(scope: SimScope, cwd: string, event: EventInput): Promise<void> {
  await parse(await send(`/api/sim/events?${q(scope, cwd)}`, "POST", event));
}

/** `confirm` = the server wants the shown content confirmed (again); every other refusal throws its reason. */
export async function startAgent(
  cwd: string,
  body: { kind: SimAgentKind; attempt: string; prediction: number; confirm?: string },
): Promise<"started" | "confirm"> {
  const res = await send(`/api/sim/agent?cwd=${encodeURIComponent(cwd)}`, "POST", body);
  if (res.status === 428) return "confirm";
  await parse(res);
  return "started";
}

export async function ignoreAgent(cwd: string, job: string): Promise<void> {
  await parse(await send(`/api/sim/agent/${encodeURIComponent(job)}/ignore?cwd=${encodeURIComponent(cwd)}`, "POST"));
}

export interface LinkBody {
  problem: { name?: string; id?: string; description?: string };
  rationale: string;
  what?: string;
  predicted: Array<{ kind: "signature" | "oracle"; value: string }>;
}

export async function linkDraft(cwd: string, id: string, body: LinkBody): Promise<void> {
  await parse(await send(`/api/sim/unlinked/${encodeURIComponent(id)}/link?cwd=${encodeURIComponent(cwd)}`, "POST", body));
}

export async function dismissDraft(cwd: string, id: string): Promise<void> {
  await parse(await send(`/api/sim/unlinked/${encodeURIComponent(id)}?cwd=${encodeURIComponent(cwd)}`, "DELETE"));
}

export async function startObservation(): Promise<void> {
  const res = await send("/api/sim/observe", "POST", {});
  if (res.status === 409) return; // already running
  await parse(res);
}

export async function fetchProjectConfig(cwd: string): Promise<SimProjectConfig> {
  return (await parse<{ config: SimProjectConfig }>(await fetch(`/api/sim/config?${q("project", cwd)}`))).config;
}

export async function saveProjectGlobs(cwd: string, harnessGlobs: string[]): Promise<void> {
  await parse(await send(`/api/sim/config?${q("project", cwd)}`, "PUT", { harnessGlobs }));
}

export async function fetchGlobalConfig(): Promise<SimGlobalConfig> {
  return (await parse<{ config: SimGlobalConfig }>(await fetch("/api/sim/config?scope=global"))).config;
}

export async function saveGlobalConfig(patch: Partial<Omit<SimGlobalConfig, "invalid">>): Promise<void> {
  await parse(await send("/api/sim/config?scope=global", "PUT", patch));
}

/** `err:bash:enoent` → signature; anything else → oracle command. */
export function parsePredictionSpec(spec: string): { kind: "signature" | "oracle"; value: string } {
  const s = spec.trim();
  return s.startsWith("err:") ? { kind: "signature", value: s } : { kind: "oracle", value: s.replace(/^oracle:\s*/, "") };
}
