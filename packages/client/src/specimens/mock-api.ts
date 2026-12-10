/**
 * Mock `fetch` for specimens (welcome tutorial, design D7). A specimen declares the routes its component
 * calls (`mockRoute`, contract in `dashboard-plugin-runtime/specimens`); `createMockApi` answers them from
 * fixtures and records every request. NO network: an unmatched request resolves a 404 JSON body and is listed in
 * `unhandled` so the smoke test fails on a route a fixture forgot.
 *
 * See change: add-welcome-tutorial (task 5.2).
 */
import type { MockRoute } from "@blackbelt-technology/dashboard-plugin-runtime/specimens";

export type { MockHandler, MockRequest, MockRoute } from "@blackbelt-technology/dashboard-plugin-runtime/specimens";
export { mockRoute } from "@blackbelt-technology/dashboard-plugin-runtime/specimens";

export interface MockApi {
  /** `fetch`-compatible implementation. */
  fetch: typeof fetch;
  /** Every request seen, in order (`"GET /api/x"`). */
  readonly calls: readonly string[];
  /** Requests no route matched (answered 404). */
  readonly unhandled: readonly string[];
}

function matches(route: MockRoute, method: string, url: URL): boolean {
  if (route.method !== method) return false;
  const pathOk = typeof route.path === "string" ? route.path === url.pathname : route.path.test(url.pathname);
  if (!pathOk) return false;
  return Object.entries(route.query ?? {}).every(([k, v]) => url.searchParams.get(k) === v);
}

async function readBody(init: RequestInit | undefined): Promise<unknown> {
  const raw = init?.body;
  if (typeof raw !== "string") return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export function createMockApi(routes: readonly MockRoute[]): MockApi {
  const calls: string[] = [];
  const unhandled: string[] = [];
  const mockFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? (typeof input === "object" && "method" in input ? input.method : undefined) ?? "GET").toUpperCase();
    // Relative URLs resolve against a placeholder origin; only the pathname + query matter.
    const url = new URL(href, "http://specimen.invalid");
    const label = `${method} ${url.pathname}${url.search}`;
    calls.push(label);
    const route = routes.find((r) => matches(r, method, url));
    if (!route) {
      unhandled.push(label);
      return json(404, { error: "specimen: no mock route" });
    }
    const body = await route.respond({ url, method, body: await readBody(init) });
    return json(route.status, body);
  };
  return { fetch: mockFetch as typeof fetch, calls, unhandled };
}
