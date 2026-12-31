/**
 * Browser-side harvest harness. Bundled by esbuild into an IIFE and injected
 * into a blank Playwright page. Semantics come from mermaid's typed diagram
 * model (`prepare()`); layout geometry comes from mermaid's own rendered SVG.
 *
 * This module never runs in Node — it is only ever bundled (see `bundle.ts`).
 */
import mermaid from "mermaid";
import { locateVertices } from "./locate.js";
import { mapEdgeKind, mapMessageKind, mapNodeShape } from "./shapes.js";

/** Raw harvest payload returned to Node, before edge/message ids are assigned. */
export interface RawHarvest {
  kind: "flowchart" | "sequence" | "none";
  /** Set when `kind` is `none` because the diagram type is unsupported. */
  unsupported?: string;
  dir?: string;
  nodes?: RawNode[];
  edges?: RawEdge[];
  groups?: Array<{ id: string; title: string; nodes: string[] }>;
  actors?: Array<{ id: string; label: string }>;
  messages?: Array<{ from: string; to: string; text: string; kind: "solid" | "dotted" }>;
}

interface RawNode {
  id: string;
  label: string;
  shape: string;
  x: number;
  y: number;
  w: number;
  h: number;
  group?: string;
}

interface RawEdge {
  from: string;
  to: string;
  kind: string;
  label?: string;
  path: Array<[number, number]>;
}

interface RawGroup {
  id: string;
  title: string;
  nodes: string[];
}

declare global {
  interface Window {
    __deck3dHarvest: (source: string, renderId: string) => Promise<RawHarvest>;
    __DECK3D_STALL?: boolean;
  }
}

/** The parts of mermaid's models this reads; `prepare()` types them as `unknown`. */
interface FlowModel {
  direction?: string;
  vertices: Array<{ id: string; text?: string; type?: string }>;
  edges: Array<{ id: string; start: string; end: string; stroke?: string; text?: string }>;
  subgraphs: Array<{ id: string; title?: string; nodes: string[] }>;
}

interface SequenceStatement {
  kind: string;
  from?: string;
  to?: string;
  text?: string;
  arrow?: string;
  /** Nested statements: of a fragment (`loop`, `alt`, …) per section, of a `rect` directly. */
  sections?: Array<{ statements: SequenceStatement[] }>;
  statements?: SequenceStatement[];
}

interface SequenceModel {
  participants: Array<{ id: string; label?: string }>;
  statements: SequenceStatement[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Flowchart labels in existing decks say `<br>`, however the author wrote it. */
function labelText(text: string): string {
  return text.replace(/<br\s*\/?>/gi, "<br>");
}

/** Statements in source order, with those inside fragments and `rect` blocks in place. */
function flatten(statements: SequenceStatement[]): SequenceStatement[] {
  return statements.flatMap((s) => {
    const nested = s.sections?.flatMap((x) => x.statements) ?? s.statements;
    return nested ? flatten(nested) : [s];
  });
}

function readSequence(model: SequenceModel): RawHarvest {
  const actors = model.participants.map((p) => ({ id: p.id, label: p.label ?? p.id }));
  const messages: NonNullable<RawHarvest["messages"]> = [];
  for (const s of flatten(model.statements)) {
    const kind = s.kind === "message" ? mapMessageKind(s.arrow) : undefined;
    if (s.from && s.to && kind) messages.push({ from: s.from, to: s.to, text: s.text ?? "", kind });
  }
  return { kind: "sequence", actors, messages };
}

function readGroups(model: FlowModel, groupByNode: Map<string, string>): RawGroup[] {
  return model.subgraphs.map((sg) => {
    const title = labelText(sg.title ?? sg.id);
    for (const n of sg.nodes) groupByNode.set(n, title);
    return { id: sg.id, title, nodes: [...sg.nodes] };
  });
}

function readNodes(model: FlowModel, gnodes: Element[], groupByNode: Map<string, string>): RawNode[] {
  return locateVertices(model.vertices, model.subgraphs, gnodes).map(({ vertex, element }) => {
    const m = /translate\(\s*([-\d.]+)[ ,]+([-\d.]+)/.exec(element.getAttribute("transform") ?? "");
    const box = (element as SVGGraphicsElement).getBBox();
    const node: RawNode = {
      id: vertex.id,
      label: labelText(vertex.text ?? vertex.id),
      shape: mapNodeShape(vertex.type),
      x: round2(m ? Number(m[1]) : 0),
      y: round2(m ? Number(m[2]) : 0),
      w: round2(box.width),
      h: round2(box.height),
    };
    const group = groupByNode.get(vertex.id);
    if (group) node.group = group;
    return node;
  });
}

function samplePath(p: Element | undefined): Array<[number, number]> {
  if (!p) return [];
  const path = p as SVGPathElement;
  const length = path.getTotalLength();
  const points: Array<[number, number]> = [];
  for (let s = 0; s <= 16; s++) {
    const q = path.getPointAtLength((length * s) / 16);
    points.push([round2(q.x), round2(q.y)]);
  }
  return points;
}

function readEdges(model: FlowModel, gedges: Element[]): RawEdge[] {
  const byId = new Map(gedges.map((g) => [g.getAttribute("data-id"), g]));
  return model.edges.map((e) => {
    const label = labelText(e.text ?? "").trim();
    // An invisible link (`~~~`) is not drawn: no element, so an empty path.
    const edge: RawEdge = {
      from: e.start,
      to: e.end,
      kind: mapEdgeKind(e.stroke),
      path: samplePath(byId.get(e.id)?.querySelector("path") ?? undefined),
    };
    if (label) edge.label = label;
    return edge;
  });
}

async function harvestFlowchart(model: FlowModel, source: string, renderId: string): Promise<RawHarvest> {
  const { svg } = await mermaid.render(renderId, source);
  const host = document.getElementById("mmhost") as HTMLElement;
  host.innerHTML = svg;
  const root = host.querySelector("svg") as SVGSVGElement;
  const groupByNode = new Map<string, string>();
  const groups = readGroups(model, groupByNode);
  const nodes = readNodes(model, [...root.querySelectorAll("g.node")], groupByNode);
  const edges = readEdges(model, [...root.querySelectorAll("g.edge")]);
  return { kind: "flowchart", dir: model.direction ?? "TB", nodes, edges, groups };
}

async function harvest(source: string, renderId: string): Promise<RawHarvest> {
  // The curve and node sizes of mermaid 11, so slides keep their layout (design D5).
  mermaid.initialize({
    startOnLoad: false,
    theme: "base",
    securityLevel: "strict",
    fontFamily: "Poppins, sans-serif",
    flowchart: { curve: "basis", minNodeWidth: 0, wrappingWidth: 200 },
  });
  const { diagramType: type, parse } = await mermaid.prepare(source);
  if (type === "sequence") return readSequence(parse.model as SequenceModel);
  if (type !== "flowchart" && type !== "flowchart-v2" && type !== "graph") {
    return { kind: "none", unsupported: type || "unknown" };
  }
  return harvestFlowchart(parse.model as FlowModel, source, renderId);
}

window.__deck3dHarvest = (source: string, renderId: string): Promise<RawHarvest> => {
  if (window.__DECK3D_STALL) return new Promise<RawHarvest>(() => {});
  return harvest(source, renderId);
};
