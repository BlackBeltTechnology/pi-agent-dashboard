import fsNode from "node:fs";
import osNode from "node:os";
import pathNode from "node:path";
import type { ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { AccessPlaneRegistry, type DeferredAccessPlane, type HeldAccessPlane } from "../access-plane.js";
import { type PromptOutcome, promptOutcomeOf, promptOutcomeRow } from "../containment-gate.js";
import {
  type DenialContext,
  GRANT_MAX_WAITERS_PER_ENTRY,
  GrantCoordinator,
  type GrantCoordinatorDeps,
} from "../grant-coordinator.js";
import { GRANT_ENTRY_TTL_MS } from "../pending-grant-registry.js";

/**
 * The coordinator (change: add-access-grant-dialog, tasks 6.1-6.3; test-plan
 * #E8, #E9, #E51, #X1, #X2, #X5, #F1, #F3).
 */

type GrantFn = HeldAccessPlane["grant"];
const okGrant = (): Mock<GrantFn> => vi.fn<GrantFn>(async () => ({ ok: true, store: "access-grants.json" }));

const heldPlane = (grant: GrantFn = okGrant()) =>
  ({
    id: "filesystem",
    mode: "held",
    yoloEligible: true,
    store: "access-grants.json",
    subjectOf: (raw: string) => raw || null,
    keyOf: (s: string) => s,
    describe: () => ({ mode: "held", verdicts: ["allow-once", "allow-always", "deny"], store: "access-grants.json" }),
    grant,
  }) satisfies HeldAccessPlane;

const netPlane = (): DeferredAccessPlane => ({
  id: "network",
  mode: "deferred",
  store: "config.trustedNetworks",
  subjectOf: (raw) => raw || null,
  keyOf: (s) => s,
  describe: () => ({ mode: "deferred", verdicts: ["allow-always", "deny"], store: "config.trustedNetworks" }),
  grant: vi.fn(async () => ({ ok: true as const, store: "config.trustedNetworks" })),
});

let sent: ServerToBrowserMessage[];
let clock: number;
let scheduled: Array<{ fn: () => void; at: number; cancelled: boolean }>;
let grant: Mock<GrantFn>;

function make(over: Partial<GrantCoordinatorDeps> = {}) {
  const planes = new AccessPlaneRegistry();
  grant = okGrant();
  planes.register(heldPlane(grant));
  planes.register(netPlane());
  return new GrantCoordinator({
    planes,
    broadcast: (m) => sent.push(m),
    hostGateMode: () => "enforce",
    promptEnabled: () => true,
    killSwitch: () => false,
    operatorChannels: () => 1,
    onTransition: () => {},
    now: () => clock,
    schedule: (fn, ms) => {
      const job = { fn, at: clock + ms, cancelled: false };
      scheduled.push(job);
      return { cancel: () => (job.cancelled = true) };
    },
    ...over,
  });
}

/** Advance the clock and run due timers. */
function advance(ms: number) {
  clock += ms;
  for (const j of scheduled) if (!j.cancelled && j.at <= clock) {
    j.cancelled = true;
    j.fn();
  }
}

const fsDenial = (over: Partial<DenialContext> = {}): DenialContext => ({
  plane: "filesystem",
  rawSubject: "/work/repo",
  origin: "session-1",
  channel: "sock-A",
  requestHoldsCapability: true,
  ...over,
});

const promptOf = () => {
  const m = sent.find((x) => x.type === "grant_request");
  if (m?.type !== "grant_request") throw new Error("no grant_request was sent");
  return m;
};
const answer = (verdict: string, subject?: string) => {
  const p = promptOf();
  return { promptId: p.promptId, plane: p.plane, subject: subject ?? p.subject, verdict };
};

beforeEach(() => {
  sent = [];
  clock = 1_000_000;
  scheduled = [];
});

describe("held denial: suspended, then settled by the first answer", () => {
  it("holds, broadcasts the prompt, and releases on allow-once without persisting", async () => {
    const c = make();
    const hold = c.onDenial(fsDenial(), true);
    expect(hold.held).toBe(true);
    expect(promptOf()).toMatchObject({ plane: "filesystem", subject: "/work/repo" });
    // Remaining time rides along so a skewed browser clock cannot expire it early.
    expect(promptOf().ttlMs).toBe(promptOf().expiresAt - clock);

    await c.onResponse(answer("allow-once"));
    expect(await hold.result).toEqual({ kind: "allow", verdict: "allow-once", subject: "/work/repo" });
    expect(grant).not.toHaveBeenCalled();
  });

  it("allow-always persists through the plane, attributed to the denying session", async () => {
    const c = make();
    const hold = c.onDenial(fsDenial(), true);
    await c.onResponse(answer("allow-always"));
    expect(await hold.result).toMatchObject({ kind: "allow", verdict: "allow-always" });
    expect(grant).toHaveBeenCalledWith(expect.objectContaining({ subject: "/work/repo", origin: "session-1" }));
  });

  it("an allow-always whose store write fails does NOT release the request (D11)", async () => {
    const planes = new AccessPlaneRegistry();
    planes.register(heldPlane(vi.fn<GrantFn>(async () => ({ ok: false, reason: "write-failed" }))));
    const c = make({ planes });
    const hold = c.onDenial(fsDenial(), true);
    await c.onResponse(answer("allow-always"));
    expect(await hold.result).toEqual({ kind: "deny", reason: "persist-failed:write-failed" });
  });

  it("deny resolves the held request as a deny", async () => {
    const c = make();
    const hold = c.onDenial(fsDenial(), true);
    await c.onResponse(answer("deny"));
    expect(await hold.result).toEqual({ kind: "deny", reason: "denied" });
  });

  it("#F1 every client is told the prompt is settled, and a late answer changes nothing", async () => {
    const c = make();
    const hold = c.onDenial(fsDenial(), true);
    await c.onResponse(answer("deny"));
    await c.onResponse(answer("allow-always"));
    expect(sent.filter((m) => m.type === "grant_dismiss")).toEqual([
      expect.objectContaining({ reason: "settled" }),
    ]);
    expect(await hold.result).toEqual({ kind: "deny", reason: "denied" });
    expect(grant).not.toHaveBeenCalled();
  });

  it("allow-once releases ONLY the request that raised the prompt; coalesced ones are denied", async () => {
    const c = make();
    const a = c.onDenial(fsDenial(), true);
    const b = c.onDenial(fsDenial(), true);
    expect(b.held).toBe(true);
    await c.onResponse(answer("allow-once"));
    expect((await a.result).kind).toBe("allow");
    expect(await b.result).toEqual({ kind: "deny", reason: "allow-once-not-shared" });
  });

  it("allow-always and deny release every coalesced request alike", async () => {
    const c = make();
    const a = c.onDenial(fsDenial(), true);
    const b = c.onDenial(fsDenial(), true);
    await c.onResponse(answer("allow-always"));
    expect((await a.result).kind).toBe("allow");
    expect((await b.result).kind).toBe("allow");
  });

  it("caps the requests held on one entry; the rest are recorded, not held", () => {
    const c = make();
    const holds = Array.from({ length: GRANT_MAX_WAITERS_PER_ENTRY + 1 }, () => c.onDenial(fsDenial(), true));
    expect(holds.filter((h) => h.held)).toHaveLength(GRANT_MAX_WAITERS_PER_ENTRY);
    expect(holds.at(-1)?.held).toBe(false);
  });

  it("a throwing store still releases the held request, as a deny", async () => {
    const c = make();
    grant.mockImplementation(async () => {
      throw new Error("disk on fire");
    });
    const hold = c.onDenial(fsDenial(), true);
    await c.onResponse(answer("allow-always"));
    expect(await hold.result).toEqual({ kind: "deny", reason: "settle-failed" });
  });

  it("a throwing refusal writer still releases the held request", async () => {
    const c = make({
      recordRefusal: () => {
        throw new Error("ledger gone");
      },
    });
    const hold = c.onDenial(fsDenial(), true);
    await c.onResponse(answer("deny"));
    expect((await hold.result).kind).toBe("deny");
    expect(c.registry.size).toBe(0);
  });
});

describe("the WebSocket answers only prompted entries under live enforce", () => {
  it("ignores a socket answer to an entry recorded without a prompt", async () => {
    const c = make({ promptEnabled: () => false });
    c.onDenial(fsDenial(), true);
    const [entry] = c.registry.list(clock);
    expect(entry?.prompted).toBe(false);
    await c.onResponse({ type: "grant_response", promptId: entry?.promptId, plane: "filesystem", subject: "/work/repo", verdict: "allow-always" });
    expect(grant).not.toHaveBeenCalled();
    expect(c.registry.size).toBe(1);
    // The Access surface may still settle it.
    await c.settle({ type: "grant_response", promptId: entry?.promptId, plane: "filesystem", subject: "/work/repo", verdict: "allow-always" });
    expect(grant).toHaveBeenCalledTimes(1);
  });

  it("ignores a socket answer once the host gate has left enforce", async () => {
    let mode: "enforce" | "report" = "enforce";
    const c = make({ hostGateMode: () => mode });
    const hold = c.onDenial(fsDenial(), true);
    mode = "report";
    await c.onResponse(answer("allow-always"));
    expect(grant).not.toHaveBeenCalled();
    hold.abort();
  });
});

describe("a hold always ends in a deny unless the operator allows", () => {
  it("#X2 / #F3 expiry denies and dismisses the dialog", async () => {
    const c = make();
    const hold = c.onDenial(fsDenial(), true);
    advance(GRANT_ENTRY_TTL_MS + 1);
    expect(await hold.result).toEqual({ kind: "deny", reason: "expired" });
    expect(sent.at(-1)).toMatchObject({ type: "grant_dismiss", reason: "expired" });
    expect(c.registry.size).toBe(0);
  });

  it("#X1 client abort releases the entry and denies, nothing persisted", async () => {
    const c = make();
    const hold = c.onDenial(fsDenial(), true);
    hold.abort();
    expect(await hold.result).toEqual({ kind: "deny", reason: "aborted" });
    expect(c.registry.size).toBe(0);
    expect(sent.at(-1)).toMatchObject({ type: "grant_dismiss" });
    expect(grant).not.toHaveBeenCalled();
  });

  it("one coalesced requester aborting leaves the other waiting", async () => {
    const c = make();
    const a = c.onDenial(fsDenial(), true);
    const b = c.onDenial(fsDenial(), true);
    a.abort();
    expect(c.registry.size).toBe(1);
    await c.onResponse(answer("allow-once"));
    expect((await b.result).kind).toBe("allow");
  });

  it("#E51 report mode: no dialog on any channel, not held, reason names the mode", async () => {
    const c = make({ hostGateMode: () => "report" });
    const hold = c.onDenial(fsDenial(), true);
    expect(hold.held).toBe(false);
    expect(await hold.result).toEqual({ kind: "deny", reason: "report-mode" });
    expect(sent.filter((m) => m.type === "grant_request")).toEqual([]);
    expect(c.registry.size).toBe(1);
  });

  it("a site that cannot suspend never holds, even when the precondition passes", async () => {
    const c = make();
    const hold = c.onDenial(fsDenial(), false);
    expect(hold.held).toBe(false);
    expect((await hold.result).kind).toBe("deny");
  });

  it("a flooded entry is not held: nobody is being asked about it", async () => {
    const c = make();
    c.onDenial(fsDenial({ rawSubject: "/a" }), true);
    const second = c.onDenial(fsDenial({ rawSubject: "/b" }), true);
    expect(second.held).toBe(false);
    expect(await second.result).toEqual({ kind: "deny", reason: "channel-concurrent" });
  });
});

describe("deferred denial: prompts on the operator channel, never suspends", () => {
  const net: DenialContext = {
    plane: "network",
    rawSubject: "203.0.113.9",
    origin: "network",
    channel: "203.0.113.9",
    requestHoldsCapability: false,
  };

  it("#E9 prompts when an operator channel is live, and the request stays denied", async () => {
    const c = make();
    const hold = c.onDenial(net, true);
    expect(hold.held).toBe(false);
    expect((await hold.result).kind).toBe("deny");
    expect(promptOf()).toMatchObject({ plane: "network", copy: { mode: "deferred" } });
  });

  it("#E8 no operator channel: no prompt, still recorded", async () => {
    const c = make({ operatorChannels: () => 0 });
    c.onDenial(net, true);
    expect(sent).toEqual([]);
    expect(c.registry.list(clock)[0]).toMatchObject({ subject: "203.0.113.9", suppressedBy: "no-audience" });
  });
});

describe("YOLO at the prompt point (8b.3, 8b.4a, 8b.6)", () => {
  const yoloSays = (answer: "auto-allow" | "refused-by-prior-refusal" | null) => ({ decide: vi.fn(() => answer) });

  it("an auto-allow answers allow-once with no dialog and no registry entry", async () => {
    const yolo = yoloSays("auto-allow");
    const c = make({ yolo });
    const hold = c.onDenial(fsDenial(), true);
    expect(await hold.result).toEqual({ kind: "allow", verdict: "allow-once", subject: "/work/repo" });
    expect(sent).toEqual([]);
    expect(c.registry.size).toBe(0);
    expect(yolo.decide).toHaveBeenCalledWith(
      expect.objectContaining({ subject: "/work/repo", requestHoldsCapability: true, hostGateMode: "enforce" }),
    );
  });

  it("8b.6 prompt suppression does not stop YOLO: auto-allowed, no dialog", async () => {
    const c = make({ yolo: yoloSays("auto-allow"), promptEnabled: () => false, killSwitch: () => true });
    expect((await c.onDenial(fsDenial(), true).result).kind).toBe("allow");
    expect(sent).toEqual([]);
  });

  it("a prior refusal is refused without prompting", async () => {
    const c = make({ yolo: yoloSays("refused-by-prior-refusal") });
    expect(await c.onDenial(fsDenial(), true).result).toEqual({ kind: "deny", reason: "refused-by-prior-refusal" });
    expect(sent).toEqual([]);
  });

  it("YOLO not applying leaves the ordinary ladder untouched", async () => {
    const c = make({ yolo: yoloSays(null) });
    const hold = c.onDenial(fsDenial(), true);
    expect(hold.held).toBe(true);
    hold.abort();
  });

  it("8b.4a an explicit deny on a YOLO-eligible plane is remembered; a network deny is not", async () => {
    const recordRefusal = vi.fn();
    const c = make({ recordRefusal });
    c.onDenial(fsDenial(), true);
    await c.onResponse(answer("deny"));
    expect(recordRefusal).toHaveBeenCalledWith("filesystem", "/work/repo");

    sent = [];
    c.onDenial({ ...net(), rawSubject: "203.0.113.7", channel: "203.0.113.7" }, false);
    await c.onResponse(answer("deny"));
    expect(recordRefusal).toHaveBeenCalledTimes(1);
  });

  it("an allow answer is never recorded as a refusal", async () => {
    const recordRefusal = vi.fn();
    const c = make({ recordRefusal });
    c.onDenial(fsDenial(), true);
    await c.onResponse(answer("allow-once"));
    expect(recordRefusal).not.toHaveBeenCalled();
  });
});

describe("robustness", () => {
  it("#X5 an undeliverable prompt leaves the denial standing, recorded, and unheld", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const c = make({
      broadcast: () => {
        throw new Error("gateway down");
      },
    });
    const hold = c.onDenial(fsDenial(), true);
    expect(hold.held).toBe(false);
    expect(await hold.result).toEqual({ kind: "deny", reason: "broadcast-failed" });
    expect(c.registry.size).toBe(1);
    spy.mockRestore();
  });

  it("a dismissal that cannot be delivered still releases the held request", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    let fail = false;
    const c = make({
      broadcast: (m) => {
        if (fail) throw new Error("gateway down");
        sent.push(m);
      },
    });
    const hold = c.onDenial(fsDenial(), true);
    fail = true;
    await c.onResponse(answer("allow-once"));
    expect((await hold.result).kind).toBe("allow");
    spy.mockRestore();
  });

  it("an unknown plane or an unpromptable subject denies without recording", async () => {
    const c = make();
    expect(await c.onDenial({ ...net(), plane: "cors" }, true).result).toEqual({ kind: "deny", reason: "unknown-plane" });
    expect(await c.onDenial(fsDenial({ rawSubject: "" }), true).result).toEqual({
      kind: "deny",
      reason: "not-promptable",
    });
    expect(c.registry.size).toBe(0);
  });

  it("a malformed response is ignored", async () => {
    const c = make();
    const hold = c.onDenial(fsDenial(), true);
    await c.onResponse({ nonsense: true });
    await c.onResponse(null);
    expect(c.registry.size).toBe(1);
    hold.abort();
  });
});

