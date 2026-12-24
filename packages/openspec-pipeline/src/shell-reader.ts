/**
 * Small reader for POSIX-style shell text: which commands it runs, with which arguments, in which
 * directory. It never executes anything. Comments, heredoc bodies and redirections are dropped;
 * literal variables and literal `for` lists are resolved. Whatever it cannot read is `null`, so a
 * caller can tell "unknown" from "known". See change: guard-task-ticks (D3, D5).
 */
import os from "node:os";
import path from "node:path";

/** Possible values of an argument (several inside a loop over a literal list), `null` when unknown. */
export type Arg = string[] | null;

export interface ShellCommand {
  argv: Arg[];
  /** Directory in effect, `null` after a `cd` that cannot be read. */
  dir: string | null;
}

type Part = string | { name: string } | null;
interface Word {
  parts: Part[];
  /** Holds an unquoted variable, whose value the shell splits at spaces. */
  splits: boolean;
}
type Op = { op: "enter" | "leave" } | { op: "define"; name: string; body: Op[] } | { op: "run"; words: Word[]; afterOr: boolean };

/** Text of a word without expansions, else `null`. */
const plain = (w: Word | undefined): string | null => (w?.parts.every((p) => typeof p === "string") ? w.parts.join("") : null);

/** Cap on the values of one word, against nested loops multiplying. */
const MAX_VALUES = 500;
/** Cap on function calls that are followed, against recursion. */
const MAX_CALLS = 50;

// ---------------------------------------------------------------- text → operations

/** The command being read: its finished words and the one still growing. */
class CommandLine {
  words: Word[] = [];
  cur: Word | null = null;
  /** The next word is a redirection target, not an argument. */
  dropNext = false;
  /** Open `{` groups. */
  braces = 0;
  private afterOr = false;
  private readonly ops: Op[];
  constructor(ops: Op[]) {
    this.ops = ops;
  }

  /** At the start of a command. */
  get empty(): boolean {
    return !this.cur && !this.words.length;
  }

  word(): Word {
    this.cur ??= { parts: [], splits: false };
    return this.cur;
  }

  endWord(): void {
    if (!this.cur) return;
    if (!this.dropNext) this.words.push(this.cur);
    this.dropNext = false;
    this.cur = null;
  }

  end(separator: string): void {
    this.endWord();
    if (this.words.length) this.ops.push({ op: "run", words: this.words, afterOr: this.afterOr });
    this.words = [];
    this.dropNext = false;
    this.afterOr = separator === "||";
  }
}

class Reader {
  ops: Op[] = [];
  private i = 0;
  private readonly heredocs: { end: string; tabs: boolean }[] = [];
  private readonly s: string;
  constructor(s: string) {
    this.s = s;
  }

  /** Read commands up to the end of the text, or to the `)` / `}` that closes a subshell or function body. */
  list(close: ")" | "}" | null): void {
    const line = new CommandLine(this.ops);
    while (this.i < this.s.length) {
      const c = this.s[this.i] as string;
      if (c === ")" || (c === "}" && close === "}" && line.empty)) {
        line.end(c);
        this.i++;
        if (c === close && line.braces-- === 0) return;
        continue;
      }
      if (c === "{" && close === "}" && line.empty) line.braces++;
      const read =
        this.blank(c, line) || this.separator(c, line) || this.paren(c, line) || this.redirect(c, line) || this.keywordFunction(c, line);
      if (!read) this.piece(line.word());
    }
    line.end("");
  }

  /** `function name {`; the `name()` form is read by `paren`. */
  private keywordFunction(c: string, line: CommandLine): boolean {
    const [keyword, name] = line.words.map(plain);
    if (c !== "{" || line.cur || line.words.length !== 2 || keyword !== "function" || !name) return false;
    line.words = [];
    this.define(name);
    return true;
  }

  private blank(c: string, line: CommandLine): boolean {
    if (this.s.startsWith("\\\n", this.i)) this.i += 2;
    else if (c === "#" && !line.cur) this.skipTo("\n");
    else if (c === " " || c === "\t" || c === "\r") {
      line.endWord();
      this.i++;
    } else return false;
    return true;
  }

