// Shared by both workers: the ticket API, and errors as plain data (an error object loses its own fields between threads).
import { workerData } from "node:worker_threads";

let api;
/** Loaded by the first call, so that a module that cannot load fails calls, not the thread. */
const ticketApi = () => (api ??= import(workerData?.apiUrl ?? "@blackbelt-technology/tix-api/api"));

/** Tree mode and no identity: no git, and a write called by mistake fails. */
export const openTree = async (root) => (await ticketApi()).openTickets({ root, mode: "tree" });

export const plainError = (error) => ({
  message: String(error?.message ?? error),
  ...(error?.name === "TicketError" && typeof error.code === "string" ? { code: error.code } : {}),
});
