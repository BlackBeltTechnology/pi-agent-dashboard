/**
 * Folder access › Trusted in pi: what the dashboard's trust confers on pi. First row "Trust folders
 * added without a dialog" (`piTrustMirror.sources.pinned`, default on, saved with the Save bar), the
 * effective list (folder, source, lifetime, "by default"), setup scripts, ignored entries with a reason
 * code, the reason-code list, pi's agent directory and, under "Trust settings", every other
 * `piTrustMirror` switch. "Stop trusting" / "Stop running" sit in ⋮ behind a confirm. Folder settings
 * (`folderCwd`) lists only that folder's rows and has no Save bar, so no switches.
 * See change: redesign-settings-ux-and-onboarding (task 13.4, spec pi-trust-mirror, mock 2026-12-01-settings-folder-access).
 */
import { SettingsActionError, SettingsStatusPill, useSettingsDraftSource } from "@blackbelt-technology/dashboard-plugin-runtime";
import { MIRROR_WITHHELD_LABELS, type MirrorSourceKind } from "@blackbelt-technology/pi-dashboard-shared/pi-trust-mirror-types.js";
import { mdiShieldAlertOutline, mdiShieldCheckOutline } from "@mdi/js";
import { useCallback, useEffect, useRef, useState } from "react";
import { revokeAccessEntry } from "../../../lib/access-grants/access-grants-api.js";
import type { AccessEntry } from "../../../lib/access-grants/access-grants-types.js";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import {
  DEFAULT_PI_TRUST_MIRROR_SETTINGS,
  fetchPiTrustAccess,
  type PiTrustAccessView,
  type PiTrustLiveLifetime,
  type PiTrustMirrorSettings,
  setPiTrustChoice,
  setPiTrustMirrorConfig,
} from "../../../lib/pi-trust-mirror/pi-trust-mirror-api.js";
import { Advanced, ConfirmDialog, ItemRow, Row, Section } from "../kit/index.js";
import { Switch } from "../kit/Switch.js";
import { leafName, pathCovers, shortPath } from "./FolderAccessData.js";

const REFRESH_MS = 5000;
const SOURCE_KEYS: MirrorSourceKind[] = ["worktreeInit", "workflow", "folderWorkspaces", "yolo", "accessGrants"];
const SOURCE_ROW: Record<string, { label: string; help: string; def: string }> = {
  worktreeInit: { label: "Setup scripts", help: "Folders whose setup script you approved with Always.", def: "On" },
  workflow: { label: "Workflows", help: "Folders whose workflow you trusted.", def: "On" },
  folderWorkspaces: { label: "Folders in workspaces", help: "Folders you added to a workspace.", def: "On" },
  yolo: { label: "Stop asking", help: "Folders covered while Stop asking runs.", def: "On" },
  accessGrants: { label: "Access grants", help: "Project roots you gave folder access to.", def: "Off" },
};

