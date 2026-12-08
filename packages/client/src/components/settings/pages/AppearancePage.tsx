/**
 * Settings › Workspace › Appearance: theme mode + palette (per browser, apply at once), Language
 * (per browser), App name on the home screen (`dashboardName`, through the Save bar), and a
 * "Terminal themes" disclosure that links to Extend › Library › Themes.
 * See change: redesign-settings-ux-and-onboarding (task 12.1, mock 2026-12-01-settings-appearance).
 */
import { t as i18nT, LANGUAGE_OPTIONS, type Language, useI18n } from "../../../lib/i18n/i18n.js";
import { THEMES } from "../../../lib/theme/themes.js";
import { Advanced, BTN, CONTROL, Row, Section, Segmented } from "../kit/index.js";
import { ThemeProvider, useOptionalThemeContext, useThemeContext } from "../ThemeProvider.js";
import { useConfigPage } from "./page-context.js";

/** The app mounts a ThemeProvider at its root; a standalone mount gets its own. */
export function AppearancePage() {
  const inProvider = useOptionalThemeContext() !== null;
  return inProvider ? <AppearanceBody /> : <ThemeProvider><AppearanceBody /></ThemeProvider>;
}

function AppearanceBody() {
  const { language, setLanguage } = useI18n();
  const { config, original, update, requestRailNavigate } = useConfigPage();
  const { preference, setPreference, themeName, setThemeName, resolved } = useThemeContext();
  const nameChanged = (config.dashboardName ?? "") !== (original.dashboardName ?? "");
  return (
    <>
      <Section
        title={i18nT("settings.appearanceTheme", undefined, "Theme")}
        help={i18nT("settings.appearanceThemeHelp", undefined, "Mode and palette are per browser, so your phone can differ from your laptop. The ◐ button in the top bar opens the same choices.")}
        testId="appearance-theme-section"
      >
        <Row
          label={i18nT("common.appearanceMode", undefined, "Mode")}
          testId="appearance-mode-row"
          help={i18nT("settings.appearanceModeHelp", undefined, "System follows your device's light or dark setting. Saved in this browser only.")}
        >
          <span data-testid="appearance-mode">
            <Segmented
              label={i18nT("common.appearanceMode", undefined, "Mode")}
              value={preference}
              onChange={(v) => setPreference(v as typeof preference)}
              options={[
                { value: "system", label: i18nT("common.themeSystem", undefined, "System") },
                { value: "light", label: i18nT("common.themeLight", undefined, "Light") },
                { value: "dark", label: i18nT("common.themeDark", undefined, "Dark") },
              ]}
            />
          </span>
        </Row>
        <Row
          label={i18nT("common.appearancePalette", undefined, "Palette")}
          testId="appearance-palette-row"
          stacked
          help={i18nT("settings.appearancePaletteHelp", undefined, "Changes the whole dashboard straight away. Saved in this browser only.")}
        >
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-3" data-testid="appearance-palette">
            {THEMES.map((th) => {
              const colors = resolved === "light" ? th.light : th.dark;
              return (
                <button
                  key={th.id}
                  type="button"
                  aria-pressed={th.id === themeName}
                  data-testid={`appearance-palette-${th.id}`}
                  onClick={() => setThemeName(th.id)}
                  className="focus-ring flex min-h-[44px] min-w-0 items-center gap-2 rounded-md border border-[var(--border-secondary)] px-2.5 text-left text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] aria-pressed:border-[var(--accent-primary)] aria-pressed:bg-[var(--bg-tertiary)] aria-pressed:font-semibold"
                >
                  <span aria-hidden className="flex h-4 w-6 shrink-0 overflow-hidden rounded-sm ring-1 ring-inset ring-[var(--border-secondary)]">
                    <span className="h-full w-1/2" style={{ backgroundColor: colors["--bg-primary"] }} />
                    <span className="h-full w-1/2" style={{ backgroundColor: colors["--accent-blue"] }} />
                  </span>
                  <span className="truncate">{th.name}</span>
                </button>
              );
            })}
          </div>
        </Row>
      </Section>
      <Section title={i18nT("settings.language", undefined, "Language")}>
        <Row
          label={i18nT("settings.language", undefined, "Language")}
          testId="appearance-language"
          keyName="language"
          help={i18nT("settings.appearanceLanguageHelp", undefined, "Menus and labels. What you and the model write is never translated. Saved in this browser.")}
        >
          <select
            aria-label={i18nT("settings.language", undefined, "Language")}
            className={CONTROL}
            value={language}
            onChange={(e) => setLanguage(e.target.value as Language)}
          >
            {LANGUAGE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Row>
      </Section>
      <Section
        title={i18nT("settings.appearanceHomeScreen", undefined, "Home screen")}
        help={i18nT("settings.appearanceHomeScreenHelp", undefined, "Used when you install the dashboard as an app on your phone or computer.")}
      >
        <Row
          label={i18nT("settings.appearanceAppName", undefined, "App name")}
          testId="appearance-app-name"
          keyName="dashboardName"
          def="This machine's name"
          help={i18nT("settings.appearanceAppNameHelp", undefined, "The name under the app icon. Leave empty to use this machine's name. Helps tell installs from several machines or tunnels apart. Saved on the server, so every browser sees it.")}
        >
          {nameChanged && (
            <button
              type="button"
              className="focus-ring text-[12px] font-semibold text-[var(--accent-primary)]"
              onClick={() => update((c) => { c.dashboardName = original.dashboardName ?? ""; })}
            >
              {i18nT("common.reset", undefined, "Reset")}
            </button>
          )}
          <input
            type="text"
            aria-label={i18nT("settings.appearanceAppName", undefined, "App name")}
            className={`${CONTROL} w-56`}
            placeholder={i18nT("settings.appearanceAppNamePlaceholder", undefined, "Auto from machine name")}
            value={config.dashboardName ?? ""}
            onChange={(e) => update((c) => { c.dashboardName = e.target.value; })}
          />
        </Row>
      </Section>
      <Advanced label={i18nT("settings.appearanceTerminalThemes", undefined, "Terminal themes")}>
        <p className="text-[13px] text-[var(--text-secondary)]">
          {i18nT("settings.appearanceTerminalThemesBody", undefined, "pi's terminal UI has its own themes. They never change this dashboard.")}
        </p>
        <div>
          <button type="button" className={BTN} onClick={() => requestRailNavigate("/settings/library/themes")}>
            {i18nT("settings.appearanceOpenTerminalThemes", undefined, "Open Terminal themes")}
          </button>
        </div>
      </Advanced>
    </>
  );
}
