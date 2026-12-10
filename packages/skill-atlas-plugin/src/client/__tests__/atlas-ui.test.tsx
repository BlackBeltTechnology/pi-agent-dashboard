/**
 * Skill-atlas client UI. test-plan #E26 #E27 #E28 #E30 #F6 #F7 #F10 #X9 #X10
 * #X11 + folder menu registration. Harness: stub shell context from
 * packages/kb-plugin/src/client/__tests__/FolderKbSection.test.tsx; fetch mocked.
 * The timed copy of the pathological-slashes case lives in `atlas-ui.budget.test.tsx`.
 * See change: add-skill-atlas-screen; migrate-budget-assertions (B-atlas-01).
 */
import { createFolderMenuStore, FolderMenuProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AtlasSummary } from "../AtlasSummary.js";
import { FolderAtlasMenu } from "../claims.js";
import SkillAtlasPage from "../SkillAtlasPage.js";
import { broadcast, mockFetch, node, okGraph, Probe, ref, response, star, useAtlasHarness } from "./helpers/atlas-ui-harness.js";

const { Shell, ws } = useAtlasHarness();

describe("AtlasSummary", () => {
  it("is one compact row: counts + scope, refresh, one Open atlas; no legend, chips or badge (#H7)", async () => {
    const skills = Array.from({ length: 51 }, (_, i) => node(`skill-${String(i).padStart(2, "0")}`, 1));
    const links = skills.flatMap((sk, i) => [1, 2, 3, 4].map((k) => ref(sk.id, skills[(i + k) % 51].id))).slice(0, 167);
    const f = okGraph(response(skills, links));
    render(<Shell><AtlasSummary scope="global" /></Shell>);
    const row = await screen.findByTestId("skill-atlas-summary");
    expect(row.textContent).toContain("Every skill pi loads, as a relation graph");
    expect(row.textContent).toContain("51 skills · 167 links · global");
    expect(within(row).getAllByRole("button", { name: /Open atlas/ })).toHaveLength(1);
    expect(within(row).getByRole("button", { name: /Open atlas/ }).textContent).toBe("Open atlas →");
    expect(screen.queryByTestId("skill-atlas-legend")).toBeNull();
    expect(screen.queryAllByTestId(/^skill-atlas-hub-/)).toHaveLength(0);
    expect(screen.queryByTestId("skill-atlas-scope")).toBeNull();
    expect(row.textContent).not.toContain("Most connected");
    const before = f.mock.calls.length;
    fireEvent.click(within(row).getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(f.mock.calls.length).toBeGreaterThan(before));
  });

  it("renders nothing for an empty scope (#E30)", async () => {
    const f = okGraph(response([], []));
    const { container } = render(<Shell><AtlasSummary scope="global" /></Shell>);
    await waitFor(() => expect(f).toHaveBeenCalled());
    await waitFor(() => expect(container.querySelector("[data-testid^='skill-atlas-summary']")).toBeNull());
    // Tells the host to collapse its section title (spec: Empty scope renders nothing).
    await waitFor(() => expect(container.querySelector("[data-section-empty]")).not.toBeNull());
  });

  it("degraded scan shows a warning (#X9)", async () => {
    okGraph(response([node("aaaa-a", 1), node("aaaa-b", 1)], [ref("aaaa-a", "aaaa-b")], { degraded: true }));
    render(<Shell><AtlasSummary scope="project" cwd="/repo" /></Shell>);
    expect(await screen.findByTestId("skill-atlas-degraded")).toBeTruthy();
  });

  it("failed request shows an alert; Retry recovers (#X10)", async () => {
    let fail = true;
    mockFetch(() => (fail ? { status: 500, body: { success: false, error: "boom" } } : { body: { success: true, data: star() } }));
    render(<Shell><AtlasSummary scope="project" cwd="/repo" /></Shell>);
    const err = await screen.findByTestId("skill-atlas-summary-error");
    expect(within(err).getByRole("alert").textContent).toContain("boom");
    fail = false;
    fireEvent.click(within(err).getByRole("button"));
    expect(await screen.findByTestId("skill-atlas-summary")).toBeTruthy();
  });
});

