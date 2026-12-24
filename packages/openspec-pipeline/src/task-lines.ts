/**
 * The one reader of `tasks.md` checkbox lines, shared by `manifest defer` and the tick guard,
 * so both agree on what a task is: `- [ ]` is open, `- [x]` / `- [X]` is done, indented ones
 * count, fenced code blocks do not. See change: guard-task-ticks (D2).
 */

export interface TaskLine {
  /** 0-based index of the line in the text split on `\n`. */
  line: number;
  done: boolean;
  /** The box is indented (a sub-task). */
  nested: boolean;
  /** Leading task number (`2.4`), or `null`. */
  id: string | null;
  /** Task text without the box and without the id. */
  text: string;
}

const TASK_RE = /^\s*- \[([ xX])\](.*)$/;
const ID_RE = /^(\d+(?:\.\d+)*[a-z]?)\.?(?=\s|$)/;
const FENCE_RE = /^\s*(`{3,}|~{3,})(.*)$/;

/**
 * Line indexes inside fenced code blocks. An unclosed fence hides nothing: otherwise one stray
 * marker would make real open work invisible to the deferral decision.
 */
function fencedLines(lines: string[]): Set<number> {
  const fenced = new Set<number>();
  let open: { at: number; marker: string } | null = null;
  for (const [i, line] of lines.entries()) {
    const m = FENCE_RE.exec(line);
    if (!m) continue;
    const marker = m[1] as string;
    const info = (m[2] as string).trim();
    if (!open) {
      if (!(marker.startsWith("`") && info.includes("`"))) open = { at: i, marker };
    } else if (marker.startsWith(open.marker) && info === "") {
      for (let k = open.at; k <= i; k++) fenced.add(k);
      open = null;
    }
  }
  return fenced;
}

export function parseTaskLines(text: string): TaskLine[] {
  const lines = text.split("\n").map((l) => l.replace(/\r$/, ""));
  const fenced = fencedLines(lines);
  return lines.flatMap((l, line): TaskLine[] => {
    const m = fenced.has(line) ? null : TASK_RE.exec(l);
    if (!m) return [];
    const body = (m[2] as string).trim();
    const id = ID_RE.exec(body);
    return [{ line, done: m[1] !== " ", nested: !l.startsWith("-"), id: id ? (id[1] as string) : null, text: id ? body.slice(id[0].length).trim() : body }];
  });
}

/** `text` with every open task ticked; all other bytes are unchanged. */
export function tickOpenTasks(text: string): string {
  const open = new Set(parseTaskLines(text).filter((t) => !t.done).map((t) => t.line));
  return text
    .split("\n")
    .map((l, i) => (open.has(i) ? l.replace("- [ ]", "- [x]") : l))
    .join("\n");
}
