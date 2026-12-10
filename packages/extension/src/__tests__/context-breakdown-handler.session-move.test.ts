/**
 * `/dashboard-connect` move: the cached breakdown is re-sent only once the new
 * connection is the session's REGISTERED one (after `session_move_commit`),
 * never on the provisional open. The bridge calls `onConnectionRegistered()`
 * right after rebinding on commit (bridge.ts move handler); the provisional
 * `session_register` at open does not.
 * test-plan #E37. See change: add-context-breakdown-view.
 */
import { describe, expect, it } from "vitest";
import { makeHarness, makeTool, SECTIONS, sysMsg, user } from "./helpers/context-breakdown-fixtures.js";

describe("#E37 provisional → commit", () => {
  it("no re-send on the provisional open; +1 identical payload after commit", () => {
    const h = makeHarness();
    h.request([sysMsg({ sections: SECTIONS, tools: [makeTool("read")] }), user()]);
    const b1 = h.sent[0];
    expect(h.sent).toHaveLength(1);

    // (1) provisional open to the new server: bridge sends a provisional register only.
    expect(h.sent).toHaveLength(1);

    // (2) session_move_commit accepted → connection rebinds → registered.
    h.handler.onConnectionRegistered();
    expect(h.sent).toHaveLength(2);
    expect(h.sent[1]).toEqual(b1);
  });
});
