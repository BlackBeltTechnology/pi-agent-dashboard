/**
 * Shared harness for the chat-card tests (`AgentControlRenderer`, `SubagentEntryCards`):
 * a UI-primitive provider with a stub `markdownContent` (`data-testid="md"`), or the REAL
 * host `MarkdownContent` for the untrusted-content (sanitisation) scenarios.
 *
 * See change: add-designed-subagent-cards.
 */
import { withUiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import { formatTokens } from "@blackbelt-technology/pi-dashboard-client-utils/agent-card-utils";
import type { UiPrimitiveMap } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { render } from "@testing-library/react";
import type React from "react";
import { MarkdownContent } from "../../../../client/src/components/preview/MarkdownContent.js";
import { ThemeProvider } from "../../../../client/src/components/settings/ThemeProvider.js";

// jsdom has no matchMedia; the host ThemeProvider reads it (the client project polyfills it in setup).
if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const StubMarkdown: React.FC<{ content: string }> = ({ content }) => <div data-testid="md">{content}</div>;
const RealMarkdown: React.FC<{ content: string }> = ({ content }) => (
  <ThemeProvider>
    <MarkdownContent content={content} />
  </ThemeProvider>
);

function withCardPrimitives(ui: React.ReactElement, real = false): React.ReactElement {
  return withUiPrimitiveProvider(
    {
      "ui:markdown-content": (real ? RealMarkdown : StubMarkdown) as UiPrimitiveMap["ui:markdown-content"],
      "ui:format-tokens": formatTokens,
    },
    ui,
  );
}

/** Render `ui` inside the card primitives; `rerender` keeps the provider. */
export function renderCard(ui: React.ReactElement, real = false) {
  const v = render(withCardPrimitives(ui, real));
  return { ...v, rerender: (next: React.ReactElement) => v.rerender(withCardPrimitives(next, real)) };
}

export type CardView = ReturnType<typeof renderCard>;
