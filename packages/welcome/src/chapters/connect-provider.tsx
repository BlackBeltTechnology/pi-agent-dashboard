import { useT } from "../i18n";
import { DashLink, Specimen, useDashboardStatus } from "../sdk";
import { Action, Callout, Figure, Rich, Section } from "./kit";

/** Chapter 2 — Connect a provider (task 3.5). */
export default function ConnectProviderChapter() {
  const t = useT();
  const status = useDashboardStatus();
  return (
    <>
      <h1>{t("chapter.connect-provider.title")}</h1>
      <p>
        <Rich text={t("provider.intro")} />
      </p>
      <p>
        <Action dialog="providers-add">{t("provider.open")}</Action>{" "}
        <DashLink to="/settings/providers">{t("provider.link")}</DashLink>
      </p>

      <Section title={t("provider.ways.heading")}>
        <h3>{t("provider.oauth.title")}</h3>
        <p>
          <Rich text={t("provider.oauth.body")} />
        </p>
        <h3>{t("provider.key.title")}</h3>
        <p>
          <Rich text={t("provider.key.body")} />
        </p>
        <h3>{t("provider.custom.title")}</h3>
        <p>
          <Rich text={t("provider.custom.body")} />
        </p>
        <Callout>
          <Rich text={t("provider.exclusive")} />
        </Callout>
      </Section>

      <Section title={t("provider.connected.heading")}>
        <p>
          <Rich text={t("provider.connected.body")} />
        </p>
        <p>
          <Rich text={t("provider.connected.effect")} />
        </p>
        {status ? (
          <p className="status-line" data-testid="providers-connected">
            {t("provider.connected.count", { count: status.providersConnected })}
          </p>
        ) : null}
      </Section>

      <Section title={t("provider.example.heading")}>
        <Figure caption={t("provider.example.caption")}>
          <Specimen of="provider-list" fixture="connected" />
        </Figure>
      </Section>

      <p>
        <a href="#/model-roles">{t("provider.next")}</a>
      </p>
    </>
  );
}
