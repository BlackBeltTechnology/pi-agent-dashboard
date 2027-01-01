/**
 * In-flow region on top of the composer stack. `composer-toolbar-action` claims portal
 * content for their control here; empty it takes no space, filled it is height-limited
 * and scrolls inside itself. See change: add-dictation-plugin (D4).
 */
import type { Ref } from "react";
import { ABOVE_COMPOSER_BOUND, ABOVE_COMPOSER_WEIGHT } from "../../lib/layout/chat-pane-row-class.js";

export function AboveComposerRegion({ ref }: { ref: Ref<HTMLDivElement> }) {
  return (
    <div
      ref={ref}
      data-testid="above-composer"
      className="mx-3 max-h-[min(30%,12rem)] overflow-y-auto"
      style={{ flexShrink: ABOVE_COMPOSER_WEIGHT, minHeight: ABOVE_COMPOSER_BOUND }}
    />
  );
}
