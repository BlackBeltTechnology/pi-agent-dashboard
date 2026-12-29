/**
 * The canonical package details form (GitHub #1360), shown in the shared `Dialog`: identity and
 * marks, the full description, version / package facts, what the package provides, unlocks and
 * requires, its source and install path (copy buttons), and links out (npm, repository, homepage,
 * issues). The README is never rendered here: the links open the package's real page.
 *
 * Opened from Browse, `action` carries the row's own install control (Install / Activate / Queued +
 * Cancel / Installing… / Installed / Failed + Retry) plus Remove while the row offers it; opened
 * from an installed view there is no `action` and the form is read-only.
 *
 * See change: addons-package-details-dialog (design D3, D4, D6).
 */
import { SettingsNotice, SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import { Dialog } from "@blackbelt-technology/pi-dashboard-client-utils/Dialog";
import { mdiCheck, mdiContentCopy, mdiOpenInNew } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { usePackageMeta } from "../../hooks/usePackageMeta.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { SafeLink } from "../../lib/nav/safe-navigation.js";
import { buildPackageDetails, type DetailsInput, type PackageDetails } from "../../lib/package/package-details.js";
import { copyText } from "../../lib/util/clipboard.js";
import { BTN } from "../settings/kit/index.js";
import { InstallAction, type InstallActionState } from "./InstallAction.js";
import { PartChip } from "./PartChip.js";

/** The opener row's own install control, resolved live by the host each render. */
export interface DetailsAction {
  state: InstallActionState;
  idleLabel?: string;
  progress?: string;
  onInstall: () => void;
  onCancel?: () => void;
  /** Present exactly while the row offers Remove. */
  onRemove?: () => void;
}

const SEP = "border-t border-[var(--border-primary)]";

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

/** Value + copy button; the button's accessible name announces the result (never "copied" on failure). */
function CopyValue({ value, label, testId }: { value: string; label: string; testId?: string }) {
  const [result, setResult] = useState<"idle" | "copied" | "failed">("idle");
  const name =
    result === "copied"
      ? i18nT("packages.details.copied", { label }, "{label} copied")
      : result === "failed"
        ? i18nT("packages.details.copyFailed", { label }, "Copy {label} failed")
        : i18nT("packages.details.copy", { label }, "Copy {label}");
  return (
    <span className="flex min-w-0 items-start gap-1.5">
      <code className="min-w-0 break-all font-mono text-[12px] text-[var(--text-primary)]">{value}</code>
      <button
        type="button"
        aria-label={name}
        title={name}
        data-testid={testId}
        onClick={() => void copyText(value).then((ok) => setResult(ok ? "copied" : "failed"))}
        className="focus-ring -my-1 inline-flex min-h-[28px] min-w-[28px] shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] max-sm:min-h-[44px] max-sm:min-w-[44px]"
      >
        <Icon path={result === "copied" ? mdiCheck : mdiContentCopy} size={0.6} aria-hidden />
      </button>
      <span className="sr-only" role="status">
        {result === "idle" ? "" : name}
      </span>
    </span>
  );
}

function ProvidesFields({ d }: { d: PackageDetails }) {
  const provides = !!(d.parts?.length || d.tools?.length || d.skills?.length || d.plugin);
  if (!provides && !d.requires?.length && !d.unlocks?.length) return null;
  return (
        <dl className={`${SEP} pt-1.5`} data-testid="details-provides">
          {provides && (
            <Field label={i18nT("packages.details.provides", undefined, "Provides")}>
              <span className="flex flex-col gap-1.5">
                {d.parts?.length ? (
                  <Chips>
                    {d.parts.map((p) => (
                      <PartChip key={p} kind={p} />
                    ))}
                  </Chips>
                ) : null}
                {d.tools?.length ? (
                  <span className="font-mono text-[12px]">
                    {i18nT("packages.details.tools", { tools: d.tools.join(", ") }, "tools: {tools}")}
                  </span>
                ) : null}
                {d.skills?.length ? (
                  <Chips>
                    {d.skills.map((s) => (
                      <PartChip key={s} kind="skills" testId={`details-skill-${s}`}>
                        {i18nT("packages.details.skill", { skill: s }, "skill: {skill}")}
                      </PartChip>
                    ))}
                  </Chips>
                ) : null}
                {d.plugin && (
                  <Chips>
                    <SettingsStatusPill tone={d.plugin.installed ? "success" : "neutral"} icon={null}>
                      {i18nT("packages.companionPlugin", { id: d.plugin.id }, `+plugin: ${d.plugin.id}`)}
                    </SettingsStatusPill>
                  </Chips>
                )}
              </span>
            </Field>
          )}
          {d.unlocks?.length ? <Field label={i18nT("packages.details.unlocks", undefined, "Unlocks")}>{d.unlocks.join(" · ")}</Field> : null}
          {d.requires?.length ? (
            <Field label={i18nT("packages.details.requires", undefined, "Requires")} testId="details-requires">
              <Chips>
                {d.requires.map((r) => (
                  <SettingsStatusPill key={r.name} tone={r.satisfied ? "success" : "warning"}>
                    {r.satisfied ? r.name : i18nT("packages.details.missing", { name: r.name }, "{name} (missing)")}
                  </SettingsStatusPill>
                ))}
              </Chips>
            </Field>
          ) : null}
        </dl>
  );
}

function OriginFields({ d }: { d: PackageDetails }) {
  return (
    <dl className={`${SEP} pt-1.5`} data-testid="details-origin">
      <Field label={i18nT("packages.details.source", undefined, "Source")}>
        <CopyValue value={d.source} label={i18nT("packages.details.sourceLabel", undefined, "source")} testId="details-copy-source" />
      </Field>
      {d.installedAt && (
        <Field label={i18nT("packages.details.installedAt", undefined, "Installed at")} testId="details-installed-at">
          <CopyValue value={d.installedAt} label={i18nT("packages.details.pathLabel", undefined, "install path")} testId="details-copy-path" />
        </Field>
      )}
      {d.links.length > 0 && (
        <Field label={i18nT("packages.details.links", undefined, "Links")} testId="details-links">
          <span className="flex flex-wrap gap-1.5">
            {d.links.map((l) => (
              <SafeLink
                key={l.kind}
                href={l.href}
                target="_blank"
                rel="noopener noreferrer"
                data-testid={`details-link-${l.kind}`}
                className="focus-ring inline-flex min-h-[28px] items-center gap-1 rounded-md border border-[var(--border-secondary)] px-2 text-[12px] font-medium text-[var(--accent-text)] hover:bg-[var(--bg-hover)] max-sm:min-h-[44px] max-sm:min-w-[44px]"
              >
                {l.label}
                <Icon path={mdiOpenInNew} size={0.5} aria-hidden />
                <span className="sr-only">{i18nT("packages.details.newTab", undefined, "(opens in a new tab)")}</span>
              </SafeLink>
            ))}
          </span>
        </Field>
      )}
    </dl>
  );
}

export function PackageDetailsDialog({
  input,
  action,
  onClose,
  fallbackFocus,
}: {
  input: DetailsInput;
  action?: DetailsAction;
  onClose: () => void;
  /** Focus target when the opener is gone after close (e.g. the Browse search input). */
  fallbackFocus?: () => HTMLElement | null | undefined;
}) {
  const npmName = buildPackageDetails(input).npmName;
  const { meta, state: metaState } = usePackageMeta(npmName ?? null);
  const d = buildPackageDetails(input, meta);

  // After the shared Dialog restored focus to its opener: an opener that is gone leaves focus on <body>.
  const fallbackRef = useRef(fallbackFocus);
  fallbackRef.current = fallbackFocus;
  useEffect(
    () => () => {
      setTimeout(() => {
        if (typeof document === "undefined") return; // the page went away before the timer fired
        const active = document.activeElement;
        if (!active || active === document.body) fallbackRef.current?.()?.focus();
      }, 0);
    },
    [],
  );

  const notice =
    metaState === "failed"
      ? i18nT("packages.details.metaFailed", undefined, "npm could not be reached. License and links may be missing; what the dashboard knows is shown.")
      : metaState === "not-found"
        ? i18nT("packages.details.metaNotFound", undefined, "npm does not list this package. What the dashboard knows is shown.")
        : null;

  return (
    <Dialog open onClose={onClose} title={d.title} size="lg" testId="package-details-dialog">
      <div className="space-y-3" data-testid="package-details-body">
        <div className="-mt-2 flex flex-wrap items-center gap-1.5" data-testid="details-identity">
          {d.name !== d.title && <code className="mr-1 font-mono text-[12px] text-[var(--text-secondary)]">{d.name}</code>}
          {d.marks.map((m) => (
            <SettingsStatusPill key={m.label} tone={m.tone} icon={null}>
              {m.label}
            </SettingsStatusPill>
          ))}
        </div>
        {notice && (
          <SettingsNotice tone="warning" testId={metaState === "failed" ? "details-meta-failed" : "details-meta-not-found"}>
            {notice}
          </SettingsNotice>
        )}
        {d.description && (
          <p className="text-[13px] leading-relaxed text-[var(--text-primary)]" data-testid="details-description">
            {d.description}
          </p>
        )}
        {(d.version || d.facts) && (
          <dl className={`${SEP} pt-1.5`} data-testid="details-facts">
            {d.version && (
              <Field label={i18nT("packages.details.version", undefined, "Version")} testId="details-version">
                {d.version}
              </Field>
            )}
            {d.facts && (
              <Field label={i18nT("packages.details.package", undefined, "Package")} testId="details-package">
                {d.facts}
              </Field>
            )}
          </dl>
        )}
        <ProvidesFields d={d} />
        <OriginFields d={d} />
      </div>
      {action && (
        // Sticky: on a phone the form scrolls, the action stays in reach.
        <div
          className={`${SEP} sticky -bottom-5 -mx-5 -mb-5 mt-4 flex items-center justify-end gap-2 bg-[var(--bg-secondary)] px-5 py-3`}
          data-testid="details-actions"
        >
          {action.onRemove && (
            <button type="button" onClick={action.onRemove} className={`${BTN} text-[var(--severity-error-fg)]`} data-testid="details-remove">
              {i18nT("common.remove2", undefined, "Remove")}
            </button>
          )}
          <InstallAction
            state={action.state}
            name={d.title}
            progress={action.progress}
            idleLabel={action.idleLabel}
            buttonTestId="details-install"
            onInstall={action.onInstall}
            onCancel={action.onCancel}
          />
        </div>
      )}
    </Dialog>
  );
}
