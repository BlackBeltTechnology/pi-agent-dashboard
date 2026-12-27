/** Unattended newsletter filing through the real tools: what passes without a prompt, and what never does. */
import { describe, expect, it, vi } from "vitest";
import { TEST_ENDPOINTS } from "../../__tests__/fakes.js";
import { ACCOUNTS_TYPE, LEASE_TYPE, UNATTENDED_TYPE } from "../../shared/protocol.js";
import { type LaneRequest, LeaseClient } from "../lease-client.js";
import { GUARD_QUERY } from "../newsletter-filing.js";
import { createGmailTools } from "../tools.js";

interface Mail { from: string; subject: string; unsubscribe?: boolean; starred?: boolean }
const NEWS = "news@shop.example";
const MAIL: Record<string, Mail> = {
  n1: { from: `Shop <${NEWS}>`, subject: "Spring sale", unsubscribe: true },
  p1: { from: "Ann <ann@friend.example>", subject: "Lunch?" },
  x1: { from: "Mixed <hi@mixed.example>", subject: "Security alert", unsubscribe: true },
  f1: { from: "Filed <a@filed.example>", subject: "Issue 7" },
  f2: { from: "Sub <b@mail.dom.example>", subject: "Issue 8" },
  f3: { from: "Filed <a@filed.example>", subject: "Your INVOICE is ready" },
  f4: { from: "Filed <a@filed.example>", subject: "Issue 9", starred: true },
  s1: { from: '"a@filed.example" <evil@notdom.example>', subject: "Issue" },
};

function setup(allowed: unknown = true, answer = false) {
  const writes: Array<{ path: string; body: Record<string, unknown> }> = [];
  const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.split("/users/me/")[1] as string;
    if (init?.method === "POST") {
      writes.push({ path, body: JSON.parse(String(init.body)) });
      return json({ id: "new" });
    }
    if (path === "labels") return json({ labels: [{ id: "L1", name: "Newsletters/Shopping" }, { id: "L2", name: "Work" }, { id: "INBOX", name: "INBOX" }] });
    if (path === "settings/filters")
      return json({ filter: [
        { id: "a", criteria: { from: "a@filed.example OR dom.example" }, action: { addLabelIds: ["L1"], removeLabelIds: ["INBOX"] } },
        { id: "b", criteria: { from: "ann@friend.example" }, action: { addLabelIds: ["L2"], removeLabelIds: ["INBOX"] } },
      ] });
    if (path.startsWith("settings/filters/")) return json({ id: "a" });
    if (path === "messages") {
      const q = url.searchParams.get("q") as string;
      const addr = /^from:(\S+)/.exec(q)?.[1] as string;
      const hits = Object.entries(MAIL).filter(([, m]) => m.from.includes(addr) && (!q.includes(GUARD_QUERY) || /security|invoice/i.test(m.subject)));
      return json({ messages: hits.map(([id]) => ({ id, threadId: id })) });
    }
    const id = path.split("/")[1] as string;
    const m = MAIL[id] as Mail;
    const headers = [{ name: "From", value: m.from }, { name: "Subject", value: m.subject }, ...(m.unsubscribe ? [{ name: "List-Unsubscribe", value: "<x>" }] : [])];
    return json({ id, threadId: id, labelIds: m.starred ? ["INBOX", "STARRED"] : ["INBOX"], payload: { headers } });
  }) as typeof fetch;
  const lane: LaneRequest = async (_p, type) => {
    if (type === UNATTENDED_TYPE) return { ok: true, result: allowed } as never;
    if (type === ACCOUNTS_TYPE) return { ok: true, result: [{ sub: "s", email: "me@own.example", tier: "send", status: "ok", filters: true, addedAt: 1 }] } as never;
    if (type === LEASE_TYPE) return { ok: true, result: { accessToken: "T", expiresAt: 9e15, email: "me@own.example", tier: "send" } } as never;
    return { ok: false, error: "no_handler" } as never;
  };
  const confirm = vi.fn(async () => answer);
  const tools = createGmailTools({ leases: new LeaseClient(lane), endpoints: TEST_ENDPOINTS, fetchImpl });
  const run = (name: string, p: Record<string, unknown>) =>
    tools.find((t) => t.name === name)!.execute("id", { account: "me@own.example", ...p }, undefined, undefined, { hasUI: true, ui: { confirm } });
  const filter = (from: string, over: Record<string, unknown> = {}) =>
    run("gmail_filter_create", { criteria: { from }, filterAction: { addLabelIds: ["L1"], removeLabelIds: ["INBOX"] }, ...over });
  const move = (ids: string[], add = ["L1"], remove = ["INBOX"]) => run("gmail_modify", { ids, addLabels: add, removeLabels: remove });
  return { run, filter, move, writes, confirm };
}
const refused = { code: "unattended_refused" };

