import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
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
import { visibleChapterIds } from "../chapter-ids";
import ChatChapter, { SESSION_CARD_STATES } from "../chat";
import ConnectProviderChapter from "../connect-provider";
import EverydayChapter, { EVERYDAY_SECTIONS } from "../everyday";
import ExtensionsChapter from "../extensions";
import FirstProjectChapter, { INIT_QUESTIONS } from "../first-project";
import KbDoxChapter, { KB_ROW_STATES } from "../kb-dox";
import { PluginGate } from "../kit";
import ModelRolesChapter from "../model-roles";
import RemoteChapter, { REMOTE_STEPS } from "../remote";
import TroubleshootingChapter, { FAQ_QUESTIONS } from "../troubleshooting";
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

const statusWith = (plugins: Record<string, boolean>, patch: Partial<ReturnType<typeof mockStatus>> = {}) => ({ ...mockStatus(true), ...patch, plugins });
const repoRoot = path.resolve(__dirname, "../../../../..");
const specimens = () => [...document.querySelectorAll<HTMLElement>("[data-specimen]")].map((e) => `${e.dataset.specimen}:${e.dataset.fixture}`);
const shots = () => [...document.querySelectorAll<HTMLElement>("[data-shot]")].map((e) => e.dataset.shot);

describe("Plugin gate (3.13)", () => {
  const Probe = () => (
    <PluginGate id="goal">
      <p data-testid="figure">figure</p>
    </PluginGate>
  );

  it("renders its children when the plugin is enabled", () => {
    show(Probe, "en", statusWith({ goal: true }));
    expect(screen.queryByTestId("figure")).not.toBeNull();
    expect(document.querySelector("[data-plugin-gate]")).toBeNull();
  });

  it("Scenario: plugin disabled → an enable notice linking to Settings ▸ Add-ons replaces the figure", () => {
    show(Probe, "en", statusWith({ goal: false }));
    expect(screen.queryByTestId("figure")).toBeNull();
    const notice = document.querySelector<HTMLElement>('[data-plugin-gate="goal"]');
    expect(notice?.textContent).toContain("Goal");
    fireEvent.click(screen.getByRole("link", { name: en["gate.link"] }));
    expect(h.sent.at(-1)).toMatchObject({ type: "navigate", payload: { to: "/settings/add-ons" } });
  });

  it("treats a plugin missing from the snapshot as off", () => {
    show(Probe, "en", statusWith({}));
    expect(document.querySelector('[data-plugin-gate="goal"]')).not.toBeNull();
  });

  it("shows the figure while no status snapshot has arrived (unknown is not off)", () => {
    render(<Probe />);
    expect(screen.queryByTestId("figure")).not.toBeNull();
  });

  it("renders the notice in every language", () => {
    for (const lang of Object.keys(LANGS) as LangId[]) {
      const { unmount } = show(Probe, lang, statusWith({ goal: false }));
      expect(screen.getByRole("link", { name: LANGS[lang]["gate.link"] }), lang).toBeTruthy();
      unmount();
    }
  });
});

