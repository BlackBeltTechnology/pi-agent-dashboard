// Pipeline trust from the dashboard (change dashboard-grant-pipeline-trust, design D3, D4, D6, D7).
// Locate = REAL SettingsPanel at /settings/general over the shared HAR, with two watched folders
// (update-status fixture) and OpenSpec watching on; the walk opens OpenSpec and spots the folder row.
// Frame 1 draws the Folders list in BOTH panes from the verbatim classes of OpenSpecProfileSection.tsx
// (the real section cannot take a proposed line without an app edit; same surroundings both sides, R1).
// The dialog mirrors client-utils `Dialog` (flush, size lg, the ProvisionPromptDialog layout) without its
// portal so the static step cards can hold it, and uses the REAL `Dialog.Footer` / `Dialog.Cancel` /
// `Dialog.Action` buttons plus the @rt settings kit (SettingsStatusPill, SettingsNotice, SettingsFacts).
// Frame 3 is a DRAWING of the macOS message box Electron main shows (dialog.showMessageBox), not a component.
// Theme tokens only, no raw colours.
import { BTN, Section } from "@app/components/settings/kit/index.ts";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { I18nProvider } from "@app/lib/i18n/i18n.tsx";
import { Dialog } from "@blackbelt-technology/pi-dashboard-client-utils/Dialog";
import { SettingsCopyButton, SettingsFacts, SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import har from "@locate/settings.har.json";
import { SettingsPage } from "@locate/settings-page.tsx";
import { mdiAlertCircle, mdiShieldAlertOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock, Tap } from "mock-site/kit";
import type { ReactNode } from "react";

// -- Data --------------------------------------------------------------------------------------
const ROOT = "/Users/robson/Project/pi-agent-dashboard";
const OTHER = "/Users/robson/Project/kb-tools";
const HASH = "6af91300aed1bc9d7952805f81ff80ca9aa72652fc31c91c7765d7bc895f38a1";
const PHRASE = `trust ${HASH.slice(0, 8)}`;
/** What `describeTrusted()` lists for this config (server re-resolved, never requester text). */
const LINES: [string, string][] = [
  ["verify.test", "npm test"],
  ["verify.build", "npm run build"],
  ["gates.specCollateral", "node scripts/spec-collateral.mjs --change {change}"],
  ["tests.levels.L1.cmd", "npx vitest run"],
  ["mockups.cli", "node packages/mockup-loop/src/mock-site/cli.mjs"],
  ["harness.up", "docker/test-up.sh"],
  ["git.baseBranch", "develop"],
  ["git.remote", "origin"],
  ["git.baseRef", "origin/develop"],
  ["git.conflictRecipes[1].then", "pnpm install --lockfile-only"],
  ["harness.down", "docker/test-down.sh"],
  ["tests.levels.L3.cmd", "PW_E2E_USE_RUNNING=1 npm run test:e2e"],
  ["gates.enforcers[0]", "node scripts/check-conventions.mjs --base {baseRef}"],
  ["gates.enforcers[1]", "node scripts/check-plugin-boundary.mjs"],
  ["gates.enforcers[2]", "node scripts/check-subagent-boundary.mjs"],
  ["gates.codeql.cmd", "npm run codeql -- --json"],
  ["gates.codeql.script", "node scripts/codeql-local.mjs"],
  ["review.local.model", "@review"],
  ["verify.failPattern", "FAIL|Error|✗|✘"],
];
const line = ([k, v]: [string, string]) => `${k} = "${v}"`;

// -- Fixtures (Locate) ---------------------------------------------------------------------------
type HarEntry = { path: string; body: string };
const harBody = (p: string) => {
  const e = (har as { entries: HarEntry[] }).entries.find((x) => x.path === p);
  return e ? JSON.parse(e.body) : null;
};
const fixtures = (): Fixtures => ({
  http: {
    "GET /api/config": () => {
      const b = harBody("/api/config");
      return { ...b, data: { ...b.data, openspec: { ...b.data.openspec, enabled: true } } };
    },
    "GET /api/openspec/update-status": () => ({
      success: true,
      data: { statuses: [{ cwd: OTHER, status: "up-to-date" }, { cwd: ROOT, status: "up-to-date" }] },
    }),
  },
  har,
});

// -- Folders list (verbatim classes from OpenSpecProfileSection.tsx) ----------------------------
function Real({ children }: { children: ReactNode }) {
  return <ThemeProvider><I18nProvider>{children}</I18nProvider></ThemeProvider>;
}
const base = (p: string) => p.split("/").filter(Boolean).pop() ?? p;
const parent = (p: string) => `~/${p.split("/").filter(Boolean).slice(0, -1).join("/")}`;

function FolderRow({ cwd, untrusted, ring }: { cwd: string; untrusted?: boolean; ring?: (n: ReactNode) => ReactNode }) {
  const row = (
    <div data-testid={`mk-folder-${base(cwd)}`} className="flex min-h-[44px] items-center gap-3 border-b border-[var(--border-secondary)] px-3 py-1.5 last:border-0">
      <span aria-hidden className="text-[var(--text-secondary)]">🗀</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">{base(cwd)}</span>
          {untrusted && <SettingsStatusPill tone="warning" icon={mdiAlertCircle} testId="pipeline-untrusted">Pipeline config untrusted</SettingsStatusPill>}
        </span>
        <span className="block truncate text-[12px] text-[var(--text-secondary)]">in {parent(cwd)} · up to date</span>
      </span>
      {untrusted && <button type="button" className={BTN} data-testid="pipeline-review">Review &amp; trust</button>}
      <span role="switch" aria-checked aria-label={`${base(cwd)} OpenSpec`} className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full bg-[var(--accent-blue)]">
        <span className="inline-block h-3.5 w-3.5 translate-x-[18px] rounded-full bg-white shadow" />
      </span>
    </div>
  );
  return ring ? <>{ring(row)}</> : row;
}

function Folders({ untrusted, ring, notice }: { untrusted: boolean; ring?: (n: ReactNode) => ReactNode; notice?: ReactNode }) {
  return (
    <Real>
      <div className="flex flex-col gap-3 bg-[var(--bg-primary)] p-6 text-[var(--text-primary)]" style={{ minHeight: 260 }}>
        {notice}
        <div className="flex min-h-[24px] items-center gap-1.5">
          <h3 className="text-[13px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Folders</h3>
          <span className="text-[11px] text-[var(--text-secondary)]" aria-hidden>ⓘ</span>
        </div>
        <div className="flex flex-col rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)]" data-testid="openspec-folders">
          <FolderRow cwd={OTHER} />
          <FolderRow cwd={ROOT} untrusted={untrusted} ring={ring} />
        </div>
      </div>
    </Real>
  );
}

// -- Trust dialog (client-utils Dialog chrome, flush lg, ProvisionPromptDialog layout) ---------
type DialogState = "open" | "hash_mismatch" | "expired" | "native_only";
const CODE = "font-mono text-[12px] break-all text-[var(--text-primary)]";

function TrustDialog({ typed = "", state = "open", ringInput, ringTrust, ringNotice = (n) => n }: {
  typed?: string;
  state?: DialogState;
  ringInput?: (n: ReactNode) => ReactNode;
  ringTrust?: (n: ReactNode) => ReactNode;
  ringNotice?: (n: ReactNode) => ReactNode;
}) {
  const ok = typed === PHRASE;
  const input = (
    <label className="block space-y-1">
      <span className="block text-xs text-[var(--text-tertiary)]">Type <code className="font-mono">{PHRASE}</code> to confirm</span>
      <input key={typed} defaultValue={typed} placeholder={PHRASE} aria-label="Confirmation phrase" data-testid="trust-phrase"
        className="focus-ring min-h-[36px] w-full rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 font-mono text-[13px] text-[var(--text-primary)]" />
    </label>
  );
  const trust = <Dialog.Action intent="primary" disabled={!ok} onClick={() => {}} testId="trust-approve">Trust</Dialog.Action>;
  return (
    <Real>
      <div className="flex items-center justify-center bg-[var(--bg-overlay)] p-6" style={{ minHeight: 640 }}>
        <div role="dialog" aria-modal="true" aria-labelledby="pt-title" data-testid="pipeline-trust-dialog"
          className="relative flex max-h-[600px] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] shadow-xl">
          <div className="flex shrink-0 items-center gap-3 px-5 pt-5 pr-14">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]">
              <Icon path={mdiShieldAlertOutline} size={0.85} />
            </div>
            <h3 id="pt-title" className="text-lg font-semibold text-[var(--text-primary)]">Trust pipeline commands?</h3>
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-3">
            <SettingsFacts testId="pt-facts" rows={[
              ["Project", <span key="p" className={CODE}>{ROOT}</span>],
              ["Config hash", <span key="h" className={CODE}>{HASH}</span>],
              ["Requested by", "plan-proposal in session “dashboard-grant-pipeline-trust”"],
            ]} />
            <p className="text-[13px] text-[var(--text-secondary)]">
              Trusting lets the openspec pipeline run these commands on this machine, as you. The list is read from the
              project's <code className="font-mono text-[12px]">.pi/openspec-pipeline.json</code> by the dashboard.
            </p>
            <div>
              <span className="mb-1 block text-xs text-[var(--text-tertiary)]">{LINES.length} commands and values</span>
              <pre data-testid="pt-lines" tabIndex={0}
                className="max-h-[180px] overflow-y-auto whitespace-pre-wrap rounded bg-[var(--bg-tertiary)] px-2 py-1.5 font-mono text-[12px] break-all text-[var(--text-primary)]">
                {LINES.map(line).join("\n")}
              </pre>
            </div>
          </div>
          <div className="shrink-0 space-y-3 border-t border-[var(--border-secondary)] px-5 pt-3 pb-5">
            {state === "open" && (ringInput ? ringInput(input) : input)}
            {state === "hash_mismatch" && ringNotice(
              <SettingsNotice tone="error" testId="pt-mismatch">
                The config changed or pipeline versions differ, so nothing was trusted. Run{" "}
                <code className="font-mono">openspec-pipeline trust --grant</code> in a terminal.
              </SettingsNotice>
            )}
            {state === "native_only" && ringNotice(
              <SettingsNotice tone="info" testId="pt-native-only">
                Approve in the desktop app. While it runs, only its dialog can trust pipeline commands.
              </SettingsNotice>
            )}
            {state === "expired" && ringNotice(
              <SettingsNotice tone="warning" testId="pt-expired">
                This request expired after 10 minutes. Nothing was trusted. The pipeline asks again when it next runs.
              </SettingsNotice>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {state === "open"
                ? <span className="mr-auto text-xs text-[var(--text-tertiary)]">Closing denies the request.</span>
                : state === "hash_mismatch" && <span className="mr-auto"><SettingsCopyButton text="openspec-pipeline trust --grant" label="Copy command" /></span>}
              <Dialog.Footer>
                {state === "open" ? (
                  <>
                    <Dialog.Cancel onClick={() => {}} testId="trust-deny">Deny</Dialog.Cancel>
                    {ringTrust ? ringTrust(trust) : trust}
                  </>
                ) : (
                  <Dialog.Cancel onClick={() => {}} testId="trust-close">Close</Dialog.Cancel>
                )}
              </Dialog.Footer>
            </div>
          </div>
        </div>
      </div>
    </Real>
  );
}

// -- Electron native dialog (drawing of the macOS message box) ---------------------------------
const NATIVE_SHOWN = 8;
function NativeDialog({ ringShowAll = (n) => n }: { ringShowAll?: (n: ReactNode) => ReactNode }) {
  const detail = [
    `Project: ${ROOT}`,
    `Config hash: ${HASH}`,
    "",
    ...LINES.slice(0, NATIVE_SHOWN).map(line),
    `\u2026and ${LINES.length - NATIVE_SHOWN} more (Show all)`,
  ].join("\n");
  const btn = "flex min-h-[28px] flex-1 items-center justify-center rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[13px] text-[var(--text-primary)]";
  return (
    <Real>
      <div className="flex flex-col items-center gap-4 bg-[var(--bg-primary)] p-6" style={{ minHeight: 560 }}>
        <div className="w-full max-w-[560px]">
          <SettingsNotice tone="info">Drawn for review: the real box is the OS dialog Electron main shows, parented to the main window. Deny is default and cancel; auto-deny after 120 s.</SettingsNotice>
        </div>
        <div role="alertdialog" aria-labelledby="nd-title" data-testid="native-dialog"
          className="flex w-[360px] flex-col items-center gap-2 rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-4 pt-5 pb-4 text-center shadow-xl">
          <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]">
            <Icon path={mdiShieldAlertOutline} size={1.4} />
          </div>
          <h3 id="nd-title" className="text-[13px] font-bold text-[var(--text-primary)]">Trust pipeline commands?</h3>
          <pre className="w-full whitespace-pre-wrap text-left font-sans text-[11px] [overflow-wrap:anywhere] text-[var(--text-primary)]">{detail}</pre>
          <div className="mt-2 flex w-full gap-2">
            <span className={btn}>Trust</span>
            {ringShowAll(<span data-testid="native-show-all" className={btn}>Show all</span>)}
            <span data-testid="native-deny" className="flex min-h-[28px] flex-1 items-center justify-center rounded-md bg-[var(--accent-solid)] text-[13px] font-semibold text-white">Deny</span>
          </div>
        </div>
      </div>
    </Real>
  );
}

/** Main-owned window (bundled local page, no dashboard origin) listing every line. */
function ShowAllWindow() {
  return (
    <Real>
      <div className="flex flex-col items-center gap-4 bg-[var(--bg-primary)] p-6" style={{ minHeight: 560 }}>
        <div className="w-full max-w-[640px]">
          <SettingsNotice tone="info">Drawn for review: a read-only window Electron main owns (bundled page, no preload, not the dashboard). Closing it re-shows the box.</SettingsNotice>
        </div>
        <div role="dialog" aria-labelledby="sa-title" data-testid="show-all-window"
          className="flex w-full max-w-[640px] flex-col rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] shadow-xl">
          <div className="border-b border-[var(--border-secondary)] px-4 py-2 text-center text-[12px] text-[var(--text-tertiary)]">Pi Dashboard \u2014 Pipeline trust</div>
          <div className="space-y-2 px-5 py-4">
            <h3 id="sa-title" className="text-[15px] font-semibold text-[var(--text-primary)]">Trust pipeline commands?</h3>
            <p className="text-[12px] text-[var(--text-secondary)]">Project <code className="font-mono">{ROOT}</code></p>
            <p className="text-[12px] break-all text-[var(--text-secondary)]">Config hash <code className="font-mono">{HASH}</code></p>
            <span className="block text-xs text-[var(--text-tertiary)]">{LINES.length} commands and values</span>
            <pre tabIndex={0} className="max-h-[260px] overflow-y-auto whitespace-pre-wrap rounded bg-[var(--bg-tertiary)] px-2 py-1.5 font-mono text-[12px] break-all text-[var(--text-primary)]">{LINES.map(line).join("\n")}</pre>
          </div>
          <div className="flex justify-end gap-2 border-t border-[var(--border-secondary)] px-5 py-3">
            <span className="mr-auto self-center text-xs text-[var(--text-tertiary)]">Read-only. Decide in the box.</span>
            <span className="flex min-h-[32px] items-center rounded-md bg-[var(--accent-solid)] px-4 text-[13px] font-semibold text-white">Back to the box</span>
          </div>
        </div>
      </div>
    </Real>
  );
}

// -- Mock ----------------------------------------------------------------------------------------
const H = 760;
const ROW_SEL = `[data-testid="folder-row-${ROOT}"]`;

const mock: Mock = {
  title: "OpenSpec settings - pipeline trust",
  category: "Settings",
  change: "dashboard-grant-pipeline-trust",
  locate: {
    page: <div style={{ height: H }}><SettingsPage page="general" /></div>,
    fixtures,
    width: 1200,
    height: H,
    script: [
      { say: "Open OpenSpec", target: '[data-testid="nav-openspec"]', act: "click", expect: ROW_SEL, timeout: 8000 },
      { say: "the pi-agent-dashboard folder row", target: ROW_SEL, act: "spot" },
    ],
  },
  frames: [
    {
      title: "OpenSpec settings - untrusted folder", width: 900,
      why: "Today a locked pipeline is invisible here. Proposed: the folder row says so and offers Review & trust.",
      current: <Folders untrusted={false} ring={(r) => <Issue n={1} tip="No sign the pipeline is locked" block>{r}</Issue>} />,
      proposed: <Folders untrusted ring={(r) => <Fix n={1} tip="Untrusted, review from here" block>{r}</Fix>} />,
    },
    {
      title: "Pipeline trust dialog", width: 900,
      why: "Shows the disk-read commands and full hash; Trust unlocks only on the typed phrase, as in the terminal.",
      steps: [
        { label: "dialog open", proposed: <TrustDialog ringInput={(n) => <Fix n={2} tip="Same phrase as the terminal" block><Tap>{n}</Tap></Fix>} /> },
        { label: "phrase partly typed", proposed: <TrustDialog typed={PHRASE.slice(0, -1)} ringInput={(n) => <Tap>{n}</Tap>} ringTrust={(n) => <Fix n={3} tip="Still disabled">{n}</Fix>} /> },
        { label: "phrase complete", proposed: <TrustDialog typed={PHRASE} ringTrust={(n) => <Fix n={4} tip="Enabled on exact match"><Tap>{n}</Tap></Fix>} /> },
        {
          label: "trusted",
          proposed: <Folders untrusted={false} notice={<Fix n={5} tip="Says the pipeline continues" block><SettingsNotice tone="success" testId="pt-done">Trusted. The waiting pipeline continues.</SettingsNotice></Fix>} />,
        },
      ],
    },
    {
      title: "Electron native dialog", width: 900,
      why: "In the app, main re-reads the config: OS box with the first lines; Show all opens a main-owned list.",
      steps: [
        { label: "native box", proposed: <Fix n={6} tip="Deny is default and cancel" block><NativeDialog ringShowAll={(n) => <Tap>{n}</Tap>} /></Fix> },
        { label: "show all", proposed: <Fix n={9} tip="Every line, read-only window" block><ShowAllWindow /></Fix> },
      ],
    },
    {
      title: "Refusals", width: 900,
      why: "Changed config, expiry, or the desktop app owning approval: nothing is trusted and the next step is named.",
      steps: [
        { label: "hash_mismatch", proposed: <TrustDialog state="hash_mismatch" ringNotice={(n) => <Fix n={7} tip="Points to the terminal path" block>{n}</Fix>} /> },
        { label: "expired", proposed: <TrustDialog state="expired" ringNotice={(n) => <Fix n={8} tip="Expired: nothing trusted" block>{n}</Fix>} /> },
        { label: "native_only", proposed: <TrustDialog state="native_only" ringNotice={(n) => <Fix n={10} tip="Desktop app is the approver" block>{n}</Fix>} /> },
      ],
    },
  ],
};
export default mock;
