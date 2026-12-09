import { useLocation } from "wouter";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { HelpTip } from "../kit/index.js";

/**
 * One-line "what is this tab" text, shown in the `?` at the right end of the strip (mock:
 * Library and Services tab rows). Keyed by tab id so both pages get it without repeating it.
 * See change: redesign-settings-ux-and-onboarding.
 */
const TAB_HELP: Record<string, { key: string; text: string }> = {
  skills: {
    key: "settings.tabHelp.skills",
    text: "Skills for all projects. pi reads one when a task matches it. Turn one off to stop pi using it.",
  },
  agents: {
    key: "settings.tabHelp.agents",
    text: "An agent is a specialist pi can hand work to, such as a code reviewer. Each one is a short markdown file.",
  },
  prompts: {
    key: "settings.tabHelp.prompts",
    text: "A prompt template is a reusable message you run with a slash command, for example /review-pr.",
  },
  themes: {
    key: "settings.tabHelp.themes",
    text: "A terminal theme sets the colours pi uses when you run it in a terminal. It does not change this dashboard.",
  },
  services: {
    key: "settings.tabHelp.services",
    text: "A service is a small helper program that an add-on needs, such as a document converter. The dashboard starts it when something asks for it and stops it when it has been idle.",
  },
  runtimes: {
    key: "settings.tabHelp.runtimes",
    text: "Container and virtual-machine tools found on this computer. The dashboard only looks at them; it never starts or stops your virtual machines.",
  },
};

/**
 * Route-backed tab strip for a page with tabs (Library, Services). Each tab is a URL
 * (`/settings/<page>/<tab>`), so a tab survives a reload. Roles: tablist / tab.
 * The `?` sits at the RIGHT end of the strip (outside the tablist) and explains the active tab.
 */
export function PageTabs({ label, tabs, active, basePath }: {
  label: string;
  tabs: { id: string; label: string; path?: string }[];
  active: string;
  basePath: string;
}) {
  const [, navigate] = useLocation();
  const activeTab = tabs.find((t) => t.id === active);
  const help = activeTab ? TAB_HELP[activeTab.id] : undefined;
  return (
    <div className="mb-4 flex items-center gap-1 border-b border-[var(--border-secondary)]">
      <div role="tablist" aria-label={label} data-testid="settings-page-tabs" className="flex flex-1 flex-wrap gap-1">
        {tabs.map((tab) => {
          const on = tab.id === active;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={on}
              data-testid={`settings-tab-${tab.id}`}
              onClick={() => navigate(tab.path ?? `${basePath}/${tab.id}`)}
              className={`focus-ring -mb-px min-h-[36px] rounded-t px-3 text-[13px] font-semibold border-b-2 ${on ? "border-[var(--accent-primary)] text-[var(--text-primary)]" : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      {help && activeTab && (
        <span className="-mb-px pb-1.5">
          <HelpTip label={activeTab.label} align="right">{i18nT(help.key, undefined, help.text)}</HelpTip>
        </span>
      )}
    </div>
  );
}
