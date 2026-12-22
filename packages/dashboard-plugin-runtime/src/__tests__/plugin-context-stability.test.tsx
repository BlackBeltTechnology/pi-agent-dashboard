// @vitest-environment jsdom
/**
 * A shell re-render that changes no plugin context input must not re-render a
 * memoized context consumer.
 * See change: reduce-client-per-event-cost (D3).
 */
import { cleanup, render } from "@testing-library/react";
import { memo } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { CurrentPluginLayer, PluginContextProvider, useCurrentPluginId, useLanguage, usePluginRouter, useSlotRegistry } from "../plugin-context.js";
import type { SlotRegistry } from "../slot-registry.js";

afterEach(cleanup);

describe("PluginContextProvider value stability", () => {
  it("keeps a memoized consumer still when the provider re-renders with equal inputs", () => {
    let renders = 0;
    const registries = new Set<SlotRegistry>();
    const Consumer = memo(function Consumer() {
      renders += 1;
      registries.add(useSlotRegistry());
      usePluginRouter();
      return <span>{useLanguage()}</span>;
    });
    // No registry, sessions or router: the provider's own defaults must be stable too.
    const tree = (language: string) => (
      <PluginContextProvider language={language}>
        <Consumer />
      </PluginContextProvider>
    );
    const view = render(tree("en"));
    view.rerender(tree("en"));
    expect(renders).toBe(1);

    view.rerender(tree("hu"));
    expect(renders).toBe(2);
    expect(view.container.textContent).toBe("hu");
    expect(registries.size).toBe(1);
  });

  it("CurrentPluginLayer keeps its value while the plugin id is unchanged", () => {
    let renders = 0;
    const Consumer = memo(function Consumer() {
      renders += 1;
      return <span>{useCurrentPluginId()}</span>;
    });
    const tree = (
      pluginId: string,
    ) => (
      <CurrentPluginLayer pluginId={pluginId}>
        <Consumer />
      </CurrentPluginLayer>
    );
    const view = render(tree("a"));
    view.rerender(tree("a"));
    expect(renders).toBe(1);
    view.rerender(tree("b"));
    expect(view.container.textContent).toBe("b");
  });
});
