// Settings › Workspace › Sessions: six plain sections instead of 13 stacked ones.
// Current = the REAL SettingsPanel "sessions" (New session defaults, Session list, Lifecycle & recovery, Session memory, Worktrees, Retry, Push, Focus).
// Proposed = shared next shell: New sessions · Session list · Worktrees · Reliability · Notifications · Advanced.
// Audit: F7 (Default model lives in 4 places), F11 (jargon: "ask_user", "+Session register timeout", "V8 heap"), F6 (long flat page).
//
// Feature map (Sessions page today -> proposed):
//   Default model + thinking level (defaultModel, defaultThinkingLevel) -> New sessions › READ-ONLY link row "Default model: claude-sonnet-5-5 · Change" -> Models › Default model & roles (F7)
//   Auto-name sessions (autoNameSessions) + @naming role pointer         -> New sessions › "Name new sessions for me" (pointer kept)
//   Default grouping None/Status/Location (defaultGroupBy)               -> Session list › "Group sessions by"
//   Reattach placement (reattachPlacement)                               -> Session list › "When a session reconnects"
//   Put completed session first (completedFirst)                         -> Session list › "Move finished sessions to the top"
//   Put question session first (questionFirst)                           -> Session list › "Move sessions that ask a question to the top"
//   Folder list classic/accordion + Peek folders (folderListMode, folderAttentionPeek) -> Session list › "Folder list" + nested "Peek at folders that need you" (only for accordion)
//   Archive after N days / Archive sweep interval                        -> Session list › "Archive ended sessions after" + "Check every" (nested)
//   Focus mode (enable, profile, save current, reset, customize)         -> Session list › Focus mode (disclosure inside the section)
//   Worktrees: Show New Worktree buttons (gitWorktreeEnabled)            -> Worktrees
//   Worktree auto-init (worktreeAutoInit)                                -> Worktrees › "Run a folder's worktree setup script automatically"
//   Retry: Enabled, Max attempts, Base delay, Max delay                  -> Reliability › "Retry when the provider fails" (+ nested numbers)
//   Retry: Provider / SDK request controls (timeout, retries, max server delay) -> Reliability > under the retry group, collapsed
//   Reopen sessions after shutdown (reopenSessionsAfterShutdown)         -> Reliability › "After a shutdown or crash"
//   ask_user prompt timeout (askUserPromptTimeoutSeconds)                -> Reliability › "A question waits for your answer for"
//   +Session register timeout (spawnRegisterTimeoutMs)                   -> Reliability › "Give a new session this long to connect"
//   Push notifications: this browser, destinations, test, remove, add webhook -> Notifications
//   Session memory heap ceiling (sessionHeap.maxOldSpaceMb)              -> Advanced › "Memory limit per session"
//   +Session strategy Headless/Tmux (spawnStrategy)                      -> Advanced › "How +Session starts pi"
//   Windows Git & Bash source / Bash for agent commands (windowsGitSource, windowsBashSource) -> Advanced › Windows only (shown here for review; hidden on macOS/Linux)
import { Advanced, BTN, NextPhone, NextSettings, NumberInput, OverflowMenu, PageHeader, Row, Section, Segmented, Select, Switch, TextInput } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsStatusPill } from "@rt/settings-fields.tsx";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });

const TEXT_BTN = "focus-ring text-[12px] font-semibold text-[var(--accent-primary)] hover:underline disabled:opacity-40";

