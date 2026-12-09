/**
 * Step bodies for the Wi-Fi / mesh / public way-in cards. Each reuses the section
 * components the Settings ▸ Network ▸ Gateway page composes — cards and settings
 * cannot drift — and states its exposure consequence BEFORE its primary action
 * (design D5, spec "Exposure consequence is stated before the action").
 *
 * See change: add-remote-access-wizard; settings-hotfix (task 9.10: rendered inline in the cards; pairing moved to the Devices section).
 */
import type { TunnelMode } from "@blackbelt-technology/pi-dashboard-shared/tunnel-provider.js";
import { useState } from "react";
import { disconnectTunnel } from "../../lib/gateway/gateway-api.js";
import { isLoopbackHost } from "../../lib/gateway/gateway-connection.js";
import type { GatewayProviderId } from "../../lib/gateway/gateway-providers.js";
import { useI18n } from "../../lib/i18n/i18n.js";
import { type ActionResult, restartServer, writeConfig } from "../../lib/remote-access/ra-api.js";
import { clearRun, saveRun } from "../../lib/remote-access/run-store.js";
import { bindInfo, openEntries, type ProviderKind } from "../../lib/remote-access/steps.js";
import { BTN_SMALL, HELP } from "../connectivity/connectivity-ui.js";
import { GatewayConnectToggle } from "../Gateway/GatewayConnectToggle.js";
import { GatewayDegradedBanner, GatewayReservedName } from "../Gateway/GatewayReservedName.js";
import { GatewaySetupSteps } from "../Gateway/GatewaySetupGuide.js";
import type { StepCtx } from "./ra-context.js";
import { Callout, PrimaryButton, REFUSED_FALLBACK, SmallButton, UnknownNote } from "./ra-ui.js";

/** Map a typed write outcome onto the dialog error region; returns true when it succeeded. */
function useOutcome(ctx: StepCtx) {
  const { t } = useI18n();
  return (r: ActionResult): boolean => {
    if (r.ok) {
      ctx.setError(null);
      return true;
    }
    ctx.setError(
      r.kind === "refused" ? t("remoteAccess.err.refused", undefined, REFUSED_FALLBACK) : r.message,
    );
    return false;
  };
}

const cfgOf = (ctx: StepCtx) => (ctx.snap.config.status === "value" ? ctx.snap.config.value : undefined);

// ── Choose provider ──────────────────────────────────────────────────

interface Choice {
  provider: GatewayProviderId;
  mode: TunnelMode;
  label: string;
}

/** Each provider mode appears once, in the card of its kind (spec "Provider choices are grouped by kind in the cards"). */
const CHOICES: Record<ProviderKind, Choice[]> = {
  mesh: [
    { provider: "tailscale", mode: "private", label: "tailscale" },
    { provider: "zerotier", mode: "private", label: "zerotier" },
  ],
  public: [
    { provider: "zrok", mode: "public", label: "zrok" },
    { provider: "ngrok", mode: "public", label: "ngrok" },
    { provider: "tailscale", mode: "public", label: "tailscale funnel" },
  ],
};