  private separator(c: string, line: CommandLine): boolean {
    if (c === "\n") {
      line.end(c);
      this.i++;
      this.skipHeredocs();
      return true;
    }
    if (!/[;&|]/.test(c) || this.s.startsWith("&>", this.i)) return false;
    const sep = this.s[this.i + 1] === c ? c + c : c;
    line.end(sep);
    this.i += sep.length;
    return true;
  }

  private paren(c: string, line: CommandLine): boolean {
    if (c !== "(") return false;
    if (this.s[this.i + 1] === "(" && !line.cur && !line.words.length) {
      this.skipBalanced("(", ")"); // arithmetic
      return true;
    }
    const parens = /^\(\s*\)/.exec(this.s.slice(this.i, this.i + 20));
    line.endWord();
    const name = parens && plain(line.words.at(-1));
    if (parens && name) {
      this.i += parens[0].length;
      line.words = [];
      this.define(name);
      return true;
    }
    line.words.at(-1)?.parts.push(null); // array assignment
    line.end(c);
    this.i++;
    this.subshell();
    return true;
  }

  /** Read a function body aside: it runs where the function is called. */
  private define(name: string): void {
    this.i += (/^\s*/.exec(this.s.slice(this.i)) as RegExpExecArray)[0].length;
    const outer = this.ops;
    this.ops = [];
    const open = this.s[this.i];
    if (open === "{" || open === "(") this.i++;
    if (open === "{") this.list("}");
    if (open === "(") this.subshell();
    outer.push({ op: "define", name, body: this.ops });
    this.ops = outer;
  }

  private redirect(c: string, line: CommandLine): boolean {
    if (c !== "<" && c !== ">" && c !== "&") return false;
    if (this.s[this.i + 1] === "(") {
      this.i += 2;
      this.subshell(); // process substitution
      line.word().parts.push(null);
      return true;
    }
    if (line.cur && /^\d+$/.test(plain(line.cur) ?? "")) line.cur = null; // file descriptor
    line.endWord();
    line.dropNext = this.redirection();
    return true;
  }

  private subshell(): void {
    this.ops.push({ op: "enter" });
    this.list(")");
    this.ops.push({ op: "leave" });
  }

  private skipTo(end: string): void {
    const at = this.s.indexOf(end, this.i);
    this.i = at < 0 ? this.s.length : at;
  }

  /** Skip `open … close` with nesting, starting at the first `open`. */
  private skipBalanced(open: string, close: string): void {
    let depth = 0;
    for (; this.i < this.s.length; this.i++) {
      const c = this.s[this.i];
      if (c === "\\") this.i++;
      else if (c === open) depth++;
      else if (c === close && --depth === 0) {
        this.i++;
        return;
      }
    }
  }

  /** Consume a redirection operator; true when the next word is its target. */
  private redirection(): boolean {
    const op = /^(?:<<<|<<-?|&?>>?[&|]?|<[&>]?)/.exec(this.s.slice(this.i, this.i + 4))?.[0] ?? this.s[this.i];
    this.i += (op as string).length;
    if (op !== "<<" && op !== "<<-") return true;
    while (this.s[this.i] === " " || this.s[this.i] === "\t") this.i++;
    const word: Word = { parts: [], splits: false };
    while (this.i < this.s.length && !/[\s;&|<>()]/.test(this.s[this.i] as string)) this.piece(word);
    const end = word.parts.map((p) => (typeof p === "string" ? p : "")).join("");
    if (end) this.heredocs.push({ end, tabs: op === "<<-" });
    return false;
  }

  private skipHeredocs(): void {
    for (const { end, tabs } of this.heredocs.splice(0)) {
      while (this.i < this.s.length) {
        const start = this.i;
        this.skipTo("\n");
        const line = this.s.slice(start, this.i++);
        if ((tabs ? line.replace(/^\t+/, "") : line) === end) break;
      }
    }
  }

