// Copy of the tint recipe of design D3 (variants A, B, C) for stored Mermaid 13 SVGs. The app gets its own code.
export type Variant = "A" | "B" | "C";
const TYPES = new Set(["flowchart", "classDiagram", "stateDiagram", "er", "requirement", "block", "kanban"]);
const ACCENTS = ["blue", "green", "yellow", "red", "purple", "orange"];
const SHAPES = "rect, path, circle, ellipse, polygon, polyline, line";

function hash(id: string): number {
  let h = 5381;
  for (let i = 0; i < id.length; i++) h = ((h << 5) + h + id.charCodeAt(i)) >>> 0;
  return h;
}

export function tint(svg: string, variant: Variant): string {
  const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  if (!TYPES.has(root.getAttribute("aria-roledescription") ?? "")) return svg;
  for (const g of root.querySelectorAll("g.node")) {
    const shapes = [...g.querySelectorAll(SHAPES)];
    if (!shapes[0]?.getAttribute("fill")?.startsWith("var(")) continue; // author colour, or nothing to fill
    const accent = `var(--accent-${ACCENTS[hash(g.getAttribute("data-id") ?? "") % ACCENTS.length]})`;
    for (const s of shapes) {
      const fill = s.getAttribute("fill");
      if (fill?.startsWith("var(")) {
        if (variant === "A") s.setAttribute("fill", `color-mix(in srgb, ${accent} 12%, ${fill})`);
        if (variant === "C") s.setAttribute("fill", `color-mix(in srgb, ${accent} 8%, transparent)`);
      }
      const stroke = s.getAttribute("stroke");
      if (stroke && stroke !== "none") s.setAttribute("stroke", variant === "C" ? `color-mix(in srgb, ${accent} 85%, transparent)` : accent);
    }
    if (variant === "C") for (const t of g.querySelectorAll("text")) t.setAttribute("fill", "var(--text-primary)");
  }
  return new XMLSerializer().serializeToString(root);
}
