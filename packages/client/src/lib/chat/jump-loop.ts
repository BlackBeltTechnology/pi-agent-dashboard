/**
 * Bounded scroll loop behind `ChatView.jumpToPrompt`.
 *
 * One write is not enough: rows between here and the target carry estimated
 * heights until they mount, so the target moves as they measure. The loop
 * re-reads it every frame until it holds still.
 *
 * Exactly one jump runs at a time; `start` replaces a running one.
 * See change: add-chat-prompt-rail (D3).
 */

/** `null` = the row is gone. `settled` = the row is mounted, so `top` is measured, not estimated. */
export type JumpTarget = { top: number; settled: boolean } | null;

export interface JumpRun {
  target: () => JumpTarget;
  write: (top: number) => void;
  /** The loop ended by itself. Not called after `cancel()`. */
  onEnd: () => void;
}

export const JUMP_MAX_FRAMES = 20;
const STABLE_FRAMES = 3;

export class JumpLoop {
  private raf: number | null = null;
  /** Not derived from `raf`: a write can fire its scroll event before the next frame is scheduled. */
  private active = false;

  isActive(): boolean {
    return this.active;
  }

  start(run: JumpRun): void {
    this.cancel();
    let frames = 0;
    let stable = 0;
    let last = Number.NaN;
    this.active = true;
    const end = (): void => {
      this.active = false;
      run.onEnd();
    };
    const step = (): void => {
      this.raf = null;
      const target = run.target();
      if (!target) return end();
      stable = target.settled && Math.abs(target.top - last) <= 1 ? stable + 1 : 0;
      last = target.top;
      run.write(target.top);
      if (stable >= STABLE_FRAMES || ++frames >= JUMP_MAX_FRAMES) return end();
      this.raf = requestAnimationFrame(step);
    };
    step();
  }

  cancel(): void {
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    this.raf = null;
    this.active = false;
  }
}