function net(): DenialContext {
  return { plane: "network", rawSubject: "1.2.3.4", origin: "network", channel: "1.2.3.4", requestHoldsCapability: false };
}

describe("joined requests report their own reason; the dialog names the joiner (change: surface-denial-remedy-in-previews, D5)", () => {
  it("#E20 an eligible joiner blocked by its own one-dialog bound is denied channel-concurrent, never the stale ineligible", async () => {
    const c = make();
    const open = c.onDenial(fsDenial({ rawSubject: "/work/a" }), true); // sock-A: one dialog open
    await c.onDenial(fsDenial({ rawSubject: "/work/b", channel: "source:127.0.0.0/24", requestHoldsCapability: false }), true)
      .result;
    const joined = await c.onDenial(fsDenial({ rawSubject: "/work/b" }), true).result;
    expect(joined).toEqual({ kind: "deny", reason: "channel-concurrent" });
    expect(promptOutcomeOf((joined as { reason: string }).reason)).toBe("busy");
    open.abort();
  });

  it("an ineligible joiner reports ineligible, not not-held", async () => {
    const c = make();
    const open = c.onDenial(fsDenial(), true);
    const joined = await c.onDenial(fsDenial({ channel: "source:x", requestHoldsCapability: false }), true).result;
    expect(joined).toEqual({ kind: "deny", reason: "ineligible" });
    open.abort();
  });

  it("#E21 a dialog raised by a joiner is attributed to the joiner's session", async () => {
    const errors: string[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void errors.push(a.join(" ")));
    const c = make();
    await c.onDenial(fsDenial({ origin: "X", channel: "source:x", requestHoldsCapability: false }), true).result;
    const hold = c.onDenial(fsDenial({ origin: "Y" }), true);
    expect(hold.held).toBe(true);
    await c.onResponse(answer("allow-always"));
    await hold.result;
    expect(grant).toHaveBeenCalledWith(expect.objectContaining({ origin: "Y" }));
    expect(errors.some((l) => l.includes("[access-grant] persisted") && l.includes('origin="Y"'))).toBe(true);
    spy.mockRestore();
  });
});

