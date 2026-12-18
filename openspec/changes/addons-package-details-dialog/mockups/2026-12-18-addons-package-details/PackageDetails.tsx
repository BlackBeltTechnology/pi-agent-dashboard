// MOCK-ONLY proposed parts for GitHub #1360: one canonical package details form (no in-app README),
// shown in the real shared `Dialog`, plus `ClickToDetails`, a wrapper that makes the REAL Browse rows
// open it. The real build moves this into `ItemRow` (`onOpen`: title button stretched over the row);
// here a capture-phase click listener stands in, so the real `AddonsDiscoverTab` stays untouched.
import { Dialog } from "@blackbelt-technology/pi-dashboard-client-utils/Dialog";
import type { EnrichedRecommendedExtension } from "@blackbelt-technology/pi-dashboard-shared/recommended-extensions.js";
import type { NpmPackageResult } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { InstallAction, type InstallActionState } from "@app/components/packages/InstallAction.tsx";
import { PartChip, type PartKind } from "@app/components/packages/PartChip.tsx";
import { BTN } from "@app/components/settings/kit/index.ts";
import { fmtWeekly } from "@app/lib/package/browse-entries.ts";
import { mdiAlertCircleOutline, mdiCheck, mdiContentCopy, mdiOpenInNew } from "@mdi/js";
import { Icon } from "@mdi/react";
import { SettingsStatusPill, type SettingsStatusTone } from "@rt/settings-fields.tsx";
import { type ReactNode, useEffect, useRef, useState } from "react";

// -- Model ---------------------------------------------------------------------------------------

/** npm `/<name>/latest` fields the server would add to its cached `fetchPackageMeta` (proposed). */
export interface RegistryMeta {
  license?: string;
  repository?: { url: string; directory?: string };
  homepage?: string;
  bugs?: string;
  /** `pi` manifest parts (package.json `pi.extensions` / `pi.skills` / ...). */
  parts?: PartKind[];
}

export interface Details {
  title: string;
  /** Full package name (npm) or the source when there is no name. */
  name: string;
  source: string;
  marks: { tone: SettingsStatusTone; label: string }[];
  description?: string;
  version?: string;
  /** Installed version when it differs from the latest one. */
  installedVersion?: string;
  license?: string;
  weekly?: number;
  published?: string;
  publisher?: string;
  parts?: PartKind[];
  tools?: string[];
  skills?: string[];
  plugin?: { id: string; installed: boolean };
  unlocks?: string[];
  requires?: { name: string; satisfied: boolean }[];
  installedAt?: string;
  links: { label: string; href: string }[];
  /** npm metadata fetch: `failed` = offline / registry error, the form shows what the dashboard knows. */
  meta: "ready" | "failed";
  action: { state: InstallActionState; idleLabel?: string; progress?: string };
  removable?: boolean;
  /** Opened from an installed view: no footer actions (design D6). */
  readOnly?: boolean;
}

const NPM = (name: string) => `https://www.npmjs.com/package/${name}`;