type Opt = { value: string; label: string };
/** Row + Switch. */
function Sw({ id, label, v, set, key_, help, def, disabled, indent, note, status }: { id: string; label: string; v: boolean; set: (v: boolean) => void; key_?: string; help?: string; def?: string; disabled?: boolean; indent?: boolean; note?: string; status?: React.ReactNode }) {
  return <Row label={label} testId={`sessions-${id}`} keyName={key_} help={help} def={def} disabled={disabled} indent={indent} note={note} status={status}><Switch label={label} checked={v} onChange={set} disabled={disabled} /></Row>;
}
/** Row + Select. */
function Sel({ id, label, v, set, options, key_, help, indent }: { id: string; label: string; v: string; set: (v: string) => void; options: Opt[]; key_?: string; help?: string; indent?: boolean }) {
  return <Row label={label} testId={`sessions-${id}`} keyName={key_} help={help} indent={indent}><Select label={label} value={v} onChange={set} options={options} width="w-60" /></Row>;
}
/** Row + NumberInput. */
function Num({ id, label, v, set, unit, key_, help, def, disabled, indent, note, noteTone, invalid, status }: { id: string; label: string; v: number | string; set: (v: string) => void; unit?: string; key_?: string; help?: string; def?: string; disabled?: boolean; indent?: boolean; note?: string; noteTone?: "error"; invalid?: boolean; status?: React.ReactNode }) {
  return <Row label={label} testId={`sessions-${id}`} keyName={key_} help={help} def={def} disabled={disabled} indent={indent} note={note} noteTone={noteTone} status={status}><NumberInput label={label} unit={unit} value={v} onChange={set} invalid={invalid} /></Row>;
}

