/** `tix edit` without field flags: the ticket in `$EDITOR` (design D2, D11). */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emitFrontmatter, type Frontmatter, parseFrontmatter } from "@blackbelt-technology/tix-api";
import { type EditChanges, type FieldValue, type ShowResult, TicketError, type TicketResult, type Tickets } from "@blackbelt-technology/tix-api/api";
import { usage } from "./args.js";
import type { Context } from "./context.js";
import { plainLine } from "./output.js";

export const FLAGS_INSTEAD = "change single fields with flags instead (`--title`, `--priority`, `--set <key>=<value>`, `--body-file`, …)";

// Blanks, a double-quoted, a single-quoted and a bare piece.
const POSIX = /(\s+)|"((?:[^"\\]|\\.)*)"|'([^']*)'|((?:[^\s"'\\]|\\.)+)/sy;
const WINDOWS = /(\s+)|"([^"]*)"|'([^']*)'|([^\s"']+)/sy;

const unquoted = ([, , double, single, bare]: RegExpExecArray, windows: boolean): string =>
  single ?? (windows ? (double ?? bare) : (double?.replace(/\\(["\\$`])/g, "$1") ?? bare.replace(/\\(.)/gs, "$1")));

/** Words as a POSIX shell splits them, quotes honoured, nothing expanded. In a Windows path `\` is no escape. */
export function shellWords(text: string, windows: boolean): string[] {
  const piece = new RegExp(windows ? WINDOWS : POSIX);
  const words: string[] = [];
  let open = false;
  while (piece.lastIndex < text.length) {
    const found = piece.exec(text);
    if (!found) throw usage(`EDITOR has an open quote or ends with a backslash: ${text}`);
    const isBlank = found[1] !== undefined;
    if (!isBlank) words.push(`${open ? words.pop() : ""}${unquoted(found, windows)}`);
    open = !isBlank;
  }
  return words;
}

function editorCommand({ env, platform }: Context): string[] {
  const windows = platform === "win32";
  const words = shellWords(env.EDITOR ?? "", windows);
  if (words.length > 0 && words[0] !== "") {
    if (windows && /\.(?:cmd|bat)$/i.test(words[0])) throw new TicketError("external-tool", `${words[0]} cannot be started without a shell; ${FLAGS_INSTEAD}`, { command: words[0] });
    return words;
  }
  if (windows) throw usage(`EDITOR is not set; ${FLAGS_INSTEAD}`);
  return ["vi"];
}

const document = (t: ShowResult): string => `${emitFrontmatter(t.fields as Frontmatter)}\n${t.description}\n`;
const trimmed = (text: string): string => text.replace(/^(?:[^\S\n]*\n)+/, "").trimEnd();
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** What the person changed. Which keys may change is for the API to say. */
function changesOf(before: string, after: string): EditChanges {
  const [old, now] = [parseFrontmatter(before), parseFrontmatter(after.replace(/^\uFEFF/, ""), "the edited text")];
  const problem = now.diagnostics[0];
  if (problem || !now.data) throw usage(`the edited text cannot be read: ${problem?.message}${problem?.line ? ` (line ${problem.line})` : ""}`);
  const [from, to] = [old.data ?? {}, now.data];
  const changed = Object.entries(to).filter(([name, value]) => !same(value, from[name]));
  const set = Object.fromEntries(changed.filter(([name]) => name !== "title").map(([name, value]) => [name, (value ?? "") as FieldValue]));
  const unset = Object.keys(from).filter((name) => !Object.hasOwn(to, name));
  return {
    ...(same(to.title, from.title) || to.title === undefined ? {} : { title: String(to.title ?? "") }),
    ...(Object.keys(set).length > 0 ? { set } : {}),
    ...(unset.length > 0 ? { unset } : {}),
    ...(trimmed(now.body) === trimmed(old.body) ? {} : { description: trimmed(now.body) }),
  };
}

export async function editInEditor(ctx: Context, tickets: Tickets, key: string): Promise<TicketResult> {
  const [file, ...args] = editorCommand(ctx);
  const shown = await tickets.show(key);
  const before = document(shown);
  const directory = mkdtempSync(join(tmpdir(), "tix-edit-"));
  const path = join(directory, `${key}.md`);
  let saved = false;
  try {
    writeFileSync(path, before, { mode: 0o600 });
    const { code, error } = await ctx.exec.interactive(file, [...args, path]);
    if (error !== undefined) throw new TicketError("external-tool", `the editor ${file} could not be started: ${error}; ${FLAGS_INSTEAD}`, { command: file });
    if (code !== 0) throw new TicketError("external-tool", `the editor ${file} ended with ${code === null ? "a signal" : `exit code ${code}`}; nothing was changed`, { command: file });
    const after = readFileSync(path, "utf8");
    saved = after !== before;
    const changes = changesOf(before, after);
    if (Object.keys(changes).length === 0) {
      saved = false;
      return { ticket: shown, warnings: [{ code: "unchanged", message: "nothing was changed", key }] };
    }
    const result = await tickets.edit(key, changes, { expect: shown.revision });
    saved = false;
    return result;
  } finally {
    // Text that could not be written back is not thrown away.
    if (saved) ctx.stderr(`tix: your text is kept in ${plainLine(path)}\n`);
    else rmSync(directory, { recursive: true, force: true });
  }
}
