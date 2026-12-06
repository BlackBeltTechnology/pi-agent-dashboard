// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import { useSettingsDraftSource } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchAutoInitWorktreePref, fetchAutoNameSessionsPref, setAutoInitWorktreePref, setAutoNameSessionsPref } from "../../../lib/git/git-api.js";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { RowSwitch } from "./RowControls.js";


// ── Worktree auto-init toggle (auto-init-worktree-on-spawn) ───────────────
// Self-contained: reads the preference on mount, PATCHes immediately on
// toggle (decoupled from the config Save button). Fail-safe to OFF.
export function WorktreeAutoInitToggle({ hint }: { hint: React.ReactNode }) {
  // Buffered source: the toggle edits a local draft; the preference persists
  // only on the unified Save. See change: unify-settings-save-contract.
  const [baseline, setBaseline] = useState<boolean | null>(null);
  const [draft, setDraft] = useState(false);
  useEffect(() => {
    let alive = true;
    void fetchAutoInitWorktreePref().then((v) => { if (alive) { setBaseline(v); setDraft(v); } });
    return () => { alive = false; };
  }, []);
  const isDirty = baseline !== null && draft !== baseline;
  const draftRef = useRef(draft); draftRef.current = draft;
  const baseRef = useRef(baseline); baseRef.current = baseline;
  const commit = useCallback(async () => {
    const persisted = await setAutoInitWorktreePref(draftRef.current);
    setBaseline(persisted);
    setDraft(persisted);
  }, []);
  const reset = useCallback(() => { if (baseRef.current !== null) setDraft(baseRef.current); }, []);
  useSettingsDraftSource({ id: "worktree-auto-init", page: "sessions", isDirty, commit, reset });
  return (
    <RowSwitch
      testId="auto-init"
      help={hint}
      label={i18nT("worktree.runSetupAuto", undefined, "Run setup script automatically")}
      checked={draft}
      onChange={setDraft}
    />
  );
}

// ── Auto-name sessions toggle (add-auto-session-naming) ───────────────────
// Self-contained, mirrors WorktreeAutoInitToggle: reads the preference on
// mount, persists on the unified Save. Fail-safe to ON (the default).
export function AutoNameSessionsToggle({ hint }: { hint: React.ReactNode }) {
  const [baseline, setBaseline] = useState<boolean | null>(null);
  const [draft, setDraft] = useState(true);
  useEffect(() => {
    let alive = true;
    void fetchAutoNameSessionsPref().then((v) => { if (alive) { setBaseline(v); setDraft(v); } });
    return () => { alive = false; };
  }, []);
  const isDirty = baseline !== null && draft !== baseline;
  const draftRef = useRef(draft); draftRef.current = draft;
  const baseRef = useRef(baseline); baseRef.current = baseline;
  const commit = useCallback(async () => {
    const persisted = await setAutoNameSessionsPref(draftRef.current);
    setBaseline(persisted);
    setDraft(persisted);
  }, []);
  const reset = useCallback(() => { if (baseRef.current !== null) setDraft(baseRef.current); }, []);
  useSettingsDraftSource({ id: "auto-name-sessions", page: "sessions", isDirty, commit, reset });
  return (
    <RowSwitch
      testId="sessions-auto-name"
      keyName="autoNameSessions"
      help={hint}
      label={i18nT("settings.autoNameSessionsRow", undefined, "Name new sessions for me")}
      checked={draft}
      onChange={setDraft}
    />
  );
}