export function ProviderBody({ ctx, kind, prefix }: { ctx: StepCtx; kind: ProviderKind; prefix: string }) {
  const { t } = useI18n();
  const report = useOutcome(ctx);
  const cfg = cfgOf(ctx);
  const stored = cfg?.tunnel?.provider as GatewayProviderId | undefined;
  const storedMode = (cfg?.tunnel?.mode as TunnelMode | undefined) ?? "public";
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const statusKnown = ctx.snap.status.status === "value";
  const connectedPrimary =
    !!stored && ctx.snap.status.status === "value" && (ctx.snap.status.value.connectedProviders ?? []).includes(stored);
  const readiness = ctx.snap.readiness;

  const choose = async (c: Choice) => {
    // Whether the primary is connected decides if a switch is allowed; until that is known, nothing is written.
    if (stored !== undefined && stored !== c.provider && !statusKnown) return;
    // A connected primary is never switched from here ("Make primary" is on the provider board under Advanced).
    if (connectedPrimary && c.provider !== stored) {
      setBlocked(true);
      return;
    }
    setBlocked(false);
    if (stored === undefined || stored !== c.provider || storedMode !== c.mode) {
      setBusy(true);
      const ok = report(await writeConfig({ tunnel: { provider: c.provider, mode: c.mode } }));
      setBusy(false);
      if (!ok) return;
      await ctx.refresh();
    }
    ctx.complete("provider");
  };

  const stateText = (id: GatewayProviderId): { text: string; installed: boolean } => {
    if (readiness.status !== "value") return { text: readiness.status === "error" ? t("remoteAccess.unknown", undefined, "unknown") : t("remoteAccess.checking", undefined, "Checking…"), installed: true };
    const state = readiness.value.find((r) => r.provider === id)?.state;
    if (state === "connected") return { text: t("remoteAccess.provider.connected", undefined, "Connected"), installed: true };
    if (state === "disconnected") return { text: t("remoteAccess.provider.ready", undefined, "Ready"), installed: true };
    if (state === "not-set") return { text: t("remoteAccess.provider.notSet", undefined, "Not set up"), installed: true };
    return { text: t("remoteAccess.provider.notInstalled", undefined, "Not installed"), installed: false };
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("remoteAccess.provider.group", undefined, "Provider")}>
        {CHOICES[kind].map((c) => {
          const selected = stored === c.provider && (c.mode === "public" ? storedMode === "public" : storedMode !== "public");
          const st = stateText(c.provider);
          return (
            <label
              key={`${c.provider}-${c.mode}`}
              className={`flex min-w-[10rem] flex-1 items-center gap-2 rounded-md border px-3 py-2 text-[13px] ${selected ? "border-[var(--accent-solid)] bg-[var(--bg-hover)]" : "border-[var(--border-secondary)]"}`}
            >
              <input
                type="radio"
                name={`${prefix}-provider`}
                data-testid={`${prefix}-provider-${c.provider}`}
                checked={selected}
                disabled={busy}
                onChange={() => void choose(c)}
              />
              <span className="font-semibold">{c.label}</span>
              <span className="ml-auto text-xs text-[var(--text-secondary)]">{st.text}</span>
              {!st.installed && (
                <button type="button" className="text-xs font-semibold text-[var(--accent-primary)]" data-testid={`${prefix}-install-${c.provider}`} onClick={() => void choose(c)}>
                  {t("remoteAccess.provider.install", undefined, "Install")}
                </button>
              )}
            </label>
          );
        })}
      </div>
      {blocked && (
        <Callout severity="warning" testId="remote-access-provider-blocked">
          {t(
            "remoteAccess.provider.connectedPrimary",
            { provider: stored ?? "" },
            `${stored} is connected, so it stays the primary. Disconnect it first, or connect the other provider and make it primary.`,
          )}{" "}
          <button type="button" data-testid="remote-access-provider-settings-link" className="underline" onClick={() => ctx.goto("advanced")}>
            {t("remoteAccess.provider.openBoard", undefined, "Open the provider board under Advanced")}
          </button>
        </Callout>
      )}
      {stored !== undefined && !statusKnown && <UnknownNote pending={ctx.snap.status.status === "error" ? "error" : "loading"} onRetry={() => void ctx.refresh()} />}
    </div>
  );
}

// ── Install / Enable ─────────────────────────────────────────────────

export function ProviderSetupBody({ ctx, part }: { ctx: StepCtx; part: "install" | "enable" }) {
  const { t } = useI18n();
  const provider = (cfgOf(ctx)?.tunnel?.provider ?? "zrok") as GatewayProviderId;
  return (
    <div className="space-y-3">
      <GatewaySetupSteps provider={provider} part={part} />
      <p className={HELP}>
        {part === "install"
          ? t("remoteAccess.install.help", undefined, "Run the command in a terminal. This step completes by itself once the client is detected.")
          : t("remoteAccess.enable.help", undefined, "This step completes by itself once the provider reports it is set up.")}
      </p>
      <SmallButton testId="remote-access-recheck" onClick={() => void ctx.ra.poll.tick()} disabled={ctx.ra.poll.inFlight}>
        {t("remoteAccess.recheck", undefined, "Check again")}
      </SmallButton>
    </div>
  );
}

// ── Public address (zrok) ────────────────────────────────────────────

