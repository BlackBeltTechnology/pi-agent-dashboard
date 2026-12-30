// Mermaid 13's new default look. STORED SVGs of both versions (svgs.json) in the REAL `MermaidBlock` (design D8):
// every pane writes its own entries into the exported outcome cache, so the page never loads Mermaid.
// Current = 11.17.2 with today's tint. Proposed = 13.0.0 with tint variant A and the `--bg-tertiary` viewport.
import { _outcomeCache, MermaidBlock } from "@app/components/preview/MermaidBlock.tsx";
import { StaticThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { getTheme } from "@app/lib/theme/themes.ts";
import { DashboardPage, locateSession, sessionTarget } from "@locate/dashboard-page.tsx";
import { Fix, Issue, type Mock } from "mock-site/kit";
import { type CSSProperties, type ReactNode, useSyncExternalStore } from "react";
import data from "./svgs.json";
import { tint, type Variant } from "./tint.ts";

type Mode = "dark" | "light";
type Kind = keyof typeof data.sources;
type Look = "current" | Variant;
const noop = () => {};
const TINTED: Kind[] = ["flowchart", "class", "state", "er", "requirement", "block", "kanban"];
const UNTINTED: Kind[] = ["sequence", "gantt", "pie", "mindmap", "journey", "gitGraph", "timeline", "quadrant", "xychart", "c4"];
const SAMPLE: Kind[] = ["flowchart", "class", "er", "sequence"];
const LOOKS: Look[] = ["current", "A", "B", "C"];

/** Source of one pane: the leading comment gives the pane its own cache entry. */
const codeOf = (kind: Kind, look: Look, theme: string, mode: Mode) => `%% ${look}-${theme}-${mode}\n${data.sources[kind]}`;

/** Variant A also replaces the pure red of critical gantt tasks (Choice 3); B and C keep Mermaid's. */
const critical = (svg: string, look: Look, mode: Mode) =>
  look === "A" ? svg.replace("--mermaid-critBkgColor,red", `--mermaid-critBkgColor,${mode === "dark" ? "#b91c1c" : "#fca5a5"}`) : svg;

// All entries are written at load; a missing one would start Mermaid itself.
for (const theme of ["base", "nord", "solarized", "catppuccin", "tokyo-night"])
  for (const mode of ["dark", "light"] as const)
    for (const kind of [...TINTED, ...UNTINTED])
      for (const look of LOOKS) {
        const svg = look === "current" ? data.v11[mode][kind] : critical(tint(data.v13[mode][kind], look), look, mode);
        _outcomeCache.set(`${codeOf(kind, look, theme, mode)}\0${theme}:${mode}`, { kind: "ok", svg });
      }

const siteMode = (): Mode => (document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark");
const watchSite = (cb: () => void) => {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
};

/** The viewport background `MermaidBlock` gets in this change, limited to panes that ask for it. */
const NEXT_BG = `.mm13-next .mermaid-diagram > div:first-child { background-color: var(--bg-tertiary); }`;

/** One palette and mode around real diagrams. `mode` omitted = the site's theme switch. */
function Palette({ theme = "base", mode, next, className = "bg-[var(--bg-primary)] p-3", children }: { theme?: string; mode?: Mode; next?: boolean; className?: string; children: (theme: string, mode: Mode) => ReactNode }) {
  const site = useSyncExternalStore(watchSite, siteMode);
  const resolved = mode ?? site;
  const vars = getTheme(theme)?.[resolved] as CSSProperties;
  return (
    <StaticThemeProvider value={{ preference: resolved, resolved, themeName: theme, setPreference: noop, setThemeName: noop }}>
      <style>{NEXT_BG}</style>
      <div style={vars} className={`${next ? "mm13-next" : ""} text-[var(--text-primary)] ${className}`}>{children(theme, resolved)}</div>
    </StaticThemeProvider>
  );
}

function Diagram({ kind, look, theme, mode }: { kind: Kind; look: Look; theme: string; mode: Mode }) {
  return (
    <figure className="m-0 min-w-0" data-kind={kind} data-look={look}>
      <figcaption className="text-xs text-[var(--text-secondary)]">{kind}</figcaption>
      <MermaidBlock key={`${theme}:${mode}`} code={codeOf(kind, look, theme, mode)} />
    </figure>
  );
}

function Grid({ kinds, look, theme, mode, bg = look !== "current", cols = "grid-cols-2" }: { kinds: Kind[]; look: Look; theme?: string; mode?: Mode; bg?: boolean; cols?: string }) {
  return (
    <Palette theme={theme} mode={mode} next={bg}>
      {(t, m) => <div className={`grid gap-3 ${cols}`}>{kinds.map((k) => <Diagram key={k} kind={k} look={look} theme={t} mode={m} />)}</div>}
    </Palette>
  );
}

const pair = (n: string, kinds: Kind[], issue: string, fix: string, theme?: string, mode?: Mode, cols?: string) => ({
  current: <Issue n={n} tip={issue} block><Grid kinds={kinds} look="current" theme={theme} mode={mode} cols={cols} /></Issue>,
  proposed: <Fix n={n} tip={fix} block><Grid kinds={kinds} look="A" theme={theme} mode={mode} cols={cols} /></Fix>,
});

const CWD = "/Users/dana/work/web-app";
const SESSIONS = [
  locateSession("s-flow", "Explain the reconnect flow", CWD),
  locateSession("s-tests", "Fix the checkout tests", CWD, { status: "streaming" }),
];
const Chat = () => (
  <Palette next className="flex h-full flex-col gap-2 overflow-y-auto bg-[var(--bg-primary)] p-4 text-sm">
    {(t, m) => (
      <>
        <p className="m-0">The browser talks to the server, and the server keeps one bridge per session:</p>
        <div data-testid="mm13-diagram"><MermaidBlock code={codeOf("flowchart", "A", t, m)} /></div>
        <p className="m-0">A lost bridge is retried after 5 seconds.</p>
      </>
    )}
  </Palette>
);
const walk = [
  { say: "Open the session", target: sessionTarget("s-flow"), act: "click" as const, expect: "mm13-diagram" },
  { say: "a diagram in an answer", target: "mm13-diagram", act: "spot" as const },
];

const VARIANTS: [Variant, string, string][] = [
  ["A", "A - accent mixed into the card", "Recommended: solid tinted card"],
  ["B", "B - accent border only", "Card stays Mermaid's colour"],
  ["C", "C - today's see-through wash", "Fails contrast, for comparison"],
];
const BACKGROUNDS: [string, boolean, string][] = [
  ["surface", false, "Today: lowest contrast 2.95"],
  ["tertiary", true, "Recommended: lowest contrast 4.70"],
];
const REDS: [string, Look, string][] = [
  ["stock", "B", "Contrast 3.32 dark, 3.86 light"],
  ["adjusted", "A", "Recommended: 5.37 dark, 8.13 light"],
];
const PALETTES: [string, string, Mode][] = [
  ["Nord dark", "nord", "dark"],
  ["Solarized dark", "solarized", "dark"],
  ["Solarized light", "solarized", "light"],
  ["Catppuccin light", "catppuccin", "light"],
  ["Tokyo Night light", "tokyo-night", "light"],
];

const mock: Mock = {
  title: "Diagrams - Mermaid 13 look",
  category: "Chat",
  change: "upgrade-mermaid-13",
  locate: {
    page: <DashboardPage sessions={SESSIONS} part={<Chat />} />,
    script: walk,
    phone: { page: <DashboardPage phone sessions={SESSIONS} part={<Chat />} />, script: walk },
  },
  frames: [
    { title: "Types with an accent tint", width: 900,
      why: "Solid cards with a shadow and Mermaid's own lines; each node keeps one theme accent.",
      ...pair("1", TINTED, "Mermaid 11, see-through wash", "Mermaid 13, solid tinted cards") },
    { title: "Types without a tint", width: 900,
      why: "Mermaid's own colours, as today. Mindmaps lose the tint they have now.",
      ...pair("2", UNTINTED, "Mermaid 11 colours", "Mermaid 13 colours, no tint") },
    { title: "Choice 1 - the tint", width: 1200,
      why: "Same diagrams with the three recipes; A is recommended.",
      proposed: (
        <div className="grid grid-cols-3 gap-2">
          {VARIANTS.map(([v, name, tip]) => (
            <Fix key={v} n={v} tip={tip} block>
              <div className="px-3 py-2 text-sm font-semibold text-[var(--text-primary)]">{name}</div>
              <Grid kinds={["flowchart", "class", "er"]} look={v} cols="grid-cols-1" />
            </Fix>
          ))}
        </div>
      ) },
    { title: "Choice 2 - the background behind a diagram", width: 1000,
      why: "Text outside the cards needs the calmer background to be readable in Solarized.",
      proposed: (
        <div className="grid grid-cols-2 gap-2">
          {BACKGROUNDS.map(([name, next, tip]) => (
            <Fix key={name} n={name} tip={tip} block>
              <div className="px-3 py-2 text-sm font-semibold text-[var(--text-primary)]">--bg-{name}</div>
              <Grid kinds={["flowchart", "sequence"]} look="A" bg={next} cols="grid-cols-1" />
              <Grid kinds={["flowchart", "sequence"]} look="A" bg={next} theme="solarized" mode="dark" cols="grid-cols-1" />
            </Fix>
          ))}
        </div>
      ) },
    { title: "Choice 3 - critical gantt tasks", width: 1000,
      why: "Mermaid's pure red is too close to its label: 3.32 dark, 3.86 light.",
      proposed: (
        <div className="grid grid-cols-2 gap-2">
          {REDS.map(([name, look, tip]) => (
            <Fix key={name} n={name} tip={tip} block>
              <div className="px-3 py-2 text-sm font-semibold text-[var(--text-primary)]">{name === "stock" ? "Mermaid's red" : "Adjusted red"}</div>
              <Grid kinds={["gantt"]} look={look} mode="dark" cols="grid-cols-1" />
              <Grid kinds={["gantt"]} look={look} mode="light" cols="grid-cols-1" />
            </Fix>
          ))}
        </div>
      ) },
    ...PALETTES.map(([label, theme, mode], i) => ({
      title: `Palette - ${label}`, width: 900,
      why: "Accents and background follow the palette; Mermaid's own colours do not.",
      ...pair(String(i + 3), SAMPLE, "Mermaid 11", "Mermaid 13, variant A", theme, mode),
    })),
    { title: "Phone", phone: true,
      why: "Narrower flowcharts fit a phone better.",
      ...pair("8", ["flowchart", "sequence", "class"], "Mermaid 11", "Mermaid 13", undefined, undefined, "grid-cols-1") },
  ],
};
export default mock;
