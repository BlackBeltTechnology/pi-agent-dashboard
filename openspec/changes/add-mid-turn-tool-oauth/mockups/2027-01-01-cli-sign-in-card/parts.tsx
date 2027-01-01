// Command-line sign-in card parts. Real: ToolBurstGroup (the failed command), CommandInput (composer).
// Mock-only: the sign-in card, which has no renderer yet. The provider is simulated by a timer; no page opens.
import { CommandInput } from "@app/components/chat/CommandInput.tsx";
import { ToolBurstGroup } from "@app/components/chat/ToolBurstGroup.tsx";
import type { ChatMessage } from "@app/lib/chat/event-reducer.ts";
import { DisplayPrefsProvider } from "@app/lib/state/DisplayPrefsContext.tsx";
import { DISPLAY_PRESETS } from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import { mdiCheckCircleOutline, mdiClockAlertOutline, mdiCloseCircleOutline, mdiContentCopy, mdiGithub, mdiLoading, mdiLoginVariant, mdiOpenInNew } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, Issue } from "mock-site/kit";
import { type ReactNode, useEffect, useState } from "react";

export const CWD = "/Users/dana/work/web-app";
const HOST = "studio-mac";
const CODE = "8F4K-2QJT";
const T0 = Date.parse("2027-01-01T10:00:00Z");
const noop = () => {};

export type Phase = "waiting" | "copied" | "copy-failed" | "low" | "opened" | "refused" | "checking" | "signed-in" | "cancelled" | "expired" | "failed";
export type Tool = "gh" | "gh-scopes" | "npm" | "gcloud" | "rclone" | "wrangler";

interface ToolText {
  /** code: show a code. link: open only. paste: a code comes back. address: the browser's last address comes back. */
  kind: "code" | "link" | "paste" | "address";
  service: string; page: string; link: string; command: string; error: string; done: string; result: string; signedIn: string;
  ask?: string;
}
export const TOOLS: Record<Tool, ToolText> = {
  gh: { kind: "code", service: "GitHub", page: "GitHub", link: "https://github.com/login/device", command: "gh pr create --fill", error: "To get started with GitHub CLI, please run:  gh auth login", done: "The pull request is open: #42.", result: "https://github.com/dana-k/web-app/pull/42", signedIn: "dana-k" },
  "gh-scopes": { kind: "code", service: "GitHub", page: "GitHub", link: "https://github.com/login/device", command: "git push origin main", error: "refusing to allow an OAuth App to create or update workflow without `workflow` scope", done: "The workflow is pushed.", result: "main -> main", signedIn: "dana-k", ask: "workflow (change GitHub Actions)" },
  npm: { kind: "link", service: "npm", page: "npm", link: "https://www.npmjs.com/login", command: "npm whoami", error: "npm error code ENEEDAUTH", done: "npm is ready.", result: "dana-k", signedIn: "dana-k" },
  gcloud: { kind: "paste", service: "Google Cloud", page: "Google", link: "https://accounts.google.com/o/oauth2/auth", command: "gcloud run services list", error: "There was a problem refreshing your current auth tokens", done: "Two services are running.", result: "api  web", signedIn: "dana@northwind.dev" },
  rclone: { kind: "address", service: "Dropbox for rclone", page: "Dropbox", link: "https://www.dropbox.com/oauth2/authorize", command: "rclone lsd backup:", error: "couldn't fetch token: invalid_grant", done: "The backup folder is readable again.", result: "photos  documents", signedIn: "backup" },
  wrangler: { kind: "address", service: "Cloudflare", page: "Cloudflare", link: "https://dash.cloudflare.com/oauth2/auth", command: "npx wrangler deploy", error: "You are not logged in", done: "The site is deployed.", result: "Deployed", signedIn: "dana@northwind.dev" },
};

const PRIMARY = "focus-ring inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] sm:min-h-[36px] text-[13px] font-semibold rounded-md transition-colors bg-[var(--accent-solid)] text-white hover:brightness-110 disabled:bg-[var(--bg-tertiary)] disabled:text-[var(--text-secondary)]";
const SECONDARY = "focus-ring inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] sm:min-h-[36px] text-[13px] font-semibold rounded-md transition-colors border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)] hover:bg-[var(--bg-surface)]";

const ending = (phase: Phase, t: ToolText): { icon: string; tone: string; text: string } | undefined => ({
  "signed-in": { icon: mdiCheckCircleOutline, tone: "text-[var(--severity-success-fg)]", text: `Signed in to ${t.service} as ${t.signedIn} on ${HOST}` },
  cancelled: { icon: mdiCloseCircleOutline, tone: "text-[var(--text-secondary)]", text: `${t.service} sign-in cancelled` },
  expired: { icon: mdiClockAlertOutline, tone: "text-[var(--severity-warning-fg)]", text: `The ${t.service} sign-in expired. Ask the agent to sign in again.` },
  failed: { icon: mdiCloseCircleOutline, tone: "text-[var(--severity-error-fg)]", text: `${t.service} sign-in failed: ${HOST} could not reach ${new URL(t.link).host}` },
} as Partial<Record<Phase, { icon: string; tone: string; text: string }>>)[phase];

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

