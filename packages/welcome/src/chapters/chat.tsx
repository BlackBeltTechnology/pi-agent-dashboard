import { useT } from "../i18n";
import { DashLink, Shot, Specimen } from "../sdk";
import { Figure, PartRef, Rich, Section } from "./kit";

/** Session-card fixtures of the `session-card` specimen, in the order the states are explained. */
export const SESSION_CARD_STATES = ["idle", "working", "unread", "ended"] as const;

/** Chapter 6 — Chat & controlling agents (task 3.9). */
export default function ChatChapter() {
  const t = useT();
  return (
    <>
      <h1>{t("chapter.chat.title")}</h1>
      <p>
        <Rich text={t("chat.intro")} />
      </p>

      <Section title={t("chat.start.heading")}>
        <p>
          <Rich text={t("chat.start.body")} /> <PartRef id="D-folder-group" />
        </p>
      </Section>

      <Section title={t("chat.prompt.heading")}>
        <p>
          <Rich text={t("chat.prompt.body")} /> <PartRef id="L-composer" />
        </p>
        <ul>
          <li>
            <Rich text={t("chat.prompt.slash")} />
          </li>
          <li>
            <Rich text={t("chat.prompt.at")} />
          </li>
          <li>
            <Rich text={t("chat.prompt.bang")} />
          </li>
          <li>
            <Rich text={t("chat.prompt.plus")} />
          </li>
        </ul>
        <p>
          <Rich text={t("chat.prompt.history")} />
        </p>
        <Figure caption={t("chat.prompt.caption")}>
          <Specimen of="composer" fixture="idle" />
        </Figure>
      </Section>

      <Section title={t("chat.busy.heading")}>
        <p>
          <Rich text={t("chat.busy.body")} />
        </p>
        <ul>
          <li>
            <Rich text={t("chat.busy.steer")} />
          </li>
          <li>
            <Rich text={t("chat.busy.queue")} />
          </li>
        </ul>
        <Figure caption={t("chat.busy.caption")}>
          <Specimen of="composer" fixture="streaming" />
        </Figure>
        <p>
          <Rich text={t("chat.busy.strip")} /> <PartRef id="K-composer-status" />
        </p>
        <Figure>
          <Shot id="composer-status" alt={t("chat.busy.alt")} />
        </Figure>
      </Section>

      <Section title={t("chat.stop.heading")}>
        <p>
          <Rich text={t("chat.stop.body")} />
        </p>
        <ol>
          <li>
            <Rich text={t("chat.stop.soft")} />
          </li>
          <li>
            <Rich text={t("chat.stop.turn")} />
          </li>
          <li>
            <Rich text={t("chat.stop.force")} />
          </li>
        </ol>
        <p>
          <Rich text={t("chat.stop.kept")} />
        </p>
      </Section>

      <Section title={t("chat.header.heading")}>
        <p>
          <Rich text={t("chat.header.body")} /> <PartRef id="G-session-header" />
        </p>
        <p>
          <Rich text={t("chat.header.ring")} /> <PartRef id="H-context-ring" />
        </p>
        <p>
          <Rich text={t("chat.header.tags")} />
        </p>
        <Figure caption={t("chat.header.caption")}>
          <Shot id="session-header" alt={t("chat.header.alt")} />
        </Figure>
      </Section>

      <Section title={t("chat.cards.heading")}>
        <p>
          <Rich text={t("chat.cards.body")} /> <PartRef id="F-session-card" />
        </p>
        {SESSION_CARD_STATES.map((state) => (
          <Figure key={state} caption={t(`chat.card.${state}`)}>
            <Specimen of="session-card" fixture={state} />
          </Figure>
        ))}
      </Section>

      <Section title={t("chat.needs.heading")}>
        <p>
          <Rich text={t("chat.needs.body")} />
        </p>
        <Figure caption={t("init.q.english")}>
          <Specimen of="ask-user" fixture="profile" />
        </Figure>
        <p>
          <Rich text={t("chat.needs.access")} />
        </p>
        <p>
          <DashLink to="/settings/folder-access">{t("chat.needs.link")}</DashLink>
        </p>
      </Section>
    </>
  );
}