describe("#E5 promptOutcome: every reason emitted today has an explicit row", () => {
  const EMITTED: Record<string, PromptOutcome> = {
    disabled: "off",
    "report-mode": "not-enforced",
    "no-coordinator": "off",
    ineligible: "ineligible",
    "no-audience": "unavailable",
    "unknown-plane": "unavailable",
    "not-held": "unavailable",
    "channel-concurrent": "busy",
    "concurrent-cap": "busy",
    "plane-rate": "throttled",
    "channel-rate": "throttled",
    capacity: "throttled",
    "channel-share": "throttled",
    "deferred-share": "throttled",
    "waiters-full": "throttled",
    "broadcast-failed": "throttled",
    backoff: "recently-answered",
    "allow-once-not-shared": "allowed-elsewhere",
    denied: "declined",
    "refused-by-prior-refusal": "declined",
    expired: "unanswered",
    aborted: "unanswered",
    "not-promptable": "ungrantable",
    "persist-failed:forbidden": "ungrantable",
    "persist-failed:write-failed": "grant-failed",
    "settle-failed": "grant-failed",
  };

  it.each(Object.entries(EMITTED))("%s → %s, from an explicit row", (reason, outcome) => {
    expect(promptOutcomeRow(reason)).toBe(outcome);
  });

  it("an unknown literal falls to unavailable, and only it", () => {
    expect(promptOutcomeRow("something-new")).toBeUndefined();
    expect(promptOutcomeOf("something-new")).toBe("unavailable");
    // Inherited object keys are not rows.
    expect(promptOutcomeRow("toString")).toBeUndefined();
  });
});

