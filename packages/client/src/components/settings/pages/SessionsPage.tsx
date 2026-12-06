// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import { NumberField, SelectField, ToggleField } from "@blackbelt-technology/dashboard-plugin-runtime";
import { DEFAULT_SESSION_HEAP } from "@blackbelt-technology/pi-dashboard-shared/heap-limits.js";
import { t as i18nT, useI18n } from "../../../lib/i18n/i18n.js";
import { DefaultGroupingField } from "../DefaultGroupingField.js";
import { FocusSettingsSection } from "../FocusSettingsSection.js";
import { PushNotificationsSection } from "../PushNotificationsSection.js";
import { RetrySettingsSection } from "../RetrySettingsSection.js";
import { Row } from "../kit/index.js";
import { useConfigPage } from "./page-context.js";
import { HeapMbField, Section } from "./page-parts.js";
import { AutoNameSessionsToggle, WorktreeAutoInitToggle } from "./SessionsToggles.js";

export function SessionsPage() {
  const { t } = useI18n();
  const { archiveDaysInvalid, archiveSweepInvalid, config, gitSourceReadout, groupByPrefs, onSetDefaultGroupBy, setArchiveDaysInvalid, setArchiveSweepInvalid, setSessionHeapInvalid, setSpawnTimeoutInvalid, spawnTimeoutInvalid, update, requestRailNavigate } = useConfigPage();
  return (
    <>
                <Section title={t("settings.newSessionDefaults", undefined, "New session defaults")}>
                  {/* Read-only: the Default model is set in ONE place (Default model & roles). */}
                  <Row
                    label={t("settings.defaultModel", undefined, "Default model")}
                    testId="sessions-default-model-row"
                    help={i18nT("settings.sessionsDefaultModelHelp", undefined, "Used for brand-new sessions. A resumed session keeps its own model. Set in one place only (Models › Default model & roles).")}
                  >
                    <span className="text-[13px] text-[var(--text-primary)]" data-testid="sessions-default-model-value">
                      {config.defaultModel
                        ? <><span className="font-mono">{config.defaultModel.split("/").pop()}</span>{config.defaultThinkingLevel ? ` · thinking ${config.defaultThinkingLevel}` : ""}</>
                        : i18nT("settings.sessionsDefaultModelNone", undefined, "Not set")}
                    </span>
                    <button
                      type="button"
                      className="focus-ring text-[12px] font-semibold text-[var(--accent-primary)] hover:underline"
                      data-testid="sessions-change-default-model"
                      onClick={() => requestRailNavigate("/settings/default-model")}
                    >
                      {i18nT("settings.sessionsOpenInModels", undefined, "Open in Models")}
                    </button>
                  </Row>
                  <SelectField
                    hint={i18nT("settings.hint.sessionStrategy", undefined, "How +Session launches pi. Tmux keeps an attachable terminal you can join from a shell; headless runs detached and is lighter.")}
                    label={t("settings.spawnStrategy", undefined, "+Session Strategy")}
                    value={config.spawnStrategy}
                    options={[{ value: "headless", label: "Headless" }, { value: "tmux", label: "Tmux" }]}
                    onChange={(v) => update((c) => { c.spawnStrategy = v; })}
                  />
                  <AutoNameSessionsToggle
                    hint={<>
                      {i18nT("settings.autoNameSessionsDesc", undefined, "Let pi automatically name new sessions by their topic.")}
                      {" "}
                      {/* The naming model is the `naming` role, so it is configured in
                          the Roles panel rather than here — one source of truth, no
                          second preference. This pointer exists so it is still
                          discoverable at the point of use.
                          See change: fix-auto-naming-reasoning-model (design D1). */}
                      <span data-testid="auto-name-model-pointer">
                        {i18nT("settings.autoNameModelPointer", undefined, "The model is the @naming role (Settings → Roles); when it is unassigned, @fast is used.")}
                      </span>
                    </>}
                  />
                </Section>
                <Section title={t("settings.sessionList", undefined, "Session list")}>
                  {/* Instant-apply over WS, outside the Save-bar draft: the
                      value is server-owned and shared across browsers.
                      See change: session-list-group-by. */}
                  {onSetDefaultGroupBy && (
                    <DefaultGroupingField
                      value={groupByPrefs?.defaultGroupBy ?? "none"}
                      onChange={onSetDefaultGroupBy}
                      disabled={!groupByPrefs}
                    />
                  )}
                  <SelectField
                    label={i18nT("common.reattachPlacement", undefined, "Reattach Placement")}
                    value={config.reattachPlacement ?? "always"}
                    options={[
                      { value: "always", label: "Always move to top (default)" },
                      { value: "streaming-only", label: "Only when streaming" },
                      { value: "preserve", label: "Preserve drag order" },
                    ]}
                    onChange={(v) => update((c) => { c.reattachPlacement = v as "preserve" | "streaming-only" | "always"; })}
                    hint={i18nT("common.whenTheDashboardRestartsAndA", undefined, "When the dashboard restarts and a still-alive pi session reconnects, choose where its card goes in the folder list.")}
                  />
                  <ToggleField
                    label={i18nT("session.putCompletedSessionFirst", undefined, "Put completed session first")}
                    value={config.completedFirst ?? false}
                    onChange={(v) => update((c) => { c.completedFirst = v; })}
                    hint={i18nT("session.whenASessionFinishesATurn", undefined, "When a session finishes a turn or ends, move its card to the top of its tier (active, resp. ended). Off keeps the card in place.")}
                  />
                  <SelectField
                    label={i18nT("settings.folderListMode", undefined, "Folder list")}
                    value={config.folderListMode ?? "classic"}
                    options={[
                      { value: "classic", label: i18nT("settings.folderListModeClassic", undefined, "Classic — all folders expanded as you left them") },
                      { value: "accordion", label: i18nT("settings.folderListModeAccordion", undefined, "Accordion — focused folder open, others compact") },
                    ]}
                    onChange={(v) => update((c) => { c.folderListMode = v === "accordion" ? "accordion" : "classic"; })}
                    hint={i18nT("settings.folderListModeHint", undefined, "Accordion keeps the folder you are working in fully open and condenses the rest. Focus mode can switch this on temporarily.")}
                  />
                  {(config.folderListMode ?? "classic") === "accordion" && (
                    <ToggleField
                      label={i18nT("settings.folderAttentionPeek", undefined, "Peek folders that need you")}
                      value={config.folderAttentionPeek ?? true}
                      onChange={(v) => update((c) => { c.folderAttentionPeek = v; })}
                      hint={i18nT("settings.folderAttentionPeekHint", undefined, "In accordion mode, a compact folder shows the sessions that are streaming, asking a question or unread.")}
                    />
                  )}
                  <ToggleField
                    label={i18nT("session.putQuestionSessionFirst", undefined, "Put question session first")}
                    value={config.questionFirst ?? false}
                    onChange={(v) => update((c) => { c.questionFirst = v; })}
                    hint={i18nT("session.whenASessionAsksAQuestion", undefined, "When a session asks a question (ask_user), move its card to the top of the active tier. Off keeps the card in place.")}
                  />
                  {/* archive-sessions-lazy-load: auto-archive policy. Buffered
                      into the draft, saved with the shared Save bar. */}
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-sm text-[var(--text-secondary)]">
                        {t("settings.archiveAfterDays", undefined, "Archive after")}
                        <span className="ml-1.5 px-1 py-0.5 rounded text-[10px] align-middle bg-[var(--bg-tertiary)] text-[var(--text-tertiary)]">{t("settings.daysUnit", undefined, "days")}</span>
                      </label>
                      <input
                        type="number"
                        aria-label={t("settings.archiveAfterDays", undefined, "Archive after")}
                        className={`w-24 bg-[var(--bg-secondary)] border rounded px-2 py-1 text-sm text-[var(--text-primary)] text-right ${
                          archiveDaysInvalid
                            ? "border-red-500 text-red-400"
                            : "border-[var(--border-secondary)]"
                        }`}
                        value={config.sessionList?.archiveAfterDays ?? 30}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          const invalid = isNaN(v) || v < 0;
                          setArchiveDaysInvalid(invalid);
                          if (!invalid) update((c) => { c.sessionList = { ...c.sessionList, archiveAfterDays: v }; });
                        }}
                      />
                    </div>
                    {archiveDaysInvalid && (
                      <p className="mt-1 text-xs text-red-400" data-testid="archive-after-days-error">
                        {i18nT("settings.archiveDaysInvalid", undefined, "Must be 0 or greater (0 disables age-based auto-archive).")}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-[var(--text-tertiary)]">
                      {i18nT("settings.archiveAfterDaysHint", undefined, "Ended sessions older than this are archived automatically out of the live list. 0 disables age-based auto-archive; sessions a plugin declares disposable are still archived when they end.")}
                    </p>
                  </div>
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-sm text-[var(--text-secondary)]">
                        {t("settings.archiveSweepInterval", undefined, "Archive sweep interval")}
                        <span className="ml-1.5 px-1 py-0.5 rounded text-[10px] align-middle bg-[var(--bg-tertiary)] text-[var(--text-tertiary)]">{t("settings.minUnit", undefined, "min")}</span>
                      </label>
                      <input
                        type="number"
                        aria-label={t("settings.archiveSweepInterval", undefined, "Archive sweep interval")}
                        className={`w-24 bg-[var(--bg-secondary)] border rounded px-2 py-1 text-sm text-[var(--text-primary)] text-right ${
                          archiveSweepInvalid
                            ? "border-red-500 text-red-400"
                            : "border-[var(--border-secondary)]"
                        }`}
                        value={config.sessionList?.archiveSweepIntervalMinutes ?? 60}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          const invalid = isNaN(v) || v < 1;
                          setArchiveSweepInvalid(invalid);
                          if (!invalid) update((c) => { c.sessionList = { ...c.sessionList, archiveSweepIntervalMinutes: v }; });
                        }}
                      />
                    </div>
                    {archiveSweepInvalid && (
                      <p className="mt-1 text-xs text-red-400" data-testid="archive-sweep-interval-error">
                        {i18nT("settings.archiveSweepInvalid", undefined, "Must be 1 or greater.")}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-[var(--text-tertiary)]">
                      {i18nT("settings.archiveSweepIntervalHint", undefined, "How often the server checks for ended sessions past the archive age.")}
                    </p>
                  </div>
                </Section>
                <Section title={t("settings.lifecycleRecovery", undefined, "Lifecycle & recovery")}>
                  <SelectField
                    label={i18nT("session.reopenSessionsAfterShutdown", undefined, "Reopen sessions after shutdown")}
                    value={config.reopenSessionsAfterShutdown ?? "ask"}
                    options={[
                      { value: "ask", label: "Ask (default)" },
                      { value: "auto", label: "Reopen automatically" },
                      { value: "off", label: "Never" },
                    ]}
                    onChange={(v) => update((c) => { c.reopenSessionsAfterShutdown = v as "off" | "ask" | "auto"; })}
                    hint={i18nT("session.whenSessionsWereRunningAtShutdown", undefined, "When sessions were running when the machine shut down or crashed, offer to reopen them on next launch. Ask shows a prompt; Auto reopens them silently; Never ignores them.")}
                  />
                  <NumberField
                    label={i18nT("session.askUserPromptTimeoutSeconds", undefined, "ask_user prompt timeout")}
                    unit="s"
                    value={config.askUserPromptTimeoutSeconds ?? 300}
                    onChange={(v) => update((c) => { c.askUserPromptTimeoutSeconds = v; })}
                    hint={<>{i18nT("session.howLongAnInteractiveAskUser", undefined, "How long an interactive ask_user prompt waits for an answer before auto-cancelling. Use")} <code>-1</code> (or <code>0</code>{i18nT("common.toWaitForeverDefault3005", undefined, ") to wait forever. Default: 300 (5 min).")}</>}
                  />
                  <div>
                    <div className="flex items-center justify-between">
                      {/* Bespoke control: label/unit cleanup only, never a swap
                          for the shared NumberField (D3). The unit chip mirrors
                          FieldShell's so it reads the same, and the "+Session"
                          prefix stays because it names the spawn button (D10). */}
                      <label className="text-sm text-[var(--text-secondary)]">
                        {i18nT("session.sessionRegisterTimeoutMs", undefined, "+Session register timeout")}
                        <span className="ml-1.5 px-1 py-0.5 rounded text-[10px] align-middle bg-[var(--bg-tertiary)] text-[var(--text-tertiary)]">ms</span>
                      </label>
                      <input
                        type="number"
                        className={`w-28 bg-[var(--bg-secondary)] border rounded px-2 py-1 text-sm text-[var(--text-primary)] text-right ${
                          spawnTimeoutInvalid
                            ? "border-red-500 text-red-400"
                            : "border-[var(--border-secondary)]"
                        }`}
                        value={config.spawnRegisterTimeoutMs ?? 30000}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          const invalid = isNaN(v) || v < 5000 || v > 120000;
                          setSpawnTimeoutInvalid(invalid);
                          if (!invalid) update((c) => { c.spawnRegisterTimeoutMs = v; });
                        }}
                      />
                    </div>
                    {spawnTimeoutInvalid && (
                      <p className="mt-1 text-xs text-red-400">{i18nT("common.mustBeAnIntegerBetween5000", undefined, "Must be an integer between 5000 and 120000.")}</p>
                    )}
                    <p className="mt-1 text-xs text-[var(--text-tertiary)]">
                      {i18nT("common.howLongToWaitForA", undefined, "How long to wait for a new pi session to connect before reporting a failure and terminating the new pi process. Default 30000 (30s). Range 5000–120000.")}
                    </p>
                  </div>
                </Section>
                {/* Session V8 heap. DISTINCT from Server ▸ Memory Limits, which
                    bounds the EVENT STORE — the names are close and the
                    concerns are unrelated, so both sections say which is which.
                    See change: bound-session-heap-and-gc-telemetry (D7). */}
                <Section title={t("settings.sessionHeap", undefined, "Session memory (V8 heap)")}>
                  <p
                    data-testid="session-heap-effect-boundary"
                    className="text-xs text-[var(--text-tertiary)] mb-2"
                  >
                    {t(
                      "settings.sessionHeapDescription",
                      undefined,
                      "Applies to newly started sessions — reloading a session counts. No running session is resized. Bounds the V8 heap of the pi process only, not the tools it starts. Unrelated to Server ▸ Memory Limits, which bounds the event store.",
                    )}
                  </p>
                  <HeapMbField
                    testId="session-heap-max-old-space"
                    onValidityChange={setSessionHeapInvalid}
                    label={t("settings.sessionHeapMaxOldSpace", undefined, "Session heap ceiling")}
                    value={config.sessionHeap?.maxOldSpaceMb ?? DEFAULT_SESSION_HEAP.maxOldSpaceMb}
                    hint={t(
                      "settings.hint.sessionHeapMaxOldSpace",
                      undefined,
                      `Old-space ceiling requested for each new pi session. Default ${DEFAULT_SESSION_HEAP.maxOldSpaceMb} MB. V8 adds a fixed overhead, so the reported limit is higher than the request.`,
                    )}
                    onChange={(v) => update((c) => {
                      c.sessionHeap = { ...(c.sessionHeap ?? {}), maxOldSpaceMb: v };
                    })}
                  />
                </Section>
                <Section title={t("settings.worktrees", undefined, "Worktrees")}>
                  <ToggleField
                    label={i18nT("worktree.showWorktreeSpawnButtonsInFolders", undefined, "Show New Worktree buttons in folders and OpenSpec rows")}
                    value={config.gitWorktreeEnabled ?? true}
                    onChange={(v) => update((c) => { c.gitWorktreeEnabled = v; })}

                    hint={<>
                      {i18nT("folders.uiPreferenceOnlyHidesTheFolder", undefined, "UI preference only. Hides the folder")} <code>+Worktree</code> {i18nT("common.buttonAndThePerChange", undefined, "button and the per-change")} <code>⥂2+</code> {i18nT("openspec.buttonOnOpenspecRowsThe", undefined, "button on OpenSpec rows. The")} <code>/api/git/worktree*</code> {i18nT("common.restEndpointsStayReachableForTooling", undefined, "REST endpoints stay reachable for tooling. Default on.")}
                    </>}
                  />
                  <WorktreeAutoInitToggle
                    hint={<>
                      {i18nT("worktree.afterSpawningAWorktreeAutoRun", undefined, "After creating a worktree session, automatically run its declared")} <code>worktreeInit</code> {i18nT("common.hookOnlyWhenAlreadyTrusted", undefined, "hook — only when the hook is already trusted. Untrusted hooks still require a manual Initialize click to grant trust. Default off.")}
                    </>}
                  />
                  {/* Windows-only: bundled-vs-host git & bash. Hidden on
                      macOS/Linux (gitSourceReadout null). See change:
                      embed-git-bash-on-windows. */}
                  {gitSourceReadout && (
                    <SelectField
                      label={i18nT("git.gitBashSource", undefined, "Git & Bash source (Windows)")}
                      value={config.windowsGitSource ?? "auto"}
                      options={[
                        { value: "auto", label: "Auto — host when installed, else bundled (default)" },
                        { value: "host", label: "Host only — use the installed Git for Windows" },
                        { value: "bundled", label: "Bundled only — always use the shipped git" },
                      ]}
                      onChange={(v) => update((c) => { c.windowsGitSource = v as "auto" | "host" | "bundled"; })}

                      hint={<>
                        {i18nT("common.currentlyActive", undefined, "Currently active:")}{" "}
                        <strong>{gitSourceReadout.source}</strong>
                        {gitSourceReadout.gitPath ? <> — <code>{gitSourceReadout.gitPath}</code></> : null}
                        {gitSourceReadout.gitVersion ? <> ({gitSourceReadout.gitVersion})</> : null}
                        . {i18nT("git.gitSourceTakesEffect", undefined, "Takes effect for new sessions. macOS/Linux ignore this setting.")}
                      </>}
                    />
                  )}
                  {/* Which bash.exe the agent resolves while the git source is
                      bundled. Same Windows-only gate. See change:
                      fix-windows-bundled-bash-exe. */}
                  {gitSourceReadout && (
                    <SelectField
                      label={i18nT("git.bashSource", undefined, "Bash for agent commands")}
                      value={config.windowsBashSource ?? "bundled"}
                      options={[
                        { value: "bundled", label: i18nT("git.bashSourceBundled", undefined, "Bundled — shipped bash (default)") },
                        { value: "host", label: i18nT("git.bashSourceHost", undefined, "Host — first bash.exe on PATH, e.g. WSL") },
                      ]}
                      onChange={(v) => update((c) => { c.windowsBashSource = v as "bundled" | "host"; })}
                      hint={<>
                        {i18nT("common.currentlyActive", undefined, "Currently active:")}{" "}
                        {gitSourceReadout.shellPath ? <code>{gitSourceReadout.shellPath}</code> : <strong>—</strong>}
                        . {i18nT("git.bashSourceHint", undefined, "Changes the PATH order only while the git source is bundled. Host also acknowledges a WSL shell in Doctor. Takes effect for new sessions.")}
                      </>}
                    />
                  )}
                </Section>
                {/* "Retry", not "Provider Retry": four of the seven fields
                    (`enabled`, `maxRetries`, `baseDelayMs`, `maxAgentDelayMs`) are turn-level, not
                    provider-scoped. The provider trio keeps its own subhead.
                    Filed under Sessions, not Providers: the observable effect is
                    on a session (waiting / attempt n / countdown / Stop), and the
                    sibling turn-lifecycle timeouts already live here. */}
                <Section title={t("settings.retry", undefined, "Retry")}>
                  <RetrySettingsSection />
                </Section>
                <Section title={t("settings.push.title", undefined, "Push notifications")}>
                  <PushNotificationsSection />
                </Section>
                <FocusSettingsSection />
    </>
  );
}
