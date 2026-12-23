/**
 * Trees shaped like the public JNG Jira (`ticket-handler-cli` D17): sizes drawn from its percentiles, from a fixed
 * seed. Shared by the budgets of this package, of the command and of the board.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stringify } from "yaml";
import { type Event, type Files, folder, pointer, random, tree } from "../src/format/__tests__/helpers/fixture.js";
import { testConfig } from "./config.js";

export const JNG_TICKETS = 6324;

export interface JngText {
  key: string;
  title: string;
  closed: boolean;
  description: string;
  comments: string[];
}

/** 300 tickets of the public JNG project: a sample, with people, addresses and links replaced. */
export const jngTexts = (): JngText[] =>
  readFileSync(new URL("./jng-tickets.jsonl", import.meta.url), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as JngText);

/** `[quantile, value]` points of a measured distribution, read linearly between them. */
type Quantiles = readonly (readonly [q: number, value: number])[];

/** Characters of a description; a little under half of the tickets have none. */
export const DESCRIPTION: Quantiles = [[0, 0], [0.47, 0], [0.5, 60], [0.75, 400], [0.9, 1_300], [0.95, 2_400], [0.99, 11_900], [0.9995, 22_000], [1, 32_000]];
/** Changelog entries. */
export const EVENTS: Quantiles = [[0, 1], [0.25, 4], [0.5, 6], [0.75, 9], [0.9, 13], [0.95, 18], [0.99, 42], [0.9995, 120], [1, 285]];
const RELATIONS: Quantiles = [[0, 0], [0.6, 0], [0.8, 1], [0.95, 4], [0.99, 11], [1, 20]];
export const COMMENTS: Quantiles = [[0, 0], [0.837, 0], [0.84, 1], [0.95, 1], [0.99, 3], [1, 9]];
export const ATTACHMENTS: Quantiles = [[0, 0], [0.93, 0], [0.96, 1], [0.99, 3], [1, 15]];
const COMMENT_LENGTH: Quantiles = [[0, 20], [0.5, 150], [0.9, 600], [0.99, 1_300], [1, 1_500]];
/** Children of the largest epic. */
export const MOST_CHILDREN = 221;

export function quantile(points: Quantiles, q: number): number {
  const i = Math.max(1, points.findIndex(([at]) => q <= at));
  const [[q0, v0], [q1, v1]] = [points[i - 1], points[i]];
  return Math.round(v0 + ((q - q0) / (q1 - q0 || 1)) * (v1 - v0));
}

export interface TreeOptions {
  tickets?: number;
  seed?: number;
  /** Real titles and texts instead of generated ones; the i-th ticket takes the i-th. */
  texts?: readonly JngText[];
}

const PEOPLE = ["Levente Kiss", "Anna Szabó"];
const OPEN = ["backlog", "todo", "in-progress", "in-review"];
const START = Date.parse("2024-01-01T08:00:00Z");
const instant = (ms: number): string => `${new Date(ms).toISOString().slice(0, 19)}Z`;

/** Texts are made of the words of the sample, so that an index sees a real vocabulary. */
function vocabulary(): string[] {
  const words = jngTexts().flatMap((t) => `${t.title} ${t.description}`.split(/[^\p{L}\p{N}]+/u));
  return words.filter((w) => w.length > 1);
}