describe("Chat & controlling agents", () => {
  it("covers start, prompt prefixes, steer vs queue, the stop ladder, header, cards and needs-you", () => {
    show(ChatChapter);
    expect(document.querySelectorAll("h1")).toHaveLength(1);
    for (const needle of ["New Session", "/new", "!!", "Steer", "Queue", "Alt+Enter", "Stop", "after turn", "Force Stop", "Resume", "Fork", "Reload transcript", "/compact", "Needs you", "Allow once", "Allow always"]) {
      expect(bodyText(), needle).toContain(needle);
    }
  });

  it("shows the composer idle + streaming, the four session-card states and an ask_user card as specimens", () => {
    show(ChatChapter);
    expect(specimens()).toEqual(["composer:idle", "composer:streaming", ...SESSION_CARD_STATES.map((s) => `session-card:${s}`), "ask-user:profile"]);
    expect(SESSION_CARD_STATES).toEqual(["idle", "working", "unread", "ended"]);
  });

  it("uses shots for the composer status strip and the session header", () => {
    show(ChatChapter);
    expect(shots()).toEqual(["composer-status", "session-header"]);
  });

  it("references Anatomy parts through the shared letter map", () => {
    show(ChatChapter);
    expect([...document.querySelectorAll(".part-ref .part-letter")].map((e) => e.textContent)).toEqual(["D", "L", "K", "G", "H", "F"]);
  });

  it("links to Folder access", () => {
    show(ChatChapter);
    fireEvent.click(screen.getByRole("link", { name: en["chat.needs.link"] }));
    expect(h.sent.at(-1)).toMatchObject({ type: "navigate", payload: { to: "/settings/folder-access" } });
  });

  it("keeps the commands and keys verbatim in every language", () => {
    for (const lang of Object.keys(LANGS) as LangId[]) {
      const text = [LANGS[lang]["chat.start.body"], LANGS[lang]["chat.prompt.bang"], LANGS[lang]["chat.busy.queue"], LANGS[lang]["chat.header.ring"]].join(" ");
      for (const token of ["/new", "!git status", "!!", "Alt+Enter", "/compact"]) expect(text, `${lang} ${token}`).toContain(token);
    }
  });
});

describe("Extensions & plugins", () => {
  it("explains where add-ons live, how to install and links to Settings ▸ Add-ons", () => {
    show(ExtensionsChapter);
    expect(document.querySelectorAll("h1")).toHaveLength(1);
    for (const needle of ["Installed", "Browse", "Needs attention", "npm:@scope/package", "pi install npm:@blackbelt-technology/pi-dashboard-eng-disciplines", "Directory Settings", "~/.pi/agent/mcp.json", ".pi/mcp.json"]) {
      expect(bodyText(), needle).toContain(needle);
    }
    fireEvent.click(screen.getByRole("link", { name: en["ext.where.link"] }));
    expect(h.sent.at(-1)).toMatchObject({ type: "navigate", payload: { to: "/settings/add-ons" } });
  });

  it("lists plugins with their live on/off state from the status snapshot", () => {
    show(ExtensionsChapter, "en", statusWith({ goal: true, flows: false }));
    const state = (id: string) => document.querySelector<HTMLElement>(`[data-plugin="${id}"]`)?.dataset.state;
    expect(state("goal")).toBe("on");
    expect(state("flows")).toBe("off");
    expect(state("automation")).toBe("off");
  });

  it("MCP: the settings link needs the mcp-client plugin; otherwise an enable notice", () => {
    const { unmount } = show(ExtensionsChapter, "en", statusWith({ "mcp-client": false }));
    expect(document.querySelector('[data-plugin-gate="mcp-client"]')).not.toBeNull();
    expect(screen.queryByRole("link", { name: en["ext.mcp.link"] })).toBeNull();
    unmount();
    show(ExtensionsChapter, "en", statusWith({ "mcp-client": true }));
    fireEvent.click(screen.getByRole("link", { name: en["ext.mcp.link"] }));
    expect(h.sent.at(-1)).toMatchObject({ type: "navigate", payload: { to: "/settings/plugins/mcp-client" } });
  });

  it("points at the real plugin-authoring skill and docs, verbatim in every language", () => {
    for (const lang of Object.keys(LANGS) as LangId[]) {
      const own = [LANGS[lang]["ext.own.body"], LANGS[lang]["ext.own.modes"], LANGS[lang]["ext.own.docs"]].join(" ");
      for (const token of ["dashboard-plugin-scaffold", "@blackbelt-technology/pi-dashboard-plugin-skill", "pi-dashboard-plugin", "docs/publishing-plugins.md", "docs/runtime-plugin-clients.md", "docs/plugin-seams.md"]) {
        expect(own, `${lang} ${token}`).toContain(token);
      }
    }
    for (const doc of ["publishing-plugins.md", "runtime-plugin-clients.md", "plugin-seams.md"]) expect(existsSync(path.join(repoRoot, "docs", doc)), doc).toBe(true);
    expect(existsSync(path.join(repoRoot, "packages/dashboard-plugin-skill/.pi/skills/dashboard-plugin-scaffold/SKILL.md"))).toBe(true);
  });
});

