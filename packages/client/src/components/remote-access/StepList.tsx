/**
 * Inline step list of an expanded way-in card: a {@link planTask} row per step. A satisfied step stays
 * listed as a ✓ row naming its value and re-opens in place; the first unsatisfied step is expanded with
 * its body; later ones are numbered, non-interactive rows. Never "step K of N", never folded.
 * Test ids: `<prefix>-step-<id>` (+ `-body`, `-keep`).
 *
 * See change: add-remote-access-wizard (design D1); settings-hotfix (task 9.10, replaces Wizard.tsx).
 */
import { mdiCheck } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useI18n } from "../../lib/i18n/i18n.js";
import { type Plan, type PlanRow, type ProviderKind, type StepId, type TaskId, unknownLabel } from "../../lib/remote-access/steps.js";
import type { StepCtx } from "./ra-context.js";
import { SmallButton } from "./ra-ui.js";
import { AcceptBody, AddressBody, BindBody, ConnectBody, DoorBody, ProviderBody, ProviderSetupBody } from "./StepBodies.js";

const hostOf = (url: string | undefined) => (url ?? "").replace(/^https?:\/\//i, "").replace(/\/.*$/, "");

function stepTitle(id: StepId, t: ReturnType<typeof useI18n>["t"]): string {
  const T = (k: string, fb: string) => t(`remoteAccess.step.${k}`, undefined, fb);
  switch (id) {
    case "provider":
      return T("provider", "Choose provider");
    case "install":
      return T("install", "Install");
    case "enable":
      return T("enable", "Enable");
    case "address":
      return T("address", "Public address");
    case "connect":
      return T("connect", "Go online");
    case "bind":
      return T("bind", "Listen on network");
    case "accept":
      return T("accept", "Let devices ask");
    case "door":
      return T("door", "Who may enter");
    default:
      return id;
  }
}

/** The text of a ✓ row: names the current value (for example "zrok is installed"). */
function satisfiedText(row: PlanRow, task: TaskId, provider: string, t: ReturnType<typeof useI18n>["t"]): string {
  const title = stepTitle(row.id, t);
  if (row.id === "install") return t("remoteAccess.row.installed", { provider }, `${provider} is installed`);
  if (row.id === "enable") return t("remoteAccess.row.running", { provider }, `${provider} is running`);
  if (row.id === "connect" && task === "mesh" && row.value) return t("remoteAccess.row.machine", { host: hostOf(row.value) }, `This Mac is ${hostOf(row.value)}`);
  return row.value ? `${title} · ${row.value}` : title;
}

function StepBody({ id, ctx, kind, prefix }: { id: StepId; ctx: StepCtx; kind: ProviderKind; prefix: string }) {
  switch (id) {
    case "provider":
      return <ProviderBody ctx={ctx} kind={kind} prefix={prefix} />;
    case "install":
      return <ProviderSetupBody ctx={ctx} part="install" />;
    case "enable":
      return <ProviderSetupBody ctx={ctx} part="enable" />;
    case "address":
      return <AddressBody ctx={ctx} />;
    case "connect":
      return <ConnectBody ctx={ctx} />;
    case "bind":
      return <BindBody ctx={ctx} />;
    case "accept":
      return <AcceptBody />;
    case "door":
      return <DoorBody ctx={ctx} />;
    default:
      return null;
  }
}

const MARKER = {
  done: "border-[var(--severity-success-border)] bg-[var(--severity-success-bg)] text-[var(--severity-success-fg)]",
  current: "border-[var(--tint-blue-border)] bg-[var(--tint-blue-bg)] text-[var(--tint-blue-fg)]",
  todo: "border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[var(--text-secondary)]",
} as const;

const unknownText = (row: PlanRow, t: ReturnType<typeof useI18n>["t"]): string | null => {
  if (row.sat !== "unknown") return null;
  return unknownLabel(row.pending) === "unknown" ? t("remoteAccess.unknown", undefined, "unknown") : t("remoteAccess.checking", undefined, "Checking…");
};

function Marker({ row, index }: { row: PlanRow; index: number }) {
  const collapsed = row.state === "skipped" || row.state === "done";
  const tone = collapsed ? MARKER.done : row.state === "current" ? MARKER.current : MARKER.todo;
  return (
    <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10.5px] font-bold ${tone}`}>
      {collapsed ? <Icon path={mdiCheck} size={0.5} /> : index + 1}
    </span>
  );
}

function StepRow({ row, index, ctx, prefix, kind, provider }: { row: PlanRow; index: number; ctx: StepCtx; prefix: string; kind: ProviderKind; provider: string }) {
  const { t } = useI18n();
  const collapsed = row.state === "skipped" || row.state === "done";
  // The provider choices are always on show (each card lists its own kind of provider), satisfied or not.
  const alwaysOpen = row.id === "provider";
  const showBody = row.state === "current" || alwaysOpen;
  const unknown = unknownText(row, t);
  const title = alwaysOpen && collapsed ? satisfiedText(row, ctx.run.task, provider, t) : stepTitle(row.id, t);
  return (
    <li data-testid={`${prefix}-step-${row.id}`} data-state={row.state} className="flex gap-2.5 py-2">
      <Marker row={row} index={index} />
      <div className="min-w-0 flex-1">
        {collapsed && !alwaysOpen ? (
          <button type="button" className="flex w-full flex-wrap items-center gap-x-2 text-left text-[12.5px] text-[var(--text-secondary)]" onClick={() => ctx.patchRun({ open: row.id })}>
            <span className="font-medium text-[var(--text-primary)]">{satisfiedText(row, ctx.run.task, provider, t)}</span>
            <span className="ml-auto text-xs underline">{t("remoteAccess.change", undefined, "Change")}</span>
          </button>
        ) : (
          <>
            <div className={`flex items-center gap-2 text-[12.5px] ${row.state === "current" ? "font-semibold text-[var(--text-primary)]" : "text-[var(--text-secondary)]"}`}>
              <span>{title}</span>
              {unknown && <span className="text-xs font-normal">{unknown}</span>}
            </div>
            {showBody && (
              <div className="mt-2 space-y-2" data-testid={`${prefix}-step-${row.id}-body`}>
                <StepBody id={row.id} ctx={ctx} kind={kind} prefix={prefix} />
                {ctx.run.open === row.id && (
                  <SmallButton testId={`${prefix}-step-${row.id}-keep`} onClick={() => ctx.patchRun({ open: undefined })}>
                    {t("remoteAccess.keepAsIs", undefined, "Keep as is")}
                  </SmallButton>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </li>
  );
}

export function StepList({ plan, ctx, prefix, kind, provider }: { plan: Plan; ctx: StepCtx; prefix: string; kind: ProviderKind; provider: string }) {
  return (
    <ol className="divide-y divide-[var(--border-secondary)]" data-testid={`${prefix}-steps`}>
      {plan.rows.map((row, index) => (
        <StepRow key={row.id} row={row} index={index} ctx={ctx} prefix={prefix} kind={kind} provider={provider} />
      ))}
    </ol>
  );
}
