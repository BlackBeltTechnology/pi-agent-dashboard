/**
 * CodegraphSettingsPanel — the GLOBAL Code Graph section (`settings-section`, rendered under
 * `/settings/plugins/codegraph` inside the plugin page's chrome).
 *
 * HOST-global scope only: the binary resolution ladder (4 rungs — Electron bundling was struck after the 6.1 spike),
 * the resolved path + version, **Re-probe** and **Install CodeGraph**. No per-worktree index state lives here; the
 * per-folder dialog carries that. After an install the shared binary store flips and every folder surface converges
 * without a reload.
 *
 * A11y: real buttons; the async outcome (installing / installed / failed / probing) is `aria-live` (failures
 * `role=alert`); the active rung is marked by a word + `aria-current`, never colour alone.
 *
 * See change: add-codegraph-code-plane (tasks 5.4, 6.5; ui-plan surface 4).
 */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import type { CodegraphBinaryState, CodegraphRung } from "../shared/codegraph-plugin-types.js";
import { useCodegraphBinary } from "./useCodegraphBinary.js";

type T = ReturnType<typeof useT>;

const BTN =
  "focus-ring inline-flex items-center gap-1.5 rounded-md border px-3 h-8 text-xs font-medium border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer";
const BTN_PRIMARY = "focus-ring inline-flex items-center gap-1.5 rounded-md border px-3 h-8 text-xs font-medium tint-action-blue disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer";

/** Ladder position (1-based) of the resolved rung; rung 4 = nothing resolved. */
const RUNG_INDEX: Record<CodegraphRung, number> = { override: 1, path: 2, "npm-prefix": 3 };
const NONE_RUNG = 4;

function rungLabels(t: T): string[] {
  return [
    t("rung1", undefined, "CODEGRAPH_BIN env / config override"),
    t("rung2", undefined, "system PATH"),
    t("rung3", undefined, "npm global prefix (self-installed)"),
    t("rung4", undefined, "not found → built-in tools"),
  ];
}

/** Typed install-failure text (the server returns a lowercase machine code + driver detail). */
function installErrorText(code: string, t: T): string {
  switch (code) {
    case "npm-absent":
      return t("errNpmAbsent", undefined, "npm was not found on this host — install Node.js/npm, then retry.");
    case "prefix-not-writable":
      return t("errPrefixNotWritable", undefined, "The npm global prefix is not writable — fix its permissions or use a user-scoped prefix, then retry.");
    case "binary-not-found-after-install":
      return t("errNotFoundAfterInstall", undefined, "The install finished but the binary was not found where expected.");
    case "install-failed":
      return t("errInstallFailed", undefined, "The install failed.");
    default:
      return t("errInstallOther", { code }, `Install failed (${code}).`);
  }
}

