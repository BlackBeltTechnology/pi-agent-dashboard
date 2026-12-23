/** Small pieces of the board, by the `ui-contract.md` recipes and tokens (mocks `2026-12-03-ticket-board`, `-tag-colours`). */
import { copyText, SettingsStatusPill, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiCheck, mdiContentCopy } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useState } from "react";
import type { Workflow } from "../shared/types.js";
import { priorityBand, stateIcon, stateLabel, stateTone, type Tone } from "./board-logic.js";

const CHIP = "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] bg-[var(--bg-secondary)] text-[var(--text-secondary)] border border-[var(--border-subtle)] whitespace-nowrap";
export const SMALL_BUTTON =
  "focus-ring inline-flex min-h-[32px] max-sm:min-h-[44px] items-center gap-1 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]";

const TONE_CHIP: Record<Tone, string> = {
  error: "bg-[var(--severity-error-bg)] border-[var(--severity-error-border)] text-[var(--severity-error-fg)]",
  warning: "bg-[var(--severity-warning-bg)] border-[var(--severity-warning-border)] text-[var(--severity-warning-fg)]",
  info: "bg-[var(--severity-info-bg)] border-[var(--severity-info-border)] text-[var(--severity-info-fg)]",
  success: "bg-[var(--severity-success-bg)] border-[var(--severity-success-border)] text-[var(--severity-success-fg)]",
  neutral: "bg-[var(--severity-neutral-bg)] border-[var(--severity-neutral-border)] text-[var(--severity-neutral-fg)]",
};

export function Chip({ icon, title, children }: { icon?: string; title?: string; children: ReactNode }) {
  return (
    <span className={CHIP} title={title}>
      {icon ? <Icon path={icon} size={0.45} aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

/** Toned by its place in the configured priorities; the glyph and the word say the same without colour. */
export function PriorityBadge({ priorities, priority }: { priorities: readonly string[]; priority: string }) {
  const t = useT();
  if (priority === "") return null;
  const band = priorityBand(priorities, priority);
  const word = (
    <>
      <span className="sr-only">{t("priority", undefined, "priority")} </span>
      {priority}
    </>
  );
  if (!band) return <Chip>{word}</Chip>;
  return (
    <span data-testid="ticket-priority" data-tone={band.tone} className={`inline-flex items-center gap-0.5 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[11px] font-semibold ${TONE_CHIP[band.tone]}`}>
      <Icon path={band.icon} size={0.45} aria-hidden="true" />
      {word}
    </span>
  );
}

export function StatusPill({ workflow, state, testId, interactive }: { workflow: Workflow; state: string; testId?: string; interactive?: boolean }) {
  return (
    <SettingsStatusPill tone={stateTone(workflow, state)} icon={stateIcon(workflow, state)} interactive={interactive} testId={testId}>
      <span className="truncate">{stateLabel(workflow, state)}</span>
    </SettingsStatusPill>
  );
}

/** Up to three values and a count of the rest. */
export function ChipList({ values, icon, label }: { values: readonly string[]; icon: string; label: string }) {
  const t = useT();
  if (values.length === 0) return null;
  const rest = values.slice(3);
  return (
    <ul aria-label={label} className="m-0 flex list-none flex-wrap items-center gap-1 p-0">
      {values.slice(0, 3).map((value) => (
        <li key={value}>
          <Chip icon={icon}>{value}</Chip>
        </li>
      ))}
      {rest.length > 0 ? (
        <li>
          <Chip title={rest.join(", ")}>
            +{rest.length}
            <span className="sr-only"> {t("more", undefined, "more")}</span>
          </Chip>
        </li>
      ) : null}
    </ul>
  );
}

/** Copies a text and says so. */
export function CopyButton({ text, label, children, className = SMALL_BUTTON, testId }: { text: string; label: string; children: (copied: boolean) => ReactNode; className?: string; testId?: string }) {
  const t = useT();
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => setState((await copyText(text).catch(() => false)) ? "copied" : "failed");
  const said = state === "copied" ? t("copied", undefined, "Copied") : state === "failed" ? t("copyFailed", undefined, "Copy failed") : "";
  return (
    <>
      <button type="button" className={className} aria-label={label} title={text} data-testid={testId} onClick={() => void copy()}>
        {children(state === "copied")}
        <Icon path={state === "copied" ? mdiCheck : mdiContentCopy} size={0.55} aria-hidden="true" />
      </button>
      <span role="status" className="sr-only">
        {said}
      </span>
    </>
  );
}

/** One command to copy; there is no way to run it from here. Parts in angle brackets are to be replaced. */
export function CommandRow({ command }: { command: string }) {
  const t = useT();
  return (
    <div className="flex min-w-0 items-center gap-2">
      <code className="min-w-0 flex-1 whitespace-pre-wrap break-words rounded border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] px-2 py-1 font-mono text-[12px] text-[var(--text-primary)]">
        {command.split(/(<[a-zA-Z]+>)/).map((part, i) =>
          part.startsWith("<") ? (
            <span key={i} className="italic text-[var(--text-secondary)]">
              {part}
            </span>
          ) : (
            part
          ),
        )}
      </code>
      <span className="shrink-0">
        <CopyButton text={command} label={t("copyCommand", { command }, "Copy command: {command}")}>
          {(copied) => <span aria-hidden="true">{copied ? t("copied", undefined, "Copied") : t("copy", undefined, "Copy")}</span>}
        </CopyButton>
      </span>
    </div>
  );
}
