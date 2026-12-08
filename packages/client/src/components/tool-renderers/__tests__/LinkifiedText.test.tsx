import { cleanup, render } from "@testing-library/react";
import React from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as tokenizer from "../../../lib/chat/linkify-tool-output.js";
import { LinkResolutionStore } from "../../../lib/chat/link-resolution-store.js";
import { LinkResolutionProvider } from "../../chat/LinkResolutionProvider.js";
import { LinkifiedText } from "../LinkifiedText.js";
import { makeToolContext } from "../make-tool-context.js";
import type { ToolContext } from "../types.js";

const ctx: ToolContext = { cwd: "/r" };

afterEach(() => vi.restoreAllMocks());

describe("LinkifiedText", () => {
  it("renders a mix of URL + file + plain text", () => {
    const text = "see https://example.com/x and src/foo.ts:42 ok";
    const { container } = render(<LinkifiedText text={text} context={ctx} />);
    const anchors = container.querySelectorAll("a");
    const buttons = container.querySelectorAll("button");
    expect(anchors).toHaveLength(1);
    expect(anchors[0].getAttribute("href")).toBe("https://example.com/x");
    expect(buttons).toHaveLength(1);
    // Coverage: the rendered textContent equals the input verbatim, so
    // user-selecting and copying yields the original string (D8 spec).
    expect(container.textContent).toBe(text);
  });

  it("preserves text verbatim on prose with no links", () => {
    const text = "no links here, version 1.0.0, and/or skip";
    const { container } = render(<LinkifiedText text={text} context={ctx} />);
    expect(container.querySelector("a")).toBeNull();
    expect(container.querySelector("button")).toBeNull();
    expect(container.textContent).toBe(text);
  });

  it("falls back to plain text if tokenizer throws (ErrorBoundary)", () => {
    vi.spyOn(tokenizer, "tokenize").mockImplementation(() => {
      throw new Error("boom");
    });
    // Suppress React's error log noise for this single render.
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const text = "src/foo.ts:42 fallback path";
    const { container } = render(<LinkifiedText text={text} context={ctx} />);
    expect(container.textContent).toBe(text);
    expect(container.querySelector("a")).toBeNull();
    expect(container.querySelector("button")).toBeNull();
    errSpy.mockRestore();
  });

  it("renders nothing for empty text", () => {
    const { container } = render(<LinkifiedText text="" context={ctx} />);
    expect(container.textContent).toBe("");
  });
});

/**
 * Full-scale render of 5 000 file links with and without a `LinkResolutionProvider` (icon slot per link).
 * Count only, no timing: the overhead ratio lives in `LinkifiedText.budget.test.tsx` (nightly lane).
 * See change: migrate-budget-assertions (B-client-02, test-plan #P4).
 */
describe("LinkifiedText — 5 000 file links", () => {
  class NeverVisibleIO {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  }
  const TOKENS = 5000;
  const text = Array.from({ length: TOKENS }, (_, i) => `packages/client/src/mod${i % 50}/file${i}.ts:${i + 1}: error here`).join("\n");
  const context = makeToolContext({ cwd: "/repo", sessionId: "S" });

  beforeAll(() => {
    vi.stubGlobal("IntersectionObserver", NeverVisibleIO);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });
  afterEach(cleanup);

  it.each([false, true])("renders 5 000 file buttons (with LinkResolutionProvider: %s)", { timeout: 60_000 }, (withProvider) => {
    const ui = <LinkifiedText text={text} context={context} />;
    const r = render(withProvider ? <LinkResolutionProvider store={new LinkResolutionStore()} sessionId="S">{ui}</LinkResolutionProvider> : ui);
    expect(r.container.querySelectorAll("button")).toHaveLength(TOKENS);
    r.unmount();
  });
});
