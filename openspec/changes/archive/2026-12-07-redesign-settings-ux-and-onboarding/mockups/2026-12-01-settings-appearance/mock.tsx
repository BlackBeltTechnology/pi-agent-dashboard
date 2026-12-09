// Settings › Workspace › Appearance: theme mode + palette, Language, App name on home screen.
// Current = the REAL SettingsPanel "general" (no theme at all, F8) and "themes" (pi TUI themes, look like dashboard themes).
// Proposed = shared next shell + the header Appearance popover content (mode + the real THEMES palette list) as a page.
// Audit: F8 (theme is only in the header popover; Themes page = pi terminal themes), F11 (jargon "PWA Display Name").
//
// Feature map:
//   Header ◐ popover: Mode (System/Light/Dark)            -> Appearance › Theme › Mode (popover stays as a shortcut)
//   Header ◐ popover: Palette (9 themes)                  -> Appearance › Theme › Palette (same THEMES list)
//   General › Interface › Language                        -> Appearance › Language
//   General › PWA Display Name (dashboardName)            -> Appearance › Home screen › "App name on home screen" (keyLabel dashboardName)
//   Resources › Themes (pi TUI themes)                    -> unchanged home Extend › Library; Appearance links to it with a plain label "Terminal themes"
//   Density                                               -> none exists today; not added (nothing to drop)
import { Advanced, BTN, NextPhone, NextSettings, PageHeader, Row, Section, Segmented, Select, TextInput } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { LANGUAGE_OPTIONS } from "@app/lib/i18n/i18n.tsx";
import { THEMES } from "@app/lib/theme/themes.ts";
import { SettingsStatusPill } from "@rt/settings-fields.tsx";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 900;

type Mode = "system" | "light" | "dark";

