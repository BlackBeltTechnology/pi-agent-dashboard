import mermaid from "mermaid";
import { describe, expect, it } from "vitest";
import { colorizeDefaultNodes } from "../MermaidBlock.js";
import { mermaidConfig } from "../mermaid-config.js";

// Real mermaid (no mock) in jsdom: the config keys, the theme colours and the markup the colorizer
// relies on. See change: upgrade-mermaid-13 (design D2, D3; test-plan E1-E4).
const MODES = ["dark", "light"] as const;
type Mode = (typeof MODES)[number];

const SOURCES = {
  flowchart: 'flowchart TD\nA["one<br>two"] -->|yes| B(two)\nB --> C{three}',
  class: 'classDiagram\nAnimal <|-- Duck\nAnimal : +int age\nnote for Duck "swims"',
  state: "stateDiagram-v2\n[*] --> Still\nStill --> Moving",
  er: "erDiagram\nCUSTOMER ||--o{ ORDER : places\nCUSTOMER {\n  string id PK\n  string name\n}",
  sequence: "sequenceDiagram\nAlice->>Bob: Hello\nBob-->>Alice: Hi",
  gantt: "gantt\ndateFormat YYYY-MM-DD\ntitle Plan\nsection A\nOne :a1, 2024-01-01, 3d\nTwo :crit, after a1, 2d",
};

let seq = 0;
async function draw(source: string, config: Parameters<typeof mermaid.initialize>[0]) {
  mermaid.initialize(config);
  return mermaid.render(`real-${seq++}`, source);
}
const svgOf = (markup: string) => new DOMParser().parseFromString(markup, "image/svg+xml").documentElement;

