import { useT } from "../i18n";
import { DashLink, refreshShots } from "../sdk";
import { CodeBlock, Rich, Section } from "./kit";

/** Symptom rows, in display order (`trouble.sym.<id>.what|fix`). */
export const SYMPTOMS = ["local", "tunnel", "approve", "knock", "gateway", "attention", "missing"] as const;

/** FAQ headings of `docs/faq.md`, verbatim (a test checks each exists there). Never translated: the FAQ is English. */
export const FAQ_QUESTIONS = [
  "How do I approve a pending device pairing request?",
  "How do I expose the dashboard on my LAN?",
  "Why does my tunnel / tailnet device now need to sign in?",
  "How do I set up a zrok tunnel for a persistent public URL?",
  "Why does my zrok tunnel sometimes return Bad Gateway, and is there auto-recovery?",
  "How do I pair a LAN device without TLS?",
  "I got 'This address is not allowed'?",
  'Why does Doctor sometimes show server "Not running" while dashboard works?',
] as const;

const HEALTH_COMMANDS = `curl -s http://localhost:8000/api/health | jq
curl -s http://localhost:8000/api/health | jq .mode
pi-dashboard status`;

/** Chapter 10 — Troubleshooting (task 3.12): health endpoint, doctor surfaces, common symptoms, FAQ pointers. */
export default function TroubleshootingChapter() {
  const t = useT();
  return (
    <>
      <h1>{t("chapter.troubleshooting.title")}</h1>
      <p>{t("trouble.intro")}</p>

      <Section slug="health" title={t("trouble.health.heading")}>
        <p>
          <Rich text={t("trouble.health.body")} />
        </p>
        <CodeBlock>{HEALTH_COMMANDS}</CodeBlock>
        <p>
          <Rich text={t("trouble.health.cli")} />
        </p>
        <p>
          <Rich text={t("trouble.health.log")} />
        </p>
      </Section>

      <Section slug="doctor" title={t("trouble.doctor.heading")}>
        <p>
          <Rich text={t("trouble.doctor.web")} /> <DashLink to="/settings/developer">{t("trouble.doctor.link")}</DashLink>
        </p>
        <p>
          <Rich text={t("trouble.doctor.desktop")} />
        </p>
        <p>
          <Rich text={t("trouble.doctor.skill")} />
        </p>
      </Section>

      <Section slug="symptoms" title={t("trouble.sym.heading")}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">{t("trouble.sym.col.what")}</th>
                <th scope="col">{t("trouble.sym.col.fix")}</th>
              </tr>
            </thead>
            <tbody>
              {SYMPTOMS.map((id) => (
                <tr key={id} data-symptom={id}>
                  <td>
                    <Rich text={t(`trouble.sym.${id}.what`)} />
                  </td>
                  <td>
                    <Rich text={t(`trouble.sym.${id}.fix`)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          <DashLink to="/settings/add-ons">{t("trouble.sym.link")}</DashLink>
        </p>
      </Section>

      <Section slug="shots" title={t("trouble.shots.heading")}>
        <p>
          <Rich text={t("trouble.shots.body")} />
        </p>
        <p>
          <button type="button" className="action-button" onClick={() => refreshShots()}>
            {t("trouble.shots.refresh")}
          </button>{" "}
          <button type="button" className="action-button" onClick={() => refreshShots({ reset: true })}>
            {t("trouble.shots.reset")}
          </button>
        </p>
        <p>
          <Rich text={t("trouble.shots.note")} />
        </p>
      </Section>

      <Section slug="faq" title={t("trouble.faq.heading")}>
        <p>
          <Rich text={t("trouble.faq.body")} />
        </p>
        <ul>
          {FAQ_QUESTIONS.map((q) => (
            <li key={q}>
              <em>{q}</em>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