function lifetimeText(l: PiTrustLiveLifetime | undefined): string {
  if (!l) return "until you stop trusting";
  if (l.kind === "restart") return "until dashboard restarts";
  if (l.kind === "yolo-process") return "YOLO while the server runs";
  return `YOLO until ${new Date(l.until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}

/** The unsaved piTrustMirror settings: dirty against the loaded baseline, committed by the Save bar. */
function useMirrorDraft(baseline: PiTrustMirrorSettings | null, reload: () => Promise<void>) {
  const [draft, setDraft] = useState<PiTrustMirrorSettings | null>(null);
  const live = draft ?? baseline;
  const isDirty = !!baseline && !!draft && JSON.stringify(draft) !== JSON.stringify(baseline);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const baseRef = useRef(baseline);
  baseRef.current = baseline;
  const commit = useCallback(async () => {
    const d = draftRef.current;
    const b = baseRef.current;
    if (!d || !b) return;
    const partial: Parameters<typeof setPiTrustMirrorConfig>[0] = {};
    if (d.enabled !== b.enabled) partial.enabled = d.enabled;
    if (d.coverInteractive !== b.coverInteractive) partial.coverInteractive = d.coverInteractive;
    if (d.liveQuery !== b.liveQuery) partial.liveQuery = d.liveQuery;
    if (d.liveQueryTimeoutMs !== b.liveQueryTimeoutMs) partial.liveQueryTimeoutMs = d.liveQueryTimeoutMs ?? null;
    const sources = (Object.keys(d.sources) as MirrorSourceKind[]).filter((k) => d.sources[k] !== b.sources[k]);
    if (sources.length) partial.sources = Object.fromEntries(sources.map((k) => [k, d.sources[k]]));
    const res = await setPiTrustMirrorConfig(partial);
    if (!res.ok) throw new Error(res.error ?? "trust settings");
    setDraft(null);
    await reload();
  }, [reload]);
  const reset = useCallback(() => setDraft(null), []);
  useSettingsDraftSource({ id: "folder-access-trust", page: "folder-access", isDirty, commit, reset });
  const patch = (fn: (s: PiTrustMirrorSettings) => PiTrustMirrorSettings) => setDraft(fn(structuredClone(draftRef.current ?? baseRef.current ?? DEFAULT_PI_TRUST_MIRROR_SETTINGS)));
  return { live, patch };
}

type Confirm = { kind: "trust"; sourceKind: MirrorSourceKind; folder: string } | { kind: "hook"; folder: string; entry: AccessEntry };

export function TrustedInPiSection({ entries, folderCwd, onChanged }: { entries: AccessEntry[] | null; folderCwd?: string; onChanged: () => void }) {
  const [view, setView] = useState<PiTrustAccessView | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await fetchPiTrustAccess();
    if (r.ok && r.data) {
      const next = r.data;
      setView((prev) => (prev !== null && JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    }
  }, []);
  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);
  const { live: cfg, patch } = useMirrorDraft(view?.config ?? null, load);

  const effective = (view?.effective ?? []).filter((e) => !folderCwd || pathCovers(e.folder, folderCwd) || pathCovers(folderCwd, e.folder));
  const hooks = effective.filter((e) => e.sourceKind === "worktreeInit" && !e.live);
  const trusted = effective.filter((e) => !hooks.includes(e));
  const ignored = (view?.ignored ?? []).filter((e) => !folderCwd || pathCovers(e.folder, folderCwd));
  const byDefault = (kind: string, folder: string) => view?.entries.some((x) => x.sourceKind === kind && x.folder === folder && x.byDefault);
  const stopped = async () => {
    const c = confirm;
    setConfirm(null);
    if (!c) return;
    setError(null);
    const res = c.kind === "trust" ? await setPiTrustChoice(c.sourceKind, c.folder, false) : await revokeAccessEntry(c.entry);
    if (!res.ok) setError(res.error ?? "request failed");
    await load();
    onChanged();
  };
  const row = (e: (typeof effective)[number], hook: boolean) => {
    const entry = hook ? (entries ?? []).find((x) => x.store === "worktreeTrust" && x.subject === e.folder) : undefined;
    const menu = e.live ? undefined
      : hook ? (entry ? [{ label: "Stop running", danger: true, onSelect: () => setConfirm({ kind: "hook", folder: e.folder, entry }) }] : undefined)
      : [{ label: "Stop trusting", danger: true, onSelect: () => setConfirm({ kind: "trust", sourceKind: e.sourceKind, folder: e.folder }) }];
    return (
      <ItemRow key={`${e.sourceKind}:${e.folder}`} testId={hook ? `hook-${leafName(e.folder)}` : `trusted-${leafName(e.folder)}`} icon={mdiShieldCheckOutline}
        title={hook ? `Setup script · ${leafName(e.folder)}` : leafName(e.folder)} help={<code className="font-mono break-all">{shortPath(e.folder)}</code>}
        meta={`${e.sourceLabel} · ${e.coversSubfolders ? "covers subfolders" : "this folder only"} · ${lifetimeText(e.lifetime)}`}
        status={byDefault(e.sourceKind, e.folder) ? <SettingsStatusPill tone="neutral">by default</SettingsStatusPill> : undefined} menu={menu} />
    );
  };
  const confirmTitle = confirm?.kind === "hook" ? `Stop running the setup script in ${leafName(confirm.folder)}?` : confirm ? `Stop trusting ${leafName(confirm.folder)} in pi?` : "";
  return (
    <Section title={`Trusted in pi · ${trusted.length + hooks.length}`} testId="pi-trust"
      help="Trusting a folder lets pi start every extension and MCP server found there, including ones added later. That is wider than folder access.">
      {!folderCwd && cfg && (
        <Row label="Trust folders added without a dialog" def="On" keyName="piTrustMirror.sources.pinned" testId="trust-new" help={'Dialogs always open with "Trust this folder" off.'}
          note={cfg.sources.pinned ? "Wider than access: pi starts any extension or server it finds." : undefined} noteTone="warning">
          <Switch label="Trust folders added without a dialog" checked={cfg.sources.pinned} onChange={(v) => patch((s) => { s.sources.pinned = v; return s; })} />
        </Row>
      )}
      {!folderCwd && view && (
        <>
          <Row label="Which trust wins" testId="trust-precedence"
            help="Dashboard trust takes precedence over pi's defaultProjectTrust. Unless coverInteractive is on in the config of the machine the session runs on, it applies to headless sessions the dashboard starts only. Live entries end with their source. Server-side views such as the folder MCP page count live entries whatever the session kind, while each pi session still applies coverInteractive. Bridges on other machines are trusted only when the content of pi's trust-requiring resources matches the server's. Sessions started with --no-approve or --no-extensions, and pi's own CLI commands, do not use it." />
          <Row label="pi agent directory" testId="trust-agent-dir" help="The entries recorded in pi's own trust store in this directory are listed with the dashboard's.">
            <code className="font-mono text-[12px] text-[var(--text-primary)]">{shortPath(view.agentDir)}</code>
          </Row>
          {cfg && (
            <Advanced label="Trust settings " count={9}>
              <Row label="Use dashboard trust in pi" keyName="piTrustMirror.enabled" def="On" testId="mirror-enabled" help="Off: dashboard trust is never used, pi asks as it did before.">
                <Switch label="Use dashboard trust in pi" checked={cfg.enabled} onChange={(v) => patch((s) => { s.enabled = v; return s; })} />
              </Row>
              <Row label="Also cover sessions you start yourself" keyName="piTrustMirror.coverInteractive" def="Off" testId="mirror-cover-interactive" help="Off: dashboard trust covers dashboard-started headless sessions only.">
                <Switch label="Also cover sessions you start yourself" checked={cfg.coverInteractive} onChange={(v) => patch((s) => { s.coverInteractive = v; return s; })} />
              </Row>
              <Row label="Ask the running session" keyName="piTrustMirror.liveQuery" def="On" testId="mirror-live-query" help="A session asks the dashboard live, so a trusted folder is covered at once.">
                <Switch label="Ask the running session" checked={cfg.liveQuery} onChange={(v) => patch((s) => { s.liveQuery = v; return s; })} />
              </Row>
              <Row label="Live check timeout (ms)" keyName="piTrustMirror.liveQueryTimeoutMs" def="300 local / 1000 remote" testId="mirror-live-timeout" help="Empty = default. Values are clamped to 50–1000 ms.">
                <input aria-label={i18nT("settings.trustedInPiSection.liveCheckTimeoutMs", undefined, "Live check timeout (ms)")} inputMode="numeric" placeholder="default" className="focus-ring min-h-[32px] w-24 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-[13px] text-[var(--text-primary)]"
                  value={cfg.liveQueryTimeoutMs === undefined ? "" : String(cfg.liveQueryTimeoutMs)}
                  onChange={(e) => { const raw = e.target.value.trim(); const n = Number(raw); patch((s) => { if (raw === "") delete s.liveQueryTimeoutMs; else if (Number.isFinite(n)) s.liveQueryTimeoutMs = Math.min(1000, Math.max(50, Math.round(n))); return s; }); }} />
              </Row>
              {SOURCE_KEYS.map((k) => (
                <Row key={k} label={SOURCE_ROW[k].label} keyName={`piTrustMirror.sources.${k}`} def={SOURCE_ROW[k].def} testId={`mirror-source-${k}`} help={SOURCE_ROW[k].help}>
                  <Switch label={SOURCE_ROW[k].label} checked={cfg.sources[k]} onChange={(v) => patch((s) => { s.sources[k] = v; return s; })} />
                </Row>
              ))}
            </Advanced>
          )}
        </>
      )}
      {trusted.map((e) => row(e, false))}
      {hooks.map((e) => row(e, true))}
      {!folderCwd && ignored.map((x) => (
        <ItemRow key={`${x.sourceKind}:${x.folder}`} testId={`ignored-${leafName(x.folder)}`} icon={mdiShieldAlertOutline} title={shortPath(x.folder)}
          meta={`${x.sourceLabel} · not trusted in pi: ${x.reasonLabel ?? x.reason ?? ""}`}
          status={x.reason ? <SettingsStatusPill tone="warning"><code className="font-mono">{x.reason}</code></SettingsStatusPill> : undefined} />
      ))}
      {!folderCwd && (
        <details data-testid="trust-codes" className="text-[13px] text-[var(--text-secondary)]">
          <summary className="focus-ring min-h-[32px] cursor-pointer rounded font-semibold text-[var(--text-primary)]">Reason codes · {Object.keys(MIRROR_WITHHELD_LABELS).length}</summary>
          <dl className="mt-1 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
            {(Object.entries(MIRROR_WITHHELD_LABELS) as Array<[string, string]>).map(([c, l]) => (
              <div key={c} className="contents" data-testid="trust-code-item" data-code={c}><dt><code className="font-mono text-[12px] text-[var(--text-primary)]">{c}</code></dt><dd>{l}</dd></div>
            ))}
          </dl>
        </details>
      )}
      {error && <SettingsActionError id="trust-error" testId="trust-error">{`Request failed: ${error}`}</SettingsActionError>}
      {confirm && (
        <ConfirmDialog title={confirmTitle} confirmLabel={confirm.kind === "hook" ? "Stop running" : "Stop trusting"}
          body={confirm.kind === "hook" ? "pi will ask before it runs the script again." : "pi will ask before it starts extensions or servers found in this folder."}
          onCancel={() => setConfirm(null)} onConfirm={() => void stopped()} />
      )}
    </Section>
  );
}
