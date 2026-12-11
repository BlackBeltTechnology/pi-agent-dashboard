import { useT } from "../i18n";
import { Shot, Specimen } from "../sdk";
import { Action, Callout, Figure, PartRef, Rich, Section } from "./kit";

/**
 * The `project-init` skill's questions, in the order the skill asks them
 * (`packages/extension/.pi/skills/project-init/SKILL.md`: steps 2, 2b, 3a, 3b, 3c, idempotency, 4b, 4c, 5, 6b).
 * `specimen` = fixture of the `ask-user` specimen (`PROJECT_INIT_FIXTURES`); the two without one have no card to show.
 */
export const INIT_QUESTIONS = [
  { id: "profile", specimen: "profile" },
  { id: "stack", specimen: "stack" },
  { id: "dox", specimen: "dox" },
  { id: "openspec", specimen: "openspec" },
  { id: "preview", specimen: "preview" },
  { id: "overwrite", specimen: "overwrite" },
  { id: "disciplines", specimen: "disciplines" },
  { id: "access", specimen: null },
  { id: "dox-describe", specimen: "dox-describe" },
  { id: "pipeline", specimen: null },
] as const;

/** Chapter 4 — Start your first project (task 3.7): add a folder, Initialize, and every initializer question with what it writes. */
export default function FirstProjectChapter() {
  const t = useT();
  return (
    <>
      <h1>{t("chapter.first-project.title")}</h1>
      <p>
        <Rich text={t("init.intro")} />
      </p>

      <Section title={t("init.add.heading")}>
        <ol>
          <li>
            <Rich text={t("init.add.step1")} /> <PartRef id="C-add-actions" />
          </li>
          <li>
            <Rich text={t("init.add.step2")} />
          </li>
          <li>
            <Rich text={t("init.add.step3")} /> <PartRef id="D-folder-group" />
          </li>
        </ol>
        <p>
          <Action dialog="pin">{t("init.add.open")}</Action>
        </p>
        <Figure>
          <Shot id="add-folder-dialog" alt={t("init.add.alt")} />
        </Figure>
        <p>
          <Rich text={t("init.add.landing")} />
        </p>
      </Section>

      <Section title={t("init.initialize.heading")}>
        <p>
          <Rich text={t("init.initialize.body")} /> <PartRef id="E-directory-card" />
        </p>
        <Figure>
          <Shot id="directory-card" alt={t("init.initialize.alt")} />
        </Figure>
      </Section>

      <Section title={t("init.q.heading")}>
        <p>
          <Rich text={t("init.q.intro")} />
        </p>
        <p>{t("init.q.english")}</p>
        {INIT_QUESTIONS.map((q, i) => (
          <article key={q.id} className="question" data-question={q.id}>
            <h3>
              {i + 1}. <Rich text={t(`init.q.${q.id}.title`)} />
            </h3>
            <p>
              <strong>{t("init.q.when")}</strong> <Rich text={t(`init.q.${q.id}.when`)} />
            </p>
            <p>
              <Rich text={t(`init.q.${q.id}.body`)} />
            </p>
            <p>
              <strong>{t("init.q.writes")}</strong> <Rich text={t(`init.q.${q.id}.writes`)} />
            </p>
            {q.id === "disciplines" ? (
              <Callout kind="warn">
                <Rich text={t("init.q.disciplines.warn")} />
              </Callout>
            ) : null}
            {q.specimen ? (
              <Figure>
                <Specimen of="ask-user" fixture={q.specimen} />
              </Figure>
            ) : null}
          </article>
        ))}
      </Section>

      <Section title={t("init.done.heading")}>
        <p>
          <Rich text={t("init.done.body")} />
        </p>
      </Section>
    </>
  );
}
