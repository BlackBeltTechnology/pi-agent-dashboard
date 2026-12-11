import { useT } from "../i18n";
import { DashLink, useDashboardStatus } from "../sdk";
import { CodeBlock, PLUGIN_NAMES, PluginGate, type PluginId, Rich, Section } from "./kit";

const PLUGIN_IDS = Object.keys(PLUGIN_NAMES) as PluginId[];

const INSTALL_CLI = "pi install npm:@blackbelt-technology/pi-dashboard-eng-disciplines";
const SCAFFOLD_INSTALL = "npm i -g @blackbelt-technology/pi-dashboard-plugin-skill";

/** Chapter 7 — Extensions & plugins (task 3.9): packages, the Add-ons page, per-folder resources, MCP, writing a plugin. */
export default function ExtensionsChapter() {
  const t = useT();
  const status = useDashboardStatus();
  const stateOf = (id: PluginId): "on" | "off" | "unknown" => (status ? (status.plugins[id] === true ? "on" : "off") : "unknown");

  return (
    <>
      <h1>{t("chapter.extensions.title")}</h1>
      <p>
        <Rich text={t("ext.intro")} />
      </p>

      <Section title={t("ext.where.heading")}>
        <p>
          <Rich text={t("ext.where.body")} />
        </p>
        <ul>
          <li>
            <Rich text={t("ext.where.installed")} />
          </li>
          <li>
            <Rich text={t("ext.where.browse")} />
          </li>
          <li>
            <Rich text={t("ext.where.attention")} />
          </li>
        </ul>
        <p>
          <DashLink to="/settings/add-ons">{t("ext.where.link")}</DashLink>
        </p>
        <p>
          <Rich text={t("ext.where.library")} />
        </p>
      </Section>

      <Section title={t("ext.install.heading")}>
        <ol>
          <li>
            <Rich text={t("ext.install.step1")} />
          </li>
          <li>
            <Rich text={t("ext.install.step2")} />
          </li>
          <li>
            <Rich text={t("ext.install.step3")} />
          </li>
          <li>
            <Rich text={t("ext.install.step4")} />
          </li>
        </ol>
        <p>{t("ext.install.cli")}</p>
        <CodeBlock>{INSTALL_CLI}</CodeBlock>
      </Section>

      <Section title={t("ext.plugins.heading")}>
        <p>
          <Rich text={t("ext.plugins.body")} />
        </p>
        <p>{t("ext.plugins.live")}</p>
        <ul className="plugin-list">
          {PLUGIN_IDS.map((id) => (
            <li key={id} data-plugin={id} data-state={stateOf(id)}>
              <strong>{PLUGIN_NAMES[id]}</strong> (<code>{id}</code>) — {t(`ext.plugins.${stateOf(id)}`)}
            </li>
          ))}
        </ul>
      </Section>

      <Section title={t("ext.folder.heading")}>
        <p>
          <Rich text={t("ext.folder.body")} />
        </p>
        <p>
          <Rich text={t("ext.folder.tiles")} />
        </p>
      </Section>

      <Section title={t("ext.mcp.heading")}>
        <p>
          <Rich text={t("ext.mcp.body")} />
        </p>
        <p>
          <Rich text={t("ext.mcp.global")} />
        </p>
        <PluginGate id="mcp-client">
          <p>
            <DashLink to="/settings/plugins/mcp-client">{t("ext.mcp.link")}</DashLink>
          </p>
        </PluginGate>
        <p>
          <Rich text={t("ext.mcp.folder")} />
        </p>
        <p>
          <Rich text={t("ext.mcp.add")} />
        </p>
        <p>
          <Rich text={t("ext.mcp.json")} />
        </p>
      </Section>

      <Section title={t("ext.own.heading")}>
        <p>
          <Rich text={t("ext.own.body")} />
        </p>
        <CodeBlock>{SCAFFOLD_INSTALL}</CodeBlock>
        <p>
          <Rich text={t("ext.own.modes")} />
        </p>
        <p>
          <Rich text={t("ext.own.erasable")} />
        </p>
        <p>
          <Rich text={t("ext.own.docs")} />
        </p>
      </Section>
    </>
  );
}