/** Mode + palette: the same two controls as the header popover (ThemePicker), shown as a page section. */
function ThemeControls({ dirty }: { dirty?: boolean }) {
  const [mode, setMode] = useState<Mode>("dark");
  const [theme, setTheme] = useState(THEMES[0]?.id ?? "");
  const resolved = mode === "light" ? "light" : "dark";
  return (
    <div className="flex flex-col gap-3" data-testid="appearance-theme">
      <Row label="Mode" testId="appearance-mode-row" help="System follows your device's light or dark setting. Saved in this browser only.">
        <span data-testid="appearance-mode">
          <Segmented label="Mode" value={mode} onChange={(v) => setMode(v as Mode)}
            options={[{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
        </span>
      </Row>
      <Row label="Palette" testId="appearance-palette-row" stacked help={dirty ? "Changes the whole dashboard straight away." : "Changes the whole dashboard straight away. Saved in this browser only."}>
        <div className="grid grid-cols-2 gap-1 sm:grid-cols-3" data-testid="appearance-palette">
          {THEMES.map((t) => {
            const colors = resolved === "light" ? t.light : t.dark;
            const on = t.id === theme;
            return (
              <button key={t.id} type="button" aria-pressed={on} data-testid={`appearance-palette-${t.id}`} onClick={() => setTheme(t.id)}
                className="focus-ring flex min-h-[44px] min-w-0 items-center gap-2 rounded-md border border-[var(--border-secondary)] px-2.5 text-left text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] aria-pressed:border-[var(--accent-primary)] aria-pressed:bg-[var(--bg-tertiary)] aria-pressed:font-semibold">
                <span aria-hidden className="flex h-4 w-6 shrink-0 overflow-hidden rounded-sm ring-1 ring-inset ring-[var(--border-secondary)]">
                  <span className="h-full w-1/2" style={{ backgroundColor: colors["--bg-primary"] }} />
                  <span className="h-full w-1/2" style={{ backgroundColor: colors["--accent-blue"] }} />
                </span>
                <span className="truncate">{t.name}</span>
              </button>
            );
          })}
        </div>
      </Row>
    </div>
  );
}

function AppearanceBody({ dirty = false, name = "Dana's MacBook" }: { dirty?: boolean; name?: string }) {
  const [lang, setLang] = useState("en");
  const [appName, setAppName] = useState(name);
  return (
    <>
      <PageHeader title="Appearance" description="How the dashboard looks and what it is called on your home screen." />
      <Section title="Theme" help="Mode and palette are per browser, so your phone can differ from your laptop. The ◐ button in the top bar opens the same choices." testId="appearance-theme-section">
        <ThemeControls dirty={dirty} />
      </Section>
      <Section title="Language">
        <Row label="Language" testId="appearance-language" keyName="language" help="Menus and labels. What you and the model write is never translated. Saved in this browser.">
          <Select label="Language" value={lang} onChange={setLang} options={LANGUAGE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))} />
        </Row>
      </Section>
      <Section title="Home screen" help="Used when you install the dashboard as an app on your phone or computer.">
        <Row label="App name" testId="appearance-app-name" keyName="dashboardName" def="This machine's name"
          help="The name under the app icon. Leave empty to use this machine's name. Helps tell installs from several machines or tunnels apart. Saved on the server, so every browser sees it."
          status={dirty ? <SettingsStatusPill tone="info">Changed</SettingsStatusPill> : undefined}>
          {dirty && <button type="button" className="focus-ring text-[12px] font-semibold text-[var(--accent-primary)]" onClick={() => setAppName("Dana's MacBook")}>Reset</button>}
          <TextInput label="App name" value={appName} onChange={setAppName} placeholder="Auto from machine name" width="w-56" />
        </Row>
      </Section>
      <Advanced label="Terminal themes">
        <p className="text-[13px] text-[var(--text-secondary)]">pi's terminal UI has its own themes. They never change this dashboard.</p>
        <div><button type="button" className={BTN}>Open Terminal themes</button></div>
      </Advanced>
    </>
  );
}

const mock: Mock = {
  title: "Appearance - theme, language, app name",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="general" />, fixtures, width: 1200, height: 760,
    script: [{ say: "General page, no theme here", target: '[data-testid="settings-content"]', act: "spot" }],
    phone: { page: <SettingsPage page="general" />, fixtures, script: [{ say: "General page, no theme here", target: '[data-testid="settings-content"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Appearance - desktop", width: 1200, fixtures,
      why: "F8: theme lives only in a header popover; General has Language and 'PWA Display Name' -> one Appearance page.",
      current: (
        <Issue n={1} tip="No theme here; 'PWA Display Name'" block>
          <div style={{ height: H }}><SettingsPage page="general" /></div>
        </Issue>
      ),
      proposed: (
        <Fix n={1} tip="Theme, language, app name together" block>
          <div style={{ height: H }}><NextSettings page="appearance" setup={null} children={<AppearanceBody />} /></div>
        </Fix>
      ),
    },
    {
      title: "Appearance - pi Themes page looks like dashboard themes", width: 1200, fixtures,
      why: "F8: Resources › Themes lists pi TUI themes; users think it styles the dashboard. Proposed labels them 'Terminal themes'.",
      current: (
        <Issue n={2} tip="pi terminal themes, not the dashboard" block>
          <div style={{ height: 760 }}><SettingsPage page="themes" /></div>
        </Issue>
      ),
      proposed: (
        <Fix n={2} tip="Dashboard theme; terminal themes apart" block>
          <div style={{ height: 760 }}><NextSettings page="appearance" setup={null}><AppearanceBodyWithTerminalOpen /></NextSettings></div>
        </Fix>
      ),
    },
    {
      title: "Appearance - states", width: 1200, fixtures,
      why: "P5: theme applies at once; name/language go through the Save bar (dirty dot on the rail, then Saved).",
      steps: [
        { label: "clean", proposed: <div style={{ height: 620 }}><NextSettings page="appearance" setup={null} children={<AppearanceBody />} /></div> },
        { label: "dirty", proposed: <Fix n={3} tip="Edited name -> Save bar + rail dot" block><div style={{ height: 620 }}><NextSettings page="appearance" setup={null} dirty={["appearance"]} saveBar={{ kind: "dirty", count: 1 }} children={<AppearanceBody dirty name="Dana's MacBook (home)" />} /></div></Fix> },
        { label: "saved", proposed: <div style={{ height: 620 }}><NextSettings page="appearance" setup={null} saveBar={{ kind: "saved" }} children={<AppearanceBody name="Dana's MacBook (home)" />} /></div> },
      ],
    },
    {
      title: "Appearance - pick a palette", width: 1200, fixtures,
      why: "A reviewer can judge the palette picker: swatches follow the mode, selection is marked.",
      proposed: <div style={{ height: 700 }}><NextSettings page="appearance" setup={null} children={<AppearanceBody />} /></div>,
      script: [
        { say: "Choose Light mode", target: '[data-testid="appearance-mode"] [role="radio"]:nth-child(2)', act: "click", expect: (d) => d.querySelector('[data-testid="appearance-mode"] [role="radio"]:nth-child(2)')?.getAttribute("aria-checked") === "true" },
        { say: "Pick another palette", target: `appearance-palette-${THEMES[1]?.id ?? "default"}`, act: "click" },
        { say: "Theme section", target: "appearance-theme-section", act: "spot" },
      ],
    },
    {
      title: "Appearance - phone", phone: true, fixtures,
      why: "F10: phone list -> page. Palette is two columns, 44 px targets.",
      current: <Issue n={4} tip="Tab strip, no theme" block><div style={{ height: 760 }}><SettingsPage page="general" /></div></Issue>,
      proposed: <Fix n={4} tip="Appearance page, drill-down" block><div style={{ height: 760 }}><NextPhone page="appearance" pages={{ appearance: <AppearanceBody /> }} /></div></Fix>,
    },
  ],
};

function AppearanceBodyWithTerminalOpen() {
  return (
    <>
      <PageHeader title="Appearance" description="How the dashboard looks and what it is called on your home screen." />
      <Section title="Theme"><ThemeControls /></Section>
      <Advanced label="Terminal themes" open>
        <p className="text-[13px] text-[var(--text-secondary)]">pi's terminal UI has its own themes (for example dracula, nord). They never change this dashboard.</p>
        <div><button type="button" className={BTN}>Open Terminal themes</button></div>
      </Advanced>
    </>
  );
}

export default mock;
