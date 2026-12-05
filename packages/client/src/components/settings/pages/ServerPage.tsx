// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import { NumberField, SelectField, ToggleField } from "@blackbelt-technology/dashboard-plugin-runtime";
import { DEFAULT_SERVER_HEAP } from "@blackbelt-technology/pi-dashboard-shared/heap-limits.js";
import { DEFAULT_MEMORY_LIMITS } from "@blackbelt-technology/pi-dashboard-shared/memory-limits.js";
import { mdiRestart } from "@mdi/js";
import { Icon } from "@mdi/react";
import { t as i18nT, useI18n } from "../../../lib/i18n/i18n.js";
import { BTN, Section as KitSection, Row } from "../kit/index.js";
import { MEMORY_LIMITS_SEED, MIB } from "../settings-config.js";
import { hasGuardConfig, ListenInterfaceField } from "./ListenInterfaceField.js";
import { useConfigPage } from "./page-context.js";
import { GatedGroup, HeapMbField, Section, StoreHeapCouplingWarning } from "./page-parts.js";

export function ServerPage() {
  const { t } = useI18n();
  const { config, effectiveServerHeapMb, gatewayEndpoint, restart, restartPendingForBindHost, restarting, saving, setMessage, setServerHeapInvalid, update } = useConfigPage();
  return (
    <>
                <Section title={t("settings.ports", undefined, "Ports")}>
                  <NumberField label={t("settings.httpPort", undefined, "HTTP Port")} value={config.port} onChange={(v) => update((c) => { c.port = v; })} hint={i18nT("settings.hint.httpPort", undefined, "Port the dashboard web UI and REST API listen on. Changing it needs a restart and breaks bookmarked URLs. Default 8000.")} />
                  <NumberField label={t("settings.piGatewayPort", undefined, "Pi Gateway Port")} value={config.piPort} onChange={(v) => update((c) => { c.piPort = v; })} hint={i18nT("settings.hint.piGatewayPort", undefined, "Port pi sessions connect their bridge WebSocket to. Must be free and reachable from every machine running pi. Default 8001.")} />
                  {gatewayEndpoint !== undefined && (
                    <p
                      className="text-xs text-[var(--text-tertiary)] -mt-2 mb-3"
                      data-testid="gateway-transport-live"
                      data-transport={typeof gatewayEndpoint === "string" ? "unix" : gatewayEndpoint === null ? "none" : "tcp"}
                    >
                      {typeof gatewayEndpoint === "string"
                        ? i18nT("settings.gatewayLiveSocket", undefined, "Currently serving bridges on a local socket:")
                        : gatewayEndpoint === null
                          ? i18nT("settings.gatewayLiveNone", undefined, "No bridge listener is currently bound.")
                          : i18nT("settings.gatewayLiveTcp", undefined, "Currently listening on port:")}
                      {gatewayEndpoint !== null && (
                        <span className="ml-1 font-mono break-all">{String(gatewayEndpoint)}</span>
                      )}
                    </p>
                  )}
                  <ListenInterfaceField
                    bindHost={config.bindHost ?? "127.0.0.1"}
                    hasGuardConfig={hasGuardConfig(config)}
                    onChange={(v) => update((c) => { c.bindHost = v; })}
                  />
                </Section>
                <Section title={t("settings.idleShutdown", undefined, "Idle shutdown")}>
                  <ToggleField label={t("settings.autoShutdown", undefined, "Auto Shutdown")} value={config.autoShutdown} onChange={(v) => update((c) => { c.autoShutdown = v; })} hint={i18nT("settings.hint.autoShutdown", undefined, "Stop the server once no session has been active for the window below. Off keeps it running forever.")} />
                  {config.autoShutdown && (
                    <GatedGroup>
                      <NumberField label={i18nT("status.idleSecondsBeforeShutdown", undefined, "Idle before shutdown")} unit="s" value={config.shutdownIdleSeconds} onChange={(v) => update((c) => { c.shutdownIdleSeconds = v; })} hint={i18nT("settings.hint.idleBeforeShutdown", undefined, "Idle time before shutting down. Counts from the last session event, not the last page view.")} />
                    </GatedGroup>
                  )}
                </Section>
                {/* Server V8 heap. Separate from Memory Limits below: this
                    bounds the PROCESS, that bounds the event store the process
                    holds. See change: bound-session-heap-and-gc-telemetry. */}
                <Section title={t("settings.serverHeap", undefined, "Server memory (V8 heap)")}>
                  <p
                    data-testid="server-heap-effect-boundary"
                    className="text-xs text-[var(--text-tertiary)] mb-2"
                  >
                    {t(
                      "settings.serverHeapDescription",
                      undefined,
                      "Takes effect on the next restart of the dashboard server, including the in-place restart button. Bounds the V8 heap only — the process also holds memory outside it.",
                    )}
                  </p>
                  <HeapMbField
                    testId="server-heap-max-old-space"
                    onValidityChange={setServerHeapInvalid}
                    label={t("settings.serverHeapMaxOldSpace", undefined, "Server heap ceiling")}
                    value={config.serverHeap?.maxOldSpaceMb ?? DEFAULT_SERVER_HEAP.maxOldSpaceMb}
                    hint={t(
                      "settings.hint.serverHeapMaxOldSpace",
                      undefined,
                      `Old-space ceiling for the dashboard server. Default ${DEFAULT_SERVER_HEAP.maxOldSpaceMb} MB, sized to the event-store byte budget. Raise it if health shows sustained heap use or a climbing major-GC count.`,
                    )}
                    onChange={(v) => update((c) => {
                      c.serverHeap = { ...(c.serverHeap ?? {}), maxOldSpaceMb: v };
                    })}
                  />
                  {typeof effectiveServerHeapMb === "number" &&
                    (config.serverHeap?.maxOldSpaceMb ?? DEFAULT_SERVER_HEAP.maxOldSpaceMb) !==
                      effectiveServerHeapMb && (
                      <p
                        data-testid="server-heap-divergence"
                        className="mt-1 text-xs text-amber-400"
                      >
                        {t(
                          "settings.heap.serverDivergence",
                          { mb: String(effectiveServerHeapMb) },
                          `The running server was started with ${effectiveServerHeapMb} MB. The configured value takes effect on the next restart.`,
                        )}
                      </p>
                    )}
                  <StoreHeapCouplingWarning config={config} testId="server-heap-store-heap-warning" />
                </Section>
                <Section title={t("settings.memoryLimits", undefined, "Memory Limits")}>
                  <p className="text-xs text-[var(--text-tertiary)] mb-2">
                    {t("settings.memoryLimitsDescription", undefined, "Controls for bounding server memory usage. Set to 0 to disable a limit. Requires server restart.")}
                  </p>
                  <NumberField
                    hint={i18nT("settings.hint.maxEventsPerSession", undefined, "Ring-buffer size per session. Older events are trimmed from the middle so the chat head survives. 0 = unlimited (grows without bound).")}
                    label={i18nT("session.maxEventsPerSession", undefined, "Max Events Per Session")}
                    value={config.memoryLimits?.maxEventsPerSession ?? 200}
                    onChange={(v) => update((c) => {
                      if (!c.memoryLimits) c.memoryLimits = { ...MEMORY_LIMITS_SEED };
                      c.memoryLimits.maxEventsPerSession = v;
                    })}
                  />
                  {/* Aggregate serialized-byte budget for ONE session. Stored
                      in bytes, shown in MiB (the operator unit). The hint
                      states the floor (the store clamps up to 4x the per-event
                      ceiling) and that the effective value is visible in
                      /api/health, because a configured value below the floor
                      is accepted as typed but not enforced verbatim.
                      See change: bound-event-store-by-bytes (D5, F1/F3/F7). */}
                  <NumberField
                    hint={i18nT("settings.hint.maxBytesPerSession", undefined, "Byte budget for events retained per session, in MiB. Oldest tool and subagent noise is dropped first so the chat head survives. A floor applies (the server clamps it up to 4x the per-event ceiling) and the effective value is shown in health. 0 = unlimited.")}
                    label={i18nT("session.maxBytesPerSession", undefined, "Max Bytes Per Session")}
                    unit="MiB"
                    value={Math.round((config.memoryLimits?.maxBytesPerSession ?? DEFAULT_MEMORY_LIMITS.maxBytesPerSession) / MIB)}
                    onChange={(v) => update((c) => {
                      if (!c.memoryLimits) c.memoryLimits = { ...MEMORY_LIMITS_SEED };
                      c.memoryLimits.maxBytesPerSession = v * MIB;
                    })}
                  />
                  <NumberField
                    hint={i18nT("settings.hint.maxStringTruncation", undefined, "Cut long strings inside stored events to this length. 0 = never truncate. Relieve memory pressure here before lowering the event cap.")}
                    label={i18nT("settings.maxStringTruncationChars", undefined, "Max string truncation")}
                    unit="chars"
                    value={config.memoryLimits?.maxStringFieldSize ?? 4000}
                    onChange={(v) => update((c) => {
                      if (!c.memoryLimits) c.memoryLimits = { ...MEMORY_LIMITS_SEED };
                      c.memoryLimits.maxStringFieldSize = v;
                    })}
                  />
                  <NumberField
                    hint={i18nT("settings.hint.maxWsBuffer", undefined, "Once a browser's outgoing buffer exceeds this, messages are dropped rather than queued — protects the server from one slow client. 0 = no limit.")}
                    label={i18nT("settings.maxWebsocketBufferBytes", undefined, "Max WebSocket buffer")}
                    unit="bytes"
                    value={config.memoryLimits?.maxWsBufferBytes ?? 4194304}
                    onChange={(v) => update((c) => {
                      if (!c.memoryLimits) c.memoryLimits = { ...MEMORY_LIMITS_SEED };
                      c.memoryLimits.maxWsBufferBytes = v;
                    })}
                  />
                  {/* Global aggregate byte budget — the binding constraint.
                      The per-session budget multiplies by the resident count,
                      so this bounds the SUM directly. Whole idle sessions are
                      evicted first; an evicted session is re-read from its
                      transcript when reopened. See change:
                      bound-event-store-by-bytes (D7, F1/F2/F3/F4). */}
                  <NumberField
                    hint={i18nT("settings.hint.maxTotalEventBytes", undefined, "Total byte budget for events retained across ALL sessions, in MiB. Whole idle sessions are evicted first and re-read from their transcript when reopened. 0 = unlimited.")}
                    label={i18nT("session.maxTotalEventBytes", undefined, "Max Total Event Bytes")}
                    unit="MiB"
                    value={Math.round((config.memoryLimits?.maxTotalEventBytes ?? DEFAULT_MEMORY_LIMITS.maxTotalEventBytes) / MIB)}
                    onChange={(v) => update((c) => {
                      if (!c.memoryLimits) c.memoryLimits = { ...MEMORY_LIMITS_SEED };
                      c.memoryLimits.maxTotalEventBytes = v * MIB;
                    })}
                  />
                  <StoreHeapCouplingWarning config={config} testId="memory-limits-store-heap-warning" />
                  {/* Resident session count — the multiplier on every
                      per-session bound, previously hardcoded at 100 with no
                      operator control. See change: bound-event-store-by-bytes
                      (D8, F2/F4). */}
                  <NumberField
                    hint={i18nT("settings.hint.maxCachedSessions", undefined, "How many sessions the server keeps in memory. Beyond this the least-recently-used idle session is evicted and re-read from its transcript when reopened.")}
                    label={i18nT("session.maxCachedSessions", undefined, "Max Cached Sessions")}
                    value={config.memoryLimits?.maxCachedSessions ?? DEFAULT_MEMORY_LIMITS.maxCachedSessions}
                    onChange={(v) => update((c) => {
                      if (!c.memoryLimits) c.memoryLimits = { ...MEMORY_LIMITS_SEED };
                      c.memoryLimits.maxCachedSessions = v;
                    })}
                  />
                  {/* The hint names the OUTCOME ("keeps the start and the most
                      recent"), not the mechanism ("head/tail window"), mirroring
                      the sibling maxEventsPerSession hint. The section's shared
                      "Requires server restart" line covers this control too.
                      See change: lazy-load-session-history. */}
                  <NumberField
                    hint={i18nT("settings.hint.maxReplayEvents", undefined, "Cap events sent to the browser when reopening a session. Keeps the start and the most recent messages; earlier ones load on demand. 0 = unlimited.")}
                    label={i18nT("session.maxReplayEvents", undefined, "Max Replay Events")}
                    value={config.memoryLimits?.maxReplayEvents ?? DEFAULT_MEMORY_LIMITS.maxReplayEvents}
                    onChange={(v) => update((c) => {
                      if (!c.memoryLimits) c.memoryLimits = { ...MEMORY_LIMITS_SEED };
                      c.memoryLimits.maxReplayEvents = v;
                    })}
                  />
                  {/* The mode is INERT at `maxReplayEvents: 0` — no window
                      forms, so there is no shape to choose. Disabled with an
                      explanation rather than hidden: hiding it would make the
                      dependency invisible.

                      The hint carries BOTH the tradeoff (opening messages are
                      omitted) and the SCOPE. Scope is not a detail:
                      `memoryLimits` is server config consulted before any
                      per-client preference, so flipping this changes the
                      transcript shape for every client of this server.
                      See change: add-tail-only-replay-window (D1, D10). */}
                  <SelectField
                    label={i18nT("settings.replayWindowMode", undefined, "Replay window shape")}
                    hint={
                      (config.memoryLimits?.maxReplayEvents ?? DEFAULT_MEMORY_LIMITS.maxReplayEvents) === 0
                        ? i18nT(
                            "settings.hint.replayWindowModeInert",
                            undefined,
                            "Has no effect until Max Replay Events is set to a positive value.",
                          )
                        : i18nT(
                            "settings.hint.replayWindowMode",
                            undefined,
                            "Keep start and recent: the session's opening messages stay pinned above the gap. Recent only: the transcript opens on the latest messages and loads earlier ones as you scroll up, omitting the opening messages. Affects every client of this server.",
                          )
                    }
                    disabled={(config.memoryLimits?.maxReplayEvents ?? DEFAULT_MEMORY_LIMITS.maxReplayEvents) === 0}
                    value={config.memoryLimits?.replayWindowMode ?? DEFAULT_MEMORY_LIMITS.replayWindowMode}
                    options={[
                      { value: "head-tail", label: i18nT("settings.replayWindowMode.headTail", undefined, "Keep start and recent") },
                      { value: "tail-only", label: i18nT("settings.replayWindowMode.tailOnly", undefined, "Recent only") },
                    ]}
                    onChange={(v) => update((c) => {
                      if (!c.memoryLimits) c.memoryLimits = { ...MEMORY_LIMITS_SEED };
                      c.memoryLimits.replayWindowMode = v as "head-tail" | "tail-only";
                    })}
                  />
                  {/* UNCONDITIONAL. A conditional warning comparing the two
                      values is both backwards and undecidable: when
                      `maxEventsPerSession <= maxReplayEvents` no window forms at
                      all, so the warned-about pairing is inert; the genuinely
                      harmful case depends on session size, unknowable at
                      settings time. State the interaction instead.
                      See change: fix-lazy-history-backfill-ux (D8). */}
                  <p
                    data-testid="memory-limits-replay-help"
                    className="text-xs text-[var(--text-secondary)]"
                  >
                    {i18nT(
                      "settings.help.replayWindowRetention",
                      undefined,
                      "Max Replay Events and Max Events Per Session work together: the replay window decides how much of a session the browser receives up front, while the event cap decides how much the server still holds. Earlier messages can only be loaded on demand while the server still holds them.",
                    )}
                  </p>
                </Section>
                <KitSection title={t("settings.restart", undefined, "Restart")}>
                  <Row
                    label={t("settings.restartServer", undefined, "Restart server")}
                    note={t("settings.restartServerMeta", undefined, "Sessions keep running while the server restarts.")}
                  >
                    <button
                      type="button"
                      onClick={() => { setMessage(null); restart.run(); }}
                      disabled={restarting || saving}
                      className={BTN}
                      title={
                        restartPendingForBindHost
                          ? t("settings.restartPendingBindHost", undefined, "Restart required — the saved listen interface is not the one this server bound")
                          : t("settings.restartServer", undefined, "Restart server")
                      }
                      data-testid="settings-restart-button"
                      data-restart-pending={restartPendingForBindHost ? "true" : "false"}
                    >
                      <Icon path={mdiRestart} size={0.6} />
                      {restarting ? t("common.restarting", undefined, "Restarting...") : t("settings.restartServer", undefined, "Restart server")}
                      {restartPendingForBindHost && (
                        <span
                          data-testid="settings-restart-pending-dot"
                          aria-label={t("settings.restartPending", undefined, "Restart pending")}
                          className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-[var(--warn-fg,#e2b24a)]"
                        />
                      )}
                    </button>
                  </Row>
                </KitSection>
    </>
  );
}
