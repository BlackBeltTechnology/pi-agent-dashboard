/**
 * Content probes: specimens must show their fixture, not just mount. See change: add-welcome-tutorial (task 5.3).
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CLIENT_SPECIMENS } from "../registry.js";

afterEach(cleanup);

async function mount(id: string, fixture: string, lang = "en") {
  const def = CLIENT_SPECIMENS[id];
  const { default: Specimen } = await def.load();
  return render(<Specimen fixture={def.fixtures[fixture]} mode="dark" themeName="base" lang={lang} />);
}

describe("specimen content", () => {
  it("provider-list shows the connected providers from the fixture", async () => {
    await mount("provider-list", "connected");
    expect(await screen.findByText(/OpenAI/)).toBeTruthy();
    expect(await screen.findByText(/ollama-local/)).toBeTruthy();
  });

  it("ask-user cards show the question and its options", async () => {
    await mount("ask-user", "stack");
    expect(await screen.findByText(/Detected stack/)).toBeTruthy();
    expect(screen.getAllByRole("button").length).toBeGreaterThanOrEqual(4);
  });
});
