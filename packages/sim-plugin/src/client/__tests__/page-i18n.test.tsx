/**
 * The lazy translations: complete, and used by the page in the active language.
 * @structural-pin the translation keys exist only as string literals at the `t("key", …)` call sites; no rendered state covers them all, so a missing translation would silently fall back to English.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { catalog } from "../../i18n.js";
import { pageCatalog } from "../page-i18n.js";
import { SimSettings } from "../SimSettings.js";

const ui = vi.hoisted(() => ({ language: "en" }));
vi.mock("@blackbelt-technology/dashboard-plugin-runtime", async (orig) => ({
  ...(await orig<typeof import("@blackbelt-technology/dashboard-plugin-runtime")>()),
  useLanguage: () => ui.language,
}));
afterEach(cleanup);

const SRC = path.resolve(__dirname, "..");
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("page translations", () => {
  it.each([
    ["en", "Reading… 3/9", "Extra files that count as agent instructions"],
    ["hu", "Beolvasás… 3/9", "További fájlok"],
    ["zh-CN", "读取中… 3/9", "其他文件"],
    ["de", "Reading… 3/9", "Extra files that count as agent instructions"],
  ])("%s", (language, button, heading) => {
    ui.language = language;
    render(<SimSettings scope="project" observer={{ running: true, progress: { phase: "read", done: 3, total: 9 } }} onObserve={() => {}} onSaveGlobs={() => {}} />);
    expect(screen.getByTestId("sim-observe").textContent).toBe(button);
    expect(screen.getByTestId("sim-project-paths").textContent).toContain(heading);
  });

  it("both languages have the same keys and placeholders", () => {
    const { hu, "zh-CN": zh } = pageCatalog;
    expect(Object.keys(hu).sort()).toEqual(Object.keys(zh).sort());
    for (const k of Object.keys(hu)) expect(holes(hu[k]), k).toEqual(holes(zh[k]));
  });

  it("every key a component uses is translated, and no translation is left over", () => {
    const used = new Set<string>();
    for (const f of readdirSync(SRC).filter((n) => n.endsWith(".tsx")))
      for (const m of readFileSync(path.join(SRC, f), "utf8").matchAll(/\bt\(\s*"([A-Za-z]+)"/g)) used.add(m[1]);
    const known = [...Object.keys(pageCatalog.hu), ...Object.keys(catalog.hu)];
    expect([...used].sort()).toEqual([...new Set(known)].sort());
  });
});
