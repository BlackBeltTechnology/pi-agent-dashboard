/**
 * Command-line sign-in from chat: what the bridge, the server relay and the
 * browser card agree on. Browser-safe, no I/O.
 *
 * Nothing here ever holds a token. A pasted code or address travels only in
 * `cli_sign_in_response`.
 *
 * See change: add-mid-turn-tool-oauth.
 */

/** Advertised in `dashboard_identity.features`; without it the tool answers `unanswerable` and sends nothing. */
export const CLI_SIGN_IN_FEATURE = "cli-sign-in";

export const CLI_SIGN_IN_TOOLS = ["gh", "gcloud", "gcloud-adc", "npm", "rclone", "wrangler"] as const;
export type CliSignInTool = (typeof CLI_SIGN_IN_TOOLS)[number];

/** Remote types `rclone` can renew. */
export const CLI_SIGN_IN_REMOTE_TYPES = ["dropbox", "onedrive", "box", "drive"] as const;
export type CliSignInRemoteType = (typeof CLI_SIGN_IN_REMOTE_TYPES)[number];

/** The only GitHub access an agent may ask for (D1). */
export const CLI_SIGN_IN_GH_SCOPES = [
  "workflow",
  "gist",
  "project",
  "read:project",
  "read:org",
  "write:org",
  "admin:org",
  "read:packages",
  "write:packages",
  "delete:packages",
  "delete_repo",
] as const;
export type CliSignInGhScope = (typeof CLI_SIGN_IN_GH_SCOPES)[number];

/** `timed-out`: the tool gave up, no link; only the user can ask for a new one (D9). */
export type CliSignInKind = "code" | "link" | "pasted-code" | "pasted-address" | "timed-out";

/** Why the step before this one did not finish the sign-in. */
export type CliSignInStepError = "refused-code" | "wrong-address" | "not-sent";

export type CliSignInOutcome =
  | "signed_in"
  | "already_signed_in"
  | "token_in_environment"
  | "tool_missing"
  | "in_progress"
  | "unanswerable"
  | "refused"
  | "cancelled"
  | "aborted"
  | "expired"
  | "start_timeout"
  | "unexpected_output"
  | "port_in_use"
  | "failed";

/** What the card's last line says; every other outcome folds into one of these. */
export type CliSignInEnding = "signed_in" | "cancelled" | "expired" | "failed";

export function cliSignInEnding(outcome: CliSignInOutcome): CliSignInEnding {
  if (outcome === "signed_in" || outcome === "expired") return outcome;
  return outcome === "cancelled" || outcome === "aborted" ? "cancelled" : "failed";
}

/** Names the sign-in on the card: sent with `open`, kept for browsers that connect later. */
export interface CliSignInSubject {
  tool: CliSignInTool;
  /** Name of the computer the login runs on. */
  computer: string;
  /** `rclone` only. */
  remoteType?: CliSignInRemoteType;
  /** The agent's tool call: a step or an ending is never shown on another one. */
  callId?: string;
}

/** One step of a sign-in, as shown on the card. */
export interface CliSignInStep {
  /** Counts up from 1 within a sign-in; an answer names the step it belongs to. */
  step: number;
  kind: CliSignInKind;
  /** Absent for `timed-out`. */
  link?: string;
  /** `code` only: the one-time code to type on the provider's page. */
  code?: string;
  /** Extra GitHub access the agent asked for. */
  scopes?: CliSignInGhScope[];
  /** The Google account the agent named. */
  account?: string;
  error?: CliSignInStepError;
  /** Time left when the message was sent, in ms: clocks of two computers may differ. */
  remainingMs: number;
}

/** A client must say it can show the card within this window (D4). */
export const CLI_SIGN_IN_ABLE_DEADLINE_MS = 2_000;
/** How long a login waits for the server, and a card for its session. */
export const CLI_SIGN_IN_LOST_MS = 60_000;
export const CLI_SIGN_IN_TOTAL_MS = 15 * 60_000;
/** How long the server remembers how a sign-in ended. */
export const CLI_SIGN_IN_KEEP_ENDED_MS = 15 * 60_000;
export const CLI_SIGN_IN_MAX_VALUE_LENGTH = 4_096;

const HOSTS: Record<Exclude<CliSignInTool, "rclone" | "gh">, string> = {
  gcloud: "accounts.google.com",
  "gcloud-adc": "accounts.google.com",
  npm: "www.npmjs.com",
  wrangler: "dash.cloudflare.com",
};

const REMOTE_HOSTS: Record<CliSignInRemoteType, string> = {
  dropbox: "www.dropbox.com",
  onedrive: "login.microsoftonline.com",
  box: "account.box.com",
  drive: "accounts.google.com",
};

export const CLI_SIGN_IN_GH_LINK = "https://github.com/login/device";

/** D5: https, default port, no user info, and the tool's own provider. Checked by the bridge and again by the server. */
export function isAllowedSignInLink(tool: CliSignInTool, link: unknown, remoteType?: CliSignInRemoteType): boolean {
  if (typeof link !== "string" || link.length > 8_192) return false;
  if (tool === "gh") return link === CLI_SIGN_IN_GH_LINK;
  const host = tool === "rclone" ? remoteType && REMOTE_HOSTS[remoteType] : HOSTS[tool];
  if (!host) return false;
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return false;
  }
  return url.protocol === "https:" && url.host === host && url.username === "" && url.password === "";
}

export const isCliSignInTool = (v: unknown): v is CliSignInTool => (CLI_SIGN_IN_TOOLS as readonly unknown[]).includes(v);
export const isCliSignInRemoteType = (v: unknown): v is CliSignInRemoteType =>
  (CLI_SIGN_IN_REMOTE_TYPES as readonly unknown[]).includes(v);

/** GitHub folds narrower access into broader, and lists only the broader one. */
const COVERED_BY: Partial<Record<CliSignInGhScope, readonly string[]>> = {
  "read:org": ["write:org", "admin:org"],
  "write:org": ["admin:org"],
  "read:project": ["project"],
  "read:packages": ["write:packages"],
};

export function ghScopesCovered(held: readonly string[], wanted: readonly CliSignInGhScope[]): boolean {
  return wanted.every((s) => held.includes(s) || (COVERED_BY[s] ?? []).some((broader) => held.includes(broader)));
}