  /** Append the next quoted, expanded or plain piece to `word`. */
  private piece(word: Word): void {
    const c = this.s[this.i] as string;
    if (c === "'") {
      const start = ++this.i;
      this.skipTo("'");
      word.parts.push(this.s.slice(start, this.i++));
    } else if (c === '"') {
      this.i++;
      this.doubleQuoted(word);
    } else if (c === "\\") {
      word.parts.push(this.s[this.i + 1] ?? "");
      this.i += 2;
    } else if (c === "$") this.dollar(word, false);
    else if (c === "`") this.backticks(word);
    else {
      const brace = /^\{[^\s{}]*(?:,|\.\.)[^\s{}]*\}/.exec(c === "{" ? this.s.slice(this.i, this.i + 500) : "");
      word.parts.push(brace ? null : c);
      this.i += brace ? brace[0].length : 1;
    }
  }

  private doubleQuoted(word: Word): void {
    word.parts.push("");
    while (this.i < this.s.length) {
      const c = this.s[this.i] as string;
      if (c === '"') {
        this.i++;
        return;
      }
      if (c === "$") this.dollar(word, true);
      else if (c === "`") this.backticks(word);
      else if (c === "\\" && /[$`"\\\n]/.test(this.s[this.i + 1] ?? "")) {
        if (this.s[this.i + 1] !== "\n") word.parts.push(this.s[this.i + 1] as string);
        this.i += 2;
      } else {
        word.parts.push(c);
        this.i++;
      }
    }
  }

  private backticks(word: Word): void {
    this.skipQuoted("`");
    word.parts.push(null);
  }

  private dollar(word: Word, quoted: boolean): void {
    const rest = this.s.slice(this.i, this.i + 200);
    const name = /^\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)\})/.exec(rest);
    if (name) {
      word.parts.push({ name: (name[1] ?? name[2]) as string });
      word.splits ||= !quoted;
      this.i += name[0].length;
      return;
    }
    const unread = this.skipExpansion(rest, quoted);
    word.parts.push(unread ? null : "$");
    if (!unread) this.i++;
  }