function SessionsBody({ dirty = false, spawnTimeout = "30000", windows = true }: { dirty?: boolean; spawnTimeout?: string; windows?: boolean }) {
  const changed = dirty ? <SettingsStatusPill tone="info">Changed</SettingsStatusPill> : undefined;
  const [advRetry, setAdvRetry] = useState(false);
  const [autoName, setAutoName] = useState(true);
  const [group, setGroup] = useState("location");
  const [reattach, setReattach] = useState("always");
  const [completed, setCompleted] = useState(false);
  const [question, setQuestion] = useState(false);
  const [folderMode, setFolderMode] = useState("classic");
  const [peek, setPeek] = useState(true);
  const [archiveDays, setArchiveDays] = useState("30");
  const [sweep, setSweep] = useState("60");
  const [focus, setFocus] = useState(false);
  const [wtButtons, setWtButtons] = useState(true);
  const [wtInit, setWtInit] = useState(false);
  const [retry, setRetry] = useState(true);
  const [attempts, setAttempts] = useState(3);
  const [base, setBase] = useState(2000);
  const [maxDelay, setMaxDelay] = useState(60000);
  const [reopen, setReopen] = useState("ask");
  const [askTimeout, setAskTimeout] = useState(300);
  const [spawn, setSpawn] = useState(spawnTimeout);
  const spawnN = Number(spawn);
  const spawnErr = spawn !== "" && (!Number.isInteger(spawnN) || spawnN < 5000 || spawnN > 120000) ? "Enter a whole number from 5000 to 120000 (5 to 120 seconds)." : undefined;
  const [pushOn, setPushOn] = useState(false);
  const [hookUrl, setHookUrl] = useState("");
  const [heap, setHeap] = useState(512);
  const [strategy, setStrategy] = useState("headless");
  const [gitSrc, setGitSrc] = useState("auto");
  const [bashSrc, setBashSrc] = useState("bundled");
  const off = archiveDays === "0";
  const N = (v: string) => Number(v) || 0;
  return (
    <>
      <PageHeader title="Sessions" description="How sessions start, how the list behaves, and what to do when things fail." />

      <Section title="New sessions">
        <Row label="Default model" testId="sessions-default-model-row" help="Used for brand-new sessions. A resumed session keeps its own model. Set in one place only (Models › Default model & roles).">
          <span className="text-[13px] text-[var(--text-primary)]"><span className="font-mono">claude-sonnet-5-5</span> · thinking medium</span>
          <button type="button" className={TEXT_BTN} data-testid="sessions-change-default-model">Open in Models</button>
        </Row>
        <Sw id="auto-name" label="Name new sessions for me" v={autoName} set={setAutoName} key_="autoNameSessions"
          help="pi names a session after its topic. The model is your Naming role (Models › Default model & roles); if none is set, the Fast role is used." />
      </Section>

      <Section title="Session list">
        <Row label="Group sessions by" testId="sessions-group" keyName="defaultGroupBy" help="The starting grouping on every device. You can still change it from the list.">
          <Segmented label="Group sessions by" value={group} onChange={setGroup} options={[{ value: "none", label: "None" }, { value: "status", label: "Status" }, { value: "location", label: "Folder" }]} />
        </Row>
        <Sel id="reattach" label="When a session reconnects" v={reattach} set={setReattach} key_="reattachPlacement"
          help="After the dashboard restarts and a still-running session reconnects, where its card goes in the folder list."
          options={[{ value: "always", label: "Move to the top" }, { value: "streaming-only", label: "Up only if streaming" }, { value: "preserve", label: "Keep my own order" }]} />
        <Sw id="completed-first" label="Finished sessions on top" v={completed} set={setCompleted} key_="completedFirst" help="When a session finishes a turn or ends, its card jumps to the top of its group. Off leaves it in place." />
        <Sw id="question-first" label="Sessions with a question on top" v={question} set={setQuestion} key_="questionFirst" help="When a session needs an answer from you, its card jumps to the top of the active sessions." />
        <Sel id="folder-mode" label="Folder list" v={folderMode} set={setFolderMode} key_="folderListMode" help="The accordion keeps the folder you work in open and condenses the rest."
          options={[{ value: "classic", label: "All folders open" }, { value: "accordion", label: "Only the focused one" }]} />
        <div role="group" aria-label="Folder list options" className="!py-0">
          <Sw id="peek" indent label="Peek at folders that need you" v={peek && folderMode === "accordion"} set={setPeek} disabled={folderMode !== "accordion"} key_="folderAttentionPeek"
            help="A condensed folder still shows sessions that are streaming, asking a question or unread."
            note={folderMode !== "accordion" ? "Only used with the accordion folder list." : undefined} />
        </div>
        <Num id="archive-days" label="Archive ended sessions after" v={archiveDays} set={setArchiveDays} unit="days" key_="sessionList.archiveAfterDays" def="30" status={changed}
          help="Ended sessions older than this leave the live list. 0 turns age-based archiving off; sessions an add-on marks as disposable are still archived when they end." />
        <div role="group" aria-label="Archive options" className="!py-0">
          <Num id="archive-sweep" indent label="Check every" v={sweep} set={setSweep} unit="min" disabled={off} key_="sessionList.archiveSweepIntervalMinutes"
            help="How often the server looks for ended sessions past that age. At least 1." note={off ? "Not used while archiving is off." : undefined} />
        </div>
        <Sw id="focus" label="Focus mode" v={focus} set={setFocus}
          help="A one-click minimal sidebar. It layers a profile over your normal settings and never changes them; turning it off restores everything." />
        <Row indent label="Focus profile" testId="sessions-focus-profile" disabled={!focus} status={<SettingsStatusPill tone="neutral">Built-in</SettingsStatusPill>}>
          <OverflowMenu label="Focus profile" actions={[{ label: "Customize profile" }, { label: "Save current as my profile" }, { label: "Reset to default" }]} />
        </Row>
      </Section>

      <Section title="Worktrees">
        <Sw id="wt-buttons" label="Show New Worktree buttons" v={wtButtons} set={setWtButtons} key_="gitWorktreeEnabled"
          help="Shows + Worktree on folders and on OpenSpec rows. It only hides the buttons; tools can still create worktrees." />
        <Sw id="wt-init" label="Run setup script automatically" v={wtInit} set={setWtInit} key_="worktreeAutoInit"
          help="After a worktree session is created, run the folder's setup script, but only if you already trusted that script. An untrusted script still waits for you to click Initialize." />
      </Section>

      <Section title="Reliability" help="What the dashboard does when a provider, a shutdown or a slow start gets in the way.">
        <Row label="Retry when the provider fails" testId="sessions-retry" keyName="retry.enabled" help="pi tries again after short-lived provider errors such as overload or a dropped connection.">
          <Switch label="Retry when the provider fails" checked={retry} onChange={setRetry} />
        </Row>
        <div role="group" aria-label="Retry options" className="flex flex-col divide-y divide-[var(--border-secondary)] !py-0 [&>*]:py-2.5">
          <Num id="retry-tries" indent label="Tries" v={attempts} set={(v) => setAttempts(N(v))} disabled={!retry} key_="retry.maxRetries" def="3" help="How many times to try again before the turn fails." />
          <Num id="retry-base" indent label="First wait" v={base} set={(v) => setBase(N(v))} unit="ms" disabled={!retry} key_="retry.baseDelayMs" help="The wait doubles after each try, up to the longest wait." />
          <Num id="retry-max" indent label="Longest wait" v={maxDelay} set={(v) => setMaxDelay(N(v))} unit="ms" disabled={!retry} key_="retry.maxAgentDelayMs" def="60000" help="Caps every wait." />
          <Row indent label="Provider request controls" testId="sessions-retry-provider" disabled={!retry}>
            <button type="button" className={TEXT_BTN} aria-expanded={advRetry} disabled={!retry} onClick={() => setAdvRetry(!advRetry)}>{advRetry ? "Hide" : "Show"}</button>
          </Row>
          {advRetry && (
            <>
              <Num id="retry-timeout" indent label="Request timeout" v={0} set={() => {}} unit="ms" disabled={!retry} key_="retry.provider.timeoutMs" help="Empty = the SDK's own default." />
              <Num id="retry-provider-retries" indent label="Provider-side retries" v={0} set={() => {}} disabled={!retry} key_="retry.provider.maxRetries" def="0" />
              <Num id="retry-server-wait" indent label="Longest server-requested wait" v={60000} set={() => {}} unit="ms" disabled={!retry} key_="retry.provider.maxRetryDelayMs" def="60000" help="0 removes the limit." />
            </>
          )}
        </div>
        <Sel id="reopen" label="After a shutdown or crash" v={reopen} set={setReopen} key_="reopenSessionsAfterShutdown" help="If sessions were running when the machine shut down, offer to reopen them next launch."
          options={[{ value: "ask", label: "Ask me" }, { value: "auto", label: "Reopen automatically" }, { value: "off", label: "Never" }]} />
        <Num id="ask-timeout" label="Question waits for" v={askTimeout} set={(v) => setAskTimeout(N(v))} unit="s" key_="askUserPromptTimeoutSeconds" def="300" status={changed}
          help="How long a question from a session waits before it is cancelled. Use -1 (or 0) to wait forever." />
        <Num id="spawn-timeout" label="New session connect time" v={spawn} set={setSpawn} unit="ms" key_="spawnRegisterTimeoutMs" def="30000" invalid={!!spawnErr} note={spawnErr} noteTone="error"
          help="After + Session, how long to wait for pi to connect before reporting a failure and stopping it. 5000-120000." />
      </Section>

      <Section title="Notifications" help="Push alerts when a session needs you. Needs HTTPS (a tunnel or Tailscale) on phones.">
        <Row label="Notify this browser" testId="sessions-push">
          <button type="button" className={TEXT_BTN} disabled={!pushOn}>Send test</button>
          <Switch label="Notify this browser" checked={pushOn} onChange={setPushOn} />
        </Row>
        <Row label="Other destinations" testId="sessions-destinations" help="Where else to send them. A webhook is a URL that receives a message when a session needs you."
          status={<SettingsStatusPill tone="neutral">None yet</SettingsStatusPill>}>
          <TextInput label="Webhook address" value={hookUrl} onChange={setHookUrl} placeholder="https://ntfy.sh/dana-pi" mono width="w-56" />
          <button type="button" className={BTN} disabled={!hookUrl}>Add</button>
        </Row>
      </Section>

      <Advanced label="Advanced" count={windows ? 5 : 3}>
        <div className="flex flex-col divide-y divide-[var(--border-secondary)] [&>*]:py-2.5">
          <Num id="heap" label="Memory limit per session" v={heap} set={(v) => setHeap(N(v))} unit="MB" key_="sessionHeap.maxOldSpaceMb" def="512"
            help="Caps the JavaScript memory of each new pi session. Applies to sessions started after you change it. Not the same as Server › memory, which limits stored events." />
          <Sel id="strategy" label="How + Session starts pi" v={strategy} set={setStrategy} key_="spawnStrategy" help="Tmux keeps a terminal you can join from a shell. Headless runs detached and uses less."
            options={[{ value: "headless", label: "Headless (lighter)" }, { value: "tmux", label: "Tmux (attachable)" }]} />
          {windows && (
            <>
              <Sel id="git-src" label="Git source (Windows)" v={gitSrc} set={setGitSrc} key_="windowsGitSource"
                help="Active now: bundled (C:\Program Files\pi-dashboard\git\cmd\git.exe, 2.47.1). New sessions only. Ignored on macOS and Linux."
                options={[{ value: "auto", label: "Auto" }, { value: "host", label: "Installed Git only" }, { value: "bundled", label: "Bundled Git only" }]} />
              <Sel id="bash-src" label="Bash for commands (Windows)" v={bashSrc} set={setBashSrc} key_="windowsBashSource"
                help="Changes the PATH order only while the Git source is bundled. New sessions only."
                options={[{ value: "bundled", label: "Bundled bash" }, { value: "host", label: "bash.exe on PATH (WSL)" }]} />
            </>
          )}
        </div>
      </Advanced>
    </>
  );
}