export function AddressBody({ ctx }: { ctx: StepCtx }) {
  const { t } = useI18n();
  const report = useOutcome(ctx);
  const cfg = cfgOf(ctx);
  const name = cfg?.tunnel?.zrok?.reservedName;
  const status = ctx.snap.status.status === "value" ? ctx.snap.status.value : undefined;
  const degraded = status?.status === "active" ? status.degraded : undefined;

  const temporary = async () => {
    if (report(await writeConfig({ tunnel: { zrok: { persistent: false } } }))) {
      await ctx.refresh();
      ctx.complete("address");
    }
  };

  return (
    <div className="space-y-3">
      <GatewayDegradedBanner degraded={degraded} />
      <GatewayReservedName stored={name} onStoredChange={() => void ctx.refresh()} />
      <div className="flex flex-wrap items-center gap-2">
        <SmallButton testId="remote-access-temporary-address" onClick={() => void temporary()}>
          {t("remoteAccess.address.temporary", undefined, "Use a temporary address")}
        </SmallButton>
        {/* Releasing a reserved name is IRREVERSIBLE — the name returns to zrok's pool. Confirm-gated. */}
        {name && (
          <button
            type="button"
            data-testid="gateway-forget-reserved"
            className={BTN_SMALL}
            onClick={() => {
              const url = `https://${name}.shares.zrok.io`;
              if (
                !globalThis.confirm?.(
                  t(
                    "gateway.confirmRelease",
                    { url },
                    `Release ${url}? The name returns to zrok's global pool and anyone may claim it. Anyone you shared that URL with will no longer reach this dashboard.`,
                  ),
                )
              )
                return;
              void disconnectTunnel({ forget: true })
                .then(() => ctx.refresh())
                .catch((e) => ctx.setError(e instanceof Error ? e.message : t("gateway.err.disconnectFailed", undefined, "disconnect failed")));
            }}
          >
            {t("gateway.releaseReserved", undefined, "Release reserved URL")}
          </button>
        )}
      </div>
      <p className={HELP}>
        {t("remoteAccess.address.help", undefined, "A temporary address changes every time you go online. A reserved name keeps the same address.")}
      </p>
    </div>
  );
}

// ── Go online ────────────────────────────────────────────────────────

export function ConnectBody({ ctx }: { ctx: StepCtx }) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      <Callout severity="info" testId="remote-access-connect-consequence">
        <b>{t("remoteAccess.connect.consequenceLead", undefined, "Anyone with the address reaches a sign-in / request-access page.")}</b>{" "}
        {t("remoteAccess.connect.consequenceTail", undefined, "Nobody gets in until you approve their device or they sign in.")}
      </Callout>
      <GatewayConnectToggle onChanged={() => void ctx.refresh()} connectLabel={t("remoteAccess.turnOn", undefined, "Turn on")} />
    </div>
  );
}

// ── Listen on network ────────────────────────────────────────────────

const PINNED_SOURCES = new Set(["flag", "env"]);

