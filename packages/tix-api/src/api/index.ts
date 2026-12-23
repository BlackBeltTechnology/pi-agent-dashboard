/** `@blackbelt-technology/tix-api/api`: every ticket operation, callable in-process (design A2). */
import { initTicketsWith } from "./init.js";
import { openTicketsWith } from "./open.js";
import { systemSeams } from "./seams.js";
import type { CallOptions, InitOptions, InitResult, OpenOptions, Tickets } from "./types.js";

export { TicketError } from "./errors.js";
export type * from "./types.js";

/** Open the `tickets/` tree of a repository, or of a plain directory with `mode: "tree"`. */
export const openTickets = (options: OpenOptions, call: CallOptions = {}): Promise<Tickets> => openTicketsWith(options, call, systemSeams());

/** Create `tickets/` and the git entries it needs. Existing files are kept. */
export const initTickets = (options: InitOptions, call: CallOptions = {}): Promise<InitResult> => initTicketsWith(options, call, systemSeams());
