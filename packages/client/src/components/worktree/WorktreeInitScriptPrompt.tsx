/**
 * "Run this folder's setup script?" prompt, raised only when the folder declares a worktree-init hook
 * that is not yet trusted. Says what runs, where it comes from and when; shows the script before any
 * choice; each button states how long it lasts; "Trust this folder" is a separate switch, off every time.
 * See change: redesign-settings-ux-and-onboarding (task 13.4, spec worktree-init-hook).
 */
import { Dialog } from "@blackbelt-technology/pi-dashboard-client-utils/Dialog";
import { mdiChevronDown, mdiChevronRight } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useState } from "react";
import { getApiBase } from "../../lib/api/api-context.js";
import type { WorktreeInitHook } from "../../lib/git/git-api.js";
import type { InitChoice } from "../../lib/git/worktree-init-approval.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { Switch } from "../settings/kit/Switch.js";

const CODE = "block rounded bg-[var(--bg-tertiary)] px-2 py-1 font-mono text-[12px] break-all text-[var(--text-primary)]";
const baseName = (p: string) => p.replace(/\/+$/, "").split("/").pop() || p;

/** The file a `bash <path>` style script command runs, made absolute under the folder. */
function scriptFile(cwd: string, hook: WorktreeInitHook): { rel: string; abs: string } | null {
  if (hook.run.type !== "script") return null;
  const arg = hook.run.command.trim().split(/\s+/).slice(1).find((a) => /[./]/.test(a) && !a.startsWith("-"));
  if (!arg) return null;
  const rel = arg.replace(/^\.\//, "");
  // The command comes from the repo (untrusted): never read outside the folder on its say-so.
  if (rel.split("/").includes("..")) return null;
  return { rel, abs: rel.startsWith("/") ? rel : `${cwd.replace(/\/+$/, "")}/${rel}` };
}

export function WorktreeInitScriptPrompt({ cwd, hook, sending, onChoose, onClose }: {
  cwd: string;
  hook: WorktreeInitHook;
  /** The approval was sent and not answered yet: the choices are disabled. */
  sending: boolean;
  /** `trust`: the "Trust this folder" switch (only used with "Always for this folder"). */
  onChoose: (choice: InitChoice, trust: boolean) => void;
  onClose: () => void;
}) {
  const [trust, setTrust] = useState(false);
  const [show, setShow] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const file = scriptFile(cwd, hook);
  const command = hook.run.type === "script" ? hook.run.command : hook.run.prompt;

  useEffect(() => {
    if (!show || text !== null || !file) return;
    let live = true;
    void fetch(`${getApiBase()}/api/file?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(file.rel)}`)
      .then((r) => r.json())
      .then((j) => { if (live) setText(typeof j?.data?.content === "string" ? j.data.content : "Could not read the script. Open the file to read it."); })
      .catch(() => { if (live) setText("Could not read the script. Open the file to read it."); });
    return () => { live = false; };
  }, [show, text, file, cwd]);

  return (
    <Dialog open title={i18nT("ui.worktreeInitScriptPrompt.runThisFolderSSetup", undefined, "Run this folder's setup script?")} size="md" onClose={onClose} testId="hook-dialog">
      <p className="text-[13px] text-[var(--text-secondary)]">{baseName(cwd)} has a script that sets up each new worktree, a separate working copy of the project.</p>
      <dl className="flex flex-col gap-2 text-[13px]">
        <div><dt className="text-[12px] font-semibold text-[var(--text-secondary)]">What runs</dt><dd><code className={CODE}>{command}</code></dd></div>
        <div><dt className="text-[12px] font-semibold text-[var(--text-secondary)]">Where it comes from</dt><dd className="text-[var(--text-primary)]">This project's own files, not pi. <code className="font-mono text-[12px] break-all">{file?.abs ?? cwd}</code></dd></div>
        <div><dt className="text-[12px] font-semibold text-[var(--text-secondary)]">{i18nT("ui.worktreeInitScriptPrompt.when", undefined, "When")}</dt><dd className="text-[var(--text-primary)]">{i18nT("ui.worktreeInitScriptPrompt.eachTimeYouCreateA", undefined, "Each time you create a worktree.")}</dd></div>
      </dl>
      {file && (
        <div>
          <button type="button" aria-expanded={show} onClick={() => setShow(!show)} className="focus-ring inline-flex min-h-[32px] items-center gap-1 rounded text-[13px] font-semibold text-[var(--text-primary)]">
            <Icon path={show ? mdiChevronDown : mdiChevronRight} size={0.6} aria-hidden />Show script
          </button>
          {show && <pre data-testid="hook-script" className={`${CODE} whitespace-pre-wrap`}>{text ?? "Loading…"}</pre>}
        </div>
      )}
      <p className="text-[12px] text-[var(--severity-warning-fg)]">{i18nT("ui.worktreeInitScriptPrompt.itRunsAsYouAnd", undefined, "It runs as you and can change anything you can. Run it only if you trust this project.")}</p>
      <div data-testid="hook-trust" className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-[var(--text-primary)]">{i18nT("ui.worktreeInitScriptPrompt.trustThisFolder", undefined, "Trust this folder")}</div>
          <p className="text-[12px] text-[var(--text-secondary)]">{i18nT("ui.worktreeInitScriptPrompt.startsEveryExtensionAndMcp", undefined, "Starts every extension and MCP server found in this folder and below. This is wider than running the script.")}</p>
          <p className={`text-[12px] ${trust ? "text-[var(--severity-warning-fg)]" : "text-[var(--text-secondary)]"}`}>
            {trust ? "pi will run any extension or server in this folder. Turn this on only for code you wrote or reviewed." : "Off. pi asks before it starts anything it finds here."}
          </p>
        </div>
        <Switch checked={trust} onChange={setTrust} disabled={sending} label="Trust this folder" />
      </div>
      <dl data-testid="hook-durations" className="flex flex-col gap-1 text-[12px] text-[var(--text-secondary)]">
        <div><dt className="inline font-semibold text-[var(--text-primary)]">This session: </dt><dd className="inline">runs it now and every time until the dashboard restarts.</dd></div>
        <div><dt className="inline font-semibold text-[var(--text-primary)]">Always for this folder: </dt><dd className="inline">runs it every time, until you change it in Folder settings.</dd></div>
        <div><dt className="inline font-semibold text-[var(--text-primary)]">Don't run: </dt><dd className="inline">skips it this time, asks again next time.</dd></div>
      </dl>
      <Dialog.Footer>
        <Dialog.Cancel onClick={() => onChoose("never", false)} disabled={sending} testId="hook-never">Don't run</Dialog.Cancel>
        <Dialog.Action intent="neutral" onClick={() => onChoose("always", trust)} disabled={sending} testId="hook-always">Always for this folder</Dialog.Action>
        <Dialog.Action intent="primary" onClick={() => onChoose("session", false)} disabled={sending} testId="hook-session">This session</Dialog.Action>
      </Dialog.Footer>
    </Dialog>
  );
}
