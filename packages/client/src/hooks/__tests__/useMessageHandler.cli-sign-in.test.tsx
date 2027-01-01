/** `cli_sign_in_*` frames reach the card. See change: add-mid-turn-tool-oauth (D4). */
import type { ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useCliSignIn } from "../../lib/state/cli-sign-in-bus.js";
import { useMessageHandler } from "../useMessageHandler.js";

it("answers `open` without asking the user, then shows the step and the ending", () => {
  const send = vi.fn();
  const ref = { current: new Map() };
  const deps = { send, subscribedRef: ref, spawningCwdsRef: ref, maxSeqMapRef: ref, pendingTerminalCwdRef: ref, lastCreatedTerminalIdRef: ref, selectedSessionIdRef: ref };
  const { result } = renderHook(() => useMessageHandler({} as never, deps as never));
  const { result: view } = renderHook(() => useCliSignIn("s1"));
  const ids = { sessionId: "s1", requestId: "r1" };
  const subject = { tool: "npm", computer: "studio-mac" } as const;
  const receive = (m: ServerToBrowserMessage) => act(() => void result.current(m));

  receive({ type: "cli_sign_in_settled", ...ids, requestId: "r0", subject, ending: "failed" });
  receive({ type: "cli_sign_in_open", ...ids });
  expect(send.mock.calls).toEqual([[{ type: "cli_sign_in_able", ...ids }]]);
  expect(view.current).toBeUndefined(); // the last sign-in's line is over

  const before = Date.now();
  receive({ type: "cli_sign_in_step", ...ids, subject, step: { step: 1, kind: "link", link: "https://www.npmjs.com/login", remainingMs: 60_000 } });
  expect(view.current).toMatchObject({ requestId: "r1", subject, step: { step: 1 } });
  expect(view.current?.endsAt).toBeGreaterThanOrEqual(before + 60_000);

  receive({ type: "cli_sign_in_settled", ...ids, subject, ending: "signed_in", account: "dana-k" });
  expect(view.current).toEqual({ requestId: "r1", subject, ending: "signed_in", account: "dana-k" });
});
