/**
 * `@blackbelt-technology/pi-dashboard-bus-client` — a typed, ticket-authenticated
 * WebSocket bus client for the dashboard control plane.
 *
 * See OpenSpec change: add-dashboard-bus-client-scripting.
 */

export type {
  BusClientOptions,
  ResumeOptions,
  SpawnOptions,
} from "./client.js";
export { BusClient } from "./client.js";
export { CLIENT_INTERCEPTED_DENYLIST, isDenylisted } from "./denylist.js";
export type { BusErrorCode } from "./errors.js";
export {
  BusError,
  BusTimeoutError,
  NoPluginHandlerError,
  OffBoxError,
  TicketConsumedError,
  TicketExpiredError,
} from "./errors.js";
export type { GeneratedVerb } from "./generated/verbs.js";
export { GENERATED_VERBS, VERB_INTERFACE } from "./generated/verbs.js";
export { discoverHost, discoverPort } from "./port-discovery.js";
export type { Ticket, WsTicketScope } from "./ticket.js";
export { isTicketExpired, TICKET_TTL_MS } from "./ticket.js";

/**
 * Convenience factory: construct a client and fully connect it.
 * `const dash = await connect();`
 */
import { BusClient, type BusClientOptions } from "./client.js";
export async function connect(opts?: BusClientOptions): Promise<BusClient> {
  const client = new BusClient(opts);
  await client.connect();
  return client;
}