describe("mermaidConfig with real mermaid", () => {
  for (const mode of MODES) {
    it.each(Object.keys(SOURCES) as (keyof typeof SOURCES)[])(`#E1 ${mode} %s renders without a warning`, async (kind) => {
      const { warnings } = await draw(SOURCES[kind], mermaidConfig(mode));
      expect(warnings).toEqual([]);
    });
  }

  it("#E2 uses the redesigned dark and default themes", async () => {
    expect((await draw(SOURCES.flowchart, mermaidConfig("dark"))).svg).toContain("#23254a");
    expect((await draw(SOURCES.flowchart, mermaidConfig("light"))).svg).toContain("#f0f1fe");
  });

  it.each(["flowchart", "class", "er", "sequence"] as const)("#E2 the light node colours are mermaid's own (%s)", async (kind) => {
    const own = mermaidConfig("light");
    const { bkgColorArray, ...stock } = own.themeVariables as Record<string, unknown>;
    expect(bkgColorArray).toHaveLength(12);
    mermaid.initialize(own);
    const wrapped = (await mermaid.render("same", SOURCES[kind])).svg;
    mermaid.initialize({ ...own, themeVariables: stock });
    const plain = (await mermaid.render("same", SOURCES[kind])).svg;
    expect(wrapped.replace(/var\(--mermaid-node-\d+, (#[0-9a-f]{6})\)/g, "$1")).toBe(plain);
  });
});

const ACCENT = "var\\(--accent-(?:blue|green|yellow|red|purple|orange)\\)";
const SHAPES = "rect, path, circle, ellipse, polygon";

/** Markup before and after the colorizer, per node id. */
async function colorized(source: string, mode: Mode) {
  const { svg } = await draw(source, mermaidConfig(mode));
  const before = svgOf(svg);
  const after = svgOf(colorizeDefaultNodes(svg));
  const node = (root: Element, id: string) => {
    const g = root.querySelector(`g.node[data-id="${id}"]`);
    if (!g) throw new Error(`no node ${id}`);
    return g;
  };
  return { before, after, was: (id: string) => node(before, id), now: (id: string) => node(after, id) };
}

/** Every filled shape: 12% accent in its own fill; every stroke: the same accent. */
function expectTinted(was: Element, now: Element) {
  const old = [...was.querySelectorAll(SHAPES)];
  const accent = new RegExp(`^color-mix\\(in srgb, (${ACCENT}) 12%, `).exec(now.querySelector(SHAPES)?.getAttribute("fill") ?? "")?.[1];
  expect(accent, now.outerHTML).toBeTruthy();
  [...now.querySelectorAll(SHAPES)].forEach((shape, i) => {
    const fill = old[i].getAttribute("fill");
    expect(shape.getAttribute("fill")).toBe(fill?.startsWith("var(") ? `color-mix(in srgb, ${accent} 12%, ${fill})` : fill);
    const stroke = old[i].getAttribute("stroke");
    expect(shape.getAttribute("stroke")).toBe(stroke && stroke !== "none" ? accent : stroke);
  });
}
const textFills = (g: Element) => [...g.querySelectorAll("text, tspan, g")].map((t) => t.getAttribute("fill"));

describe.each(MODES)("colorizeDefaultNodes on real %s output (#E3)", (mode) => {
  it("tints default flowchart nodes and keeps every author fill and text colour", async () => {
    const r = await colorized(
      [
        "flowchart TD",
        "plain --> styled --> classed --> stroked --> coloured",
        'note@{ shape: text, label: "free text" }',
        "db[(Store)]",
        "style styled fill:#ff0000",
        "classDef warm fill:#ffcc00,stroke:#111111",
        "class classed warm",
        "style stroked stroke:#00ff00",
        "style coloured color:#aa0000",
      ].join("\n"),
      mode,
    );
    for (const id of ["plain", "stroked", "coloured", "db"]) {
      expectTinted(r.was(id), r.now(id));
      expect(textFills(r.now(id))).toEqual(textFills(r.was(id)));
    }
    for (const id of ["styled", "classed", "note"]) expect(r.now(id).outerHTML).toBe(r.was(id).outerHTML);
    expect(r.now("coloured").innerHTML).toContain("#aa0000");
  });

  it.each([
    ["class", SOURCES.class, ["Animal", "Duck", "note0"]],
    ["state", SOURCES.state, ["Still", "Moving"]],
    ["er", SOURCES.er, ["CUSTOMER", "ORDER"]],
    ["requirement", "requirementDiagram\nrequirement r1 {\nid: 1\ntext: x\nrisk: high\nverifymethod: test\n}\nelement e1 {\ntype: sim\n}\ne1 - satisfies -> r1", ["r1", "e1"]],
    ["block", 'block-beta\ncolumns 2\na["A"] b["B"]', ["a", "b"]],
    ["kanban", "kanban\ntodo[To do]\n  t1[One]\n  t2[Two]", ["n:t1", "n:t2"]],
  ])("tints the nodes of a %s diagram", async (_kind, source, ids) => {
    const r = await colorized(source, mode);
    for (const id of ids) {
      expectTinted(r.was(id), r.now(id));
      expect(textFills(r.now(id))).toEqual(textFills(r.was(id)));
    }
  });

  it("tints every attribute row of an ER entity", async () => {
    const { now } = await colorized(SOURCES.er, mode);
    const rows = [...now("CUSTOMER").querySelectorAll("[class^=row-rect] rect")].map((r) => r.getAttribute("fill"));
    expect(rows).toHaveLength(2);
    for (const fill of rows) expect(fill).toContain("--accent-");
  });

  it("keeps an author fill in a class diagram, also one that equals mermaid's own pastel", async () => {
    // `Pastel` is the first class, so `#fdf4ff` is the light theme's colour for exactly this node.
    const r = await colorized("classDiagram\nclass Pastel\nclass Red\nclass Plain\nstyle Pastel fill:#fdf4ff\nstyle Red fill:#ff0000", mode);
    for (const id of ["Pastel", "Red"]) expect(r.now(id).outerHTML).toBe(r.was(id).outerHTML);
    expectTinted(r.was("Plain"), r.now("Plain"));
  });

  it.each([
    ["sequence", SOURCES.sequence],
    ["mindmap", "mindmap\n  root((Root))\n    One\n    Two"],
    ["C4", 'C4Context\nPerson(a, "A")\nSystem(b, "B")\nRel(a, b, "uses")'],
  ])("leaves a %s diagram alone", async (_kind, source) => {
    const { svg } = await draw(source, mermaidConfig(mode));
    expect(colorizeDefaultNodes(svg)).not.toContain("--accent-");
  });
});

describe("colorizeDefaultNodes accents", () => {
  it("#E4 a node keeps its accent when another node is added and the render id changes", async () => {
    const edges = "A --> B --> C --> D --> E --> F";
    const accents = async (source: string) => {
      const { now } = await colorized(source, "dark");
      return Object.fromEntries([..."ABCDEF"].map((id) => [id, now(id).querySelector(SHAPES)?.getAttribute("stroke")]));
    };
    const first = await accents(`flowchart TD\n${edges}`);
    expect(await accents(`flowchart TD\nZ --> A\n${edges}`)).toEqual(first);
    expect(new Set(Object.values(first)).size).toBeGreaterThan(1);
  });
});
