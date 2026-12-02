/**
 * SIGTERM/SIGINT handler order: record intent and flush first, then settle
 * credential writes, then exit. Pins test-plan #E12.
 * See change: settle-server-credential-writes-on-exit.
 */
import { describe, expect, it, vi } from "vitest";
import { createExitSignalHandler } from "../exit-signal.js";

describe("createExitSignalHandler", () => {
  it("E12: records intent + flushes before the wait; exits only after it; ignores a second signal", async () => {
    const order: string[] = [];
    let finish!: () => void;
    const settleThenExit = vi.fn(
      (code: number) =>
        new Promise<void>((resolve) => {
          order.push(`settle-start:${code}`);
          finish = () => {
            order.push("exit");
            resolve();
          };
        }),
    );
    const handler = createExitSignalHandler({
      recordExitIntent: (i) => order.push(`intent:${i}`),
      flush: () => order.push("flush"),
      settleThenExit,
      log: () => {},
    });

    handler("SIGTERM");
    handler("SIGINT");
    expect(order).toEqual(["intent:signal", "flush", "settle-start:0"]);
    expect(settleThenExit).toHaveBeenCalledTimes(1);

    finish();
    await Promise.resolve();
    expect(order.at(-1)).toBe("exit");
  });

  it("still settles when recording the intent or flushing throws", () => {
    const settleThenExit = vi.fn(async () => {});
    const handler = createExitSignalHandler({
      recordExitIntent: () => {
        throw new Error("disk");
      },
      flush: () => {
        throw new Error("disk");
      },
      settleThenExit,
      log: () => {},
    });

    handler("SIGTERM");

    expect(settleThenExit).toHaveBeenCalledWith(0);
  });
});
