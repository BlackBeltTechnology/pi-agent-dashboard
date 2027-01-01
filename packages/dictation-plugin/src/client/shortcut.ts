/** The dictation shortcut, e.g. `Ctrl+M`. See change: add-dictation-plugin. */
interface KeyPress {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}
interface Shortcut extends Omit<KeyPress, "code"> {}

const MODIFIERS: Record<string, "ctrlKey" | "altKey" | "metaKey" | "shiftKey"> = {
  ctrl: "ctrlKey",
  control: "ctrlKey",
  alt: "altKey",
  option: "altKey",
  meta: "metaKey",
  cmd: "metaKey",
  shift: "shiftKey",
};

/** Null when it is not a modifier (Ctrl, Alt or Meta) plus exactly one other key. */
export function parseShortcut(text: string): Shortcut | null {
  const out: Shortcut = { key: "", ctrlKey: false, altKey: false, metaKey: false, shiftKey: false };
  for (const part of text.split("+").map((p) => p.trim().toLowerCase())) {
    const modifier = MODIFIERS[part];
    if (modifier) out[modifier] = true;
    else if (!part || out.key) return null;
    else out.key = part;
  }
  return out.key && (out.ctrlKey || out.altKey || out.metaKey) ? out : null;
}

export function matchesShortcut(shortcut: Shortcut | null, event: KeyPress): boolean {
  if (!shortcut) return false;
  if ((["ctrlKey", "altKey", "metaKey", "shiftKey"] as const).some((m) => event[m] !== shortcut[m])) return false;
  // `code`: Option+M types "µ" on macOS.
  return event.key.toLowerCase() === shortcut.key || event.code.toLowerCase() === `key${shortcut.key}`;
}