describe("filters", () => {
  it("files a newsletter sender unprompted and adds the subject guard", async () => {
    const t = setup();
    await t.filter(NEWS);
    expect(t.confirm).not.toHaveBeenCalled();
    expect(t.writes).toEqual([
      { path: "settings/filters", body: { criteria: { from: NEWS, negatedQuery: GUARD_QUERY }, action: { addLabelIds: ["L1"], removeLabelIds: ["INBOX"] } } },
    ]);
  });

  it.each([
    ["no unsubscribe header", "ann@friend.example"],
    ["security mail in its history", "hi@mixed.example"],
    ["one bad sender among good ones", `${NEWS} OR hi@mixed.example`],
    ["never seen", "who@nowhere.example"],
    ["a whole domain", "shop.example"],
    ["a brand name", "Shop"],
    ["query injection", `{${NEWS} OR x@y.example}`],
    ["the account's own domain", "boss@own.example"],
  ])("refuses: %s", async (_l, from) => {
    const t = setup();
    await expect(t.filter(from)).rejects.toMatchObject(refused);
    expect(t.writes).toEqual([]);
    expect(t.confirm).not.toHaveBeenCalled();
  });

  it.each([
    ["another label", { filterAction: { addLabelIds: ["L2"], removeLabelIds: ["INBOX"] } }],
    ["two labels", { filterAction: { addLabelIds: ["L1", "L2"], removeLabelIds: ["INBOX"] } }],
    ["archive without a label", { filterAction: { removeLabelIds: ["INBOX"] } }],
    ["mark as read too", { filterAction: { addLabelIds: ["L1"], removeLabelIds: ["INBOX", "UNREAD"] } }],
    ["extra criteria", { criteria: { from: NEWS, query: "x" } }],
  ])("refuses: %s", async (_l, over) => {
    const t = setup();
    await expect(t.filter(NEWS, over)).rejects.toMatchObject(refused);
    expect(t.writes).toEqual([]);
  });
});

describe("existing mail", () => {
  it("moves mail whose sender a live filter covers (address or subdomain)", async () => {
    const t = setup();
    await t.move(["f1", "f2"]);
    expect(t.confirm).not.toHaveBeenCalled();
    expect(t.writes).toEqual([{ path: "messages/batchModify", body: { ids: ["f1", "f2"], addLabelIds: ["L1"], removeLabelIds: ["INBOX"] } }]);
  });

  it.each([["guarded subject", "f3"], ["starred", "f4"], ["no filter for the sender", "n1"], ["filter files elsewhere", "p1"], ["spoofed display name", "s1"]])(
    "refuses the whole batch and names the message: %s",
    async (_l, id) => {
      const t = setup();
      const err = await t.move(["f1", id]).catch((e) => e);
      expect(err).toMatchObject(refused);
      expect(err.message).toMatch(new RegExp(`: ${id}$`));
      expect(t.writes).toEqual([]);
    },
  );

  it.each([[["L2"], ["INBOX"]], [["L1"], []], [[], ["INBOX"]], [["L1"], ["INBOX", "UNREAD"]]])("refuses labels +%j -%j", async (add, remove) => {
    const t = setup();
    await expect(t.move(["f1"], add, remove)).rejects.toMatchObject(refused);
    expect(t.writes).toEqual([]);
  });
});

describe("everything else still asks", () => {
  it.each([[false], ["true"], [null], [{ allowed: true }]])("lane reply %j → confirm", async (reply) => {
    const t = setup(reply);
    await expect(t.filter(NEWS)).rejects.toMatchObject({ code: "denied" });
    await expect(t.move(["f1"])).rejects.toMatchObject({ code: "denied" });
    expect(t.confirm).toHaveBeenCalledTimes(2);
    expect(t.writes).toEqual([]);
  });

  it("send, trash and filter delete ask even in the opted-in automation", async () => {
    const t = setup();
    await expect(t.run("gmail_send", { to: ["a@b.co"], subject: "s", body: "b" })).rejects.toMatchObject({ code: "denied" });
    await expect(t.run("gmail_trash", { ids: ["f1"] })).rejects.toMatchObject({ code: "denied" });
    await expect(t.run("gmail_filter_delete", { id: "a" })).rejects.toMatchObject({ code: "denied" });
    expect(t.confirm).toHaveBeenCalledTimes(3);
    expect(t.writes).toEqual([]);
  });
});
