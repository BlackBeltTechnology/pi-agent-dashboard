/** Checks of caller input, made before a value reaches a path or a subprocess (spec "Inputs are checked by the API"). */
import { nfc } from "../format/helpers.js";
import { ATTACHMENT_ID, COMMENT_ID, EVENT_ID, LOCAL_KEY, urlProblem } from "../format/shapes.js";
import { fencedLines, toLf } from "../format/text.js";
import { usage } from "./errors.js";

const shown = (value: unknown): string => {
  const text = typeof value === "string" ? JSON.stringify(value) : String(value);
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
};

export function checkKey(key: unknown): string {
  if (typeof key !== "string" || !LOCAL_KEY.test(key)) throw usage(`${shown(key)} is no ticket key`);
  return key;
}

/** Id of an event, comment or attachment. */
export function checkItemId(id: unknown): string {
  if (typeof id !== "string" || !(EVENT_ID.test(id) || COMMENT_ID.test(id) || ATTACHMENT_ID.test(id))) throw usage(`${shown(id)} is no id`);
  return id;
}

/** A string without NUL, line ends as `\n`. */
export function checkText(value: unknown, what: string): string {
  if (typeof value !== "string") throw usage(`${what} must be a string`);
  if (value.includes("\0")) throw usage(`${what} holds a NUL character`);
  return toLf(value).replaceAll("\r", "\n");
}

/** A name from the config, a title or a list item: one line, not blank. */
export function checkName(value: unknown, what: string): string {
  const text = checkText(value, what);
  if (text.trim() === "") throw usage(`${what} is empty`);
  if (/[\p{Cc}\p{Zl}\p{Zp}\p{Cs}]/u.test(text)) throw usage(`${what} holds a control character: ${shown(value)}`);
  return nfc(text.trim());
}

export function checkNames(values: unknown, what: string): string[] {
  if (!Array.isArray(values)) throw usage(`${what} must be a list`);
  return values.map((v) => checkName(v, what));
}

/** A ref given by the caller. `git` never sees a value it could take for an option or a path. */
export function checkRef(ref: unknown, what = "the base ref"): string {
  const ok = typeof ref === "string" && ref !== "" && !ref.startsWith("-") && !/[\s\p{Cc}:?*[\\]|\.\./u.test(ref);
  if (!ok) throw usage(`${what} ${shown(ref)} is no ref name`);
  return ref;
}

export function checkUrl(url: unknown, what: string): string {
  const problem = typeof url === "string" ? urlProblem(url) : "must be a string";
  if (problem) throw usage(`${what} ${shown(url)} ${problem}`);
  return url as string;
}

/** The longest time a Node timer can wait; a longer one would fire at once. */
const LONGEST_TIMER = 2 ** 31 - 1;

export function checkTimeout(value: unknown, name: string, minimum: number): void {
  if (value === undefined) return;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum || value > LONGEST_TIMER) {
    throw usage(`${name} must be an integer from ${minimum} to ${LONGEST_TIMER}, not ${shown(value)}`);
  }
}

/** Options of an operation. An unknown name is a mistake of the caller, never ignored. */
export function checkOptions(options: unknown, known: readonly string[], what: string): void {
  if (typeof options !== "object" || options === null || Array.isArray(options)) throw usage(`${what} must be an object`);
  const foreign = Object.keys(options).find((name) => !known.includes(name));
  if (foreign !== undefined) throw usage(`\`${foreign}\` is no option of ${what}`);
}

const MARKER = /^(?:<{7}|>{7}|\|{7})(?: |$)/;

/** Text for a Markdown body: no conflict marker outside fenced code. */
export function checkBody(value: unknown, what: string): string {
  const text = checkText(value, what);
  const lines = text.split("\n");
  const fenced = fencedLines(lines);
  const at = lines.findIndex((line, i) => !fenced[i] && MARKER.test(line));
  if (at >= 0) throw usage(`${what} holds a git conflict marker in line ${at + 1}`);
  return text;
}
