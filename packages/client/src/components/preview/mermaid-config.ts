// React-free mermaid.initialize() config shared by MermaidBlock and the
// real-parse repair test. See change: add-mermaid-auto-repair (design D6).

const FONT_FAMILY = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

/**
 * Mermaid's own node colours of the light theme. The `var()` around each one changes
 * nothing on screen (the variables are never defined); it marks the fill as mermaid's,
 * so `colorizeDefaultNodes` can tell it from an author colour. The dark theme does this
 * itself. See change: upgrade-mermaid-13 (design D2).
 */
const LIGHT_NODE_COLORS = [
  "#fdf4ff", "#f0fdfa", "#fff7ed", "#ecfeff", "#f0fdf4", "#f5f3ff",
  "#fef2f2", "#fefce8", "#eef2ff", "#f7fee7", "#f0f9ff", "#fff1f2",
].map((color, i) => `var(--mermaid-node-${i + 1}, ${color})`);

/** Mermaid theme for the resolved light/dark mode. */
export const mermaidTheme = (resolved: string) => (resolved === "dark" ? ("dark" as const) : ("default" as const));

/** Colours that replace or mark mermaid's own. They fit one theme only: its text colours are part of the choice. */
function themeColors(theme: string) {
  // Mermaid's pure red leaves the label of a critical gantt task below 4.5:1.
  if (theme === "dark") return { critBkgColor: "#b91c1c" };
  if (theme === "default") return { critBkgColor: "#fca5a5", bkgColorArray: LIGHT_NODE_COLORS };
  return {};
}

/**
 * mermaid.initialize() options for the resolved light/dark mode. `chosenTheme`: the theme
 * a diagram asks for in its source, when that is not ours.
 */
export function mermaidConfig(resolved: string, chosenTheme?: string) {
  const theme = mermaidTheme(resolved);
  return {
    startOnLoad: false,
    theme,
    suppressErrorRendering: true,
    // A diagram's `%%{init}%%` directive must not set CSS or fonts for the page
    // the SVG is put into. Array-unioned with mermaid's own default secure keys. See change: sanitize-untrusted-rendered-content.
    secure: ["themeCSS", "fontFamily", "altFontFamily"],
    fontFamily: FONT_FAMILY,
    fontSize: 16,
    themeVariables: {
      fontFamily: FONT_FAMILY,
      fontSize: "16px",
      ...themeColors(chosenTheme ?? theme),
    },
    flowchart: { useMaxWidth: true },
    sequence: {
      useMaxWidth: true,
      actorFontFamily: FONT_FAMILY,
      messageFontFamily: FONT_FAMILY,
      noteFontFamily: FONT_FAMILY,
    },
    gantt: { useMaxWidth: true },
  };
}
