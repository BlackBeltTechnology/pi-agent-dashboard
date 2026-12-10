import { useT } from "../i18n";
import { Shot, useDashboardStatus } from "../sdk";
import { ANATOMY_PARTS } from "../tour-anchors";
import { type ChapterId, visibleChapterIds } from "./chapter-ids";
import { Figure, Rich, Section } from "./kit";

type OtherChapter = Exclude<ChapterId, "welcome">;

function PartList({ parts, testId }: { parts: readonly (typeof ANATOMY_PARTS)[number][]; testId: string }) {
  const t = useT();
  return (
    <ol className="parts-list" data-testid={testId}>
      {parts.map((p) => (
        <li key={p.id} data-part={p.id}>
          <b className="part-letter">{p.letter}</b> <strong>{t(`anatomy.part.${p.letter}.name`)}</strong> —{" "}
          <Rich text={t(`anatomy.part.${p.letter}.desc`)} />
        </li>
      ))}
    </ol>
  );
}

/** Chapter 1 — Welcome & Anatomy (task 3.4). The letters A–L defined here are reused by every later chapter via `PartRef`. */
export default function WelcomeChapter() {
  const t = useT();
  const status = useDashboardStatus();
  const done = (id: ChapterId): boolean => {
    if (!status) return false;
    if (id === "connect-provider") return status.providersConnected > 0;
    if (id === "model-roles") return Object.keys(status.roles).length > 0;
    return false;
  };
  const chapters = visibleChapterIds(status).filter((id): id is OtherChapter => id !== "welcome");
  const sidebar = ANATOMY_PARTS.slice(0, 6);
  const session = ANATOMY_PARTS.slice(6);

  return (
    <>
      <h1>{t("chapter.welcome.title")}</h1>
      <p>
        <Rich text={t("welcome.intro")} />
      </p>

      <Section title={t("welcome.firstRun.heading")}>
        <p>
          <Rich text={t("welcome.firstRun.body")} />
        </p>
      </Section>

      <Section title={t("welcome.toc.heading")}>
        <p>{t("welcome.toc.hint")}</p>
        <ol className="toc-list">
          {chapters.map((id) => (
            <li key={id}>
              <strong>{t(`chapter.${id}.title`)}</strong>
              {done(id) ? <span className="done-mark"> ✓ {t("welcome.toc.done")}</span> : null} —{" "}
              <a href={`#/${id}`}>{t(`welcome.toc.${id}`)}</a>
            </li>
          ))}
        </ol>
      </Section>

      <Section title={t("welcome.anatomy.heading")}>
        <p>
          <Rich text={t("welcome.anatomy.intro")} />
        </p>
        <Figure caption={t("welcome.anatomy.caption")}>
          <Shot id="anatomy" alt={t("welcome.anatomy.alt")} />
        </Figure>
        <h3>{t("anatomy.group.sidebar")}</h3>
        <PartList parts={sidebar} testId="anatomy-sidebar" />
        <h3>{t("anatomy.group.session")}</h3>
        <PartList parts={session} testId="anatomy-session" />
        <h3>{t("welcome.anatomy.mobile.heading")}</h3>
        <p>{t("welcome.anatomy.mobile.body")}</p>
        <Figure>
          <Shot id="anatomy-mobile" alt={t("welcome.anatomy.mobile.alt")} />
        </Figure>
      </Section>
    </>
  );
}
