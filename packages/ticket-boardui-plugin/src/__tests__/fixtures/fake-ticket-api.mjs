// Scriptable stand-in for `@blackbelt-technology/tix-api/api`, loaded by the real workers through `?dir=<folder>`.
// `<folder>/script.json` (read again at every call) says what each operation does; `calls.jsonl` records the calls.
//   {"board": step, "preview": {"T-1": step}, "show": {"T-1": step, "*": step}}
// step: result (any JSON) | bytes (a result of that JSON size) | ticketError {code, message, details} | error (text)
//       | exit (ends the thread) | block (ms, holds the thread) | delay (ms) | untilAbort (waits for the signal)
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = new URL(import.meta.url).searchParams.get("dir");
const script = () => JSON.parse(readFileSync(join(dir, "script.json"), "utf8"));
const record = (call) => appendFileSync(join(dir, "calls.jsonl"), `${JSON.stringify(call)}\n`);

class TicketError extends Error {
  constructor({ code, message = code, details = {} }) {
    super(message);
    this.name = "TicketError";
    Object.assign(this, { code, details });
  }
}

async function play(step, signal) {
  if (step.delay) await new Promise((resolve) => setTimeout(resolve, step.delay));
  if (step.block) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, step.block);
  if (step.untilAbort) {
    await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
    record({ op: "aborted" });
    throw new TicketError({ code: "cancelled" });
  }
  if (step.exit) process.exit(3);
  if (step.ticketError) throw new TicketError(step.ticketError);
  if (step.error) throw new Error(step.error);
  if (step.bytes) return { pad: "x".repeat(step.bytes - '{"pad":""}'.length) };
  return step.result;
}

export async function openTickets(options, ...rest) {
  record({ op: "openTickets", options, more: rest.length });
  const { open } = script();
  if (open) await play(open);
  const keyed = (op) => async (key, call) => {
    record({ op, key });
    const steps = script()[op] ?? {};
    return play(steps[key] ?? steps["*"] ?? { ticketError: { code: "unknown-key" } }, call?.signal);
  };
  return {
    async board(boardOptions, call) {
      record({ op: "board", ...boardOptions });
      const result = await play(script().board, call?.signal);
      if (!boardOptions?.keys) return result;
      const wanted = new Set(boardOptions.keys);
      const tickets = result.tickets.filter((t) => wanted.has(t.key));
      const unreadable = result.unreadable.filter((t) => wanted.has(t.key));
      const found = new Set([...tickets, ...unreadable].map((t) => t.key));
      return { ...result, tickets, unreadable, missing: boardOptions.keys.filter((key) => !found.has(key)) };
    },
    show: keyed("show"),
    preview: keyed("preview"),
  };
}
