import { fireEvent, render, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolvePreset } from "../../../content/role-presets";
import { ROLE_HINTS, ROLE_NAMES } from "../../../content/roles";
import { registerCatalog, resetCatalogs } from "../../i18n";
import { type Catalog, en } from "../../i18n/en";
import { hu } from "../../i18n/hu";
import { zhCN } from "../../i18n/zh-CN";
import { setHomeClient } from "../../sdk";
import { type Harness, installHarness } from "../../sdk/__tests__/test-harness";
import { mockStatus } from "../../sdk/mock-bridge";
import { ANATOMY_PARTS } from "../../tour-anchors";
import ConnectProviderChapter from "../connect-provider";
import FirstProjectChapter, { INIT_QUESTIONS } from "../first-project";
import KbDoxChapter, { KB_ROW_STATES } from "../kb-dox";
import ModelRolesChapter from "../model-roles";
import WelcomeChapter from "../welcome";

const LANGS = { en, hu, "zh-CN": zhCN } as const satisfies Record<string, Catalog>;
type LangId = keyof typeof LANGS;

let h: Harness;

beforeEach(() => {
  h = installHarness();
  registerCatalog("hu", hu);
  registerCatalog("zh-CN", zhCN);
});

afterEach(() => {
  setHomeClient(null);
  resetCatalogs();
});

function show(Chapter: ComponentType, lang: LangId = "en", status = mockStatus(true)) {
  if (lang !== "en") h.emit({ type: "lang", payload: { lang } });
  h.emit({ type: "status", payload: status });
  return render(<Chapter />);
}

const bodyText = () => document.body.textContent ?? "";

describe("Welcome & anatomy", () => {
  it("lists all twelve parts A–L in order, with the translated name, in every language", () => {
    for (const lang of Object.keys(LANGS) as LangId[]) {
      const { unmount } = show(WelcomeChapter, lang);
      const items = [...document.querySelectorAll<HTMLElement>("[data-part]")];
      expect(items.map((i) => i.dataset.part), lang).toEqual(ANATOMY_PARTS.map((p) => p.id));
      expect(ANATOMY_PARTS.map((p) => p.letter).join("")).toBe("ABCDEFGHIJKL");
      for (const p of ANATOMY_PARTS) {
        const li = document.querySelector<HTMLElement>(`[data-part="${p.id}"]`);
        expect(li?.textContent, `${lang} ${p.id}`).toContain(p.letter);
        expect(li?.textContent, `${lang} ${p.id}`).toContain(LANGS[lang][`anatomy.part.${p.letter}.name`]);
      }
      unmount();
    }
  });

  it("names the parts the spec lists (English)", () => {
    show(WelcomeChapter);
    for (const part of ["header bar", "filter bar", "add actions", "folder groups", "directory card", "session card", "session header", "header context ring", "transcript", "editor rail", "composer status strip", "composer"]) {
      expect(bodyText()).toContain(part);
    }
  });

  it("renders the desktop and mobile figures as shots", () => {
    show(WelcomeChapter);
    const ids = [...document.querySelectorAll<HTMLElement>("[data-shot]")].map((e) => e.dataset.shot);
    expect(ids).toEqual(["anatomy", "anatomy-mobile"]);
  });

  it("links to every visible chapter, hides remote until safe, and marks finished steps", () => {
    const { unmount } = show(WelcomeChapter, "en", { ...mockStatus(false), providersConnected: 0, roles: {} });
    const hrefs = () => [...document.querySelectorAll(".toc-list a")].map((a) => a.getAttribute("href"));
    expect(hrefs()).toContain("#/connect-provider");
    expect(hrefs()).not.toContain("#/remote");
    expect(document.querySelector(".done-mark")).toBeNull();
    unmount();
    show(WelcomeChapter, "en", { ...mockStatus(true), providersConnected: 2, roles: { coding: "a/b" } });
    expect(hrefs()).toContain("#/remote");
    expect(document.querySelectorAll(".done-mark")).toHaveLength(2);
  });
});

describe("Connect a provider", () => {
  it("explains OAuth vs API key, custom endpoint and what connected means", () => {
    show(ConnectProviderChapter);
    for (const needle of ["Subscriptions", "API keys", "OPENAI_API_KEY", "Custom endpoint", "connected"]) expect(bodyText()).toContain(needle);
    expect(document.querySelector('[data-specimen="provider-list"][data-fixture="connected"]')).not.toBeNull();
    expect(screen.getByTestId("providers-connected").textContent).toContain(String(mockStatus(true).providersConnected));
  });

  it("opens Providers through the bridge and links to the Providers settings page", () => {
    show(ConnectProviderChapter);
    fireEvent.click(screen.getByRole("button", { name: en["provider.open"] }));
    expect(h.sent.at(-1)).toMatchObject({ type: "openDialog", payload: { id: "providers-add" } });
    fireEvent.click(screen.getByRole("link", { name: en["provider.link"] }));
    expect(h.sent.at(-1)).toMatchObject({ type: "navigate", payload: { to: "/settings/providers" } });
  });
});