interface CardProps { phase: Phase; tool: Tool; ring?: boolean; onOpen: () => void; onCopy: () => void; onSubmit: () => void; onCancel: () => void }

export function SignInCard({ phase, tool, ring, onOpen, onCopy, onSubmit, onCancel }: CardProps) {
  const t = TOOLS[tool];
  const [left, setLeft] = useState(phase === "low" ? 95 : 892);
  const [value, setValue] = useState("");
  const end = ending(phase, t);
  useEffect(() => {
    if (end) return;
    const timer = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [!end]);
  const mark = (n: number, tip: string, node: ReactNode) => (ring ? <Fix n={n} tip={tip}>{node}</Fix> : node);

  if (end) {
    return (
      <div role="status" data-testid="gh-card" data-phase={phase} className="mx-4 my-1 flex items-center gap-2 rounded bg-[var(--bg-hover)] p-2 text-xs">
        <Icon path={end.icon} size={0.6} className={`shrink-0 ${end.tone}`} aria-hidden="true" />
        <span className="text-[var(--text-primary)]">{end.text}</span>
      </div>
    );
  }

  const opened = phase !== "waiting" && phase !== "low";
  const field = t.kind === "paste" || t.kind === "address";
  const status: Partial<Record<Phase, string>> = {
    copied: `Code copied. Paste it on ${t.page}'s page.`,
    "copy-failed": `Couldn't copy. Type the code on ${t.page}'s page.`,
    checking: "Finishing sign-in…",
  };
  const label = t.kind === "paste" ? `Code from ${t.page}` : "Address of the last page";
  return (
    <section aria-label={`Sign in to ${t.service}`} data-testid="gh-card" data-phase={phase} className="mx-4 my-2 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-hover)] p-3">
      <div className="mb-1 flex items-center gap-2">
        <Icon path={t.service === "GitHub" ? mdiGithub : mdiLoginVariant} size={0.7} className="shrink-0 text-[var(--text-primary)]" aria-hidden="true" />
        <span className="text-sm font-medium text-[var(--text-primary)]">{t.ask ? `Allow more on ${t.service}` : `Sign in to ${t.service}`}</span>
      </div>
      <div className="ml-6 flex flex-col gap-3">
        {mark(1, "Says who asks and which computer", (
          <p className="m-0 text-xs text-[var(--text-secondary)]">
            The agent needs {t.service} on <strong className="font-semibold text-[var(--text-primary)]">{HOST}</strong>.{" "}
            {t.ask ? <>It asks for: <strong className="font-semibold text-[var(--text-primary)]">{t.ask}</strong>.</> : "Approve with the account it should use."}
          </p>
        ))}
        {t.kind === "code" ? (
          <div className="flex items-center gap-1">
            <code data-testid="gh-code" className="select-all font-mono text-2xl font-bold tracking-wider text-[var(--text-primary)]">{CODE}</code>
            <button type="button" data-testid="gh-copy" onClick={onCopy} aria-label="Copy code" title="Copy code"
              className="focus-ring inline-flex size-11 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] sm:size-9">
              <Icon path={mdiContentCopy} size={0.65} aria-hidden="true" />
            </button>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {mark(2, "One button for the next step", (
            <a href={t.link} target="_blank" rel="noopener noreferrer" data-testid="gh-open"
              onClick={(e) => { e.preventDefault(); onOpen(); }} className={opened ? SECONDARY : PRIMARY}>
              {opened ? `Open ${t.page} again` : t.kind === "code" ? `Copy code and open ${t.page}` : `Open ${t.page}`} <Icon path={mdiOpenInNew} size={0.55} aria-hidden="true" />
            </a>
          ))}
          <button type="button" data-testid="gh-cancel" onClick={onCancel} className={SECONDARY}>Cancel</button>
        </div>
        {field && opened && phase !== "checking" ? (
          <form className="flex flex-col gap-1.5" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
            {t.kind === "address" ? (
              <p id="gh-help" className="m-0 text-xs text-[var(--text-secondary)]">
                On {HOST} this finishes by itself. On another device the last page won't load. That's expected: copy its address and paste it here.
              </p>
            ) : null}
            <label htmlFor="gh-value" className="text-xs font-semibold text-[var(--text-primary)]">{label}</label>
            <div className="flex flex-wrap gap-2">
              <input id="gh-value" data-testid="gh-value" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" spellCheck={false}
                placeholder={t.kind === "address" ? "http://localhost:…" : undefined} aria-invalid={phase === "refused"} aria-describedby={phase === "refused" ? "gh-error" : t.kind === "address" ? "gh-help" : undefined}
                className="focus-ring min-h-[44px] min-w-0 flex-1 basis-48 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-2 font-mono text-base text-[var(--text-primary)] sm:min-h-[36px] sm:text-xs" />
              <button type="submit" data-testid="gh-submit" disabled={!value.trim()} className={PRIMARY}>Continue</button>
            </div>
            {phase === "refused" ? (
              <p id="gh-error" role="alert" className="m-0 text-xs text-[var(--severity-error-fg)]">
                {t.kind === "address" ? `That isn't the address ${t.page} sent you to. Copy the whole address, starting with http://localhost.` : `${t.page} refused this code. Open ${t.page} again to get a new one.`}
              </p>
            ) : null}
          </form>
        ) : null}
        {mark(3, "What happens now, and time left", (
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-[var(--text-secondary)]">
            <Icon path={mdiLoading} size={0.5} className="shrink-0 motion-safe:animate-spin" aria-hidden="true" />
            <span role="status" data-testid="gh-status">{status[phase] ?? `Waiting for you to approve on ${t.page}.`}</span>
            <span className={`tabular-nums ${left < 120 ? "font-semibold text-[var(--severity-warning-fg)]" : ""}`}>{clock(left)} left</span>
          </div>
        ))}
      </div>
    </section>
  );
}

const call = (id: string, command: string, result: string, toolStatus: "complete" | "error"): ChatMessage =>
  ({ id, role: "toolResult", content: "", toolName: "bash", toolCallId: id, args: { command }, result, toolStatus, timestamp: T0, startedAt: T0, duration: 400 }) as ChatMessage;
const Call = ({ m }: { m: ChatMessage }) => <ToolBurstGroup burst={{ type: "burst", id: m.id, items: [m] }} toolContext={{ cwd: CWD, sessionId: "s1" }} />;
const Say = ({ children }: { children: ReactNode }) => <p className="mx-4 my-0 text-sm leading-relaxed text-[var(--text-primary)]">{children}</p>;

export interface SignInChatProps { today?: boolean; tool?: Tool; phase?: Phase; ring?: boolean; height?: string }

/** Chat column of one session: the failed command, then today's dead end or the proposed card. */
export function SignInChat({ today, tool = "gh", phase: p0 = "waiting", ring, height = "h-[560px]" }: SignInChatProps) {
  const t = TOOLS[tool];
  const [phase, setPhase] = useState<Phase>(p0);
  const [auto, setAuto] = useState(false);
  const [draft, setDraft] = useState("");
  useEffect(() => {
    if (!auto) return;
    const timer = setTimeout(() => setPhase("signed-in"), phase === "checking" ? 1200 : 2500);
    return () => clearTimeout(timer);
  }, [auto, phase]);
  const pasteKind = t.kind === "paste" || t.kind === "address";

  return (
    <DisplayPrefsProvider value={{ global: DISPLAY_PRESETS.standard, getSessionOverride: () => undefined }}>
      <div className={`flex ${height} flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]`}>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto py-4">
          <Call m={call("c1", t.command, t.error, "error")} />
          {today ? (
            <Issue n={1} tip="User must leave chat for a terminal" block>
              <Say>GitHub's command-line tool isn't signed in. Please run <code>gh auth login</code> in a terminal on {HOST}, then tell me when you're done.</Say>
            </Issue>
          ) : (
            <>
              <SignInCard phase={phase} tool={tool} ring={ring} onCancel={() => setPhase("cancelled")} onCopy={() => setPhase("copied")}
                onOpen={() => { setPhase(t.kind === "code" ? "copied" : "opened"); setAuto(!pasteKind); }}
                onSubmit={() => { setPhase("checking"); setAuto(true); }} />
              {phase === "signed-in" ? (<><Call m={call("c2", t.command, t.result, "complete")} /><Say>Signed in. {t.done}</Say></>) : null}
              {phase === "cancelled" ? <Say>No problem, I stopped there. Nothing was changed.</Say> : null}
            </>
          )}
        </div>
        <CommandInput commands={[]} onSend={noop} draft={draft} onDraftChange={setDraft} sessionId="s1"
          sessionStatus={!today && !ending(phase, t) ? "streaming" : "idle"}
          onAbort={noop} model="anthropic/claude-sonnet-4-5" onSelectModel={noop} thinkingLevel="medium" currentCwd={CWD} />
      </div>
    </DisplayPrefsProvider>
  );
}
