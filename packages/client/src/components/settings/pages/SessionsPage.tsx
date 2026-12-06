// Settings › Workspace › Sessions: six plain sections (mock 2026-12-01-settings-sessions).
// See change: redesign-settings-ux-and-onboarding (task 12.3).

import { DEFAULT_SESSION_HEAP } from "@blackbelt-technology/pi-dashboard-shared/heap-limits.js";
import { useState } from "react";
import { t as i18nT, useI18n } from "../../../lib/i18n/i18n.js";
import { DefaultGroupingField } from "../DefaultGroupingField.js";
import { FocusSettingsSection } from "../FocusSettingsSection.js";
import { Advanced, NumberInput, Row, Section } from "../kit/index.js";
import { PushNotificationsSection } from "../PushNotificationsSection.js";
import { RetrySettingsSection } from "../RetrySettingsSection.js";
import { useConfigPage } from "./page-context.js";
import { HeapMbField } from "./page-parts.js";
import { RowSelect, RowSwitch } from "./RowControls.js";
import { AutoNameSessionsToggle, WorktreeAutoInitToggle } from "./SessionsToggles.js";

/**
 * A number row that keeps the typed text while it is invalid: only a valid value reaches the draft,
 * `onInvalid` tells the controller so Save is blocked, and `error` shows at the field.
 */
