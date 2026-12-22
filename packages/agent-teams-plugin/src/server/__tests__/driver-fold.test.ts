/**
 * The session driver files where a teammate's card is shown: folded into the lead's TEAM
 * section. A lead spawned by the server is never folded.
 * See change: agent-teams-docked-panel (task 6.2).
 */
import { describe, expect, it } from "vitest";
import { createFakeHostCtx } from "../../__tests__/harness/index.js";
import { createSessionDriver } from "../driver.js";

const spec = { cwd: "/w", promptFiles: [], env: {} } as never;

describe("teammate spawn ref", () => {
  it("names the lead session and the TEAM card section", async () => {
    const base = createFakeHostCtx({ knownSessions: ["S-lead"] });
    const driver = createSessionDriver(base.ctx);
    await driver.spawn({ teamId: "t1", teamName: "T", member: "alice", spawnToken: "k1", leadSessionId: "S-lead", spec });
    await driver.spawn({ teamId: "t1", teamName: "T", member: "bob", spawnToken: "k2", spec });
    const refs = base.spawns.map((s) => (s as { pluginRef?: Record<string, unknown> }).pluginRef);
    expect(refs[0]).toMatchObject({ "agent-teams": { teamId: "t1", member: "alice" }, foldedUnder: { sessionId: "S-lead", sectionId: "team" } });
    expect(refs[0]?.["agent-teams"]).not.toHaveProperty("leadSessionId");
    expect(refs[1]).not.toHaveProperty("foldedUnder");
  });
});