// fix-file-link-editor-routing 3b: the action rides from the denial to the plane's grant()
// and is NEVER taken from the browser's answer. test-plan #S36, #S77 (coordinator half).
describe("write denials (#S36, #S77)", () => {
  const writeDenial = (over: Partial<DenialContext> = {}) => fsDenial({ action: "write", ...over });

  it("S36: the broadcast prompt names the write action; a read prompt carries no action", () => {
    const c = make();
    c.onDenial(writeDenial(), true);
    expect(promptOf()).toMatchObject({ action: "write" });
    sent = [];
    c.onDenial(fsDenial({ rawSubject: "/work/other", channel: "sock-B" }), true);
    expect("action" in promptOf()).toBe(false);
  });

  it("S36: allow-always on a write entry hands action:'write' to the plane; a read entry hands 'read'", async () => {
    const c = make();
    const hw = c.onDenial(writeDenial(), true);
    await c.onResponse(answer("allow-always"));
    await hw.result;
    expect(grant).toHaveBeenCalledTimes(1);
    expect(grant.mock.calls[0][0]).toMatchObject({ action: "write" });

    sent = [];
    const hr = c.onDenial(fsDenial({ rawSubject: "/work/other" }), true);
    await c.onResponse(answer("allow-always"));
    await hr.result;
    expect(grant.mock.calls[1][0].action ?? "read").toBe("read");
  });

  it("S36: forged mode/action fields on the grant_response are ignored", async () => {
    const c = make();
    const hr = c.onDenial(fsDenial(), true); // a READ entry
    await c.onResponse({ ...answer("allow-always"), mode: "write", action: "write" });
    await hr.result;
    expect(grant.mock.calls[0][0].action ?? "read").toBe("read");

    sent = [];
    const hw = c.onDenial(writeDenial({ rawSubject: "/work/w" }), true); // a WRITE entry
    await c.onResponse({ ...answer("allow-always"), mode: "read", action: "read" });
    await hw.result;
    expect(grant.mock.calls[1][0]).toMatchObject({ action: "write" });
  });

  it("S35: a read verdict's backoff does not swallow a later write prompt for the same directory", async () => {
    const c = make();
    const hr = c.onDenial(fsDenial(), true);
    await c.onResponse(answer("deny"));
    expect((await hr.result).kind).toBe("deny");
    sent = [];
    const hw = c.onDenial(writeDenial(), true);
    expect(hw.held).toBe(true);
    expect(promptOf()).toMatchObject({ action: "write" });
  });

  it("S77: allow-once admits only the request that raised the prompt; the joined write is refused", async () => {
    const c = make();
    const first = c.onDenial(writeDenial(), true);
    const joiner = c.onDenial(writeDenial(), true);
    expect(first.held && joiner.held).toBe(true);
    await c.onResponse(answer("allow-once"));
    expect(await first.result).toEqual({ kind: "allow", verdict: "allow-once", subject: "/work/repo" });
    expect(await joiner.result).toEqual({ kind: "deny", reason: "allow-once-not-shared" });
    expect(grant).not.toHaveBeenCalled();
    // A later write prompts again (nothing persisted, no backoff for allow-once... the entry settled).
  });

  it("S77: allow-always releases every held write request", async () => {
    const c = make();
    const first = c.onDenial(writeDenial(), true);
    const joiner = c.onDenial(writeDenial(), true);
    await c.onResponse(answer("allow-always"));
    expect((await first.result).kind).toBe("allow");
    expect((await joiner.result).kind).toBe("allow");
    expect(grant).toHaveBeenCalledTimes(1);
  });
});

