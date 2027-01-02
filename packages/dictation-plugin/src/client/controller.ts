/**
 * The page's dictations, one per composer (design D3a). Lives outside React, so a
 * dictation survives its component: when the composer goes away or the page is
 * hidden, capture stops, recognition finishes, and the text waits for that composer.
 * See change: add-dictation-plugin.
 */
import type { ComposerToolbarHandle } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import { Dictation, type DictationPlan, type DictationView } from "./dictation.js";

type Composer = Pick<ComposerToolbarHandle, "insertAtCursor">;

interface Entry {
  dictation: Dictation;
  /** The composer went away since this dictation started: its text is offered, never inserted by itself. */
  orphaned: boolean;
}

export class DictationController {
  private readonly entries = new Map<string, Entry>();
  private readonly composers = new Map<string, Composer>();
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  view(key: string): DictationView | null {
    return this.entries.get(key)?.dictation.view ?? null;
  }

  /** A composer is showing. Returns the detach. */
  attach(key: string, composer: Composer): () => void {
    this.composers.set(key, composer);
    return () => {
      if (this.composers.get(key) !== composer) return;
      this.composers.delete(key);
      const entry = this.entries.get(key);
      if (!entry) return;
      entry.orphaned = true;
      entry.dictation.stop();
      if (entry.dictation.view.phase === "done" || entry.dictation.view.phase === "mic-failed") this.entries.delete(key);
    };
  }

  /** False when the composer's last dictation still needs a decision. */
  start(key: string, plan: DictationPlan): boolean {
    if (this.entries.get(key)?.dictation.undecided) return false;
    // One microphone per page: an earlier capture ends first and finishes on its own.
    this.endCapture();
    const entry: Entry = {
      orphaned: false,
      dictation: new Dictation(plan, {
        changed: () => this.changed(key, entry),
        deliver: (text) => !entry.orphaned && this.composers.get(key)?.insertAtCursor(text) === true,
      }),
    };
    this.entries.get(key)?.dictation.cancel();
    this.entries.set(key, entry);
    void entry.dictation.start();
    this.notify();
    return true;
  }

  stop(key: string): void {
    this.entries.get(key)?.dictation.stop();
  }

  /** Drop the dictation, or close what is left of it. */
  cancel(key: string): void {
    this.entries.get(key)?.dictation.cancel();
  }

  retry(key: string): void {
    this.entries.get(key)?.dictation.retry();
  }

  answerCloud(key: string, agreed: boolean): void {
    this.entries.get(key)?.dictation.answerCloud(agreed);
  }

  /** The user's own Insert: goes into the composer now showing, whatever happened to the one that started it. */
  insert(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.orphaned = false;
    entry.dictation.insert();
  }

  /** Stop whatever is recording; its text still arrives. */
  endCapture(): void {
    for (const { dictation } of this.entries.values()) if (dictation.capturing) dictation.stop();
  }

  private changed(key: string, entry: Entry): void {
    if (entry.dictation.gone && this.entries.get(key) === entry) this.entries.delete(key);
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

export const controller = new DictationController();

/** A locked phone or a hidden tab must not keep recording. */
export function stopWhenHidden(target: DictationController, doc: Document = document): () => void {
  const onHide = () => {
    if (doc.visibilityState === "hidden") target.endCapture();
  };
  const onPageHide = () => target.endCapture();
  doc.addEventListener("visibilitychange", onHide);
  window.addEventListener("pagehide", onPageHide);
  return () => {
    doc.removeEventListener("visibilitychange", onHide);
    window.removeEventListener("pagehide", onPageHide);
  };
}

stopWhenHidden(controller);
