/**
 * useKbConfig round-trip + the `KbConfigResponse` type contract. See change: add-kb-folder-slot.
 *
 * The `KbSettingsPanel` suites that lived here (reindex gate, optimistic state machine, four-channel error
 * region, bootstrap affordances) were re-expressed against the Folder settings page in
 * `KbFolderPage.test.tsx`. See change: redesign-kb-folder-page-and-stale-resolver.
 */

import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KbConfigResponse } from "../../shared/kb-plugin-types.js";
import { useKbConfig } from "../useKbConfig.js";
import { resetKbStatsStores } from "../useKbStats.js";

beforeEach(() => { resetKbStatsStores(); });
afterEach(() => { cleanup(); resetKbStatsStores(); vi.restoreAllMocks(); });

function configResponse(over: Partial<KbConfigResponse> = {}): KbConfigResponse {
  return {
    origin: "project",
    projectPath: "/repo/.pi/dashboard/knowledge_base.json",
    config: { sources: [{ kind: "filesystem", ref: "docs" }], include: ["**/*.md"], exclude: ["**/node_modules/**"], dbPath: ".pi/dashboard/kb/index.db", resolvedSources: [{ id: "docs", dir: "/repo/docs", priority: 0 }], allSourceSpecs: [{ kind: "filesystem", ref: "docs" }] } as KbConfigResponse["config"],
    ...over,
  };
}

function jsonOk(body: unknown): Response {
  return { ok: true, headers: new Headers({ "content-type": "application/json" }), json: async () => body } as unknown as Response;
}

describe("useKbConfig", () => {
  function Probe({ cwd }: { cwd: string }): React.ReactElement {
    const { data, save } = useKbConfig(cwd);
    return (
      <div>
        <span data-testid="origin">{data?.origin ?? ""}</span>
        <button data-testid="do-save" onClick={() => void save({ sources: [{ kind: "filesystem", ref: "openspec" }], reindex: false })} />
      </div>
    );
  }

  it("GETs then round-trips a save (PUT)", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "PUT" ? jsonOk(configResponse({ config: { sources: [{ kind: "filesystem", ref: "openspec" }] } as KbConfigResponse["config"] })) : jsonOk(configResponse()),
    );
    (globalThis as { fetch?: unknown }).fetch = fetchMock;
    const { getByTestId } = render(<Probe cwd="/repo" />);
    await waitFor(() => expect(getByTestId("origin").textContent).toBe("project"));
    fireEvent.click(getByTestId("do-save"));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some((c) => (c[1] as RequestInit)?.method === "PUT")).toBe(true),
    );
  });
});

describe("KbConfigResponse type contract (test-plan #E19)", () => {
  // The compile-time half is enforced by `tsc --noEmit` (npm run lint), which
  // covers packages/*/src including this file. Runtime assertions below only
  // pin the value-level behaviour.
  it("#E19: response type is the narrow shape — resolvedSources carries no `identity`", () => {
    const res = {} as KbConfigResponse;
    const len: number | undefined = res.config?.resolvedSources?.length;
    expect(len).toBeUndefined();
    // @ts-expect-error — resolvedSources composes the NARROW config.ts
    // ResolvedSource (id/dir/priority). If the client ever reverts to the wide
    // sources.ts shape (identity/revision) this directive goes unused and
    // `tsc --noEmit` fails, which is the fail-closed negative arm.
    expect(res.config?.resolvedSources?.[0]?.identity).toBeUndefined();
  });
});
