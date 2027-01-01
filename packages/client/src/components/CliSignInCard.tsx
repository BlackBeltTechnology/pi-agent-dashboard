/**
 * The card that signs a command-line tool in from chat: one card, four kinds of step.
 * It opens nothing by itself, asks only for what the tool needs, and ends as one line.
 * Rules and states: `mockups/ui-plan.md` of change add-mid-turn-tool-oauth.
 */

import type { BrowserToServerMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import {
  type CliSignInEnding,
  type CliSignInGhScope,
  type CliSignInOutcome,
  type CliSignInStep,
  type CliSignInSubject,
  cliSignInEnding,
  isCliSignInTool,
} from "@blackbelt-technology/pi-dashboard-shared/cli-sign-in.js";
import { mdiCheckCircleOutline, mdiClockAlertOutline, mdiCloseCircleOutline, mdiContentCopy, mdiGithub, mdiLoading, mdiLoginVariant, mdiOpenInNew } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { t } from "../lib/i18n/i18n.js";
import { SafeLink } from "../lib/nav/safe-navigation.js";
import { type CliSignInView, rememberOpened, useCliSignIn, wasOpened } from "../lib/state/cli-sign-in-bus.js";
import { copyText } from "../lib/util/clipboard.js";
import { formatCountdown, useSecondsUntil } from "../lib/util/countdown.js";

const BUTTON = "focus-ring inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] sm:min-h-[36px] text-[13px] font-semibold rounded-md transition-colors";
const PRIMARY = `${BUTTON} bg-[var(--accent-solid)] text-white hover:brightness-110 disabled:bg-[var(--bg-tertiary)] disabled:text-[var(--text-secondary)]`;
const SECONDARY = `${BUTTON} border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)] hover:bg-[var(--bg-surface)]`;
/** Under this many seconds the time left is shown as a warning. */
const LOW_SECONDS = 120;

/** Product names, not translated. */
const PAGES = { gh: "GitHub", gcloud: "Google", "gcloud-adc": "Google", npm: "npm", wrangler: "Cloudflare" } as const;
const REMOTE_PAGES = { dropbox: "Dropbox", onedrive: "OneDrive", box: "Box", drive: "Google Drive" } as const;
const pageOf = (s: CliSignInSubject): string => (s.tool === "rclone" ? REMOTE_PAGES[s.remoteType ?? "dropbox"] : PAGES[s.tool]);
function serviceOf(s: CliSignInSubject): string {
  if (s.tool === "gcloud") return "Google Cloud";
  if (s.tool === "gcloud-adc") return t("cliSignIn.googleApps", undefined, "Google for apps");
  return s.tool === "rclone" ? t("cliSignIn.forRclone", { page: pageOf(s) }, "{page} for rclone") : pageOf(s);
}

const scopeText = (scope: CliSignInGhScope): string =>
  ({
    workflow: t("cliSignIn.scope.workflow", undefined, "change GitHub Actions"),
    gist: t("cliSignIn.scope.gist", undefined, "create gists"),
    project: t("cliSignIn.scope.project", undefined, "change projects"),
    "read:project": t("cliSignIn.scope.readProject", undefined, "read projects"),
    "read:org": t("cliSignIn.scope.readOrg", undefined, "read organizations and teams"),
    "write:org": t("cliSignIn.scope.writeOrg", undefined, "change organization membership"),
    "admin:org": t("cliSignIn.scope.adminOrg", undefined, "fully manage organizations and teams"),
    "read:packages": t("cliSignIn.scope.readPackages", undefined, "download packages"),
    "write:packages": t("cliSignIn.scope.writePackages", undefined, "publish packages"),
    "delete:packages": t("cliSignIn.scope.deletePackages", undefined, "delete packages"),
    delete_repo: t("cliSignIn.scope.deleteRepo", undefined, "delete repositories"),
  })[scope];

function endingLine(ending: CliSignInEnding, subject: CliSignInSubject, account?: string): { icon: string; tone: string; text: string } {
  const names = { service: serviceOf(subject), computer: subject.computer, account: account ?? "" };
  switch (ending) {
    case "signed_in":
      return {
        icon: mdiCheckCircleOutline,
        tone: "text-[var(--severity-success-fg)]",
        text: account
          ? t("cliSignIn.signedInAs", names, "Signed in to {service} as {account} on {computer}")
          : t("cliSignIn.signedIn", names, "Signed in to {service} on {computer}"),
      };
    case "cancelled":
      return { icon: mdiCloseCircleOutline, tone: "text-[var(--text-secondary)]", text: t("cliSignIn.cancelled", names, "{service} sign-in on {computer} cancelled") };
    case "expired":
      return { icon: mdiClockAlertOutline, tone: "text-[var(--severity-warning-fg)]", text: t("cliSignIn.expired", names, "The {service} sign-in on {computer} ran out of time.") };
    default:
      return { icon: mdiCloseCircleOutline, tone: "text-[var(--severity-error-fg)]", text: t("cliSignIn.failed", names, "{service} sign-in on {computer} failed") };
  }
}

/** How a sign-in ended. Only an expired one keeps a button. */
function EndedLine({ ending, subject, account, onSendMessage }: { ending: CliSignInEnding; subject: CliSignInSubject; account?: string; onSendMessage?: (text: string) => void }) {
  const [asked, setAsked] = useState(false);
  const { icon, tone, text } = endingLine(ending, subject, account);
  const tryAgain = (): void => {
    setAsked(true);
    const names = { service: serviceOf(subject), tool: subject.tool, computer: subject.computer };
    onSendMessage?.(t("cliSignIn.tryAgainMessage", names, "Please start the {service} sign-in ({tool}) on {computer} again. It ran out of time."));
  };
  return (
    <div role="status" data-testid="cli-sign-in-card" data-ending={ending} className="mx-4 my-1 flex flex-wrap items-center gap-2 rounded bg-[var(--bg-hover)] p-2 text-xs">
      <Icon path={icon} size={0.6} className={`shrink-0 ${tone}`} aria-hidden="true" />
      <span className="min-w-0 break-words text-[var(--text-primary)]">{text}</span>
      {ending === "expired" && onSendMessage && !asked ? (
        <button type="button" data-testid="cli-sign-in-again" onClick={tryAgain} className={SECONDARY}>
          {t("cliSignIn.tryAgain", undefined, "Try again")}
        </button>
      ) : null}
    </div>
  );
}

const strong = (text: string): ReactNode => <strong className="font-semibold text-[var(--text-primary)]">{text}</strong>;

/** Who asks, on which computer, and what the user allows by approving. */
function Explanation({ subject, step }: { subject: CliSignInSubject; step: CliSignInStep }) {
  const { computer } = subject;
  return (
    <div className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
      <p className="m-0 break-words">
        {t("cliSignIn.needs", { service: serviceOf(subject) }, "The agent needs {service} on")} {strong(computer)}.{" "}
        {step.account
          ? t("cliSignIn.approveWith", { account: step.account }, "Approve with {account}.")
          : t("cliSignIn.approveWithAny", undefined, "Approve with the account it should use.")}
      </p>
      {step.scopes?.length ? (
        <p className="m-0" data-testid="cli-sign-in-scopes">
          {t("cliSignIn.asksFor", undefined, "It asks for:")} {strong(step.scopes.map((s) => `${s} (${scopeText(s)})`).join(", "))}
        </p>
      ) : null}
      {subject.tool === "gcloud-adc" ? (
        <p className="m-0 font-semibold text-[var(--severity-warning-fg)]" data-testid="cli-sign-in-shared">
          {t("cliSignIn.replacesShared", { computer }, "This replaces the Google login that apps on {computer} share.")}
        </p>
      ) : null}
    </div>
  );
}

function errorText(step: CliSignInStep, page: string): string | undefined {
  switch (step.error) {
    case "refused-code":
      return [
        t("cliSignIn.refusedCode", { page }, "{page} refused this code. Open {page} again to get a new one."),
        ...(step.account ? [t("cliSignIn.otherAccount", { account: step.account }, "Another account than {account} may have been used.")] : []),
      ].join(" ");
    case "wrong-address":
      return t("cliSignIn.wrongAddress", { page }, "That isn't the address {page} sent you to. Copy the whole address, starting with http://localhost.");
    case "not-sent":
      return t("cliSignIn.notSent", undefined, "Not sent. Try again when the session is back.");
    default:
      return undefined;
  }
}

/** The field for what comes back from the provider's page. What is typed stays in this component. */
function ReturnField({ step, subject, error, onSubmit }: { step: CliSignInStep; subject: CliSignInSubject; error?: string; onSubmit: (value: string) => void }) {
  const [value, setValue] = useState("");
  const id = useId();
  const address = step.kind === "pasted-address";
  const described = [address ? `${id}-help` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ");
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (!value.trim()) return;
    onSubmit(value.trim());
    setValue("");
  };
  return (
    <form className="flex flex-col gap-1.5" onSubmit={submit}>
      {address ? (
        <p id={`${id}-help`} className="m-0 break-words text-xs text-[var(--text-secondary)]">
          {t(
            "cliSignIn.addressHelp",
            { computer: subject.computer },
            "On {computer} this finishes by itself. On another device the last page won't load. That's expected: copy its address and paste it here.",
          )}
        </p>
      ) : null}
      <label htmlFor={id} className="text-xs font-semibold text-[var(--text-primary)]">
        {address ? t("cliSignIn.addressLabel", undefined, "Address of the last page") : t("cliSignIn.codeLabel", { page: pageOf(subject) }, "Code from {page}")}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={id}
          data-testid="cli-sign-in-value"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder={address ? "http://localhost:…" : undefined}
          aria-invalid={error !== undefined}
          aria-describedby={described || undefined}
          className="focus-ring min-h-[44px] min-w-0 flex-1 basis-48 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-2 font-mono text-base text-[var(--text-primary)] sm:min-h-[36px] sm:text-xs"
        />
        <button type="submit" data-testid="cli-sign-in-submit" disabled={!value.trim()} className={PRIMARY}>
          {t("cliSignIn.continue", undefined, "Continue")}
        </button>
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="m-0 break-words text-xs text-[var(--severity-error-fg)]">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function statusText(step: CliSignInStep, page: string, copied: boolean | undefined, sent: boolean): string {
  if (sent) return t("cliSignIn.finishing", undefined, "Finishing sign-in…");
  if (step.kind === "timed-out") return t("cliSignIn.timedOut", undefined, "Time ran out.");
  if (copied === true) return t("cliSignIn.copied", { page }, "Code copied. Paste it on {page}'s page.");
  if (copied === false) return t("cliSignIn.copyFailed", { page }, "Couldn't copy. Type the code on {page}'s page.");
  return t("cliSignIn.waiting", { page }, "Waiting for you to approve on {page}.");
}

/** The one-time code; it can also be selected by hand. */
function CodeToType({ code, onCopy }: { code: string; onCopy: () => void }) {
  return (
    <div className="flex items-center gap-1">
      <code data-testid="cli-sign-in-code" className="select-all font-mono text-2xl font-bold tracking-wider text-[var(--text-primary)]">{code}</code>
      <button
        type="button"
        data-testid="cli-sign-in-copy"
        onClick={onCopy}
        aria-label={t("cliSignIn.copyCode", undefined, "Copy code")}
        title={t("cliSignIn.copyCode", undefined, "Copy code")}
        className="focus-ring inline-flex size-11 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] sm:size-9"
      >
        <Icon path={mdiContentCopy} size={0.65} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Whether a message never left this browser; an older `send` says nothing. */
const rejected = (verdict: unknown): boolean => (verdict as { status?: string } | undefined)?.status === "rejected";

type Send = (msg: BrowserToServerMessage) => unknown;
type Waiting = CliSignInView & { step: CliSignInStep };

function WaitingCard({ sessionId, view, send }: { sessionId: string; view: Waiting; send: Send }) {
  const { step: current, subject, requestId } = view;
  const ids = { sessionId, requestId };
  const [openedLink, setOpenedLink] = useState<string>();
  const [copied, setCopied] = useState<boolean>();
  /** The step object that was answered; every message of the server brings a new one. */
  const [answered, setAnswered] = useState<CliSignInStep>();
  const [unsent, setUnsent] = useState<CliSignInStep>();
  const left = useSecondsUntil(view.endsAt) ?? 0;

  const step: CliSignInStep = unsent === current ? { ...current, error: "not-sent" } : current;
  const page = pageOf(subject);
  const link = step.link;
  const opened = link !== undefined && (openedLink === link || wasOpened(requestId, link));
  const sent = answered === current;
  const returns = step.kind === "pasted-code" || step.kind === "pasted-address";
  const error = errorText(step, page);

  const say = (msg: BrowserToServerMessage): void => {
    const failed = rejected(send(msg));
    setUnsent(failed ? current : undefined);
    setAnswered(failed || msg.type === "cli_sign_in_cancel" ? undefined : current);
  };
  const copy = (): void => void copyText(step.code ?? "").then(setCopied, () => setCopied(false));
  const open = (): void => {
    if (!link) return;
    rememberOpened(requestId, link);
    setOpenedLink(link);
    if (step.kind === "code") copy();
  };
  const openLabel = (): string => {
    if (opened || step.error === "refused-code") return t("cliSignIn.openAgain", { page }, "Open {page} again");
    return step.kind === "code" ? t("cliSignIn.copyAndOpen", { page }, "Copy code and open {page}") : t("cliSignIn.open", { page }, "Open {page}");
  };
  const title = step.scopes?.length
    ? t("cliSignIn.allowMore", { service: serviceOf(subject) }, "Allow more on {service}")
    : t("cliSignIn.title", { service: serviceOf(subject) }, "Sign in to {service}");

  return (
    <section aria-label={title} data-testid="cli-sign-in-card" data-kind={step.kind} className="mx-4 my-2 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-hover)] p-3">
      <div className="mb-1 flex items-center gap-2">
        <Icon path={subject.tool === "gh" ? mdiGithub : mdiLoginVariant} size={0.7} className="shrink-0 text-[var(--text-primary)]" aria-hidden="true" />
        <span className="text-sm font-medium text-[var(--text-primary)]">{title}</span>
      </div>
      <div className="ml-6 flex flex-col gap-3">
        <Explanation subject={subject} step={step} />
        {step.code ? <CodeToType code={step.code} onCopy={copy} /> : null}
        <div className="flex flex-wrap gap-2">
          {link ? (
            <SafeLink href={link} target="_blank" data-testid="cli-sign-in-open" onClick={open} className={opened ? SECONDARY : PRIMARY}>
              {openLabel()} <Icon path={mdiOpenInNew} size={0.55} aria-hidden="true" />
            </SafeLink>
          ) : (
            <button type="button" data-testid="cli-sign-in-renew" disabled={sent} onClick={() => say({ type: "cli_sign_in_renew", ...ids, step: step.step })} className={PRIMARY}>
              {t("cliSignIn.renew", undefined, "Get a new link")}
            </button>
          )}
          <button type="button" data-testid="cli-sign-in-cancel" onClick={() => say({ type: "cli_sign_in_cancel", ...ids })} className={SECONDARY}>
            {t("common.cancel", undefined, "Cancel")}
          </button>
        </div>
        {returns && (opened || error) && !sent ? (
          <ReturnField key={step.step} step={step} subject={subject} error={error} onSubmit={(value) => say({ type: "cli_sign_in_response", ...ids, step: step.step, value })} />
        ) : null}
        {!returns && error ? (
          <p role="alert" className="m-0 text-xs text-[var(--severity-error-fg)]">{error}</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-[var(--text-secondary)]">
          <Icon path={mdiLoading} size={0.5} className="shrink-0 motion-safe:animate-spin" aria-hidden="true" />
          <span role="status" data-testid="cli-sign-in-status">{statusText(step, page, step.kind === "code" ? copied : undefined, sent)}</span>
          <span data-testid="cli-sign-in-left" className={`tabular-nums ${left < LOW_SECONDS ? "font-semibold text-[var(--severity-warning-fg)]" : ""}`}>
            {t("cliSignIn.left", { time: formatCountdown(left) }, "{time} left")}
          </span>
        </div>
      </div>
    </section>
  );
}

/** Endings that had a card; the others stay ordinary tool rows. */
const CARD_OUTCOMES: readonly unknown[] = ["signed_in", "cancelled", "aborted", "expired", "failed"];

/** The last line of a finished call, read from what the agent got. */
function endedFromResult(args: Record<string, unknown> | undefined, result: string | undefined): (Pick<CliSignInView, "subject" | "account"> & { ending: CliSignInEnding }) | undefined {
  try {
    const r = JSON.parse(result ?? "") as { outcome?: CliSignInOutcome; account?: string; computer?: string; remoteType?: CliSignInSubject["remoteType"] };
    if (!isCliSignInTool(args?.tool) || !r.outcome || !CARD_OUTCOMES.includes(r.outcome) || !r.computer) return undefined;
    const subject = { tool: args.tool, computer: r.computer, ...(r.remoteType ? { remoteType: r.remoteType } : {}) };
    return { subject, ending: cliSignInEnding(r.outcome), ...(r.account ? { account: r.account } : {}) };
  } catch {
    return undefined;
  }
}

export interface CliSignInRowProps {
  sessionId?: string;
  toolCallId?: string;
  running: boolean;
  args?: Record<string, unknown>;
  result?: string;
  send?: Send;
  /** Sends the agent a chat message; without it an expired sign-in has no button. */
  onSendMessage?: (text: string) => void;
  /** The ordinary tool row, shown while there is no card. */
  children: ReactNode;
}

/** One `cli_sign_in` call in the transcript: the card while it waits, one line afterwards. */
export function CliSignInRow({ sessionId, toolCallId, running, args, result, send, onSendMessage, children }: CliSignInRowProps) {
  const current = useCliSignIn(running ? sessionId : undefined);
  const callId = current?.subject.callId;
  const view = callId === undefined || callId === toolCallId ? current : undefined;
  const ended = running ? (view?.ending ? { ...view, ending: view.ending } : undefined) : endedFromResult(args, result);
  if (ended) return <EndedLine ending={ended.ending} subject={ended.subject} account={ended.account} onSendMessage={onSendMessage} />;
  if (view?.step && sessionId && send) return <WaitingCard key={view.requestId} sessionId={sessionId} view={view as Waiting} send={send} />;
  return children;
}