describe("AE129 joined filesystem prompts carry their project root", () => {
  it("3 denials under one root: one groupRoot on every grant_request, each answered on its own; the uncovered one stays pending", async () => {
    const root = fsNode.realpathSync(fsNode.mkdtempSync(pathNode.join(osNode.tmpdir(), "ae129-")));
    fsNode.mkdirSync(pathNode.join(root, ".git"));
    try {
      const c = make();
      const subjects = ["src", "docs", "packages"].map((d) => pathNode.join(root, d));
      for (const s of subjects) c.onDenial(fsDenial({ rawSubject: s, ancestors: [root] }), true);
      const prompts = sent.filter((m) => m.type === "grant_request") as Array<Extract<ServerToBrowserMessage, { type: "grant_request" }>>;
      expect(prompts).toHaveLength(3);
      expect(new Set(prompts.map((p) => p.groupRoot))).toEqual(new Set([root]));
      // Allow the `src` rung for the whole group: src settles, the others do not offer it and stay pending
      const answers = await Promise.all(
        prompts.map((p) => c.onResponse({ promptId: p.promptId, plane: p.plane, subject: subjects[0], verdict: "allow-always" })),
      );
      expect(answers.map((a) => a.ok)).toEqual([true, false, false]);
      expect(grant).toHaveBeenCalledTimes(1);
      expect(c.registry.list(clock)).toHaveLength(2);
    } finally {
      fsNode.rmSync(root, { recursive: true, force: true });
    }
  });

  it("a denial with no project root gets no groupRoot", () => {
    const c = make();
    c.onDenial(fsDenial({ rawSubject: "/nonexistent-ae129/x" }), true);
    expect(promptOf().groupRoot).toBeUndefined();
  });
});
