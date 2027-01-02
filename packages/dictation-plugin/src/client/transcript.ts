/** Recognised text of one engine run, built from its events. See change: add-dictation-plugin. */
import type { EngineEvent, FinalSegment } from "../shared/contract.js";

/** The longer text; the newer one (`b`) on a tie. */
export const longer = (a: string, b: string): string => (a.length > b.length ? a : b);

export class Transcript {
  private segments: FinalSegment[] = [];
  partial = "";
  /** What a `replace` took back, until the engine has recognised at least as much again. */
  private replaced = "";

  apply(event: EngineEvent): void {
    if (event.type === "partial") this.partial = event.text;
    else if (event.type === "final") this.segments.push(event.segment);
    else if (event.type === "replace") {
      this.replaced = this.best;
      this.segments = [...event.segments];
    }
  }

  get finals(): string {
    return this.segments.map((s) => s.text).join("");
  }

  /** Finals plus the unfinished end. */
  get all(): string {
    return (this.finals + this.partial).trim();
  }

  /** `all`, or the longer text shown before the engine started over: what to keep when it stops half-way. */
  get best(): string {
    return longer(this.replaced, this.all);
  }
}
