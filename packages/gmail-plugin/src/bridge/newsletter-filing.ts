/**
 * What the opted-in automation may do without a prompt (config `newsletterFiling`, `server/unattended.ts`):
 * file newsletters, i.e. add ONE `Newsletters/…` label and remove INBOX. The rules are enforced here because
 * the agent reads attacker-controlled mail. A refusal throws instead of prompting: nobody is there to answer.
 * See change: add-gmail-newsletter-filing.
 */
import { type GmailApi, header } from "./gmail-api.js";
import { GmailToolError } from "./lease-client.js";

const LABEL_PREFIX = "Newsletters/";
const MAX_SENDERS = 20;
const FULL_ADDRESS = /^[^\s@"'(){}<>*,:]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;

/** Subject terms of account, security and billing mail: such mail stays in the inbox. */
const GUARD_TERMS = [
  "security", "password", "verify", "breach", "incident", "invoice", "receipt", "payment", "suspended", "expired",
  "deprecation", "action required", "your order", "jelszó", "számla", "számlád", "biztonsági", "rendelésed", "fizetés",
];
export const GUARD_QUERY = `subject:(${GUARD_TERMS.map((t) => (t.includes(" ") ? `"${t}"` : t)).join(" OR ")})`;

const refuse = (why: string) => new GmailToolError("unattended_refused", `unattended_refused: ${why}`);

/** The target label id, when the change is exactly "add one Newsletters/ label, remove INBOX". */
async function targetLabel(api: GmailApi, add: string[] = [], remove: string[] = []): Promise<string> {
  const name = add.length === 1 ? (await api.labels()).labels?.find((l) => l.id === add[0])?.name : undefined;
  if (!name?.startsWith(LABEL_PREFIX) || remove.length !== 1 || remove[0] !== "INBOX") {
    throw refuse(`only "add one ${LABEL_PREFIX}… label and remove INBOX" is allowed`);
  }
  return add[0] as string;
}

const terms = (from: unknown): string[] => (typeof from === "string" ? from.split(/\s+OR\s+/).map((t) => t.trim().toLowerCase()) : []);

/** A newsletter sender: has mail, the newest one can be unsubscribed from, and none was account or billing mail. */
async function assertNewsletterSender(api: GmailApi, address: string): Promise<void> {
  const newest = (await api.list(`from:${address}`, 1)).messages?.[0];
  if (!newest) throw refuse(`${address} has no mail to judge it by`);
  const m = await api.getMessage(newest.id, "metadata", ["List-Unsubscribe"]);
  if (!header(m.payload, "List-Unsubscribe")) throw refuse(`${address} has no List-Unsubscribe header; leave it in the inbox`);
  if ((await api.list(`from:${address} ${GUARD_QUERY}`, 1)).messages?.length) {
    throw refuse(`${address} has also sent account, security or billing mail; leave it in the inbox`);
  }
}

/** Validate an unattended filter; returns the criteria to create, with the subject guard added. */
export async function checkFilter(
  api: GmailApi,
  own: string,
  criteria: Record<string, unknown>,
  action: { addLabelIds?: string[]; removeLabelIds?: string[] },
): Promise<Record<string, string>> {
  await targetLabel(api, action.addLabelIds, action.removeLabelIds);
  const senders = terms(criteria.from);
  if (Object.keys(criteria).length !== 1 || !senders.length || senders.length > MAX_SENDERS || !senders.every((s) => FULL_ADDRESS.test(s))) {
    throw refuse(`criteria must be only \`from\`: 1–${MAX_SENDERS} full addresses joined with " OR " (the subject guard is added for you)`);
  }
  const ownDomain = own.toLowerCase().split("@")[1];
  if (senders.some((s) => s.split("@")[1] === ownDomain)) throw refuse("a sender at the account's own domain");
  for (const s of senders) await assertNewsletterSender(api, s);
  return { from: senders.join(" OR "), negatedQuery: GUARD_QUERY };
}

function covered(from: string, senders: string[]): boolean {
  const address = (/<([^<>]+)>\s*$/.exec(from)?.[1] ?? from).trim().toLowerCase();
  const domain = address.split("@")[1] ?? "";
  return senders.some((s) => (s.includes("@") ? s === address : domain === s || domain.endsWith(`.${s}`)));
}

/** Existing mail may move only where a live filter already files its sender. */
export async function checkMessages(api: GmailApi, ids: string[], add: string[], remove: string[]): Promise<void> {
  const label = await targetLabel(api, add, remove);
  const senders = ((await api.listFilters()).filter ?? [])
    .filter((f) => f.action?.addLabelIds?.includes(label) && f.action.removeLabelIds?.includes("INBOX"))
    .flatMap((f) => terms(f.criteria?.from))
    .filter((t) => /^[^\s"]+\.[^\s"]+$/.test(t));
  const bad: string[] = [];
  for (let i = 0; i < ids.length; i += 10) {
    const batch = await Promise.all(ids.slice(i, i + 10).map((id) => api.getMessage(id, "metadata", ["From", "Subject"])));
    for (const m of batch) {
      const subject = (header(m.payload, "Subject") ?? "").toLowerCase();
      const ok =
        covered(header(m.payload, "From") ?? "", senders) && !m.labelIds?.includes("STARRED") && !GUARD_TERMS.some((t) => subject.includes(t));
      if (!ok) bad.push(m.id);
    }
  }
  if (bad.length) throw refuse(`nothing moved; leave these in the inbox and retry without them (no filter for the sender, starred, or a guarded subject): ${bad.join(", ")}`);
}