describe("Everyday features", () => {
  const allOn = statusWith({ goal: true, flows: true, automation: true });
  const section = (id: string) => document.querySelector<HTMLElement>(`[data-section="${id}"]`) as HTMLElement;

  it("has the eight sections of the spec, in order", () => {
    show(EverydayChapter, "en", allOn);
    expect([...document.querySelectorAll<HTMLElement>("[data-section]")].map((e) => e.dataset.section)).toEqual([...EVERYDAY_SECTIONS]);
    expect(EVERYDAY_SECTIONS).toEqual(["editor", "terminal", "preview", "git", "automations", "goals", "flows", "openspec"]);
  });

  it("Scenario: goals plugin disabled → the Goals section shows an enable notice instead of its figure", () => {
    show(EverydayChapter, "en", statusWith({ goal: false, flows: true, automation: true }));
    const goals = section("goals");
    expect(goals.querySelector('[data-plugin-gate="goal"]')).not.toBeNull();
    expect(goals.querySelector("[data-shot]")).toBeNull();
    expect(goals.textContent).toContain(en["gate.link"]);
    expect(section("automations").querySelector('[data-shot="automations-board"]')).not.toBeNull();
    fireEvent.click(goals.querySelector("a") as HTMLElement);
    expect(h.sent.at(-1)).toMatchObject({ type: "navigate", payload: { to: "/settings/add-ons" } });
  });

  it("each plugin-gated section is gated by the plugin its shot needs", () => {
    show(EverydayChapter, "en", statusWith({}));
    const gates = (id: string) => section(id).querySelector("[data-plugin-gate]")?.getAttribute("data-plugin-gate");
    expect(gates("automations")).toBe("automation");
    expect(gates("goals")).toBe("goal");
    expect(gates("flows")).toBe("flows");
    expect(document.querySelectorAll("[data-plugin-gate]")).toHaveLength(3);
    for (const id of ["editor", "terminal", "preview", "git", "openspec"]) expect(section(id).querySelector("[data-plugin-gate]"), id).toBeNull();
  });

  it("with the plugins on, every figure shows", () => {
    show(EverydayChapter, "en", allOn);
    expect(shots()).toEqual(["editor-rail", "automations-board", "goals-board", "flow-dashboard", "openspec-board"]);
    expect(document.querySelectorAll("[data-plugin-gate]")).toHaveLength(0);
  });

  it("covers the verbatim names of the real UI", () => {
    show(EverydayChapter, "en", allOn);
    for (const needle of ["Switch Branch", "Stash & Switch", "New Worktree", "Fork to new branch", "Check out existing branch", "From a pull request", "Open PR", "Check and embed", "core.prompt", "core.skill", "Max turns", "Edit mode", "pi-flows", "Dependencies…", "Explore", "Propose"]) {
      expect(bodyText(), needle).toContain(needle);
    }
  });

  it("keeps paths verbatim in every language", () => {
    for (const lang of Object.keys(LANGS) as LangId[]) {
      expect(LANGS[lang]["daily.auto.body"], lang).toContain(".pi/automation/<name>/automation.yaml");
      expect(LANGS[lang]["daily.auto.body"], lang).toContain("~/.pi/automation/<name>/");
      expect(LANGS[lang]["daily.flows.body"], lang).toContain("`pi-flows`");
    }
  });
});