function NumRow({ label, testId, errorTestId, value, unit, min, max, allowNegative, onValid, onInvalid, error, help, keyName, def, indent, disabled, note }: {
  label: string; testId: string; errorTestId?: string; value: number; unit?: string; min?: number; max?: number; allowNegative?: boolean;
  onValid: (v: number) => void; onInvalid?: (invalid: boolean) => void; error: string;
  help?: string; keyName?: string; def?: string; indent?: boolean; disabled?: boolean; note?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? String(value);
  const n = Number(shown);
  const wellFormed = (allowNegative ? /^-?\d+$/ : /^\d+$/).test(shown.trim());
  const invalid = text !== null && (!wellFormed || (min !== undefined && n < min) || (max !== undefined && n > max));
  return (
    <Row
      label={label}
      testId={testId}
      help={help}
      keyName={keyName}
      def={def}
      indent={indent}
      disabled={disabled}
      note={invalid ? <span data-testid={errorTestId ?? `${testId}-error`}>{error}</span> : note}
      noteTone={invalid ? "error" : "muted"}
    >
      <NumberInput
        label={label}
        testId={`${testId}-input`}
        unit={unit}
        value={shown}
        invalid={invalid}
        disabled={disabled}
        onChange={(v) => {
          setText(v);
          const num = Number(v);
          const bad = !(allowNegative ? /^-?\d+$/ : /^\d+$/).test(v.trim()) || (min !== undefined && num < min) || (max !== undefined && num > max);
          onInvalid?.(bad);
          if (!bad) onValid(num);
        }}
      />
    </Row>
  );
}

export function SessionsPage() {
  const { t } = useI18n();
  const { archiveDaysInvalid, archiveSweepInvalid, config, gitSourceReadout, groupByPrefs, onSetDefaultGroupBy, setArchiveDaysInvalid, setArchiveSweepInvalid, setSessionHeapInvalid, setSpawnTimeoutInvalid, spawnTimeoutInvalid, update, requestRailNavigate } = useConfigPage();
  const accordion = (config.folderListMode ?? "classic") === "accordion";
  const archiveOff = (config.sessionList?.archiveAfterDays ?? 30) === 0;
  void archiveDaysInvalid; void archiveSweepInvalid; void spawnTimeoutInvalid;
  return (
    <>
      <Section title={t("settings.newSessions", undefined, "New sessions")}>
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
        {/* The naming model is the `naming` role (one source of truth); this help keeps it discoverable.
            See change: fix-auto-naming-reasoning-model (design D1). */}
        <AutoNameSessionsToggle
          hint={<span data-testid="auto-name-model-pointer">{i18nT("settings.autoNameModelHelp", undefined, "pi names a session after its topic. The model is your Naming role (Models › Default model & roles); if none is set, the Fast role is used.")}</span>}
        />
      </Section>

      <Section title={t("settings.sessionList", undefined, "Session list")}>
        {/* Instant-apply over WS, outside the Save-bar draft: server-owned, shared across browsers. See change: session-list-group-by. */}
        {onSetDefaultGroupBy && (
          <DefaultGroupingField value={groupByPrefs?.defaultGroupBy ?? "none"} onChange={onSetDefaultGroupBy} disabled={!groupByPrefs} />
        )}
        <RowSelect
          label={t("settings.reattachRow", undefined, "When a session reconnects")}
          testId="sessions-reattach"
          keyName="reattachPlacement"
          help={i18nT("common.whenTheDashboardRestartsAndA", undefined, "After the dashboard restarts and a still-running session reconnects, where its card goes in the folder list.")}
          value={config.reattachPlacement ?? "always"}
          options={[
            { value: "always", label: "Move to the top" },
            { value: "streaming-only", label: "Up only if streaming" },
            { value: "preserve", label: "Keep my own order" },
          ]}
          onChange={(v) => update((c) => { c.reattachPlacement = v as "preserve" | "streaming-only" | "always"; })}
        />
        <RowSwitch
          label={t("settings.completedFirstRow", undefined, "Finished sessions on top")}
          testId="completed-first"
          keyName="completedFirst"
          help={i18nT("session.whenASessionFinishesATurn", undefined, "When a session finishes a turn or ends, its card jumps to the top of its group. Off leaves it in place.")}
          checked={config.completedFirst ?? false}
          onChange={(v) => update((c) => { c.completedFirst = v; })}
        />
        <RowSwitch
          label={t("settings.questionFirstRow", undefined, "Sessions with a question on top")}
          testId="sessions-question-first"
          keyName="questionFirst"
          help={i18nT("session.whenASessionAsksAQuestion", undefined, "When a session needs an answer from you, its card jumps to the top of the active sessions.")}
          checked={config.questionFirst ?? false}
          onChange={(v) => update((c) => { c.questionFirst = v; })}
        />
        <RowSelect
          label={i18nT("settings.folderListMode", undefined, "Folder list")}
          testId="sessions-folder-mode"
          keyName="folderListMode"
          help={i18nT("settings.folderListModeHint", undefined, "The accordion keeps the folder you work in open and condenses the rest. Focus mode can switch this on temporarily.")}
          value={config.folderListMode ?? "classic"}
          options={[
            { value: "classic", label: i18nT("settings.folderListModeClassic", undefined, "All folders open") },
            { value: "accordion", label: i18nT("settings.folderListModeAccordion", undefined, "Only the focused one") },
          ]}
          onChange={(v) => update((c) => { c.folderListMode = v === "accordion" ? "accordion" : "classic"; })}
        />
        <div role="group" aria-label={t("settings.folderListOptions", undefined, "Folder list options")} className="!py-0">
          <RowSwitch
            indent
            label={i18nT("settings.folderAttentionPeek", undefined, "Peek at folders that need you")}
            testId="sessions-peek"
            keyName="folderAttentionPeek"
            help={i18nT("settings.folderAttentionPeekHint", undefined, "A condensed folder still shows sessions that are streaming, asking a question or unread.")}
            note={accordion ? undefined : t("settings.peekOnlyAccordion", undefined, "Only used with the accordion folder list.")}
            disabled={!accordion}
            checked={accordion && (config.folderAttentionPeek ?? true)}
            onChange={(v) => update((c) => { c.folderAttentionPeek = v; })}
          />
        </div>
        {/* archive-sessions-lazy-load: auto-archive policy, buffered into the draft with the shared Save bar. */}
        <NumRow
          label={t("settings.archiveAfterDays", undefined, "Archive ended sessions after")}
          testId="archive-after"
          errorTestId="archive-after-days-error"
          keyName="sessionList.archiveAfterDays"
          def="30"
          unit={t("settings.daysUnit", undefined, "days")}
          help={i18nT("settings.archiveAfterDaysHint", undefined, "Ended sessions older than this leave the live list. 0 turns age-based archiving off; sessions an add-on marks as disposable are still archived when they end.")}
          value={config.sessionList?.archiveAfterDays ?? 30}
          min={0}
          error={i18nT("settings.archiveDaysInvalid", undefined, "Must be 0 or greater (0 disables age-based auto-archive).")}
          onInvalid={setArchiveDaysInvalid}
          onValid={(v) => update((c) => { c.sessionList = { ...c.sessionList, archiveAfterDays: v }; })}
        />
        <div role="group" aria-label={t("settings.archiveOptions", undefined, "Archive options")} className="!py-0">
          <NumRow
            indent
            label={t("settings.archiveSweepInterval", undefined, "Check every")}
            testId="sessions-archive-sweep"
            errorTestId="archive-sweep-interval-error"
            keyName="sessionList.archiveSweepIntervalMinutes"
            unit={t("settings.minUnit", undefined, "min")}
            help={i18nT("settings.archiveSweepIntervalHint", undefined, "How often the server looks for ended sessions past that age. At least 1.")}
            note={archiveOff ? t("settings.archiveOffNote", undefined, "Not used while archiving is off.") : undefined}
            disabled={archiveOff}
            value={config.sessionList?.archiveSweepIntervalMinutes ?? 60}
            min={1}
            error={i18nT("settings.archiveSweepInvalid", undefined, "Must be 1 or greater.")}
            onInvalid={setArchiveSweepInvalid}
            onValid={(v) => update((c) => { c.sessionList = { ...c.sessionList, archiveSweepIntervalMinutes: v }; })}
          />
        </div>
        <FocusSettingsSection />
      </Section>

      <Section title={t("settings.worktrees", undefined, "Worktrees")}>
        <RowSwitch
          label={t("settings.worktreeButtonsRow", undefined, "Show New Worktree buttons")}
          testId="worktree-buttons"
          keyName="gitWorktreeEnabled"
          help={i18nT("folders.uiPreferenceOnlyHidden", undefined, "Shows + Worktree on folders and on OpenSpec rows. It only hides the buttons; tools can still create worktrees.")}
          checked={config.gitWorktreeEnabled ?? true}
          onChange={(v) => update((c) => { c.gitWorktreeEnabled = v; })}
        />
        <WorktreeAutoInitToggle
          hint={i18nT("worktree.runSetupAutoHelp", undefined, "After a worktree session is created, run the folder's setup script, but only if you already trusted that script. An untrusted script still waits for you to click Initialize.")}
        />
      </Section>

      <Section title={t("settings.reliability", undefined, "Reliability")} help={t("settings.reliabilityHelp", undefined, "What the dashboard does when a provider, a shutdown or a slow start gets in the way.")}>
        <RetrySettingsSection />
        <RowSelect
          label={t("settings.afterShutdownRow", undefined, "After a shutdown or crash")}
          testId="sessions-reopen"
          keyName="reopenSessionsAfterShutdown"
          help={i18nT("session.whenSessionsWereRunningAtShutdown", undefined, "If sessions were running when the machine shut down, offer to reopen them next launch.")}
          value={config.reopenSessionsAfterShutdown ?? "ask"}
          options={[
            { value: "ask", label: "Ask me" },
            { value: "auto", label: "Reopen automatically" },
            { value: "off", label: "Never" },
          ]}
          onChange={(v) => update((c) => { c.reopenSessionsAfterShutdown = v as "off" | "ask" | "auto"; })}
        />
        <NumRow
          label={t("settings.askTimeoutRow", undefined, "Question waits for")}
          testId="ask-timeout"
          keyName="askUserPromptTimeoutSeconds"
          def="300"
          unit="s"
          allowNegative
          help={i18nT("session.howLongAnInteractiveAskUser", undefined, "How long a question from a session waits before it is cancelled. Use -1 (or 0) to wait forever.")}
          value={config.askUserPromptTimeoutSeconds ?? 300}
          error={t("settings.askTimeoutInvalid", undefined, "Enter a whole number of seconds (-1 waits forever).")}
          onValid={(v) => update((c) => { c.askUserPromptTimeoutSeconds = v; })}
        />
        <NumRow
          label={t("settings.spawnTimeoutRow", undefined, "New session connect time")}
          testId="sessions-spawn-timeout"
          keyName="spawnRegisterTimeoutMs"
          def="30000"
          unit="ms"
          help={i18nT("common.howLongToWaitForA", undefined, "After + Session, how long to wait for pi to connect before reporting a failure and stopping it. 5000-120000.")}
          value={config.spawnRegisterTimeoutMs ?? 30000}
          min={5000}
          max={120000}
          error={i18nT("common.mustBeAnIntegerBetween5000", undefined, "Enter a whole number from 5000 to 120000 (5 to 120 seconds).")}
          onInvalid={setSpawnTimeoutInvalid}
          onValid={(v) => update((c) => { c.spawnRegisterTimeoutMs = v; })}
        />
      </Section>

      <Section title={t("settings.push.title", undefined, "Notifications")} help={t("settings.push.sectionHelp", undefined, "Push alerts when a session needs you. Needs HTTPS (a tunnel or Tailscale) on phones.")}>
        <PushNotificationsSection />
      </Section>

      <Advanced label={t("settings.advanced", undefined, "Advanced")} count={gitSourceReadout ? 5 : 3}>
        <div className="flex flex-col divide-y divide-[var(--border-secondary)] [&>*]:py-2.5">
          {/* Session V8 heap — DISTINCT from Server ▸ Memory Limits (the EVENT STORE).
              See change: bound-session-heap-and-gc-telemetry (D7). */}
          <HeapMbField
            testId="session-heap-max-old-space"
            onValidityChange={setSessionHeapInvalid}
            label={t("settings.sessionHeapMaxOldSpace", undefined, "Memory limit per session")}
            value={config.sessionHeap?.maxOldSpaceMb ?? DEFAULT_SESSION_HEAP.maxOldSpaceMb}
            hint={
              <span data-testid="session-heap-effect-boundary">
                {t(
                  "settings.sessionHeapDescription",
                  undefined,
                  "Caps the JavaScript memory of each new pi session. Applies to newly started sessions only; no running session is resized. Not the same as Server › memory, which limits stored events.",
                )}
              </span>
            }
            onChange={(v) => update((c) => {
              c.sessionHeap = { ...(c.sessionHeap ?? {}), maxOldSpaceMb: v };
            })}
          />
          <RowSelect
            label={t("settings.spawnStrategyRow", undefined, "How + Session starts pi")}
            testId="strategy"
            keyName="spawnStrategy"
            help={i18nT("settings.hint.sessionStrategy", undefined, "Tmux keeps a terminal you can join from a shell. Headless runs detached and uses less.")}
            value={config.spawnStrategy}
            options={[{ value: "headless", label: "Headless (lighter)" }, { value: "tmux", label: "Tmux (attachable)" }]}
            onChange={(v) => update((c) => { c.spawnStrategy = v as typeof c.spawnStrategy; })}
          />
          {/* Windows-only (gitSourceReadout null elsewhere). See change: embed-git-bash-on-windows, fix-windows-bundled-bash-exe. */}
          {gitSourceReadout && (
            <RowSelect
              label={i18nT("git.gitBashSource", undefined, "Git source (Windows)")}
              testId="git-path"
              keyName="windowsGitSource"
              help={<>
                {i18nT("common.currentlyActive", undefined, "Active now:")}{" "}
                <strong>{gitSourceReadout.source}</strong>
                {gitSourceReadout.gitPath ? <> (<code>{gitSourceReadout.gitPath}</code>{gitSourceReadout.gitVersion ? `, ${gitSourceReadout.gitVersion}` : ""})</> : null}
                . {i18nT("git.gitSourceTakesEffect", undefined, "New sessions only. Ignored on macOS and Linux.")}
              </>}
              value={config.windowsGitSource ?? "auto"}
              options={[
                { value: "auto", label: "Auto" },
                { value: "host", label: "Installed Git only" },
                { value: "bundled", label: "Bundled Git only" },
              ]}
              onChange={(v) => update((c) => { c.windowsGitSource = v as "auto" | "host" | "bundled"; })}
            />
          )}
          {gitSourceReadout && (
            <RowSelect
              label={i18nT("git.bashSource", undefined, "Bash for commands (Windows)")}
              testId="sessions-bash-src"
              keyName="windowsBashSource"
              help={<>
                {gitSourceReadout.shellPath ? <><code>{gitSourceReadout.shellPath}</code>. </> : null}
                {i18nT("git.bashSourceHint", undefined, "Changes the PATH order only while the Git source is bundled. New sessions only.")}
              </>}
              value={config.windowsBashSource ?? "bundled"}
              options={[
                { value: "bundled", label: i18nT("git.bashSourceBundled", undefined, "Bundled bash") },
                { value: "host", label: i18nT("git.bashSourceHost", undefined, "bash.exe on PATH (WSL)") },
              ]}
              onChange={(v) => update((c) => { c.windowsBashSource = v as "bundled" | "host"; })}
            />
          )}
        </div>
      </Advanced>
    </>
  );
}
