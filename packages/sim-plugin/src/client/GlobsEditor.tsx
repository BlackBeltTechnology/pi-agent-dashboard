/** Editable glob list (project Settings tab and global settings section). */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import { useState } from "react";
import { BUTTON, INPUT } from "./chips.js";

export function GlobsEditor({ globs, onChange, testId }: { globs: string[]; onChange: (next: string[]) => void; testId: string }): React.ReactElement {
  const t = useT();
  const [draft, setDraft] = useState("");
  return (
    <div className="grid gap-1" data-testid={testId}>
      {globs.map((g) => (
        <div key={g} className="flex items-center gap-2">
          <code className="text-[12px] text-[var(--text-secondary)] flex-1 break-all">{g}</code>
          <button type="button" className={BUTTON} onClick={() => onChange(globs.filter((x) => x !== g))}>
            {t("remove", undefined, "Remove")}
          </button>
        </div>
      ))}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const v = draft.trim();
          if (v && !globs.includes(v)) onChange([...globs, v]);
          setDraft("");
        }}
      >
        <input className={`${INPUT} flex-1 font-mono`} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder=".pi/tools/**" aria-label={t("addGlob", undefined, "Add glob")} />
        <button type="submit" className={BUTTON} disabled={!draft.trim()}>
          {t("add", undefined, "Add")}
        </button>
      </form>
    </div>
  );
}