describe("Use it from anywhere", () => {
  const section = (id: string) => document.querySelector<HTMLElement>(`[data-section="${id}"]`) as HTMLElement;

  it("is hidden unless the status snapshot reports features.remoteAccessSafe", () => {
    expect(visibleChapterIds(mockStatus(false))).not.toContain("remote");
    expect(visibleChapterIds(null)).not.toContain("remote");
    expect(visibleChapterIds(mockStatus(true))).toContain("remote");
  });

  it("walks choose a path → zrok → reserve → safety → QR → no camera → devices, in order", () => {
    show(RemoteChapter);
    expect([...document.querySelectorAll<HTMLElement>("[data-section]")].map((e) => e.dataset.section)).toEqual([...REMOTE_STEPS]);
    expect(REMOTE_STEPS).toEqual(["path", "zrok", "reserve", "safety", "qr", "nocam", "devices"]);
    for (const needle of ["Same network (LAN)", "Private mesh", "Public address", "Allow devices on my network", "Share over the internet", "Let a phone or laptop in"]) expect(bodyText(), needle).toContain(needle);
  });

  it("Scenario: loopback trust warning renders only when trustedHasLoopback is true", () => {
    const { unmount } = show(RemoteChapter, "en", { ...mockStatus(true), trustedHasLoopback: true });
    const warn = document.querySelector<HTMLElement>('[data-safety="loopback-warning"]');
    expect(warn?.querySelector(".callout-warn")).not.toBeNull();
    expect(warn?.textContent).toContain("loopback entry must be removed before exposing a public URL");
    expect(document.querySelector('[data-safety="loopback-ok"]')).toBeNull();
    unmount();
    show(RemoteChapter, "en", { ...mockStatus(true), trustedHasLoopback: false });
    expect(document.querySelector('[data-safety="loopback-warning"]')).toBeNull();
    expect(document.querySelector('[data-safety="loopback-ok"]')?.textContent).toContain(en["remote.safety.loopback.ok"]);
    expect(bodyText()).not.toContain("loopback entry must be removed");
  });

  it("the loopback warning keeps its addresses and config keys verbatim in every language", () => {
    for (const lang of Object.keys(LANGS) as LangId[]) {
      for (const token of ["`127.0.0.1`", "`::1`", "`trustedNetworks`", "`auth.bypassHosts`", "`~/.pi/dashboard/config.json`"]) expect(LANGS[lang]["remote.safety.loopback.warn"], `${lang} ${token}`).toContain(token);
    }
  });

  it("zrok: install commands per OS, enable, reserved name and the link shape verbatim", () => {
    show(RemoteChapter);
    const zrok = section("zrok").textContent ?? "";
    for (const needle of ["brew install zrok", "curl -sSf https://get.openziti.io/install.bash | sudo bash -s zrok", "github.com/openziti/zrok/releases/latest", "zrok enable <token>", "~/.zrok2/environment.json"]) expect(zrok, needle).toContain(needle);
    const reserve = section("reserve").textContent ?? "";
    for (const needle of ["Reserved URL name", "shares.zrok.io", "Release reserved URL"]) expect(reserve, needle).toContain(needle);
  });

  it("QR pairing: typed compare-code approval, pairing-requests specimen and the pairing-dialog shot", () => {
    show(RemoteChapter);
    const qr = section("qr");
    expect(qr.querySelector('[data-specimen="pairing-requests"][data-fixture="qr-link"]')).not.toBeNull();
    expect(qr.querySelector('[data-shot="pairing-dialog"]')).not.toBeNull();
    expect(specimens().filter((s) => s.startsWith("pairing-requests"))).toHaveLength(1);
    expect(qr.textContent).toContain("8-digit");
    expect(qr.textContent).toContain("Type the code shown on the phone");
    expect(qr.textContent).toContain("There is no one-click approve");
    for (const cmd of ["pi-dashboard pair list", "pi-dashboard pair approve [<pendingId>]", "pi-dashboard pair deny <pendingId>", "pi-dashboard open"]) expect(qr.textContent, cmd).toContain(cmd);
  });

  it("pairing without a camera: the copy link equals the QR deep link, in every language", () => {
    show(RemoteChapter);
    expect(section("nocam").textContent).toContain("https://<endpoint>/pair#pi:pair:v1.");
    for (const lang of Object.keys(LANGS) as LangId[]) {
      expect(LANGS[lang]["remote.nocam.body"], lang).toContain("`https://<endpoint>/pair#pi:pair:v1.…`");
      expect(LANGS[lang]["remote.nocam.lan"], lang).toContain("`http://<lan-ip>:<port>/pair?request`");
    }
  });

  it("shows the live tunnel and paired-device status and links to the real settings pages", () => {
    show(RemoteChapter, "en", { ...mockStatus(true), tunnel: { status: "active", provider: "zrok" }, pairedDevices: 3 });
    expect(screen.getByTestId("remote-live").textContent).toBe("Right now: tunnel active, paired devices: 3.");
    fireEvent.click(screen.getByRole("link", { name: en["remote.link"] }));
    expect(h.sent.at(-1)).toMatchObject({ type: "navigate", payload: { to: "/settings/remote-access" } });
    fireEvent.click(screen.getAllByRole("link", { name: en["remote.devices.link"] })[0] as HTMLElement);
    expect(h.sent.at(-1)).toMatchObject({ type: "navigate", payload: { to: "/settings/devices" } });
  });

  it("manages paired devices: rename, unpair (access ends at once)", () => {
    show(RemoteChapter);
    expect(section("devices").textContent).toContain("Rename");
    expect(section("devices").textContent).toContain("Unpair");
    expect(section("devices").textContent).toContain("loses access right away");
  });
});

