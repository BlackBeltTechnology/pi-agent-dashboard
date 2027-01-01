/**
 * The composer's side of the `composer-toolbar-action` draft handle: insert at the
 * caret, snapshot / restore, submit. Returned object is stable, so the slot can bind
 * claims to it; it always acts on the latest render's draft.
 * See change: add-dictation-plugin.
 */

import type { ComposerToolbarHost } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { ComposerKeyEvent } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import { type KeyboardEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";

interface ComposerHostInput {
  composerKey: string | undefined;
  text: string;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  setText: (next: string) => void;
  submit: (current: string) => void;
}

export function toComposerKeyEvent(e: KeyboardEvent): ComposerKeyEvent {
  const { key, code, ctrlKey, metaKey, altKey, shiftKey, repeat } = e;
  return { key, code, ctrlKey, metaKey, altKey, shiftKey, repeat, isComposing: e.nativeEvent.isComposing };
}

/** `insert` placed at `at`, one space apart from adjacent text; returns the draft and the caret after the insert. */
function insertSpaced(draft: string, at: number, insert: string): { text: string; caret: number } {
  const before = draft.slice(0, at);
  const after = draft.slice(at);
  const head = before && !/\s$/.test(before) ? `${before} ${insert}` : before + insert;
  return { text: after && !/^\s/.test(after) ? `${head} ${after}` : head + after, caret: head.length };
}

export function useComposerHost(input: ComposerHostInput): ComposerToolbarHost {
  const latest = useRef(input);
  latest.current = input;
  /** False until this composer's field was focused: it then has no caret of the user's. */
  const hadCaret = useRef(false);
  /** Caret to apply once the field shows the new draft; also the caret for a second insert before that. */
  const pendingCaret = useRef<number | null>(null);

  const { composerKey, inputRef, text } = input;
  // biome-ignore lint/correctness/useExhaustiveDependencies: another composer starts without a caret of its own
  useEffect(() => {
    hadCaret.current = document.activeElement === inputRef.current && inputRef.current !== null;
    pendingCaret.current = null;
    const el = inputRef.current;
    const mark = () => {
      hadCaret.current = true;
    };
    el?.addEventListener("focus", mark);
    return () => el?.removeEventListener("focus", mark);
  }, [composerKey, inputRef]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the field shows a new draft
  useLayoutEffect(() => {
    const el = inputRef.current;
    const caret = pendingCaret.current;
    if (!el || caret === null) return;
    pendingCaret.current = null;
    el.setSelectionRange(caret, caret);
    el.style.height = "38px";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [text, inputRef]);

  const [host] = useState<ComposerToolbarHost>(() => {
    const caretNow = (): number | null => {
      if (pendingCaret.current !== null) return pendingCaret.current;
      return hadCaret.current ? (latest.current.inputRef.current?.selectionEnd ?? null) : null;
    };
    const write = (next: string, caret: number | null) => {
      if (next === latest.current.text) {
        if (caret !== null) latest.current.inputRef.current?.setSelectionRange(caret, caret);
        return;
      }
      pendingCaret.current = caret;
      const { setText } = latest.current;
      latest.current = { ...latest.current, text: next };
      setText(next);
    };
    return {
      insertAtCursor: (insert) => {
        const clean = insert.trim();
        if (!clean) return false;
        const draft = latest.current.text;
        const next = insertSpaced(draft, Math.min(caretNow() ?? draft.length, draft.length), clean);
        write(next.text, next.caret);
        return true;
      },
      snapshot: () => ({ text: latest.current.text, caret: caretNow() }),
      restore: (snapshot) => write(snapshot.text, snapshot.caret),
      submit: () => latest.current.submit(latest.current.text),
    };
  });
  return host;
}
