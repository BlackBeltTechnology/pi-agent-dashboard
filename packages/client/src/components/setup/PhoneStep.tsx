import { SettingsNotice } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiCheckCircle, mdiLoading } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useRef, useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { listPairedDevices } from "../../lib/pairing/paired-devices-api.js";
import { GatewayPairQR } from "../Gateway/GatewayPairQR.js";
import { CARD, H2, LEAD, OK_TEXT, QUIET_BTN } from "./setup-ui.js";
import { useLanReady } from "./useLanReady.js";

const POLL_MS = 2000;

/** The id of a device that was not there when the step opened (a phone that just paired). */
function useNewlyPaired(enabled: boolean): string | null {
  const [label, setLabel] = useState<string | null>(null);
  const baseline = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const devices = await listPairedDevices();
        if (!live) return;
        if (baseline.current === null) baseline.current = new Set(devices.map((d) => d.id));
        else {
          const fresh = devices.find((d) => !baseline.current?.has(d.id));
          if (fresh) return setLabel(fresh.label);
        }
      } catch {
        // keep polling
      }
      if (live) timer = setTimeout(() => void tick(), POLL_MS);
    };
    void tick();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [enabled]);
  return label;
}

/**
 * Pair your phone (optional, never counted): the SAME pairing view as Security & access › Remote access › Devices ›
 * Pair a device. "From anywhere" pairs through the tunnel link only, and only while the tunnel is on.
 * See change: redesign-settings-ux-and-onboarding (tasks 17.2, 17.6).
 */
export function PhoneStep({ anywhere, tunnelOn, awaitingRestart, onPairLater, onPaired }: {
  anywhere: boolean;
  tunnelOn: boolean;
  /** The preset changed `bindHost` and the server was restarted from setup. */
  awaitingRestart: boolean;
  onPairLater: () => void;
  onPaired: (label: string) => void;
}) {
  const lanReady = useLanReady(awaitingRestart && !anywhere);
  const noTunnel = anywhere && !tunnelOn;
  const showView = !noTunnel && lanReady;
  const paired = useNewlyPaired(showView);
  useEffect(() => {
    if (paired) onPaired(paired);
  }, [paired, onPaired]);
  const later = (
    <button type="button" className={`${QUIET_BTN} mt-3`} data-testid="setup-pair-later" onClick={onPairLater}>
      Pair later in Settings › Security &amp; access › Remote access
    </button>
  );
  return (
    <div data-testid="setup-phone">
      <h1 className={H2}>{i18nT("setup.phoneStep.pairYourPhone", undefined, "Pair your phone")}</h1>
      <p className={LEAD}>{anywhere ? "Your phone pairs through the tunnel link." : "On the same Wi-Fi, scan the code, then type the 8 digits it shows."}</p>
      {noTunnel ? (
        <>
          <div className="mt-4">
            <SettingsNotice tone="warning" testId="setup-tunnel-needed">
              The tunnel is off, so there is no link for your phone yet. Turn it on in Security &amp; access › Remote access, or pair later.
            </SettingsNotice>
          </div>
          {later}
        </>
      ) : !lanReady ? (
        <div role="status" data-testid="setup-restart-wait" className={`${CARD} mt-4 flex items-center gap-2 text-[13px] text-[var(--text-secondary)]`}>
          <Icon path={mdiLoading} size={0.7} aria-hidden className="animate-spin" />Waiting for the restart…
        </div>
      ) : (
        <>
          <div className="mt-4" data-testid="setup-pairing"><GatewayPairQR httpsOnly={anywhere} showLanPanel={!anywhere} /></div>
          <div role="status" data-testid="setup-pair-state" className={`mt-3 flex items-center gap-2 text-[13px] ${paired ? OK_TEXT : "text-[var(--text-secondary)]"}`}>
            {paired ? <><Icon path={mdiCheckCircle} size={0.7} aria-hidden />{paired} is paired.</> : "Waiting for your phone…"}
          </div>
          {!paired && later}
        </>
      )}
    </div>
  );
}