function Ladder({ binary, t }: { binary: CodegraphBinaryState; t: T }): React.ReactElement {
  const active = binary.available ? RUNG_INDEX[binary.rung] : NONE_RUNG;
  const labels = rungLabels(t);
  return (
    <ol className="m-0 p-0 list-none grid gap-1" data-testid="codegraph-ladder">
      {labels.map((label, i) => {
        const n = i + 1;
        const on = n === active;
        const none = on && n === NONE_RUNG;
        return (
          <li
            key={n}
            data-active={on ? "true" : "false"}
            aria-current={on ? "step" : undefined}
            className={`flex items-center gap-2 rounded-md border px-2 py-1 text-xs ${on ? (none ? "border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]" : "border-[var(--severity-info-border)] bg-[var(--severity-info-bg)] text-[var(--severity-info-fg)]") : "border-[var(--border-subtle)] text-[var(--text-secondary)]"}`}
          >
            <span className="tabular-nums shrink-0">{n}</span>
            <span className="min-w-0 truncate">{label}</span>
            {on && (
              <span className="ml-auto shrink-0 font-semibold">
                <span aria-hidden="true">{none ? "✕" : "✔"}</span>
                <span className="sr-only">{none ? t("rungNone", undefined, "nothing resolved") : t("rungActive", undefined, "active")}</span>
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** The polite async-outcome announcement. */
function liveText(i: { installing: boolean; probing: boolean; installed: boolean }, t: T): string {
  if (i.installing) return t("installing", undefined, "Installing CodeGraph… this can take a few minutes");
  if (i.probing) return t("reprobing", undefined, "Probing…");
  return i.installed ? t("installedOk", undefined, "CodeGraph installed") : "";
}

/** The assertive failure text: a typed install failure, else a failed probe, else none. */
function failureText(installError: { code: string } | null, probeError: string | null, t: T): string | null {
  if (installError) return installErrorText(installError.code, t);
  return probeError ? t("probeFailed", { code: probeError }, `Could not probe the host: ${probeError}`) : null;
}

/** The ladder + the resolved path (or the no-binary note) + skipped candidates. */
function Resolution({ binary, t }: { binary: CodegraphBinaryState; t: T }): React.ReactElement {
  return (
    <>
      <Ladder binary={binary} t={t} />
      {binary.available ? (
        <p className="mt-2 text-xs text-[var(--text-secondary)] flex items-baseline gap-2 min-w-0">
          <span className="shrink-0">{t("resolvedLabel", undefined, "resolved:")}</span>
          <code className="min-w-0 break-all text-[var(--text-primary)]" data-testid="codegraph-bin-path">
            {binary.path}
          </code>
        </p>
      ) : (
        <div className="mt-2 grid gap-1 text-xs text-[var(--text-secondary)]" data-testid="codegraph-no-binary">
          <p className="m-0">{t("noBinaryNote", undefined, "No binary found — the passthrough tool returns built-in-tools guidance instead of erroring.")}</p>
          <p className="m-0">
            <code className="text-[var(--text-primary)]">{binary.installHint}</code>
          </p>
          <p className="m-0">{t("telemetryNote", undefined, "Telemetry is switched off for every CodeGraph run the dashboard starts.")}</p>
        </div>
      )}
      {binary.rejected.length > 0 && (
        <div className="mt-2 text-[11px] text-[var(--text-secondary)]" data-testid="codegraph-rejected">
          <span className="font-semibold">{t("rejectedHeading", undefined, "Skipped candidates")}</span>
          <ul className="m-0 mt-1 p-0 list-none grid gap-0.5">
            {binary.rejected.map((r) => (
              <li key={`${r.rung}:${r.path}`} className="font-mono break-all">
                {r.path} ({r.rung}): {r.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

export function CodegraphSettingsPanel(): React.ReactElement {
  const t = useT();
  const { binary, loading, error, probing, installing, installError, installed, reprobe, install } = useCodegraphBinary();

  if (loading && !binary) {
    return (
      <div className="text-xs text-[var(--text-secondary)]" role="status" data-testid="codegraph-settings-loading">
        {t("loadingCodegraph", undefined, "Loading Code Graph…")}
      </div>
    );
  }

  const live = liveText({ installing, probing, installed }, t);
  const failure = failureText(installError, error, t);
  const present = binary?.available === true;

  return (
    <div className="grid gap-3" data-testid="codegraph-settings">
      <section aria-labelledby="codegraph-binary-heading">
        <h3 id="codegraph-binary-heading" className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)] mb-2">
          {t("sectionBinary", undefined, "Binary resolution · this host")}
        </h3>
        {binary ? <Resolution binary={binary} t={t} /> : null}
      </section>

      <p className="m-0 text-[11px] text-[var(--text-secondary)]">
        {t("scopeNote", undefined, "One binary per host — every folder resolves to this same path, which is why this section is global and the per-worktree index is not.")}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={present ? BTN : BTN_PRIMARY} data-testid="codegraph-install" disabled={installing || probing || !binary} onClick={() => void install()}>
          {present ? t("actionReinstall", undefined, "Reinstall / upgrade") : t("actionInstall", undefined, "Install CodeGraph")}
        </button>
        <button type="button" className={present ? BTN_PRIMARY : BTN} data-testid="codegraph-reprobe" disabled={installing || probing} onClick={() => void reprobe()}>
          {t("actionReprobe", undefined, "Re-probe")}
        </button>
        <span className="ml-auto text-xs text-[var(--text-secondary)]" data-testid="codegraph-version">
          {binary?.available ? binary.version : t("binaryNotFound", undefined, "binary not found")}
        </span>
      </div>

      <div aria-live="polite" className="text-xs text-[var(--text-secondary)] min-h-4" data-testid="codegraph-live">
        {live}
      </div>
      {failure && (
        <div role="alert" className="text-xs text-[var(--severity-error-fg)]" data-testid="codegraph-install-error">
          {failure}
          {installError?.detail ? <span className="block mt-1 font-mono text-[11px] text-[var(--text-secondary)]">{installError.detail}</span> : null}
        </div>
      )}
    </div>
  );
}
