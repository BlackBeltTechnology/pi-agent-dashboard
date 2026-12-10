import { useT } from "../i18n";
import { DashLink, Shot } from "../sdk";
import { Figure, PartRef, PluginGate, Rich, Section } from "./kit";

/** Sections of the chapter, in order (`data-section`). */
export const EVERYDAY_SECTIONS = ["editor", "terminal", "preview", "git", "automations", "goals", "flows", "openspec"] as const;

/** Chapter 8 — Everyday features (task 3.10). Plugin sections (automations, goals, flows) gate their figure with `PluginGate` (3.13). */
export default function EverydayChapter() {
  const t = useT();
  return (
    <>
      <h1>{t("chapter.everyday.title")}</h1>
      <p>
        <Rich text={t("daily.intro")} />
      </p>

      <Section slug="editor" title={t("daily.editor.heading")}>
        <p>
          <Rich text={t("daily.editor.body")} /> <PartRef id="J-editor-rail" />
        </p>
        <p>
          <Rich text={t("daily.editor.diff")} />
        </p>
        <Figure caption={t("daily.editor.caption")}>
          <Shot id="editor-rail" alt={t("daily.editor.alt")} />
        </Figure>
      </Section>

      <Section slug="terminal" title={t("daily.terminal.heading")}>
        <p>
          <Rich text={t("daily.terminal.body")} />
        </p>
      </Section>

      <Section slug="preview" title={t("daily.preview.heading")}>
        <p>
          <Rich text={t("daily.preview.body")} />
        </p>
        <p>
          <Rich text={t("daily.preview.links")} />
        </p>
      </Section>

      <Section slug="git" title={t("daily.git.heading")}>
        <p>
          <Rich text={t("daily.git.branch")} />
        </p>
        <p>
          <Rich text={t("daily.git.commit")} />
        </p>
        <p>
          <Rich text={t("daily.git.worktree")} />
        </p>
        <p>
          <Rich text={t("daily.git.session")} />
        </p>
        <p>
          <Rich text={t("daily.git.manage")} />
        </p>
      </Section>

      <Section slug="automations" title={t("daily.auto.heading")}>
        <p>
          <Rich text={t("daily.auto.body")} />
        </p>
        <p>
          <Rich text={t("daily.auto.how")} />
        </p>
        <PluginGate id="automation">
          <Figure>
            <Shot id="automations-board" alt={t("daily.auto.alt")} />
          </Figure>
        </PluginGate>
      </Section>

      <Section slug="goals" title={t("daily.goals.heading")}>
        <p>
          <Rich text={t("daily.goals.body")} />
        </p>
        <p>
          <Rich text={t("daily.goals.how")} />
        </p>
        <PluginGate id="goal">
          <Figure>
            <Shot id="goals-board" alt={t("daily.goals.alt")} />
          </Figure>
        </PluginGate>
      </Section>

      <Section slug="flows" title={t("daily.flows.heading")}>
        <p>
          <Rich text={t("daily.flows.body")} />
        </p>
        <p>
          <Rich text={t("daily.flows.edit")} />
        </p>
        <PluginGate id="flows">
          <Figure>
            <Shot id="flow-dashboard" alt={t("daily.flows.alt")} />
          </Figure>
        </PluginGate>
      </Section>

      <Section slug="openspec" title={t("daily.spec.heading")}>
        <p>
          <Rich text={t("daily.spec.body")} />
        </p>
        <p>
          <Rich text={t("daily.spec.new")} />
        </p>
        <Figure>
          <Shot id="openspec-board" alt={t("daily.spec.alt")} />
        </Figure>
        <p>
          <Rich text={t("daily.spec.settings")} /> <DashLink to="/settings/openspec">{t("daily.spec.link")}</DashLink>
        </p>
      </Section>
    </>
  );
}
