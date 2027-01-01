/** Recognised text of one engine run, built from its events. See change: add-dictation-plugin. */
import type { EngineEvent, FinalSegment } from "../shared/contract.js";

export class Transcript {
  private segments: FinalSegment[] = [];
  partial = "";

  apply(event: EngineEvent): void {
    if (event.type === "partial") this.partial = event.text;
    else if (event.type === "final") this.segments.push(event.segment);
    else if (event.type === "replace") this.segments = [...event.segments];
  }

  get finals(): string {
    return this.segments.map((s) => s.text).join("");
  }

  /** Finals plus the unfinished end. */
  get all(): string {
    return (this.finals + this.partial).trim();
  }
}
