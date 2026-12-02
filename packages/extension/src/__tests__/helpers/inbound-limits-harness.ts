/**
 * Harness for the inbound-limits prompt-bucket suites: `setup` (a stub bridge instance wired with an
 * `InboundLimits`), `run` (dispatch one inbound message), `feedbacks` (the `command_feedback` frames sent), and
 * the default bucket size/rate `B`/`R`. The importing test file owns the `vi.mock` calls the dispatcher needs.
 * Shared by `inbound-limits.test.ts` and its budget sibling.
 *
 * See change: migrate-budget-assertions (B-ext-05, B-ext-06).
 */
import { vi } from "vitest";
import { createInboundLimits } from "../../inbound-limits.js";
import { makeStubInstance } from "./bridge-instance-stub.js";

const dispatchModule = import("../../bridge-handlers/dispatch.js");

export const B = 30;
export const R = 10;

export function setup(opts: { limits?: ReturnType<typeof createInboundLimits>; clock?: { t: number } } = {}) {
  const clock = opts.clock ?? { t: 0 };
  const limits = opts.limits ?? createInboundLimits({ env: { PI_DASHBOARD_BRIDGE_PROMPT_RATE: `${B}/${R}` }, now: () => clock.t });
  const handle = vi.fn(async () => undefined);
  const promote = vi.fn(() => true);
  const h = makeStubInstance({
    inboundLimits: limits,
    commandHandler: { handle } as never,
    bridgeFollowUp: { promote } as never,
    emitQueueUpdate: vi.fn(),
    pluginRequests: { handleReply: vi.fn() } as never,
    pathGate: { onServerMessage: vi.fn(() => false) } as never,
    mcpRegistrar: { onMinted: vi.fn() } as never,
    promptBus: { respond: vi.fn() } as never,
    sendCommandFeedback: vi.fn(),
    polling: { gitTracker: null } as never,
    prStatus: { refresh: vi.fn() } as never,
  });
  return { h, handle, promote, limits, clock };
}

export const run = async (h: { inst: never }, msg: Record<string, unknown>) => (await dispatchModule).handleInboundMessage(h.inst, msg as never);
export const feedbacks = (connection: { send: ReturnType<typeof vi.fn> }) =>
  connection.send.mock.calls
    .map((c) => c[0])
    .filter((m) => m?.type === "event_forward" && m.event?.eventType === "command_feedback")
    .map((m) => m.event.data as { command: string; status: string; message: string });
