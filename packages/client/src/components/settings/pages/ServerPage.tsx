// System › Server: honest ports, idle shutdown, memory, Restart. See change: redesign-settings-ux-and-onboarding (tasks 14.1, 14.4).

import { DEFAULT_SERVER_HEAP } from "@blackbelt-technology/pi-dashboard-shared/heap-limits.js";
import { DEFAULT_MEMORY_LIMITS } from "@blackbelt-technology/pi-dashboard-shared/memory-limits.js";
import { mdiRestart } from "@mdi/js";
import { Icon } from "@mdi/react";
import { t as i18nT, useI18n } from "../../../lib/i18n/i18n.js";
import { Advanced, BTN, BTN_PRIMARY, ItemRow, Section } from "../kit/index.js";
import { MEMORY_LIMITS_SEED, MIB } from "../settings-config.js";
import { hasGuardConfig, ListenInterfaceField } from "./ListenInterfaceField.js";
import { useConfigPage } from "./page-context.js";
import { HeapMbField, StoreHeapCouplingWarning } from "./page-parts.js";
import { RowNumber, RowSelect, RowSwitch } from "./RowControls.js";

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one page = every server setting row (14.1)
export function ServerPage() {
  const { t } = useI18n();
  const { config, original, effectiveServerHeapMb, gatewayEndpoint, requestRailNavigate, restart, restartPendingForBindHost, restarting, saveOutcome, saving, servingPort: serving, setMessage, setServerHeapInvalid, update } = useConfigPage();
  const ml = config.memoryLimits;
  const setMl = (fn: (m: NonNullable<typeof config.memoryLimits>) => void) => update((c) => {
    if (!c.memoryLimits) c.memoryLimits = { ...MEMORY_LIMITS_SEED };
    fn(c.memoryLimits);
  });
  // `serving` is what the server reports (`/api/health.server.port`), never window.location.port.
  const portDiffers = serving !== undefined && original.port !== serving;
  // A saved change waiting for a restart: a saved port that differs from the serving one, a saved bind host,
  // or a Save that answered "restart required". Shown on the Restart control and the Save bar, not the header.
  const restartNeeded = portDiffers || restartPendingForBindHost || saveOutcome.kind === "restart";
  const heapMb = config.serverHeap?.maxOldSpaceMb ?? DEFAULT_SERVER_HEAP.maxOldSpaceMb;
  const replayOff = (ml?.maxReplayEvents ?? DEFAULT_MEMORY_LIMITS.maxReplayEvents) === 0;
  return (
    <>
      <Section title={t("settings.ports", undefined, "Ports")} help={t("settings.portsHelp", undefined, "Changing a port needs a restart, and breaks bookmarked addresses.")}>
        <RowNumber
          label={t("settings.webPort", undefined, "Web port")}
          testId="server-web-port"
          keyName="port"
          help={i18nT("settings.hint.httpPort", undefined, "Where the dashboard page and its API listen. Default 8000.")}
          value={config.port}
          onChange={(v) => update((c) => { c.port = v; })}
          status={config.port !== original.port ? <span className="rounded-full bg-[var(--bg-tertiary)] px-2 text-[11px] font-semibold text-[var(--severity-info-fg)]">{t("common.changed", undefined, "Changed")}</span> : undefined}
          noteTone={portDiffers ? "warning" : "success"}
          note={serving === undefined ? undefined : <span data-testid="server-serving-line">{portDiffers
            ? t("settings.servingDiffers", { serving: String(serving), saved: String(original.port) }, `Serving on :${serving} · ${original.port} applies after restart`)
            : t("settings.servingMatches", { serving: String(serving) }, `Serving on :${serving} · matches the saved value`)}</span>}
        />
        <RowNumber
          label={t("settings.piConnectionPort", undefined, "pi connection port")}
          testId="server-pi-port"
          keyName="piPort"
          help={i18nT("settings.hint.piGatewayPort", undefined, "Where pi sessions connect. Must be free on every machine running pi. Default 8001.")}
          value={config.piPort}
          onChange={(v) => update((c) => { c.piPort = v; })}
          note={gatewayEndpoint === undefined ? undefined : (
            <span
              data-testid="gateway-transport-live"
              data-transport={typeof gatewayEndpoint === "string" ? "unix" : gatewayEndpoint === null ? "none" : "tcp"}
            >
              {typeof gatewayEndpoint === "string"
                ? i18nT("settings.gatewayLiveSocket", undefined, "pi connects over a local socket now, so this port is not in use.")
                : gatewayEndpoint === null
                  ? i18nT("settings.gatewayLiveNone", undefined, "No bridge listener is currently bound.")
                  : i18nT("settings.gatewayLiveTcp", undefined, "Currently listening on port:")}
              {typeof gatewayEndpoint === "number" && <span className="ml-1 font-mono">{gatewayEndpoint}</span>}
            </span>
          )}
        />
        <ListenInterfaceField
          bindHost={config.bindHost ?? "127.0.0.1"}
          hasGuardConfig={hasGuardConfig(config)}
          onChange={(v) => update((c) => { c.bindHost = v; })}
        />
      </Section>
      <Section title={t("settings.idleShutdown", undefined, "Idle shutdown")}>
        <RowSwitch
          label={t("settings.autoShutdownRow", undefined, "Stop the server when idle")}
          testId="server-auto-shutdown"
          keyName="autoShutdown"
          help={i18nT("settings.hint.autoShutdown", undefined, "Stops the server once no session has been active for the time below. Off keeps it running.")}
          checked={!!config.autoShutdown}
          onChange={(v) => update((c) => { c.autoShutdown = v; })}
        />
        {config.autoShutdown && (
          <RowNumber
            indent
            label={t("settings.idleFor", undefined, "Idle for")}
            unit="s"
            testId="server-idle-seconds"
            keyName="shutdownIdleSeconds"
            help={i18nT("settings.hint.idleBeforeShutdown", undefined, "Counts from the last session event, not the last page view.")}
            value={config.shutdownIdleSeconds}
            onChange={(v) => update((c) => { c.shutdownIdleSeconds = v; })}
          />
        )}
      </Section>
      {/* Server V8 heap. Separate from the session memory limits: this bounds the PROCESS, those
          bound the event store the process holds. See change: bound-session-heap-and-gc-telemetry. */}
      <Section title={t("settings.memory", undefined, "Memory")} help={t("settings.serverHeapDescription", undefined, "Server memory takes effect on the next restart.")}>
        <p data-testid="server-heap-effect-boundary" className="text-[12px] text-[var(--text-secondary)]">
          {t("settings.serverHeapDescription", undefined, "Takes effect on the next restart of the dashboard server, including the in-place restart button. Bounds the V8 heap only — the process also holds memory outside it.")}
        </p>
        <HeapMbField
          testId="server-heap-max-old-space"
          onValidityChange={setServerHeapInvalid}
          label={t("settings.serverMemoryLimit", undefined, "Server memory limit")}
          value={heapMb}
          hint={t("settings.hint.serverHeapMaxOldSpace", undefined, `The most memory the server may use for its own heap. Default ${DEFAULT_SERVER_HEAP.maxOldSpaceMb} MB. Raise it if health shows memory staying high.`)}
          onChange={(v) => update((c) => { c.serverHeap = { ...(c.serverHeap ?? {}), maxOldSpaceMb: v }; })}
        />
        {typeof effectiveServerHeapMb === "number" && heapMb !== effectiveServerHeapMb && (
          <p data-testid="server-heap-divergence" className="text-[12px] text-[var(--severity-warning-fg)]">
            {t("settings.heap.serverDivergence", { mb: String(effectiveServerHeapMb) }, `The running server was started with ${effectiveServerHeapMb} MB. The configured value takes effect on the next restart.`)}
          </p>
        )}
        <StoreHeapCouplingWarning config={config} testId="server-heap-store-heap-warning" />
      </Section>
      <Section title={t("settings.remoteAccessSection", undefined, "Remote access")}>
        <ItemRow
          title={t("settings.tunnelAndWatchdog", undefined, "Tunnel and watchdog")}
          testId="server-remote"
          meta={t("settings.tunnelLivesElsewhere", undefined, "Lives in Security & access, Remote access.")}
          help={t("settings.tunnelHelp", undefined, "Reach the dashboard from outside. All five tunnel settings are kept there.")}
          action={<button type="button" data-testid="server-remote-link" className={BTN} onClick={() => requestRailNavigate("/settings/remote-access")}>{t("common.open", undefined, "Open")}</button>}
        />
      </Section>
      <Advanced count={7} label={t("settings.sessionMemoryLimits", undefined, "Session memory limits")}>
        <p className="text-[12px] text-[var(--text-secondary)]">{t("settings.memoryLimitsRestart", undefined, "Requires server restart.")}</p>
        <RowNumber
          label={t("settings.eventsKept", undefined, "Events kept per session")} testId="server-max-events" keyName="memoryLimits.maxEventsPerSession"
          help={i18nT("settings.hint.maxEventsPerSession", undefined, "Older events are trimmed from the middle so the start of the chat survives. 0 = unlimited. Needs a restart.")}
          value={ml?.maxEventsPerSession ?? 200} onChange={(v) => setMl((m) => { m.maxEventsPerSession = v; })}
        />
        {/* Stored in bytes, shown in MiB. A floor applies (4x the per-event ceiling); health shows the
            effective value. See change: bound-event-store-by-bytes (D5, F1/F3/F7). */}
        <RowNumber
          label={t("settings.sizeKept", undefined, "Size kept per session")} unit="MiB" testId="server-max-bytes" keyName="memoryLimits.maxBytesPerSession"
          help={i18nT("settings.hint.maxBytesPerSession", undefined, "Oldest tool and subagent noise goes first. A floor applies; health shows the effective value. 0 = unlimited.")}
          note={t("settings.sizeKeptNote", undefined, "A floor applies; health shows the effective value.")}
          value={Math.round((ml?.maxBytesPerSession ?? DEFAULT_MEMORY_LIMITS.maxBytesPerSession) / MIB)} onChange={(v) => setMl((m) => { m.maxBytesPerSession = v * MIB; })}
        />
        <RowNumber
          label={t("settings.longestText", undefined, "Longest stored text")} unit="chars" testId="server-max-string" keyName="memoryLimits.maxStringFieldSize"
          help={i18nT("settings.hint.maxStringTruncation", undefined, "Long strings inside stored events are cut to this length. 0 = never cut.")}
          value={ml?.maxStringFieldSize ?? 4000} onChange={(v) => setMl((m) => { m.maxStringFieldSize = v; })}
        />
        <RowNumber
          label={t("settings.browserSendBuffer", undefined, "Browser send buffer")} unit="bytes" testId="server-ws-buffer" keyName="memoryLimits.maxWsBufferBytes"
          help={i18nT("settings.hint.maxWsBuffer", undefined, "If one slow browser falls behind by more than this, messages to it are dropped instead of queued. 0 = no limit.")}
          value={ml?.maxWsBufferBytes ?? 4194304} onChange={(v) => setMl((m) => { m.maxWsBufferBytes = v; })}
        />
        <RowNumber
          label={t("settings.totalSize", undefined, "Total size across sessions")} unit="MiB" testId="server-max-total" keyName="memoryLimits.maxTotalEventBytes"
          help={i18nT("settings.hint.maxTotalEventBytes", undefined, "Idle sessions are evicted first and re-read from their transcript when reopened. 0 = unlimited.")}
          value={Math.round((ml?.maxTotalEventBytes ?? DEFAULT_MEMORY_LIMITS.maxTotalEventBytes) / MIB)} onChange={(v) => setMl((m) => { m.maxTotalEventBytes = v * MIB; })}
        />
        <StoreHeapCouplingWarning config={config} testId="memory-limits-store-heap-warning" />
        <RowNumber
          label={t("settings.sessionsKept", undefined, "Sessions kept in memory")} testId="server-max-cached" keyName="memoryLimits.maxCachedSessions"
          help={i18nT("settings.hint.maxCachedSessions", undefined, "Beyond this, the least recently used idle session is evicted.")}
          value={ml?.maxCachedSessions ?? DEFAULT_MEMORY_LIMITS.maxCachedSessions} onChange={(v) => setMl((m) => { m.maxCachedSessions = v; })}
        />
        <RowNumber
          label={t("settings.eventsOnReopen", undefined, "Events sent when reopening")} testId="server-max-replay" keyName="memoryLimits.maxReplayEvents"
          help={i18nT("settings.hint.maxReplayEvents", undefined, "Keeps the start and the latest messages; earlier ones load on demand. 0 = unlimited.")}
          value={ml?.maxReplayEvents ?? DEFAULT_MEMORY_LIMITS.maxReplayEvents} onChange={(v) => setMl((m) => { m.maxReplayEvents = v; })}
        />
        {/* Inert at `maxReplayEvents: 0`: disabled with an explanation, never hidden.
            See change: add-tail-only-replay-window (D1, D10). */}
        <RowSelect
          label={t("settings.replayWindowMode", undefined, "Replay window shape")} testId="server-replay-mode" keyName="memoryLimits.replayWindowMode"
          disabled={replayOff}
          help={replayOff
            ? i18nT("settings.hint.replayWindowModeInert", undefined, "Has no effect until Events sent when reopening is above 0.")
            : i18nT("settings.hint.replayWindowMode", undefined, "Keep start and recent: the session's opening messages stay pinned above the gap. Recent only: the transcript opens on the latest messages and loads earlier ones as you scroll up. Affects every client of this server.")}
          value={ml?.replayWindowMode ?? DEFAULT_MEMORY_LIMITS.replayWindowMode}
          options={[
            { value: "head-tail", label: i18nT("settings.replayWindowMode.headTail", undefined, "Keep start and recent") },
            { value: "tail-only", label: i18nT("settings.replayWindowMode.tailOnly", undefined, "Recent only") },
          ]}
          onChange={(v) => setMl((m) => { m.replayWindowMode = v as "head-tail" | "tail-only"; })}
        />
        <p data-testid="memory-limits-replay-help" className="text-[12px] text-[var(--text-secondary)]">
          {i18nT("settings.help.replayWindowRetention", undefined, "Events sent when reopening decides how much of a session the browser receives up front; Events kept per session decides how much the server still holds. Earlier messages can only be loaded on demand while the server still holds them.")}
        </p>
      </Advanced>
      <Section title={t("settings.restart", undefined, "Restart")}>
        <ItemRow
          title={t("settings.restartServer", undefined, "Restart server")}
          testId="server-restart"
          meta={t("settings.restartServerMeta", undefined, "Sessions keep running while the server restarts.")}
          action={(
            <button
              type="button"
              onClick={() => { setMessage(null); restart.run(); }}
              disabled={restarting || saving}
              className={restartNeeded ? BTN_PRIMARY : BTN}
              title={restartPendingForBindHost
                ? t("settings.restartPendingBindHost", undefined, "Restart required — the saved listen interface is not the one this server bound")
                : t("settings.restartServer", undefined, "Restart server")}
              data-testid="settings-restart-button"
              data-restart-pending={restartNeeded ? "true" : "false"}
            >
              <Icon path={mdiRestart} size={0.6} aria-hidden />
              {restarting ? t("common.restarting", undefined, "Restarting...") : t("settings.restartServer", undefined, "Restart server")}
              {restartNeeded && (
                <span
                  data-testid="settings-restart-pending-dot"
                  role="img"
                  aria-label={t("settings.restartPending", undefined, "Restart pending")}
                  className="ml-1 inline-block size-2 rounded-full bg-[var(--severity-warning-fg)]"
                />
              )}
            </button>
          )}
        />
        {restartNeeded && (
          <p role="status" data-testid="server-restart-note" className="text-[12px] text-[var(--text-secondary)]">
            {t("settings.restartNeededNote", undefined, "Saved changes to the web port, listen interface or memory apply when the server restarts.")}
          </p>
        )}
      </Section>
    </>
  );
}