describe("Model roles", () => {
  it("has one card per role, in order, with type, size, thinking and requirement", () => {
    show(ModelRolesChapter);
    const rows = [...document.querySelectorAll<HTMLElement>("tr[data-role]")].slice(0, ROLE_NAMES.length);
    expect(rows.map((r) => r.dataset.role)).toEqual([...ROLE_NAMES]);
    for (const role of ROLE_NAMES) {
      const row = document.querySelector<HTMLElement>(`tr[data-role="${role}"]`);
      const hint = ROLE_HINTS[role];
      expect(row?.textContent).toContain(`@${role}`);
      expect(row?.textContent).toContain(en[`roles.type.${hint.type}`]);
      expect(row?.textContent).toContain(hint.size);
      expect(row?.textContent).toContain(hint.thinking);
    }
    expect(document.querySelector('tr[data-role="vision"]')?.textContent).toContain(en["roles.requires.image"]);
  });

  it("defines size classes L, M, S with cost bands", () => {
    show(ModelRolesChapter);
    expect(bodyText()).toContain("frontier");
    expect(bodyText()).toContain("mid");
    expect(bodyText()).toContain("small / flash");
    expect(bodyText()).toContain("$20 and up");
  });

  it("shows cheap and default only as custom-role examples, never as a role card", () => {
    show(ModelRolesChapter);
    expect(document.querySelector('[data-role="cheap"]')).toBeNull();
    expect(document.querySelector('[data-role="default"]')).toBeNull();
    expect(bodyText()).toContain("cheap");
    expect(bodyText()).toContain("default");
    expect(bodyText()).toContain("not built in");
    expect(bodyText()).toContain("Roles are free-form names");
  });

  it("renders the model-roles specimen and links to the real settings page", () => {
    show(ModelRolesChapter);
    expect(document.querySelector('[data-specimen="model-roles"][data-fixture="assigned"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("link", { name: en["roles.link"] }));
    expect(h.sent.at(-1)).toMatchObject({ type: "navigate", payload: { to: "/settings/default-model" } });
  });

  it("previews the selected preset from the status models and switches on click", () => {
    const status = mockStatus(true);
    show(ModelRolesChapter, "en", status);
    expect(screen.getByRole("radio", { name: /Balanced/ })).toHaveProperty("checked", true);
    const cell = (role: string) => document.querySelector(`[data-testid="preset-preview"] tr[data-role="${role}"] td code`)?.textContent;
    expect(cell("coding")).toBe(resolvePreset("balanced", status.models).roles.coding);
    fireEvent.click(screen.getByRole("radio", { name: /Quality/ }));
    expect(cell("coding")).toBe(resolvePreset("quality", status.models).roles.coding);
  });

  it("Scenario: Apply only prefills: one applyRolePreset, no other message", () => {
    const status = mockStatus(true);
    show(ModelRolesChapter, "en", status);
    h.sent.length = 0;
    fireEvent.click(screen.getByRole("button", { name: en["roles.presets.apply"] }));
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toEqual({ type: "applyRolePreset", payload: { roles: resolvePreset("balanced", status.models).roles } });
    expect(bodyText()).toContain("Nothing changes");
  });

  it("without models there is nothing to apply and the chapter points at connecting a provider", () => {
    show(ModelRolesChapter, "en", { ...mockStatus(true), models: [] });
    const apply = screen.getByRole("button", { name: en["roles.presets.apply"] }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    expect(screen.getByRole("link", { name: en["roles.presets.connect"] })).toBeTruthy();
    h.sent.length = 0;
    fireEvent.click(apply);
    expect(h.sent).toHaveLength(0);
  });

  it("hands the proposal over after a live status change", () => {
    show(ModelRolesChapter, "en", { ...mockStatus(true), models: [] });
    expect((screen.getByRole("button", { name: en["roles.presets.apply"] }) as HTMLButtonElement).disabled).toBe(true);
    h.emit({ type: "status", payload: mockStatus(true) });
    expect((screen.getByRole("button", { name: en["roles.presets.apply"] }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("Start your first project", () => {
  const SPEC_ORDER = ["profile", "stack", "dox", "openspec", "preview", "overwrite", "disciplines", "dox-describe"];

  it("asks every question of the spec, in the spec's order", () => {
    show(FirstProjectChapter);
    const order = [...document.querySelectorAll<HTMLElement>("[data-question]")].map((q) => q.dataset.question as string);
    expect(order).toEqual(INIT_QUESTIONS.map((q) => q.id));
    expect(order.filter((id) => SPEC_ORDER.includes(id))).toEqual(SPEC_ORDER);
  });

  it("every question states what it writes, in every language", () => {
    for (const lang of Object.keys(LANGS) as LangId[]) {
      const { unmount } = show(FirstProjectChapter, lang);
      for (const q of INIT_QUESTIONS) {
        const article = document.querySelector<HTMLElement>(`[data-question="${q.id}"]`);
        expect(article?.textContent, `${lang} ${q.id}`).toContain(LANGS[lang]["init.q.writes"]);
        expect((LANGS[lang][`init.q.${q.id}.writes`] ?? "").length, `${lang} ${q.id}`).toBeGreaterThan(10);
      }
      unmount();
    }
  });

  it("Scenario: the discipline-skills question discloses the global write (all projects)", () => {
    show(FirstProjectChapter);
    const article = document.querySelector<HTMLElement>('[data-question="disciplines"]') as HTMLElement;
    expect(article.textContent).toContain("~/.pi/agent/settings.json");
    expect(article.textContent).toMatch(/all projects on this machine/);
    const warn = article.querySelector(".callout-warn");
    expect(warn?.textContent).toContain("~/.pi/agent/settings.json");
    expect(warn?.textContent).toContain("all projects");
  });

  it("keeps the global-write path verbatim in every language", () => {
    for (const lang of Object.keys(LANGS) as LangId[]) {
      expect(LANGS[lang]["init.q.disciplines.warn"], lang).toContain("`~/.pi/agent/settings.json`");
      expect(LANGS[lang]["init.q.disciplines.writes"], lang).toContain("`~/.pi/agent/settings.json`");
    }
  });

  it("covers Add Folder → New folder → select, Initialize, and uses the ask-user specimens", () => {
    show(FirstProjectChapter);
    for (const needle of ["Add Folder", "New folder", "Add folders", "Initialize", "/skill:project-init"]) expect(bodyText()).toContain(needle);
    const shots = [...document.querySelectorAll<HTMLElement>("[data-shot]")].map((e) => e.dataset.shot);
    expect(shots).toEqual(["add-folder-dialog", "directory-card"]);
    const fixtures = [...document.querySelectorAll<HTMLElement>('[data-specimen="ask-user"]')].map((e) => e.dataset.fixture);
    expect(fixtures).toEqual(INIT_QUESTIONS.flatMap((q) => (q.specimen ? [q.specimen] : [])));
    fireEvent.click(screen.getByRole("button", { name: en["init.add.open"] }));
    expect(h.sent.at(-1)).toMatchObject({ type: "openDialog", payload: { id: "pin" } });
  });

  it("references Anatomy parts through the shared letter map", () => {
    show(FirstProjectChapter);
    const refs = [...document.querySelectorAll(".part-ref .part-letter")].map((e) => e.textContent);
    expect(refs).toEqual(["C", "D", "E"]);
  });
});

describe("Knowledge base & DOX", () => {
  it("covers layers, knowledge_base.json, the KB page route, kb dox init, dox-describe, discipline and doctrine switches", () => {
    show(KbDoxChapter);
    for (const needle of ["knowledge_base.json", "/folder/:cwd/kb", "kb dox init", "dox-describe", "AGENTS.md", "kb_search", "Read:", "Write:", "inject", "write"]) {
      expect(bodyText(), needle).toContain(needle);
    }
    expect(bodyText()).toContain('"doctrine"');
  });

  it("shows every KB row state and the KB settings page as specimens", () => {
    show(KbDoxChapter);
    const rows = [...document.querySelectorAll<HTMLElement>('[data-specimen="kb-row"]')].map((e) => e.dataset.fixture);
    expect(rows).toEqual([...KB_ROW_STATES]);
    expect(document.querySelector('[data-specimen="kb-settings"][data-fixture="configured"]')).not.toBeNull();
  });

  it("keeps the commands and paths verbatim in every language", () => {
    for (const lang of Object.keys(LANGS) as LangId[]) {
      const text = [LANGS[lang]["kb.page.body"], LANGS[lang]["kb.init.body"], LANGS[lang]["kb.init.describe"], LANGS[lang]["kb.config.body"]].join(" ");
      for (const token of ["/folder/:cwd/kb", "kb dox init", "--dry-run", "dox-describe", ".pi/dashboard/knowledge_base.json"]) expect(text, `${lang} ${token}`).toContain(token);
    }
  });
});