/** `git+https://github.com/o/r.git` + `directory` -> `https://github.com/o/r/tree/HEAD/<dir>`. */
export function repoHref(repo: RegistryMeta["repository"]): string | undefined {
  if (!repo?.url) return undefined;
  const base = repo.url.replace(/^git\+/, "").replace(/^git:\/\//, "https://").replace(/\.git$/, "").replace(/^github:/, "https://github.com/");
  return repo.directory ? `${base}/tree/HEAD/${repo.directory}` : base;
}

function links(name: string | undefined, meta: RegistryMeta | undefined): Details["links"] {
  const out: Details["links"] = [];
  if (name) out.push({ label: "npm", href: NPM(name) });
  const repo = repoHref(meta?.repository);
  if (repo) out.push({ label: "Repository", href: repo });
  // A homepage that is just the repo README adds nothing.
  const repoRoot = meta?.repository?.url ? repoHref({ url: meta.repository.url }) : undefined;
  if (meta?.homepage && !(repoRoot && meta.homepage.startsWith(repoRoot))) out.push({ label: "Homepage", href: meta.homepage });
  if (meta?.bugs) out.push({ label: "Issues", href: meta.bugs });
  return out;
}

const STATUS: Record<string, { tone: SettingsStatusTone; label: string }> = {
  required: { tone: "error", label: "Required" },
  "strongly-suggested": { tone: "warning", label: "Suggested" },
  optional: { tone: "neutral", label: "Recommended" },
};

export function fromRecommended(e: EnrichedRecommendedExtension, meta?: RegistryMeta, over: Partial<Details> = {}): Details {
  const name = e.source.replace(/^npm:/, "");
  const marks: Details["marks"] = [];
  if (!e.activeInPi) marks.push(STATUS[e.status] ?? STATUS.optional);
  if (e.installed.scope) marks.push({ tone: "neutral", label: e.installed.scope === "global" ? "Global" : "Local" });
  const reqs = e.requirements ? [...e.requirements.piExtensions, ...e.requirements.binaries, ...e.requirements.services] : undefined;
  return {
    title: e.displayName,
    name,
    source: e.source,
    marks,
    description: e.description,
    version: e.version,
    license: meta?.license,
    parts: meta?.parts,
    tools: e.toolsRegistered,
    skills: e.skillsRegistered,
    plugin: e.dashboardPlugin ? { id: e.dashboardPlugin, installed: !!e.dashboardPluginInstalled } : undefined,
    unlocks: e.unlocks,
    requires: reqs?.map((r) => ({ name: r.name, satisfied: r.satisfied })),
    links: links(name, meta),
    meta: "ready",
    action: { state: e.activeInPi ? "done" : "idle", idleLabel: !e.activeInPi && e.installed.scope ? "Activate" : undefined },
    removable: e.activeInPi,
    ...over,
  };
}

export function fromNpm(p: NpmPackageResult, meta?: RegistryMeta, over: Partial<Details> = {}): Details {
  return {
    title: p.name.split("/").pop() ?? p.name,
    name: p.name,
    source: `npm:${p.name}`,
    marks: p.types.filter((t) => t !== "extension").map((t) => ({ tone: "info" as const, label: t })),
    description: p.description,
    version: p.version,
    license: meta?.license,
    weekly: p.downloads?.weekly,
    published: p.date?.slice(0, 10),
    publisher: p.publisher?.username,
    parts: meta?.parts,
    links: links(p.name, meta),
    meta: "ready",
    action: { state: "idle" },
    ...over,
  };
}

// -- Form ----------------------------------------------------------------------------------------

function Field({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div className="grid grid-cols-[104px_1fr] gap-3 py-1.5 max-sm:grid-cols-1 max-sm:gap-0.5" data-testid={testId}>
      <dt className="text-[12px] font-medium text-[var(--text-secondary)]">{label}</dt>
      <dd className="min-w-0 text-[13px] text-[var(--text-primary)]">{children}</dd>
    </div>
  );
}

function Chips({ children }: { children: ReactNode }) {
  return <span className="flex flex-wrap gap-1">{children}</span>;
}

function CopyValue({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="flex min-w-0 items-start gap-1.5">
      <code className="min-w-0 break-all font-mono text-[12px] text-[var(--text-primary)]">{value}</code>
      <button
        type="button"
        aria-label={copied ? `${label} copied` : `Copy ${label}`}
        onClick={() => {
          void navigator.clipboard?.writeText(value).catch(() => {});
          setCopied(true);
        }}
        className="focus-ring -my-1 inline-flex min-h-[28px] min-w-[28px] shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] max-sm:min-h-[44px] max-sm:min-w-[44px]"
      >
        <Icon path={copied ? mdiCheck : mdiContentCopy} size={0.6} aria-hidden />
      </button>
    </span>
  );
}

const SEP = "border-t border-[var(--border-primary)]";

/** The canonical form: identity, facts, what it provides / needs, where it comes from, links out. */
export function DetailsBody({ d }: { d: Details }) {
  const version = d.installedVersion && d.installedVersion !== d.version ? (
    <>
      {d.installedVersion} installed <span className="text-[var(--text-secondary)]">· {d.version} available</span>
    </>
  ) : (
    d.version
  );
  const facts = [d.license, d.weekly != null ? fmtWeekly(d.weekly) : undefined, d.published, d.publisher ? `by ${d.publisher}` : undefined].filter(Boolean);
  // Named skills replace the generic "skills" part chip.
  const parts = d.skills?.length ? d.parts?.filter((p) => p !== "skills") : d.parts;
  const provides = !!(parts?.length || d.tools?.length || d.skills?.length || d.plugin);
  return (
    <div className="space-y-3" data-testid="package-details-body">
      <div className="-mt-2 flex flex-wrap items-center gap-1.5" data-testid="details-identity">
        {d.name !== d.title && <code className="mr-1 font-mono text-[12px] text-[var(--text-secondary)]">{d.name}</code>}
        {d.marks.map((m) => (
          <SettingsStatusPill key={m.label} tone={m.tone} icon={null}>
            {m.label}
          </SettingsStatusPill>
        ))}
      </div>
      {d.meta === "failed" && (
        <p className="flex items-start gap-2 rounded-md border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] px-3 py-2 text-[12px] text-[var(--severity-warning-fg)]" role="status" data-testid="details-meta-failed">
          <Icon path={mdiAlertCircleOutline} size={0.6} aria-hidden className="mt-px shrink-0" />
          Couldn't reach npm. License and links may be missing; what the dashboard knows is shown.
        </p>
      )}
      {d.description && <p className="text-[13px] leading-relaxed text-[var(--text-primary)]">{d.description}</p>}
      <dl className={`${SEP} pt-1.5`} data-testid="details-facts">
        {version && <Field label="Version">{version}</Field>}
        {facts.length > 0 && <Field label="Package">{facts.join(" · ")}</Field>}
      </dl>
      {(provides || d.requires?.length || d.unlocks?.length) && (
        <dl className={`${SEP} pt-1.5`} data-testid="details-provides">
          {provides && (
            <Field label="Provides">
              <span className="flex flex-col gap-1.5">
                {parts?.length ? (
                  <Chips>
                    {parts.map((p) => (
                      <PartChip key={p} kind={p} />
                    ))}
                  </Chips>
                ) : null}
                {d.tools?.length ? <span className="font-mono text-[12px]">tools: {d.tools.join(", ")}</span> : null}
                {d.skills?.length ? (
                  <Chips>
                    {d.skills.map((s) => (
                      <PartChip key={s} kind="skills">
                        skill: {s}
                      </PartChip>
                    ))}
                  </Chips>
                ) : null}
                {d.plugin && (
                  <Chips>
                    <SettingsStatusPill tone={d.plugin.installed ? "success" : "neutral"} icon={null}>
                      +plugin: {d.plugin.id}
                    </SettingsStatusPill>
                  </Chips>
                )}
              </span>
            </Field>
          )}
          {d.unlocks?.length ? <Field label="Unlocks">{d.unlocks.join(" · ")}</Field> : null}
          {d.requires?.length ? (
            <Field label="Requires">
              <Chips>
                {d.requires.map((r) => (
                  <SettingsStatusPill key={r.name} tone={r.satisfied ? "success" : "warning"}>
                    {r.name}
                    {r.satisfied ? "" : " (missing)"}
                  </SettingsStatusPill>
                ))}
              </Chips>
            </Field>
          ) : null}
        </dl>
      )}
      <dl className={`${SEP} pt-1.5`} data-testid="details-origin">
        <Field label="Source">
          <CopyValue value={d.source} label="source" />
        </Field>
        {d.installedAt && (
          <Field label="Installed at" testId="details-installed-at">
            <CopyValue value={d.installedAt} label="install path" />
          </Field>
        )}
        {d.links.length > 0 && (
          <Field label="Links" testId="details-links">
            <span className="flex flex-wrap gap-1.5">
              {d.links.map((l) => (
                <a
                  key={l.label}
                  href={l.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="focus-ring inline-flex min-h-[28px] items-center gap-1 rounded-md border border-[var(--border-secondary)] px-2 text-[12px] font-medium text-[var(--accent-text)] hover:bg-[var(--bg-hover)] max-sm:min-h-[44px]"
                >
                  {l.label}
                  <Icon path={mdiOpenInNew} size={0.5} aria-hidden />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              ))}
            </span>
          </Field>
        )}
      </dl>
    </div>
  );
}

function Footer({ d, onInstall, onRemove }: { d: Details; onInstall: () => void; onRemove?: () => void }) {
  return (
    // Sticky: on a phone the form scrolls, the action stays in reach.
    <div className={`${SEP} sticky -bottom-5 -mx-5 -mb-5 flex items-center justify-end gap-2 bg-[var(--bg-secondary)] px-5 py-3`} data-testid="details-actions">
      {d.removable && d.action.state === "done" && (
        <button type="button" onClick={onRemove} className={`${BTN} text-[var(--tint-red-fg)]`} data-testid="details-remove">
          Remove
        </button>
      )}
      <InstallAction
        state={d.action.state}
        name={d.title}
        progress={d.action.progress}
        idleLabel={d.action.idleLabel}
        buttonTestId="details-install"
        onInstall={onInstall}
        onCancel={() => {}}
      />
    </div>
  );
}

/** Proposed `PackageDetailsDialog`: the real shared `Dialog` (focus trap, Esc, backdrop) around the form. */
export function DetailsDialog({ d, onClose }: { d: Details; onClose: () => void }) {
  const [state, setState] = useState(d.action.state);
  const shown = { ...d, action: { ...d.action, state } };
  return (
    <Dialog open onClose={onClose} title={d.title} size="lg" testId="package-details-dialog">
      <DetailsBody d={shown} />
      {!d.readOnly && <Footer d={shown} onInstall={() => setState("queued")} onRemove={onClose} />}
    </Dialog>
  );
}

/** The same form as a still picture (no portal), for the states frame. */
export function StillDialog({ d }: { d: Details }) {
  return (
    <div className="w-full max-w-lg space-y-4 rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-5 shadow-xl" data-testid="package-details-still">
      <h3 className="text-lg font-semibold text-[var(--text-primary)]">{d.title}</h3>
      <DetailsBody d={d} />
      {!d.readOnly && <Footer d={d} onInstall={() => {}} />}
    </div>
  );
}

// -- Row -> dialog -------------------------------------------------------------------------------

const ROWS = '[data-testid^="rec-row-"], [data-testid="package-card"]';
const ROW_CSS = `
[data-mock-details] :is(${ROWS}) { cursor: pointer; border-radius: 8px; }
[data-mock-details] :is(${ROWS}):hover { background: var(--bg-hover); }
`;

/**
 * Makes the real Browse rows open the details form. A click anywhere on a row (or on an npm row's
 * name button) opens it; Install / Cancel / the overflow menu keep their own action.
 */
export function ClickToDetails({ byRec, byNpm, children }: { byRec: Map<string, Details>; byNpm: Map<string, Details>; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<Details | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      const row = t.closest<HTMLElement>(ROWS);
      if (!row) return;
      const control = t.closest("button, a, input, [role=menu], [role=menuitem]");
      const isTitle = control !== null && row.dataset.testid === "package-card" && control === row.querySelector("button");
      if (control && !isTitle) return;
      const d = row.dataset.testid === "package-card" ? byNpm.get(row.dataset.name ?? "") : byRec.get((row.dataset.testid ?? "").slice("rec-row-".length));
      if (!d) return;
      e.stopPropagation();
      e.preventDefault();
      setOpen(d);
    };
    el.addEventListener("click", onClick, true);
    return () => el.removeEventListener("click", onClick, true);
  }, [byRec, byNpm]);
  return (
    <div ref={ref} data-mock-details="">
      <style>{ROW_CSS}</style>
      {children}
      {open && <DetailsDialog d={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
