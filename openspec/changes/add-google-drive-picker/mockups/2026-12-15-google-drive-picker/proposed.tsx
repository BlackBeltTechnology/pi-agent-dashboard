// Mock-only drawings for ship-google-builtin-app: the gdrive_pick prompt card the google plugin would render
// (instead of today's free-text input box) and Google's own file picker (Google renders it; drawn for orientation).
// Button/text recipes are the shipped google-plugin ones (`packages/google-plugin/src/client/ui.ts`).
// See change: add-google-drive-picker (split from ship-google-builtin-app).
import { SettingsNotice } from "@blackbelt-technology/dashboard-plugin-runtime";
import { btn, muted, primaryBtn } from "@blackbelt-technology/pi-dashboard-google-plugin/src/client/ui.ts";
import { Tap } from "mock-site/kit";
import type { ReactNode } from "react";

const T = ({ on, children }: { on?: boolean; children: ReactNode }) => (on ? <Tap>{children}</Tap> : <>{children}</>);

export const PICK_ACCOUNT = "robson.csakany@gmail.com";

/** The prompt card for a `gdrive_pick` request (pluginMeta.kind "drive-picker"). */
export function PickerCard({ state, tapPick }: { state: "ask" | "picked" | "unavailable"; tapPick?: boolean }) {
  return (
    <div
      data-testid="google-picker-card"
      className="flex flex-col gap-2 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 text-xs text-[var(--text-primary)]"
    >
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium">Google Drive: pick files</span>
        <span className={muted}>{PICK_ACCOUNT}</span>
      </div>
      {state === "ask" ? (
        <>
          <span>The agent asks you to choose Drive files it may read.</span>
          <div className="flex gap-2">
            <T on={tapPick}>
              <button type="button" className={primaryBtn} data-testid="google-picker-open">
                Choose files in Google Drive
              </button>
            </T>
            <button type="button" className={btn}>
              Decline
            </button>
          </div>
        </>
      ) : state === "picked" ? (
        <SettingsNotice tone="success">You picked 1 file: Budget 2026 (Google Sheets). The agent may now read it.</SettingsNotice>
      ) : (
        <SettingsNotice tone="warning">
          Picking Drive files works only with the dashboard open on its own computer. From here the agent sees only files it
          created.
        </SettingsNotice>
      )}
    </div>
  );
}

/** Google's file picker, drawn only for orientation (Google renders it in its own frame). */
export function GooglePicker() {
  return (
    <div className="flex w-full max-w-md flex-col gap-2 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-primary)] p-4 text-xs text-[var(--text-primary)]">
      <span className={muted}>Google Drive file picker (Google's page)</span>
      <strong className="text-sm">Select a file</strong>
      {["Budget 2026", "Budget 2025", "Team offsite notes"].map((f, i) => (
        <span key={f} className={`rounded border px-2 py-1 ${i === 0 ? "border-[var(--accent-solid)]" : "border-[var(--border-secondary)]"}`}>
          {f}
        </span>
      ))}
      <span className="self-end rounded bg-[var(--accent-solid)] px-3 py-1 font-semibold text-white">Select</span>
    </div>
  );
}