  /** Skip a `$…` form whose value cannot be read; false when the `$` is just a character. */
  private skipExpansion(rest: string, quoted: boolean): boolean {
    if (rest.startsWith("$((")) {
      this.i++;
      this.skipBalanced("(", ")");
    } else if (rest.startsWith("$(")) {
      this.i += 2;
      this.subshell();
    } else if (rest.startsWith("${")) {
      this.i++;
      this.skipBalanced("{", "}");
    } else if (rest.startsWith("$'") && !quoted) {
      this.i++;
      this.skipQuoted("'");
    } else if (/^\$[0-9@*#?$!-]/.test(rest)) this.i += 2;
    else return false;
    return true;
  }

  /** Skip from an opening quote past the closing one; a backslash escapes. */
  private skipQuoted(quote: string): void {
    this.i++;
    while (this.i < this.s.length && this.s[this.i] !== quote) this.i += this.s[this.i] === "\\" ? 2 : 1;
    this.i++;
  }
}

// ---------------------------------------------------------------- operations → commands

const PREFIXES = new Set([
  ..."then do else elif if while until ! { } fi esac".split(" "),
  ..."time command env sudo exec nohup builtin".split(" "),
]);
const DECLARE = new Set(["export", "local", "declare", "readonly", "typeset"]);

/** `NAME=value` split into its name and value word, or `null`. */
function assignment(w: Word): { name: string; value: Word } | null {
  const text = w.parts.findIndex((p) => typeof p !== "string");
  const head = w.parts.slice(0, text < 0 ? undefined : text).join("");
  const m = /^([A-Za-z_]\w*)=/.exec(head);
  if (!m) return null;
  return { name: m[1] as string, value: { splits: w.splits, parts: [head.slice(m[0].length), ...(text < 0 ? [] : w.parts.slice(text))] } };
}

class Evaluator {
  readonly out: ShellCommand[] = [];
  private env = new Map<string, Arg>([["HOME", [os.homedir()]]]);
  private readonly scopes: { dir: string | null; env: Map<string, Arg> }[] = [];
  /** Variable of each open loop, `null` for `while` / `until`. */
  private readonly loops: { name: string | null; assigned: Set<string> }[] = [];
  private readonly functions = new Map<string, Op[]>();
  private calls = 0;
  private dir: string | null;
  constructor(dir: string) {
    this.dir = dir;
  }

  step(op: Op): void {
    if (op.op === "run") this.run([...op.words], op.afterOr);
    else if (op.op === "define") this.functions.set(op.name, op.body);
    else if (op.op === "enter") this.scopes.push({ dir: this.dir, env: new Map(this.env) });
    else {
      const s = this.scopes.pop();
      if (s) ({ dir: this.dir, env: this.env } = s);
    }
  }

  private expand(w: Word): Arg {
    let values = [""];
    for (const p of w.parts) {
      const next = typeof p === "string" ? [p] : p === null ? null : p.name === "PWD" ? this.dir && [this.dir] : this.env.get(p.name);
      if (!next || values.length * next.length > MAX_VALUES) return null;
      values = values.flatMap((v) => next.map((n) => v + n));
    }
    return values;
  }

  /** Drop reserved words, wrappers such as `sudo`, and assignments that only apply to one command. */
  private strip(words: Word[]): void {
    while (words[0]) {
      const head = plain(words[0]);
      if (head === "while" || head === "until") this.loops.push({ name: null, assigned: new Set() });
      const wrapper = head !== null && PREFIXES.has(head);
      if (!wrapper && !(assignment(words[0]) && words.some((w) => !assignment(w)))) return;
      words.shift();
    }
  }

  private run(words: Word[], afterOr: boolean): void {
    this.strip(words);
    const [first, ...rest] = words;
    if (!first) return;
    const name = plain(first) ?? "";
    if (assignment(first) || DECLARE.has(name)) this.assign(words);
    else if (name === "for" || name === "select") this.loop(rest);
    else if (name === "done") this.endLoop();
    else if (name === "cd") this.cd(rest, afterOr);
    else if (name === "pushd" || name === "popd") this.dir = null;
    else this.call(name, words);
  }

  /** A plain command; when it is a function defined earlier, its body runs too. */
  private call(name: string, words: Word[]): void {
    this.out.push({ argv: words.map((w) => this.expand(w)), dir: this.dir });
    const body = this.functions.get(name);
    if (!body || this.calls >= MAX_CALLS) return;
    this.calls++;
    for (const op of body) this.step(op);
  }

  private assign(words: Word[]): void {
    for (const w of words) {
      const a = assignment(w);
      if (!a) continue;
      this.env.set(a.name, this.expand(a.value));
      this.loops.at(-1)?.assigned.add(a.name);
    }
  }

  private loop(rest: Word[]): void {
    const name = plain(rest[0]);
    this.loops.push({ name, assigned: new Set() });
    if (name === null) return;
    const items = plain(rest[1]) === "in" ? rest.slice(2).map((w) => ({ w, v: this.expand(w) })) : [];
    const known = items.length > 0 && items.every(({ v }) => v !== null);
    this.env.set(name, known ? items.flatMap(({ w, v }) => (w.splits ? (v as string[]).flatMap((x) => x.split(/\s+/).filter(Boolean)) : (v as string[]))) : null);
  }

  /** After the loop its variable keeps the last value; others set to several values are unknown. */
  private endLoop(): void {
    const loop = this.loops.pop();
    if (!loop) return;
    for (const v of loop.assigned) if ((this.env.get(v)?.length ?? 0) > 1) this.env.set(v, null);
    const values = loop.name ? this.env.get(loop.name) : null;
    if (loop.name && values) this.env.set(loop.name, values.slice(-1));
  }

  private cd(rest: Word[], afterOr: boolean): void {
    const args = rest.filter((w) => plain(w) !== "--");
    const to = args.length === 1 ? this.expand(args[0] as Word) : null;
    const target = to?.length === 1 ? (to[0] as string).replace(/^~(?=\/|$)/, os.homedir()) : null;
    if (target === null || target.startsWith("-") || afterOr) this.dir = null;
    else if (path.isAbsolute(target)) this.dir = path.normalize(target);
    else if (this.dir !== null) this.dir = path.resolve(this.dir, target);
  }
}

/** The commands `src` runs when started in `dir`, in order. */
export function readCommands(src: string, dir: string): ShellCommand[] {
  const reader = new Reader(src);
  reader.list(null);
  const ev = new Evaluator(dir);
  for (const op of reader.ops) ev.step(op);
  return ev.out;
}
