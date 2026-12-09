/**
 * The draft survives a background config refetch that returns the same persisted config, and is reseeded once the
 * persisted content really changes. `useKbConfig` is replaced by a controllable store so a test can hand the page a
 * fresh `data` object (new identity) without going through the Retry button, which only shows while there is no draft.
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KbConfigResponse } from "../../shared/kb-plugin-types.js";
import { KbFolderPage } from "../KbFolderPage.js";
import type { UseKbConfigResult } from "../useKbConfig.js";
import { resetKbStatsStores } from "../useKbStats.js";
import { createHarness } from "./page-harness.js";

const store = vi.hoisted(() => ({ current: null as unknown as UseKbConfigResult }));
vi.mock("../useKbConfig.js", () => ({ useKbConfig: () => store.current }));

const config = (dbPath: string): KbConfigResponse => ({
  origin: "project",
  projectPath: "/repo/.pi/dashboard/knowledge_base.json",
  config: {
    sources: [{ kind: "filesystem", ref: "docs" }],
    allSourceSpecs: [{ kind: "filesystem", ref: "docs" }],
    resolvedSources: [],
    include: ["**/*.md"],
    exclude: [],
    dbPath,
  } as unknown as KbConfigResponse["config"],
});
const hookWith = (data: KbConfigResponse): UseKbConfigResult => ({
  data,
  loading: false,
  error: null,
  saving: false,
  save: vi.fn(async () => undefined),
  refetch: vi.fn(),
});

let bump: () => void = () => undefined;
function Parent(): React.ReactElement {
  const [, setN] = useState(0);
  bump = () => setN((n) => n + 1);
  return <KbFolderPage cwd="/repo" />;
}

beforeEach(() => {
  resetKbStatsStores();
  (globalThis as { fetch?: unknown }).fetch = vi.fn(async () => ({
    ok: true,
    status: 200,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => ({ files: 1, chunks: 1, indexed: true, staleCount: 0, indexing: false, jobStatus: "idle", sourceCount: 1, sources: [] }),
  }));
});
afterEach(() => {
  cleanup();
  resetKbStatsStores();
  vi.restoreAllMocks();
});

describe("B4: a refetch returning the same persisted config keeps the unsaved edit", () => {
  it("a new data object with identical content leaves the typed dbPath and the dirty state alone", async () => {
    store.current = hookWith(config("db.sqlite"));
    const h = createHarness();
    const r = h.render(<Parent />);
    await waitFor(() => expect(r.getByTestId("kb-dbpath")).toBeTruthy());
    fireEvent.change(r.getByTestId("kb-dbpath"), { target: { value: "typed.sqlite" } });
    await waitFor(() => expect(h.isDirty()).toBe(true));

    store.current = hookWith(config("db.sqlite")); // same content, new identity (what refetch() produces)
    act(() => bump());

    expect((r.getByTestId("kb-dbpath") as HTMLInputElement).value).toBe("typed.sqlite");
    expect(h.isDirty()).toBe(true);
  });

  it("changed persisted content (a save, or an edit elsewhere) reseeds the draft", async () => {
    store.current = hookWith(config("db.sqlite"));
    const h = createHarness();
    const r = h.render(<Parent />);
    await waitFor(() => expect(r.getByTestId("kb-dbpath")).toBeTruthy());
    fireEvent.change(r.getByTestId("kb-dbpath"), { target: { value: "typed.sqlite" } });
    await waitFor(() => expect(h.isDirty()).toBe(true));

    store.current = hookWith(config("typed.sqlite")); // the persisted config now holds the edit
    act(() => bump());

    await waitFor(() => expect(h.isDirty()).toBe(false));
    expect((r.getByTestId("kb-dbpath") as HTMLInputElement).value).toBe("typed.sqlite");
  });
});