describe("SkillAtlasPage", () => {
  it("shows the relation legend and exactly five most-connected chips, descending (#H7)", async () => {
    okGraph(star());
    render(<Shell path="/atlas"><SkillAtlasPage scope="global" onBack={() => {}} /></Shell>);
    const legend = await screen.findByTestId("skill-atlas-legend");
    const entries = within(legend).getAllByRole("listitem");
    expect(entries).toHaveLength(3);
    expect(entries[0].textContent).toContain("6");
    expect(entries[1].textContent).toContain("0");
    const chips = screen.getAllByTestId(/^skill-atlas-hub-/);
    expect(chips).toHaveLength(5);
    expect(chips[0].getAttribute("data-testid")).toBe("skill-atlas-hub-plan-proposal");
    const degrees = chips.map((c) => Number(c.textContent?.match(/(\d+)\s*$/)?.[1]));
    expect(degrees).toEqual([...degrees].sort((x, y) => y - x));
    fireEvent.click(chips[0]);
    fireEvent.click(screen.getByRole("tab", { name: "Cards" }));
    expect((await screen.findByTestId("skill-atlas-showing")).textContent).toContain("Showing 6 of 91");
  });

  it("1-hop focus hides cards and shows 'Showing 6 of 91' (#E27)", async () => {
    okGraph(star());
    render(<Shell path="/folder/x/atlas?sel=plan-proposal&hops=1"><SkillAtlasPage scope="project" cwd="/repo" onBack={() => {}} /></Shell>);
    await screen.findByTestId("skill-atlas-graph");
    fireEvent.click(screen.getByRole("tab", { name: "Cards" }));
    const cards = await screen.findByTestId("skill-atlas-cards");
    expect(within(cards).getAllByRole("button", { pressed: false }).length + within(cards).getAllByRole("button", { pressed: true }).length).toBe(6);
    expect(screen.getByTestId("skill-atlas-showing").textContent).toContain("Showing 6 of 91");
    fireEvent.click(within(screen.getByTestId("skill-atlas-showing")).getByRole("button"));
    expect(within(screen.getByTestId("skill-atlas-cards")).getAllByRole("button").length).toBe(91);
  });

  it("mutual reference shows once, marked ↔ (#E26)", async () => {
    okGraph(star());
    render(<Shell path="/folder/x/atlas?sel=plan-proposal"><SkillAtlasPage scope="project" cwd="/repo" onBack={() => {}} /></Shell>);
    const row = await screen.findByTestId("skill-atlas-neighbour-ship-it");
    expect(row.textContent).toContain("↔");
    expect(screen.getAllByTestId("skill-atlas-neighbour-ship-it")).toHaveLength(1);
  });

  it("above 300 skills the Graph tab is disabled and Cards list all (#E28)", async () => {
    const many = Array.from({ length: 301 }, (_, i) => node(`s-${String(i).padStart(3, "0")}`, 0, { origin: "global" }));
    okGraph(response(many, []));
    render(<Shell><SkillAtlasPage scope="global" onBack={() => {}} /></Shell>);
    expect(await screen.findByTestId("skill-atlas-too-many")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Graph" }).getAttribute("aria-disabled")).toBe("true");
    expect(within(screen.getByTestId("skill-atlas-cards")).getAllByRole("button")).toHaveLength(301);
  });

  it("300 skills keeps the Graph tab enabled (#E28)", async () => {
    const many = Array.from({ length: 300 }, (_, i) => node(`s-${String(i).padStart(3, "0")}`, 0, { origin: "global" }));
    okGraph(response(many, []));
    render(<Shell><SkillAtlasPage scope="global" onBack={() => {}} /></Shell>);
    await screen.findByTestId("skill-atlas-graph");
    expect(screen.getByRole("tab", { name: "Graph" }).getAttribute("aria-disabled")).toBeNull();
  });

  it("graph keyboard: ArrowRight + Enter selects the most-connected skill; tabs move with arrows (#F6)", async () => {
    okGraph(star());
    render(<Shell><SkillAtlasPage scope="project" cwd="/repo" onBack={() => {}} /></Shell>);
    const svg = (await screen.findByTestId("skill-atlas-graph")).querySelector("svg") as SVGElement;
    fireEvent.keyDown(svg, { key: "ArrowRight" });
    fireEvent.keyDown(svg, { key: "Enter" });
    expect((await screen.findByTestId("skill-atlas-detail")).textContent).toContain("plan-proposal");
    const graphTab = screen.getByRole("tab", { name: "Graph" });
    fireEvent.keyDown(graphTab, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Links" }).getAttribute("aria-selected")).toBe("true");
  });

  it("untrusted description renders as text (#F10)", async () => {
    const evil = '<img src=x onerror="window.__x=1">';
    okGraph(response([node("aaaa-a", 0, { description: evil })], []));
    render(<Shell path="/folder/x/atlas?sel=aaaa-a"><SkillAtlasPage scope="project" cwd="/repo" onBack={() => {}} /></Shell>);
    const detail = await screen.findByTestId("skill-atlas-detail");
    expect(detail.textContent).toContain(evil);
    expect(document.querySelector("img")).toBeNull();
    expect((window as unknown as { __x?: number }).__x).toBeUndefined();
  });

  it("refused SKILL.md open shows an inline error (#X11)", async () => {
    mockFetch((url) =>
      url.startsWith("/api/pi-resource-file") ? { status: 403, body: { success: false } } : { body: { success: true, data: star() } },
    );
    render(<Shell path="/folder/x/atlas?sel=plan-proposal"><SkillAtlasPage scope="project" cwd="/repo" onBack={() => {}} /></Shell>);
    fireEvent.click(await screen.findByRole("button", { name: "Open SKILL.md" }));
    expect(await screen.findByTestId("skill-atlas-open-error", undefined, { timeout: 5_000 })).toBeTruthy();
  });

  it("change broadcast keeps the old graph with 'Updating…' until the refetch lands (#F7)", async () => {
    let release!: () => void;
    let calls = 0;
    const first = star();
    const second = response([...first.skills, node("zz-added", 0)], first.links);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls++;
        if (calls > 1) await new Promise<void>((r) => (release = r));
        const data = calls > 1 ? second : first;
        return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => ({ success: true, data }) } as Response;
      }),
    );
    render(<Shell path="/folder/x/atlas?sel=plan-proposal"><SkillAtlasPage scope="project" cwd="/repo" onBack={() => {}} /></Shell>);
    await screen.findByTestId("skill-atlas-detail");
    act(() => {
      ws().dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ type: "skill_atlas_changed", scope: "project", cwd: "/repo/" }) }));
    });
    await waitFor(() => expect(screen.getByTestId("skill-atlas-status").textContent).toContain("Updating"));
    expect(screen.getByTestId("skill-atlas-detail").textContent).toContain("plan-proposal");
    await act(async () => release());
    await waitFor(() => expect(screen.getByTestId("skill-atlas-status").textContent).toContain("Up to date"));
    expect(screen.getByTestId("skill-atlas-detail").textContent).toContain("plan-proposal");
  });
});

