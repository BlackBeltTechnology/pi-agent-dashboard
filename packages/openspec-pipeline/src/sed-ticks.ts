/**
 * Which tasks an in-place `sed` / `perl` command visibly ticks, read from its arguments alone.
 * Only literal task ids and "every open box" are recognised; line numbers, ranges, patterns and
 * unknown arguments yield a tick without a name, or none. See change: guard-task-ticks (D5).
 */
import path from "node:path";
import type { Arg } from "./shell-reader.ts";

/** One substitution that turns `[ ]` into `[x]`. */
export interface TickSub {
  /** Literal task ids it selects (empty when it selects by something else). */
  ids: string[];
  /** It ticks every open task of the file (`all`), or every one that is not indented (`top`). */
  every: "all" | "top" | null;
}

/** An argument with exactly one known value. */
export const only = (a: Arg | undefined): string | null => (a?.length === 1 ? (a[0] as string) : null);

export const program = (argv: Arg[]): string => path.basename(only(argv[0]) ?? "");

// ---------------------------------------------------------------- command line

/** Reads the options of one `sed` / `perl` command. */
class EditCommand {
  readonly scripts: Arg[] = [];
  readonly files: Arg[] = [];
  inPlace = false;
  private i = 1;
  private readonly argv: Arg[];
  private readonly perl: boolean;

  constructor(argv: Arg[], perl: boolean) {
    this.argv = argv;
    this.perl = perl;
    for (; this.i < argv.length; this.i++) {
      const a = only(argv[this.i]);
      if (a === "--") {
        this.files.push(...argv.slice(this.i + 1));
        break;
      }
      if (a !== null && /^-./.test(a)) this.option(a);
      else this.files.push(argv[this.i] as Arg);
    }
    // Without -e / -f the first argument is the script (for perl: a script file).
    if (!this.scripts.length) this.scripts.push(perl ? null : (this.files.shift() ?? null));
  }

  private next(): Arg {
    return this.argv[++this.i] ?? null;
  }

  private option(a: string): void {
    if (a.startsWith("--")) return this.long(a);
    let k = 1;
    while (k < a.length && !this.short(a[k] as string, a.slice(k + 1))) k++;
  }

  private long(a: string): void {
    if (/^--in-place(?:=|$)/.test(a)) this.inPlace = true;
    else if (a === "--expression") this.scripts.push(this.next());
    else if (a.startsWith("--expression=")) this.scripts.push([a.slice("--expression=".length)]);
    else if (a.startsWith("--file")) this.scripts.push(null);
  }

  /** BSD sed takes the backup suffix as its own argument: `-i ''` or `-i .bak`. */
  private skipBackupSuffix(rest: string): void {
    if (!this.perl && rest === "" && /^(?:\.\w+)?$/.test(only(this.argv[this.i + 1]) ?? "-")) this.i++;
  }

  /** One short option; `rest` is what follows it in the same argument. True when it consumed `rest`. */
  private short(flag: string, rest: string): boolean {
    if (flag === "i" || (flag === "I" && !this.perl)) {
      this.inPlace = true;
      this.skipBackupSuffix(rest);
      return true;
    }
    if (flag === "e" || (flag === "E" && this.perl)) {
      this.scripts.push(rest ? [rest] : this.next());
      return true;
    }
    if (this.perl) return /[MmIFxCDV]/.test(flag);
    if (flag !== "f" && flag !== "l") return false;
    if (flag === "f") this.scripts.push(null);
    if (!rest) this.i++;
    return true;
  }
}

/** The command's scripts and files when it edits in place, or `null` for any other command. */
function inPlaceEdit(argv: Arg[]): EditCommand | null {
  const name = program(argv);
  if (name !== "perl" && !/^g?sed$/.test(name)) return null;
  const edit = new EditCommand(argv, name === "perl");
  return edit.inPlace ? edit : null;
}

// ---------------------------------------------------------------- script

interface Substitution {
  /** Address, condition or other text that restricts it; empty when it applies to every line. */
  where: string;
  from: string;
  to: string;
}

const CLOSING: Record<string, string> = { "{": "}", "(": ")", "[": "]", "<": ">" };

/** Text up to the delimiter that ends it, and the position after that delimiter. */
function delimited(s: string, at: number, open: string): { text: string; next: number } {
  const close = CLOSING[open] ?? open;
  let depth = 1;
  let i = at;
  for (; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === close && --depth === 0) break;
    else if (s[i] === open && close !== open) depth++;
  }
  return { text: s.slice(at, i), next: i + 1 };
}