export function BindBody({ ctx }: { ctx: StepCtx }) {
  const { t } = useI18n();
  const report = useOutcome(ctx);
  const [phase, setPhase] = useState<"idle" | "saving" | "restarting">("idle");
  const [restartFailed, setRestartFailed] = useState(false);
  const cfg = cfgOf(ctx);
  const info = bindInfo(ctx.snap);
  const source = cfg?.reachability?.bindHostSource ?? ctx.snap.live?.bindHostSource;
  const pinned = source !== undefined && PINNED_SOURCES.has(source);
  const open = cfg ? openEntries(cfg) : [];
  const saved = info.status === "value" && isLoopbackHost(info.value.resolved) && !isLoopbackHost(info.value.pending);
  const restartPending = saved || restartFailed;

  const restart = async () => {
    setPhase("restarting");
    // The restart IS what completes this step: persist it as done so the
    // resumed card reads "done", not "already set".
    saveRun({ ...ctx.run, done: ctx.run.done.includes("bind") ? ctx.run.done : [...ctx.run.done, "bind"] });
    const r = await restartServer();
    if (!r.ok) {
      // The config already holds 0.0.0.0; nothing may resume later.
      clearRun();
      setRestartFailed(true);
      setPhase("idle");
      report(r);
    }
  };

  const listen = async () => {
    setPhase("saving");
    // Binding 0.0.0.0 (not one NIC) keeps this computer's own localhost origin
    // working, so the post-restart reconnect — and local self-probes — still land.
    if (!report(await writeConfig({ bindHost: "0.0.0.0" }))) {
      setPhase("idle");
      return;
    }
    await restart();
  };

  if (info.status !== "value") return <UnknownNote pending={info.status === "loading" ? "loading" : "error"} onRetry={() => void ctx.refresh()} />;

  if (pinned) {
    const host = info.value.pending;
    return (
      <Callout severity="info" testId="remote-access-bind-pinned">
        {source === "env"
          ? t("remoteAccess.bind.pinnedEnv", { host }, `PI_DASHBOARD_HOST sets the bind host to ${host}. Change that variable and restart the server to listen on the network.`)
          : t("remoteAccess.bind.pinnedFlag", { host }, `A command-line flag (--host) sets the bind host to ${host}. Restart the server without it to listen on the network.`)}
      </Callout>
    );
  }

  return (
    <div className="space-y-3">
      <Callout severity="warning" testId="remote-access-bind-consequence">
        <b>
          {t(
            "remoteAccess.bind.consequenceAll",
            undefined,
            "The dashboard becomes reachable on every network this computer is connected to, including VPNs.",
          )}
        </b>{" "}
        {t(
          "remoteAccess.bind.consequenceHttp",
          undefined,
          "Devices there can open the request page over plain http (unencrypted). They still can't get in without your approval.",
        )}{" "}
        {t("remoteAccess.bind.consequenceRestart", undefined, "The server restarts.")}
        {open.length > 0 && (
          <>
            {" "}
            {t(
              "remoteAccess.bind.consequenceOpen",
              { n: String(open.length), list: open.join(", ") },
              `${open.length} network(s) are admitted without signing in (${open.join(", ")}): devices on them get full access without sign-in once the server listens.`,
            )}
          </>
        )}
      </Callout>
      {restartPending && (
        <p className="text-xs text-[var(--text-secondary)]" data-testid="remote-access-restart-pending">
          {t("remoteAccess.bind.restartPending", undefined, "Saved — restart pending.")}
        </p>
      )}
      {phase === "restarting" ? (
        <p role="status" className="text-xs text-[var(--text-secondary)]" data-testid="remote-access-restarting">
          {t("remoteAccess.bind.restarting", undefined, "Restarting the server… this card continues when it is back.")}
        </p>
      ) : restartPending ? (
        <PrimaryButton testId="remote-access-restart" onClick={() => void restart()}>
          {t("remoteAccess.bind.restart", undefined, "Restart")}
        </PrimaryButton>
      ) : (
        <PrimaryButton testId="remote-access-listen" onClick={() => void listen()} disabled={phase !== "idle"}>
          {t("remoteAccess.bind.listen", undefined, "Listen on all networks and restart")}
        </PrimaryButton>
      )}
    </div>
  );
}

// ── Let devices ask ──────────────────────────────────────────────────

export function AcceptBody() {
  const { t } = useI18n();
  return (
    <p className={HELP}>
      {t(
        "remoteAccess.accept.help",
        undefined,
        "Phones and laptops on the same Wi-Fi can ask to connect. You approve each one with a code. Turn on “Let devices on this network ask to join” below.",
      )}
    </p>
  );
}

// ── Who may enter ────────────────────────────────────────────────────

export function DoorBody({ ctx }: { ctx: StepCtx }) {
  const { t } = useI18n();
  const cfg = cfgOf(ctx);
  if (!cfg) return <UnknownNote pending={ctx.snap.config.status === "error" ? "error" : "loading"} onRetry={() => void ctx.refresh()} />;
  const open = openEntries(cfg);
  const sat = open.length === 0;
  return (
    <div className="space-y-3" data-testid="remote-access-door-body">
      {sat ? (
        <p className="text-xs text-[var(--text-secondary)]">
          {t("remoteAccess.door.ok", undefined, "No network is admitted without signing in, apart from this computer.")}
        </p>
      ) : (
        <Callout severity="warning" testId="remote-access-door-warning">
          {t(
            "remoteAccess.door.warning",
            { n: String(open.length), list: open.join(", ") },
            `${open.length} network(s) get full access without signing in: ${open.join(", ")}. A sign-in provider does not change that.`,
          )}
        </Callout>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="remote-access-who-may-enter-security-link"
          className={BTN_SMALL}
          onClick={() => ctx.goto("wifi-trust")}
        >
          {t("remoteAccess.door.openTrusted", undefined, "Show the trusted networks")}
        </button>
        {!sat && (
          <SmallButton
            testId="remote-access-door-continue"
            onClick={() => ctx.patchRun({ waived: [...(ctx.run.waived ?? []), "door"] })}
          >
            {t("remoteAccess.door.continueAnyway", undefined, "Continue anyway")}
          </SmallButton>
        )}
      </div>
    </div>
  );
}
