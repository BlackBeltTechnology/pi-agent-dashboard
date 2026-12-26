/** Harness edits without a note: add one, or ignore the edit. */
import { SelectField, SettingsActionError, TextAreaField, TextField } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import { useState } from "react";
import type { SimDraft, SimProblemSummary } from "../shared/types.js";
import { BackToList } from "./FixDetail.js";
import { day, problemTitle } from "./labels.js";
import { useSimT } from "./page-i18n.js";
import { type LinkBody, parsePredictionSpec } from "./sim-api.js";
import { BUTTON, BUTTON_PRIMARY, CARD } from "./ui.js";

export interface EditActions {
  link: (draft: string, body: LinkBody) => Promise<void>;
  dismiss: (draft: string) => Promise<void>;
}

function NoteForm({ draft, problems, onSave, onCancel }: { draft: SimDraft; problems: SimProblemSummary[]; onSave: (b: LinkBody) => Promise<void>; onCancel: () => void }): React.ReactElement {
  const t = useSimT();
  const [existing, setExisting] = useState("");
  const [name, setName] = useState("");
  const [cause, setCause] = useState("");
  const [check, setCheck] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const ready = (existing || name.trim()) && cause.trim() && check.trim() && !busy;
  const submit = async (): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      await onSave({
        // An existing problem goes by its id: its name is shown as a sentence, so typing it could create a second one.
        problem: existing ? { id: existing } : { name: name.trim() },
        rationale: cause.trim(),
        predicted: check.split("\n").map((s) => s.trim()).filter(Boolean).map(parsePredictionSpec),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <form
      className="grid gap-3"
      data-testid="sim-link-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void submit();
      }}
    >
      <SelectField
        label={t("noteProblem", undefined, "Problem")}
        hint={null}
        value={existing}
        options={[
          { value: "", label: t("newProblem", undefined, "A new problem") },
          ...problems.filter((p) => p.name !== undefined).map((p) => ({ value: p.id, label: problemTitle(t, p) })),
        ]}
        onChange={setExisting}
        testIds={{ control: "sim-link-existing" }}
      />
      {!existing && <TextField label={t("noteName", undefined, "What was the problem?")} hint={null} value={name} onChange={setName} testIds={{ control: "sim-link-problem" }} />}
      <TextAreaField label={t("noteCause", undefined, "What caused it?")} hint={null} rows={2} value={cause} onChange={setCause} testIds={{ control: "sim-link-rationale" }} />
      <TextAreaField
        label={draft.scope === "global" ? t("noteError", undefined, "Which error should stop?") : t("noteCommand", undefined, "Which command should pass now?")}
        hint={
          draft.scope === "global"
            ? t("noteErrorHint", undefined, "Written as err:<tool>:<class>, for example err:bash:enoent. One per line.")
            : t("noteCommandHint", undefined, "One per line. For an error that should stop, write err:<tool>:<class>.")
        }
        rows={2}
        mono
        placeholder={draft.scope === "global" ? "err:bash:enoent" : "npm test"}
        value={check}
        onChange={setCheck}
        testIds={{ control: "sim-link-predict" }}
      />
      {error && (
        <SettingsActionError id={`sim-link-error-${draft.id}`} testId="sim-link-error">
          {error}
        </SettingsActionError>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={BUTTON_PRIMARY} disabled={!ready} data-testid="sim-link-submit">
          {t("saveNote", undefined, "Save note")}
        </button>
        <button type="button" className={BUTTON} onClick={onCancel}>
          {t("cancel", undefined, "Cancel")}
        </button>
      </div>
    </form>
  );
}

export function UnlinkedEdits({ drafts, problems, actions, onBack }: { drafts: SimDraft[]; problems: SimProblemSummary[]; actions: EditActions; onBack: () => void }): React.ReactElement {
  const t = useSimT();
  const [open, setOpen] = useState<string>();
  const [error, setError] = useState<string>();
  return (
    <article className="grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-4" data-testid="sim-unlinked">
      <header className="grid gap-1.5">
        <BackToList onBack={onBack} />
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">{t("editsTitle", undefined, "Changes without a note")}</h2>
        <p className="text-sm text-[var(--text-secondary)]">
          {t("editsIntro", undefined, "An agent changed these files but didn't say why. Add a note if later agents should know, or ignore the change.")}
        </p>
      </header>
      {error && (
        <SettingsActionError id="sim-unlinked-error" testId="sim-unlinked-error">
          {error}
        </SettingsActionError>
      )}
      {drafts.length === 0 && <p className="text-sm text-[var(--text-secondary)]">{t("editsNone", undefined, "Nothing left here.")}</p>}
      <ul className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-2 p-0">
        {drafts.map((d) => (
          <li key={d.id} className={CARD} data-testid="sim-draft-row" data-draft-id={d.id}>
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1 basis-64">
                <code className="break-all text-[12px] text-[var(--text-primary)]">{d.path}</code>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  {d.model ? t("changedBy", { model: d.model, date: day(d.at) }, `Changed by ${d.model} on ${day(d.at)}`) : t("changedOn", { date: day(d.at) }, `Changed on ${day(d.at)}`)}
                </p>
              </div>
              <button type="button" className={BUTTON} data-testid="sim-draft-link" aria-expanded={open === d.id} onClick={() => setOpen(open === d.id ? undefined : d.id)}>
                {t("addNote", undefined, "Add note")}
              </button>
              <button
                type="button"
                className={BUTTON}
                data-testid="sim-draft-dismiss"
                onClick={() => {
                  setError(undefined);
                  actions.dismiss(d.id).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
                }}
              >
                {t("ignore", undefined, "Ignore")}
              </button>
            </div>
            {open === d.id && <NoteForm draft={d} problems={problems} onCancel={() => setOpen(undefined)} onSave={(b) => actions.link(d.id, b)} />}
          </li>
        ))}
      </ul>
    </article>
  );
}