const H = 1300;
const mock: Mock = {
  title: "Sessions - six sections, default model linked",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="sessions" />, fixtures, width: 1200, height: 760,
    script: [{ say: "Sessions page", target: '[data-testid="settings-content"]', act: "spot" }],
    phone: { page: <SettingsPage page="sessions" />, fixtures, script: [{ say: "Sessions page", target: '[data-testid="settings-content"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Sessions - desktop", width: 1200, fixtures,
      why: "F7/F11: Default model edited in 4 places, jargon labels, 13 stacked sections -> 6 sections; model is a link row.",
      current: (
        <Issue n={1} tip="13 stacked sections, model editor here" block>
          <div style={{ height: H }}><SettingsPage page="sessions" /></div>
        </Issue>
      ),
      proposed: (
        <Fix n={1} tip="6 sections, one Default model" block>
          <div style={{ height: H }}><NextSettings page="sessions" setup={null} children={<SessionsBody />} /></div>
        </Fix>
      ),
    },
    {
      title: "Sessions - dependent controls", width: 1200, fixtures,
      why: "Honest state (P7): folder-list peek only applies to the accordion; archive check-interval only when archiving is on.",
      proposed: <div style={{ height: 820 }}><NextSettings page="sessions" setup={null} children={<SessionsBody />} /></div>,
      script: [
        { say: "Peek option is greyed in classic mode", target: '[aria-label="Folder list options"]', act: "spot" },
        { say: "Turn retry off", target: '[data-testid="sessions-retry"] [role="switch"]', act: "click", expect: (d) => d.querySelector('[data-testid="sessions-retry"] [role="switch"]')?.getAttribute("aria-checked") === "false" },
        { say: "Its numbers are unavailable", target: '[aria-label="Retry options"]', act: "spot" },
      ],
    },
    {
      title: "Sessions - states", width: 1200, fixtures,
      why: "P5: Save bar when edited; the timeout range error sits at the field and blocks Save.",
      steps: [
        { label: "dirty", proposed: <Fix n={2} tip="Edits join the Save bar" block><div style={{ height: 700 }}><NextSettings page="sessions" setup={null} dirty={["sessions"]} saveBar={{ kind: "dirty", count: 2 }} children={<SessionsBody dirty />} /></div></Fix> },
        { label: "invalid timeout", proposed: <Fix n={3} tip="Range error, Save disabled" block><div style={{ height: 700 }}><NextSettings page="sessions" setup={null} dirty={["sessions"]} saveBar={{ kind: "dirty", count: 1, invalid: "Fix 1 field to save" }} children={<SessionsBody spawnTimeout="3000" />} /></div></Fix> },
        { label: "saved", proposed: <div style={{ height: 700 }}><NextSettings page="sessions" setup={null} saveBar={{ kind: "saved" }} children={<SessionsBody />} /></div> },
      ],
    },
    {
      title: "Sessions - phone", phone: true, fixtures,
      why: "F10: one column, 44 px controls; Default model is a single tap row.",
      current: <Issue n={4} tip="Tab strip + 13 sections" block><div style={{ height: 760 }}><SettingsPage page="sessions" /></div></Issue>,
      proposed: <Fix n={4} tip="Grouped page, drill-down" block><div style={{ height: 760 }}><NextPhone page="sessions" pages={{ sessions: <SessionsBody windows={false} /> }} /></div></Fix>,
    },
  ],
};
export default mock;
