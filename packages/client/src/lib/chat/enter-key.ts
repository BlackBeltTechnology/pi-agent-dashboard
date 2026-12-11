/**
 * The one Return-key rule shared by the chat composers (`CommandInput`, `BtwLane`).
 * Desktop (fine pointer): Return sends. Touch (coarse pointer): Return inserts a newline,
 * the Send button (or Cmd/Ctrl+Return) sends. No setting: the rule is fixed by device.
 * See change: mobile-enter-newline (design.md D1).
 */

export interface ReturnInput {
  shift: boolean;
  alt: boolean;
  /** Cmd (macOS) or Ctrl held. */
  mod: boolean;
  /** IME composition in progress (`isComposing`, or key code 229). */
  composing: boolean;
  /** Primary pointer is coarse (`(pointer: coarse)`). */
  touch: boolean;
  /** The `/command` or `@file` autocomplete list is open. */
  listOpen: boolean;
}

export type ReturnAction = "send" | "followUp" | "newline" | "pick" | "ignore";

export function resolveReturn(i: ReturnInput): ReturnAction {
  if (i.composing) return "ignore";
  if (i.shift) return "newline";
  if (i.listOpen) return "pick";
  if (i.alt) return "followUp";
  if (i.mod) return "send";
  return i.touch ? "newline" : "send";
}