describe("useSkillGraph cwd matching (CodeQL js/polynomial-redos)", () => {
  it("repeated trailing separators still match the folder and trigger one refetch", async () => {
    const f = okGraph(star());
    render(<Shell><Probe cwd="/repo" /></Shell>);
    await waitFor(() => expect(f).toHaveBeenCalledTimes(1));
    broadcast(ws(), "/repo///");
    await waitFor(() => expect(f).toHaveBeenCalledTimes(2));
  });

  it("a pathological run of slashes does not match", async () => {
    const f = okGraph(star());
    render(<Shell><Probe cwd="/repo" /></Shell>);
    await waitFor(() => expect(f).toHaveBeenCalledTimes(1));
    broadcast(ws(), `${"/".repeat(30_000)}x`);
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("FolderAtlasMenu", () => {
  it("AE125: registers no folder menu item (the atlas moved to Settings › Library › Skills and the URL)", () => {
    const store = createFolderMenuStore();
    render(
      <Shell>
        <FolderMenuProvider store={store}>
          <FolderAtlasMenu folder={{ cwd: "/repo" }} />
          <FolderAtlasMenu folder={{ cwd: "/wt" }} placement="card" />
        </FolderMenuProvider>
      </Shell>,
    );
    expect(store.getItems("/repo")).toHaveLength(0);
    expect(store.getItems("/wt")).toHaveLength(0);
  });
});
