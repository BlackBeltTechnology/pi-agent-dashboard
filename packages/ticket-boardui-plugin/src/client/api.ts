/** The plugin's four GET routes. The client sends no other request. */
import type { AppHost } from "@blackbelt-technology/pi-dashboard-app-kit/react";
import type { BoardResponse, ErrorResponse, HeaderResponse, SummaryResponse, TicketResponse } from "../shared/types.js";

const API = "/api/plugins/ticket-boardui";

export type Fetcher = (path: string) => Promise<Response>;

export interface Answer<T> {
  status: number;
  /** Set for 200. */
  body?: T;
  /** Set for any other status. */
  error?: ErrorResponse;
}

async function get<T>(fetcher: Fetcher, route: string, query: Record<string, string>): Promise<Answer<T>> {
  let response: Response;
  try {
    response = await fetcher(`${API}/${route}?${new URLSearchParams(query)}`);
  } catch {
    return { status: 0, error: { code: "network" } };
  }
  const body: unknown = await response.json().catch(() => null);
  if (response.status === 200 && body !== null) return { status: 200, body: body as T };
  const { code, message } = (body ?? {}) as Partial<ErrorResponse>;
  return { status: response.status, error: { code: code ?? "failed", ...(message === undefined ? {} : { message }) } };
}

export const fetcherOf = (host: AppHost): Fetcher => (path) => host.api.fetch(path);

export const getSummary = (fetcher: Fetcher, cwd: string) => get<SummaryResponse>(fetcher, "summary", { cwd });
export const getBoard = (fetcher: Fetcher, cwd: string, options: { closed?: boolean; keys?: readonly string[] }) =>
  get<BoardResponse>(fetcher, "board", { cwd, ...(options.closed ? { closed: "1" } : {}), ...(options.keys ? { keys: options.keys.join(",") } : {}) });
export const getTicket = (fetcher: Fetcher, cwd: string, key: string) => get<TicketResponse>(fetcher, "ticket", { cwd, key });
export const getHeader = (fetcher: Fetcher, cwd: string) => get<HeaderResponse>(fetcher, "header", { cwd });
