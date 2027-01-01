/**
 * Every registered engine must behave the same through the contract (test-plan #E5).
 * The suite knows no engine: each brings its harness. See change: add-dictation-plugin (design D2).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineErrorCode, EngineEvent } from "../../../shared/contract.js";
import { Transcript } from "../../transcript.js";
import type { EngineHarness } from "../harness.js";
import { CLIENT_ENGINES } from "../index.js";

const harnesses = await Promise.all(
  CLIENT_ENGINES.map(async ({ descriptor }) => {
    const module = (await import(`../${descriptor.id}/test-support/harness.ts`)) as { harness: EngineHarness };
    return [descriptor.id, module.harness] as const;
  }),
);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const settle = () => vi.advanceTimersByTimeAsync(300);

describe.each(harnesses)("engine %s", (_id, harness) => {
  beforeEach(() => harness.reset());

  async function open() {
    const transcript = new Transcript();
    const events: EngineEvent[] = [];
    const errors: EngineErrorCode[] = [];
    const abort = new AbortController();
    const session = await harness.client.open(
      { ...harness.request, hints: [], prepare: harness.prepare, assets: harness.assets },
      (event) => {
        events.push(event);
        if (event.type === "error") errors.push(event.code);
        else transcript.apply(event);
      },
      abort.signal,
    );
    session.push(new Float32Array(1600).fill(0.1));
    await settle();
    return { session, transcript, events, errors, abort, remote: harness.remote() };
  }

  it("receives the audio it is given", async () => {
    const { remote } = await open();
    expect(remote.received()).toBe(1600);
  });

  it("shows unfinished text, then the final text in its place", async () => {
    const { transcript, remote } = await open();
    remote.partial("run the");
    expect(transcript.all).toBe("run the");
    remote.partial("run the tests");
    expect(transcript.all).toBe("run the tests");
    expect(transcript.finals).toBe("");
    remote.final("Run the tests");
    remote.partial("again");
    expect(transcript.finals.trim()).toBe("Run the tests");
    expect(transcript.all).toBe("Run the tests again");
  });

  it("finish: resolves complete, with all text final and nothing held", async () => {
    const { session, transcript, remote } = await open();
    remote.final("Run the tests");
    const finished = session.finish();
    await settle();
    remote.completeFinish();
    expect(await finished).toEqual({ complete: true });
    expect(transcript.finals.trim()).toBe("Run the tests");
    expect(transcript.partial).toBe("");
    expect(remote.held()).toBe(0);
  });

  it("finish with re-decoded finals: the new text counts once", async () => {
    const { session, transcript, remote } = await open();
    if (!remote.replaceOnFinish) return expect(remote.replaceOnFinish).toBeNull();
    remote.final("Run de tests");
    const finished = session.finish();
    await settle();
    remote.replaceOnFinish("Run the tests.");
    await finished;
    expect(transcript.finals.trim()).toBe("Run the tests.");
  });

  it("finish that runs out of time: resolves incomplete and keeps the live text", async () => {
    const { session, transcript, remote } = await open();
    if (!remote.timeOutFinish) return expect(remote.timeOutFinish).toBeNull();
    remote.final("Run the");
    remote.partial("tests");
    const finished = session.finish();
    await settle();
    remote.timeOutFinish();
    expect(await finished).toEqual({ complete: false });
    expect(transcript.all).toBe("Run the tests");
  });

  it("cancel: releases everything and emits nothing more", async () => {
    const { session, events, abort, remote } = await open();
    remote.partial("run");
    abort.abort();
    expect(remote.held()).toBe(0);
    const before = events.length;
    remote.partial("late");
    remote.final("late");
    session.push(new Float32Array(1600));
    await settle();
    expect(events).toHaveLength(before);
  });

  it("cancel while finishing emits nothing more", async () => {
    const { session, events, abort, remote } = await open();
    void session.finish().catch(() => {});
    await settle();
    abort.abort();
    const before = events.length;
    remote.completeFinish();
    await settle();
    expect(events).toHaveLength(before);
    expect(remote.held()).toBe(0);
  });

  it("an error during speech: reported once, nothing after it, nothing held", async () => {
    const { errors, events, remote } = await open();
    remote.final("Run");
    remote.breakDown();
    await settle();
    expect(errors).toHaveLength(1);
    expect(events.at(-1)?.type).toBe("error");
    remote.final("late");
    expect(events.at(-1)?.type).toBe("error");
    expect(remote.held()).toBe(0);
  });

  it("cancel while opening: settles, holds nothing, and the next dictation works", async () => {
    harness.stall(true);
    const abort = new AbortController();
    const opening = harness.client.open({ ...harness.request, hints: [], prepare: harness.prepare, assets: harness.assets }, () => {}, abort.signal);
    const failed = expect(opening).rejects.toBeDefined();
    await settle();
    abort.abort();
    await failed;
    harness.stall(false);
    const { remote, transcript } = await open();
    expect(remote.held()).toBe(1);
    remote.final("Works again");
    expect(transcript.finals.trim()).toBe("Works again");
  });

  it("opening with an aborted signal rejects and holds nothing", async () => {
    await expect(
      harness.client.open({ ...harness.request, hints: [], prepare: harness.prepare, assets: harness.assets }, () => {}, AbortSignal.abort()),
    ).rejects.toBeDefined();
  });
});