/** The `s` command at `at`, the text that follows its flags up to the end of the command, and where that ends. */
function substitutionAt(s: string, at: number): { from: string; to: string; tail: string; next: number } {
  const open = s[at + 1] as string;
  const from = delimited(s, at + 2, open);
  const second = CLOSING[open] ? s.indexOf(open, from.next) + 1 || s.length : from.next;
  const to = delimited(s, second, open);
  const tail = /^[a-zA-Z0-9]*([^;\n}]*)/.exec(s.slice(to.next)) as RegExpExecArray;
  return { from: from.text, to: to.text, tail: tail[1] as string, next: to.next + tail[0].length };
}

/** Whether an `s` command starts at `at`, given the text of the command before it. */
const startsSubstitution = (s: string, at: number, before: string): boolean =>
  s[at] === "s" && /[^\w\s;=]/.test(s[at + 1] ?? "") && !/[A-Za-z_$@%]$/.test(before);

/** The `s` commands of a sed or perl script. */
function substitutions(s: string): Substitution[] {
  const out: Substitution[] = [];
  const outer: string[] = []; // restrictions of the enclosing `{ … }` blocks
  let where = "";
  for (let i = 0; i < s.length; ) {
    const c = s[i] as string;
    if (startsSubstitution(s, i, where)) {
      const { from, to, tail, next } = substitutionAt(s, i);
      out.push({ where: [...outer, where.replace(/\$_\s*=~\s*$/, ""), tail].join(" ").trim(), from, to });
      where = "";
      i = next;
    } else if (c === "/") {
      const re = delimited(s, i + 1, "/");
      where += ` ${re.text} `;
      i = re.next;
    } else {
      if (c === "{") outer.push(where.trim());
      if (c === "}") outer.pop();
      where = /[;\n{}]/.test(c) ? "" : where + c;
      i++;
    }
  }
  return out;
}

/** An open box in a regex: `\[ \]`, `\[\s\]`, `\[.\]`, `\[[ x]\]`, `\[[[:space:]]\]`. */
const OPEN_BOX = /\\\[(?:\\? |\\s|\.|\[[^\] ]* [^\]]*\]|\[\[:space:\]\])\\?\]/;
/** Unescaped it is a character class, except in quoted text such as perl's `\Q…\E`. */
const QUOTED_BOX = /\[ \]/;
const DONE_BOX = /\\?\[[xX]\\?\]/;
/** A complete literal id: not followed by more digits or by a regex operator. */
const ID = String.raw`\d+(?:\.\d+)*[a-z]?(?!\w|\.(?!\s|$)|[*+?{[]|\\[dw])`;
const FIRST_IDS = new RegExp(String.raw`^(?:\\[A-Za-z]|\[\[:space:\]\]|[^A-Za-z0-9])*(?<!\[)(${ID}(?:\\?\|${ID})*)`);
const ANY_ID = new RegExp(String.raw`(?<![\w.[])(?=\d+\.)${ID}`, "g");

const dots = (re: string): string => re.replaceAll("\\.", ".").replaceAll("[.]", ".");
/** Regex text that names nothing: only punctuation, spaces and escapes. */
const generic = (re: string): boolean => !/[A-Za-z0-9]/.test(re.replace(/\\[A-Za-z]|\[:space:\]/g, ""));

/** Which tasks a pattern reaches when `prefix` is what it wants before the box. */
function reach(prefix: string): TickSub["every"] {
  const lead = prefix.replace(/\\?[()]/g, "").replace(/^\^/, "");
  const space = /^(?:\\[st]|\[\[:space:\]\]|[ .])(\*?)/.exec(lead);
  if (space && lead !== " ") return space[1] ? "all" : null; // needs an indentation
  return /^(?:\\?\()*\^/.test(prefix) ? "top" : "all";
}

function tickSub({ where, from, to }: Substitution): TickSub | null {
  const box = OPEN_BOX.exec(from) ?? QUOTED_BOX.exec(from);
  if (!box || !DONE_BOX.test(to) || DONE_BOX.test(from)) return null;
  const after = dots(from.slice(box.index + box[0].length));
  const own = FIRST_IDS.exec(after)?.[1]?.split(/\\?\|/) ?? [];
  const ids = own.length ? own : (dots(where).replace(/\\[bBsS<>]/g, " ").match(ANY_ID) ?? []);
  const prefix = from.slice(0, box.index);
  const unrestricted = !ids.length && where === "" && generic(prefix) && generic(after);
  return { ids, every: unrestricted ? reach(prefix) : null };
}

/** The ticking substitutions of a command and the files it edits in place. */
export function readTicks(argv: Arg[]): { subs: TickSub[]; files: Arg[] } {
  const edit = inPlaceEdit(argv);
  if (!edit) return { subs: [], files: [] };
  const subs = edit.scripts.flatMap((s) => (s ?? []).flatMap(substitutions)).flatMap((x) => tickSub(x) ?? []);
  return { subs, files: edit.files };
}
