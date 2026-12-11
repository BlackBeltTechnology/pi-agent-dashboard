import { type RefObject, useCallback, useEffect, useRef } from "react";

/**
 * Native `beforeinput` wiring shared by the chat composers (`CommandInput`, `BtwLane`).
 * React's `onBeforeInput` has no `inputType`, so a native listener catches a Return the keyboard
 * reports only as a line-break input (Android key code 229) or with no keydown at all (dictation).
 * Keydown owns every identified Return: `noteKey` records each keydown, and an `identified` Return
 * is never handled twice. Every `input`/`beforeinput` clears the record. Composing input is left to
 * the browser. See change: mobile-enter-newline (design.md D3).
 */
export type LineBreakSource = "unidentified" | "none";

export function useLineBreakInput(
  inputRef: RefObject<HTMLTextAreaElement | null>,
  /** Return `true` when handled; the line break is then prevented. `shift`: Shift held on the IME keydown. */
  onLineBreak: (source: LineBreakSource, shift: boolean) => boolean,
): (e: { key: string; keyCode: number; shiftKey: boolean }) => boolean {
  const lastKeyRef = useRef<"identified" | LineBreakSource>("none");
  const shiftRef = useRef(false);
  const handlerRef = useRef(onLineBreak);
  handlerRef.current = onLineBreak;

  useEffect(() => {
    const ta = inputRef.current;
    if (!ta) return;
    const onBeforeInput = (ev: Event) => {
      const ie = ev as InputEvent;
      const last = lastKeyRef.current;
      lastKeyRef.current = "none";
      if (ie.isComposing || last === "identified" || !isLineBreakInput(ie)) return;
      if (handlerRef.current(last, last === "unidentified" && shiftRef.current)) ie.preventDefault();
    };
    const onInput = () => {
      lastKeyRef.current = "none";
    };
    ta.addEventListener("beforeinput", onBeforeInput);
    ta.addEventListener("input", onInput);
    return () => {
      ta.removeEventListener("beforeinput", onBeforeInput);
      ta.removeEventListener("input", onInput);
    };
  }, [inputRef]);

  /** Record a keydown; returns `true` for an IME key (key `Unidentified` or key code 229). */
  return useCallback((e: { key: string; keyCode: number; shiftKey: boolean }) => {
    const ime = e.key === "Unidentified" || e.keyCode === 229;
    shiftRef.current = e.shiftKey;
    lastKeyRef.current = ime ? "unidentified" : e.key === "Enter" ? "identified" : "none";
    return ime;
  }, []);
}

function isLineBreakInput(ev: InputEvent): boolean {
  return ev.inputType === "insertLineBreak" || ev.inputType === "insertParagraph" || (ev.inputType === "insertText" && ev.data === "\n");
}
