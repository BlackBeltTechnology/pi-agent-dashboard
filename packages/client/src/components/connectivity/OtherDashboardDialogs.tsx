/**
 * Dialogs of System › Other dashboards: "Add a dashboard" (address → Test connection → name → Add;
 * Add only after a passing test, so a typo never lands in the list) and "Rename".
 * See change: redesign-settings-ux-and-onboarding (task 14.3; mock settings-other-dashboards).
 */
import { formatHostPort } from "@blackbelt-technology/pi-dashboard-shared/host-port.js";
import { type RouteScheme, routeKey } from "@blackbelt-technology/pi-dashboard-shared/server-routes.js";
import { mdiLoading } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { addKnownServer } from "../../lib/api/known-servers-api.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { logRejection } from "../../lib/report-error.js";
import { checkRoute } from "../../lib/server-route-check.js";
import { parseRouteInput } from "../../lib/util/parse-host-input.js";
import { DialogPortal } from "../primitives/DialogPortal.js";
import { BTN, BTN_PRIMARY, CONTROL } from "../settings/kit/index.js";
import { errorMessage } from "./connectivity-ui.js";

function Modal({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <DialogPortal>
      <div className="fixed inset-0 z-dialog flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
        <div role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}
          className="w-full max-w-[420px] rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 shadow-xl">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">{label}</h2>
          {children}
        </div>
      </div>
    </DialogPortal>
  );
}

function Field({ label, help, children }: { label: string; help?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[13px] font-medium text-[var(--text-primary)]">{label}</label>
      {children(id)}
      {help && <p className="text-[12px] text-[var(--text-secondary)]">{help}</p>}
    </div>
  );
}

type Stage = "idle" | "testing" | "ok" | "fail";

export function AddDashboardDialog({ storedKeys, offerHttpsAdd, onClose, onAdded }: {
  /** `routeKey` of every stored route: adding one of these is refused locally. */
  storedKeys: ReadonlySet<string>;
  offerHttpsAdd: boolean;
  onClose: () => void;
  onAdded: () => void;
}) {
  const [address, setAddress] = useState("");
  const [name, setName] = useState("");
  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState<string | null>(null);
  const [route, setRoute] = useState<{ host: string; port: number; scheme: RouteScheme } | null>(null);
  const [fingerprint, setFingerprint] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one validation ladder, early returns
  const test = async () => {
    const parsed = parseRouteInput(address);
    if (!parsed) return setError(i18nT("connection.manualInvalid", undefined, "Enter a host like 192.168.1.42:8000 or http://office-mac.local:8000"));
    if (parsed.scheme === "https" && !offerHttpsAdd) return setError(i18nT("connection.manualHttpsUnsupported", undefined, "This dashboard server is too old to store https addresses. Update it first."));
    if (storedKeys.has(routeKey(parsed))) return setError(i18nT("connection.manualAlreadyAdded", { address: formatHostPort(parsed.host, parsed.port) }, "{address} is already added."));
    setError(null);
    setStage("testing");
    const check = await checkRoute(parsed);
    if (!alive.current) return;
    // Answering is enough to add: only silence and a forged proof stop it.
    if (check.kind === "unreachable" || check.kind === "invalid-proof") return setStage("fail");
    setRoute(parsed);
    setFingerprint(check.kind === "proven" ? check.fingerprint : undefined);
    if (!name.trim()) setName(parsed.host);
    setStage("ok");
  };

  const save = async () => {
    if (!route) return;
    setBusy(true);
    try {
      await addKnownServer(route.host, route.port, name.trim(), fingerprint, route.scheme === "https" ? "https" : undefined);
      onAdded();
    } catch (e) {
      setError(errorMessage(e, i18nT("connection.manualFailed", undefined, "Failed to add server")));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  return (
    <Modal label={i18nT("settings.otherDashboards.addTitle", undefined, "Add a dashboard")} onClose={onClose}>
      <div className="mt-3 flex flex-col gap-3">
        <Field label={i18nT("connection.address", undefined, "Address")} help={i18nT("settings.otherDashboards.addressHelp", undefined, "The address you see in the other computer's browser, like 192.168.10.57:8000 or a link.")}>
          {(id) => (
            <input id={id} type="text" autoFocus className={`${CONTROL} font-mono`} placeholder="192.168.10.57:8000" value={address}
              aria-invalid={error ? true : undefined}
              onChange={(e) => { setAddress(e.target.value); setStage("idle"); setError(null); }} />
          )}
        </Field>
        <div className="flex flex-wrap items-center gap-2" data-testid="add-test-row">
          <button type="button" className={BTN} disabled={address.trim() === "" || stage === "testing"} data-testid="add-test"
            onClick={() => void test().catch(logRejection("AddDashboardDialog.test"))}>
            {stage === "testing" && <Icon path={mdiLoading} size={0.55} spin aria-hidden />}
            {i18nT("settings.otherDashboards.test", undefined, "Test connection")}
          </button>
          {stage === "ok" && <span className="text-[12px] font-semibold text-[var(--severity-success-fg)]">{i18nT("settings.otherDashboards.reachable", undefined, "Reachable")}</span>}
        </div>
        {stage === "fail" && (
          <p role="alert" data-testid="add-fail" className="text-[13px] text-[var(--severity-error-fg)]">
            {i18nT("settings.otherDashboards.noAnswer", undefined, "Nothing answered at that address. Check that the dashboard is running there and that you are on the same network.")}
          </p>
        )}
        {error && <p role="alert" className="text-[13px] text-[var(--severity-error-fg)]">{error}</p>}
        {stage === "ok" && (
          <Field label={i18nT("common.name", undefined, "Name")}>
            {(id) => <input id={id} type="text" className={CONTROL} value={name} onChange={(e) => setName(e.target.value)} />}
          </Field>
        )}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={BTN} onClick={onClose} data-testid="add-cancel">{i18nT("common.cancel", undefined, "Cancel")}</button>
        <button type="button" className={BTN_PRIMARY} disabled={stage !== "ok" || name.trim() === "" || busy} data-testid="add-save"
          onClick={() => void save().catch(logRejection("AddDashboardDialog.save"))}>
          {i18nT("common.add", undefined, "Add")}
        </button>
      </div>
    </Modal>
  );
}

export function RenameDashboardDialog({ current, onClose, onSave }: { current: string; onClose: () => void; onSave: (name: string) => Promise<string | null> }) {
  const [name, setName] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    const err = await onSave(name.trim());
    setBusy(false);
    if (err) setError(err);
  };
  return (
    <Modal label={i18nT("settings.otherDashboards.renameTitle", { name: current }, "Rename {name}")} onClose={onClose}>
      <div className="mt-3">
        <Field label={i18nT("common.name", undefined, "Name")}>
          {(id) => <input id={id} type="text" autoFocus className={CONTROL} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        {error && <p role="alert" className="mt-2 text-[13px] text-[var(--severity-error-fg)]">{error}</p>}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={BTN} onClick={onClose}>{i18nT("common.cancel", undefined, "Cancel")}</button>
        <button type="button" className={BTN_PRIMARY} disabled={name.trim() === "" || busy} onClick={() => void submit().catch(logRejection("RenameDashboardDialog.save"))}>
          {i18nT("common.save", undefined, "Save")}
        </button>
      </div>
    </Modal>
  );
}