describe("Troubleshooting", () => {
  it("Refresh screenshots / Reset to shipped send the first-party bridge verb (reset only on the second)", () => {
    show(TroubleshootingChapter);
    fireEvent.click(screen.getByRole("button", { name: en["trouble.shots.refresh"] }));
    expect(h.sent.at(-1)).toMatchObject({ type: "refreshShots" });
    expect(h.sent.at(-1)).not.toHaveProperty("payload");
    fireEvent.click(screen.getByRole("button", { name: en["trouble.shots.reset"] }));
    expect(h.sent.at(-1)).toMatchObject({ type: "refreshShots", payload: { reset: true } });
  });

  it("covers the health endpoint, the doctor surfaces and the daemon commands verbatim", () => {
    show(TroubleshootingChapter);
    expect(document.querySelectorAll("h1")).toHaveLength(1);
    for (const needle of ["curl -s http://localhost:8000/api/health | jq", "pi-dashboard status", "~/.pi/dashboard/server.log", "/api/doctor", "Help ▸ Doctor", "doctor", "diagnose the dashboard", "pi-dashboard open", "pi-dashboard pair approve"]) {
      expect(bodyText(), needle).toContain(needle);
    }
  });

  it("does not invent a `pi-dashboard doctor` command", () => {
    show(TroubleshootingChapter);
    expect(bodyText()).not.toContain("pi-dashboard doctor");
  });

  it("lists FAQ questions that really exist in docs/faq.md", () => {
    show(TroubleshootingChapter);
    const faq = readFileSync(path.join(repoRoot, "docs/faq.md"), "utf8");
    expect(FAQ_QUESTIONS.length).toBeGreaterThanOrEqual(6);
    for (const q of FAQ_QUESTIONS) {
      expect(faq, q).toContain(`## ${q}`);
      expect(bodyText(), q).toContain(q);
    }
  });

  it("has one row per symptom with a fix, in every language", () => {
    for (const lang of Object.keys(LANGS) as LangId[]) {
      const { unmount } = show(TroubleshootingChapter, lang);
      const rows = [...document.querySelectorAll<HTMLElement>("tr[data-symptom]")];
      expect(rows.length, lang).toBeGreaterThanOrEqual(6);
      for (const r of rows) expect(r.querySelectorAll("td")).toHaveLength(2);
      unmount();
    }
  });

  it("links to Settings ▸ Developer (diagnostics) and Settings ▸ Add-ons", () => {
    show(TroubleshootingChapter);
    fireEvent.click(screen.getByRole("link", { name: en["trouble.doctor.link"] }));
    expect(h.sent.at(-1)).toMatchObject({ type: "navigate", payload: { to: "/settings/developer" } });
    fireEvent.click(screen.getByRole("link", { name: en["trouble.sym.link"] }));
    expect(h.sent.at(-1)).toMatchObject({ type: "navigate", payload: { to: "/settings/add-ons" } });
  });
});
