/**
 * Who may file newsletters without a prompt: ONE folder automation, named by the operator in the plugin
 * config (`newsletterFiling`). Identity comes from the host-applied `automationRun` stamp of the asking
 * session, never from its payload. Anything missing or unreadable → false (the normal confirm applies).
 * WHAT it may do is limited in `bridge/newsletter-filing.ts`. See change: add-gmail-newsletter-filing.
 */
import { realpath } from "node:fs/promises";

interface SessionLike {
  cwd?: unknown;
  automationRun?: { name?: unknown; scope?: unknown };
}

export async function mayFileNewsletters(config: unknown, session: unknown): Promise<boolean> {
  const grant = (config as { newsletterFiling?: { cwd?: unknown; automation?: unknown } } | undefined)?.newsletterFiling;
  const s = session as SessionLike | undefined;
  if (typeof grant?.cwd !== "string" || typeof grant.automation !== "string" || !grant.automation) return false;
  if (typeof s?.cwd !== "string" || s.automationRun?.scope !== "folder" || s.automationRun.name !== grant.automation) return false;
  try {
    return (await realpath(s.cwd)) === (await realpath(grant.cwd));
  } catch {
    return false;
  }
}