/** The files of a valid tree with the keys `JNG-1` …, prefix `JNG`. The same options give the same bytes. */
export function jngTree({ tickets = JNG_TICKETS, seed = 1, texts }: TreeOptions = {}): Files {
  const next = random(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)];
  const words = vocabulary();
  const prose = (length: number): string => {
    const lines: string[] = [];
    for (let size = 0; size < length; ) {
      const line = Array.from({ length: 6 + Math.floor(next() * 10) }, () => pick(words)).join(" ");
      lines.push(line);
      size += line.length + 1;
    }
    return lines.join("\n").slice(0, length);
  };
  const config = testConfig((c) => {
    c.prefix = "JNG";
  });
  // Each quantile is hit once, in shuffled order, so that even one tree has the measured shape.
  const draw = (points: Quantiles): number[] => {
    const values = Array.from({ length: tickets }, (_, i) => quantile(points, tickets === 1 ? 1 : i / (tickets - 1)));
    for (let i = values.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [values[i], values[j]] = [values[j], values[i]];
    }
    return values;
  };
  const [descriptions, events, relations, comments, attachments] = [DESCRIPTION, EVENTS, RELATIONS, COMMENTS, ATTACHMENTS].map(draw);
  const key = (i: number): string => `JNG-${i + 1}`;

  const history: Event[][] = [];
  const clock: number[] = [];
  const add = (i: number, event: Event): void => {
    clock[i] = (clock[i] ?? START + i * 3_600_000) + 60_000 * (1 + Math.floor(next() * 600));
    const id = (i * 1000 + history[i].length + 1).toString(32).toUpperCase().padStart(6, "0").replace(/[ILOU]/g, (c) => ({ I: "W", L: "X", O: "Y", U: "Z" })[c] as string);
    history[i].push({ id, ts: instant(clock[i]), actor: pick(PEOPLE), ...event });
  };
  for (let i = 0; i < tickets; i++) {
    history.push([]);
    add(i, { op: "create", status: "backlog" });
  }
  // The largest epic first, then smaller ones, over about half of the tickets.
  const parents = new Map<number, number>();
  for (let epic = 0, at = 1, size = Math.min(MOST_CHILDREN, tickets - 1); at < tickets && epic < tickets; epic = at, size = 1 + Math.floor(next() * 12)) {
    if (epic > 0) at = epic + 1;
    for (let n = 0; n < size && at < tickets; n++, at++) {
      parents.set(at, epic);
      add(at, { op: "link", rel: "parent", key: key(epic) });
      add(epic, { op: "link", rel: "child", key: key(at) });
    }
    at += size;
  }
  for (let i = 0; i < tickets; i++) {
    const linked = new Set<number>();
    for (let n = 0; n < Math.floor(relations[i] / 2); n++) {
      const other = Math.floor(next() * tickets);
      if (other === i || linked.has(other)) continue;
      linked.add(other);
      add(i, { op: "link", rel: "blocks", key: key(other) });
      add(other, { op: "link", rel: "is_blocked_by", key: key(i) });
    }
  }

  const specs: Files = tree({ config, tickets: {} });
  specs.set("tickets/config.yaml", stringify(config));
  for (let i = 0; i < tickets; i++) {
    const text = texts?.[i];
    // 72% of the tickets are closed.
    const closed = text ? text.closed : next() < 0.7228;
    let status = "backlog";
    const goTo = (to: string): void => {
      if (to !== status) add(i, { op: "move", from: status, to });
      status = to;
    };
    while (history[i].length < events[i] - 1) {
      if (next() < 0.5) goTo(pick(OPEN));
      else add(i, next() < 0.5 ? { op: "assign", assignee: pick(PEOPLE) } : { op: "edit", fields: [pick(["title", "rank", "labels"])] });
    }
    goTo(closed ? "done" : pick(OPEN));
    const notes = text ? text.comments : Array.from({ length: comments[i] }, () => prose(quantile(COMMENT_LENGTH, next())));
    const rows = Array.from({ length: attachments[i] }, (_, n) => {
      const oid = (i * 100 + n).toString(16).padStart(64, "0");
      return { oid, cells: [`${n + 1}`, "s.png", `attachments/${n + 1}-s.png`, "10", "image/png", oid, pick(PEOPLE), instant(clock[i])] };
    });
    const minute = (n: number) => new Date(clock[i] + n * 60_000).toISOString().slice(0, 16).replace("T", " ");
    const title = text ? text.title : prose(20 + Math.floor(next() * 60)).replace(/\s+/g, " ").trim();
    const files = folder(
      key(i),
      {
        events: history[i],
        static: {
          title: JSON.stringify(title.replaceAll('"', "'").replaceAll("\\", "/")),
          type: i === 0 || history[i].some((e) => e.rel === "child") ? "Epic" : pick(["Task", "Bug"]),
          priority: pick(["High", "Medium", "Low", ""]),
          components: pick(["[]", "[api]", "[ui]", "[api, ui]"]),
          referenced_modules: pick(["[]", "[judo-core]", "[judo-tatami]"]),
          rank: next() < 0.5 ? "" : String(1000 * (1 + Math.floor(next() * tickets))),
          reporter: pick(PEOPLE),
        },
        description: `${plainText(text ? text.description : prose(descriptions[i]))}\n`,
        ...(notes.length > 0 ? { comments: notes.map((n, c) => `### ${minute(c)} · ${pick(PEOPLE)} · c-${c + 1}\n\n${plainText(n)}\n`).join("\n") } : {}),
        ...(rows.length > 0 ? { attachments: rows.map((r) => r.cells) } : {}),
      },
      config,
    );
    for (const [name, content] of Object.entries(files)) specs.set(`tickets/${key(i)}/${name}`, content);
    for (const [n, { oid }] of rows.entries()) specs.set(`tickets/${key(i)}/attachments/${n + 1}-s.png`, pointer(oid, 10));
  }
  return specs;
}

/** Jira's wiki markup has lines that Markdown reads as headings or fences. */
const plainText = (text: string): string => text.replace(/^(?=#|\s*(?:```|~~~))/gm, "- ");

export function writeTree(root: string, files: Files): void {
  const made = new Set<string>();
  for (const [path, content] of files) {
    const target = join(root, path);
    if (!made.has(dirname(target))) mkdirSync(dirname(target), { recursive: true });
    made.add(dirname(target));
    writeFileSync(target, content);
  }
}
