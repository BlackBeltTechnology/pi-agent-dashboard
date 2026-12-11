import { useT } from "../i18n";
import { Specimen } from "../sdk";
import { CodeBlock, Figure, PartRef, Rich, Section } from "./kit";

/** KB row fixtures of the `kb-row` specimen, in the order the states are explained. */
export const KB_ROW_STATES = ["populated", "stale", "indexing", "not-indexed", "error"] as const;

const LAYERS = ["index", "dox", "root", "sidecar", "tools"] as const;

const CONFIG_EXAMPLE = `{
  "sources": [{ "kind": "filesystem", "ref": "." }],
  "include": ["**/*.md"],
  "exclude": ["node_modules/**", ".git/**"],
  "dbPath": ".pi/dashboard/kb/index.db",
  "doctrine": { "inject": "kb", "write": true }
}`;

const INIT_COMMANDS = `kb dox init --dry-run   # print the planned AGENTS.md tree, write nothing
kb dox init             # create it (never overwrites an existing AGENTS.md)
kb dox describe --list --json   # list the empty Purpose cells`;

/** Chapter 5 — Knowledge base & DOX (task 3.8). */
export default function KbDoxChapter() {
  const t = useT();
  return (
    <>
      <h1>{t("chapter.kb-dox.title")}</h1>
      <p>
        <Rich text={t("kb.intro")} />
      </p>

      <Section title={t("kb.layers.heading")}>
        <ol className="layer-list">
          {LAYERS.map((l) => (
            <li key={l}>
              <strong>
                <Rich text={t(`kb.layer.${l}.title`)} />
              </strong> — <Rich text={t(`kb.layer.${l}.body`)} />
            </li>
          ))}
        </ol>
      </Section>

      <Section title={t("kb.config.heading")}>
        <p>
          <Rich text={t("kb.config.body")} />
        </p>
        <CodeBlock>{CONFIG_EXAMPLE}</CodeBlock>
      </Section>

      <Section title={t("kb.row.heading")}>
        <p>
          <Rich text={t("kb.row.body")} /> <PartRef id="E-directory-card" />
        </p>
        {KB_ROW_STATES.map((state) => (
          <Figure key={state} caption={t(`kb.row.${state}`)}>
            <Specimen of="kb-row" fixture={state} />
          </Figure>
        ))}
      </Section>

      <Section title={t("kb.page.heading")}>
        <p>
          <Rich text={t("kb.page.body")} />
        </p>
        <Figure caption={t("kb.page.caption")}>
          <Specimen of="kb-settings" fixture="configured" />
        </Figure>
      </Section>

      <Section title={t("kb.init.heading")}>
        <p>
          <Rich text={t("kb.init.body")} />
        </p>
        <CodeBlock>{INIT_COMMANDS}</CodeBlock>
        <p>
          <Rich text={t("kb.init.describe")} />
        </p>
      </Section>

      <Section title={t("kb.discipline.heading")}>
        <p>
          <Rich text={t("kb.discipline.read")} />
        </p>
        <p>
          <Rich text={t("kb.discipline.write")} />
        </p>
      </Section>

      <Section title={t("kb.doctrine.heading")}>
        <p>
          <Rich text={t("kb.doctrine.body")} />
        </p>
        <ul>
          <li>
            <Rich text={t("kb.doctrine.inject")} />
          </li>
          <li>
            <Rich text={t("kb.doctrine.write")} />
          </li>
        </ul>
        <p>
          <Rich text={t("kb.doctrine.effect")} />
        </p>
        <p>
          <Rich text={t("kb.doctrine.first")} />
        </p>
      </Section>
    </>
  );
}
