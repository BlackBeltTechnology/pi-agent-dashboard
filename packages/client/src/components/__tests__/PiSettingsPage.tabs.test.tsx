/**
 * pi page: Form · JSON tabs over ONE draft and ONE Save. Test names carry the tasks.md id and the test-plan row.
 * The JSON editor is a textarea double that draws the gutter marker and honours `cursorRequest` like the real one.
 * See change: redesign-settings-ux-and-onboarding (task 14.2; 19.65–19.68).
 */
import {
  type RegisteredSource,
  SettingsDraftProvider,
  type SettingsDraftRegistry,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PiSettingsReadResponse } from "../../lib/api/pi-settings-api.js";
import type { PiSettingsJsonEditorProps } from "../settings/PiSettingsJsonPane.js";
import { PiSettingsPage } from "../settings/PiSettingsPage.js";
import { SettingsPageProvider } from "../settings/pages/page-context.js";
import { offsetOf } from "../settings/pi-settings-json.js";
import { SaveBar } from "../settings/shell/SaveBar.js";

afterEach(() => cleanup());

/** Textarea double: marker from `error`, focus + cursor from `cursorRequest` (Monaco does the same). */
function TextareaEditor({ value, onChange, error, cursorRequest }: PiSettingsJsonEditorProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new request is the only trigger
  useEffect(() => {
    if (!cursorRequest || !ref.current) return;
    ref.current.focus();
    const off = offsetOf(value, cursorRequest.line, cursorRequest.col);
    ref.current.setSelectionRange(off, off);
  }, [cursorRequest]);
  return (
    <div>
      {error && <span data-testid="json-gutter-marker" data-line={error.line} />}
      <textarea ref={ref} data-testid="json-editor" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

const snap = (settings: Record<string, unknown>, raw?: string): PiSettingsReadResponse => ({
  success: true,
  settings,
  raw: raw ?? JSON.stringify(settings, null, 2),
  etag: "e1",
  themes: ["dark"],
  legacyCredentials: [],
  home: "/Users/dana",
});
const writeOk = (settings: Record<string, unknown>) => ({ success: true as const, settings, raw: JSON.stringify(settings, null, 2), etag: "e2", reloadedSessions: 1, legacyCredentials: [] });

/** The shell's contract in miniature: registered sources → dirty, `useSettingsInvalid` → the real SaveBar. */
function Shell({ children }: { children: ReactNode }) {
  const [sources, setSources] = useState<Record<string, RegisteredSource>>({});
  const [invalid, setInvalid] = useState<Record<string, string>>({});
  const registry = useMemo<SettingsDraftRegistry>(() => ({
    upsert: (id, s) => setSources((p) => ({ ...p, [id]: s })),
    remove: (id) => setSources((p) => { const { [id]: _drop, ...rest } = p; return rest; }),
  }), []);
  const setFieldInvalid = useCallback((id: string, reason: string | null) => setInvalid((p) => {
    if (reason === null) { const { [id]: _drop, ...rest } = p; return rest; }
    return p[id] === reason ? p : { ...p, [id]: reason };
  }), []);
  const dirty = Object.values(sources).filter((s) => s.isDirty);
  return (
    <SettingsPageProvider value={{ setFieldInvalid } as never}>
      <SettingsDraftProvider registry={registry}>
        {children}
        <SaveBar
          isDirty={dirty.length > 0}
          unsavedCount={dirty.length}
          outcome={{ kind: "idle" }}
          saving={false}
          restarting={false}
          invalidReasons={Object.values(invalid)}
          pages={[]}
          onSave={() => void Promise.all(dirty.map((s) => s.commit())).catch(() => {})}
          onDiscard={() => dirty.forEach((s) => s.reset())}
          onRestart={() => {}}
          onNavigate={() => {}}
        />
      </SettingsDraftProvider>
    </SettingsPageProvider>
  );
}

async function mount(settings: Record<string, unknown>, over: { raw?: string; save?: ReturnType<typeof vi.fn> } = {}) {
  const load = vi.fn().mockResolvedValue(snap(settings, over.raw));
  const save = over.save ?? vi.fn().mockResolvedValue(writeOk(settings));
  const r = render(
    <Shell>
      <PiSettingsPage load={load} save={save as never} migrate={vi.fn()} loadCatalogue={vi.fn().mockResolvedValue({ status: "ok", rows: [] })} JsonEditor={TextareaEditor} />
    </Shell>,
  );
  await waitFor(() => expect(r.getByTestId("pi-settings-field-steeringMode-all")).toBeTruthy());
  return { ...r, save, load };
}
type R = Awaited<ReturnType<typeof mount>>;
const pick = (r: R, key: string, value: string) => fireEvent.click(r.getByTestId(`pi-settings-field-${key}-${value}`));
const tab = (r: R, id: "form" | "json") => fireEvent.click(r.getByTestId(`pi-settings-mode-${id}`));
const editor = (r: R) => r.getByTestId("json-editor") as HTMLTextAreaElement;
const type = (r: R, text: string) => fireEvent.change(editor(r), { target: { value: text } });
const clickSave = async () => { await act(async () => { fireEvent.click(screen.getByTestId("save-btn")); }); };

describe("19.65 AE65 the pi page saves through the Save bar", () => {
  it("switching tabs never prompts, keeps the count, and the JSON tab shows the Form value", async () => {
    const r = await mount({ steeringMode: "one-at-a-time" });
    pick(r, "steeringMode", "all");
    expect(r.getByTestId("unsaved-count").parentElement?.textContent).toContain("1 unsaved change");
    tab(r, "json");
    tab(r, "form");
    tab(r, "json");
    expect(r.queryByTestId("pi-settings-switch-prompt")).toBeNull();
    expect(JSON.parse(editor(r).value).steeringMode).toBe("all");
    expect(r.getByTestId("settings-save-bar").textContent).toContain("1 unsaved change");
  });

  it("a dirty JSON tab is ONE raw write holding its value plus the Form edits, with a notice; no typed PATCH", async () => {
    const r = await mount({ steeringMode: "one-at-a-time" });
    pick(r, "steeringMode", "all");
    tab(r, "json");
    type(r, JSON.stringify({ ...JSON.parse(editor(r).value), steeringMode: "one-at-a-time", extra: 1 }, null, 2));
    tab(r, "form");
    pick(r, "hideThinkingBlock", "true");
    tab(r, "json");
    await clickSave();
    await waitFor(() => expect(r.save).toHaveBeenCalledTimes(1));
    const req = r.save.mock.calls[0][0];
    expect(req.mode).toBe("json");
    expect(JSON.parse(req.raw)).toMatchObject({ steeringMode: "one-at-a-time", extra: 1, hideThinkingBlock: true });
    expect((await r.findByTestId("pi-settings-json-used-notice")).textContent).toContain("steeringMode");
  });

  it("a Form-only edit is exactly one typed PATCH", async () => {
    const r = await mount({ steeringMode: "one-at-a-time" });
    pick(r, "steeringMode", "all");
    tab(r, "json");
    tab(r, "form");
    await clickSave();
    await waitFor(() => expect(r.save).toHaveBeenCalledTimes(1));
    expect(r.save).toHaveBeenCalledWith({ mode: "form", patch: { steeringMode: "all" }, baseEtag: "e1" });
  });

  it("a failed write keeps the draft and shows the error", async () => {
    const save = vi.fn().mockRejectedValue(new Error("disk full"));
    const r = await mount({}, { save });
    pick(r, "steeringMode", "all");
    await clickSave();
    expect((await r.findByTestId("pi-settings-error")).textContent).toContain("disk full");
    expect(screen.getByTestId("settings-save-bar").textContent).toContain("1 unsaved change");
  });

  it("while the JSON is invalid the Form tab is read-only with 'Fix the JSON first' and the text is unchanged", async () => {
    const r = await mount({});
    tab(r, "json");
    type(r, '{ "a": 1,, }');
    tab(r, "form");
    expect(r.getByTestId("pi-settings-fix-json-first").textContent).toContain("Fix the JSON first");
    expect(r.getByTestId("pi-settings-field-steeringMode-all").matches(":disabled")).toBe(true);
    tab(r, "json");
    expect(editor(r).value).toBe('{ "a": 1,, }');
  });
});

const BAD = '{\n  "packages": [],\n  "defaultProvider": "anthropic",\n  "defaultModel": "claude-sonnet-5-5",\n  "hideThinkingBlock": false,\n  "cacheWarming": "idle",\n  "thinkingBudgets": {\n  "defaultThinkingLevel": "medium"\n  "x": 1\n  }\n}\n';

describe("19.66 AE66 JSON errors are marked and listed", () => {
  it("Validate states the error, the gutter marks the line, the list jumps to line:col, Format is disabled", async () => {
    const r = await mount({});
    tab(r, "json");
    type(r, BAD);
    expect(r.getByTestId("json-gutter-marker").getAttribute("data-line")).toBe("8");
    expect((r.getByTestId("pi-json-format") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(r.getByTestId("pi-json-validate"));
    expect(r.getByTestId("pi-json-status").textContent).toBe("1 error: line 8, column 35");
    const item = r.getByTestId("pi-json-error-item");
    expect(item.textContent).toContain("8:35");
    fireEvent.click(within(item).getByText("Go to line"));
    expect(document.activeElement).toBe(editor(r));
    expect(editor(r).selectionStart).toBe(offsetOf(BAD, 8, 35));
  });
});

describe("19.67 AE67 invalid JSON blocks Save", () => {
  it("names the line, disables Save with 0 requests, and Discard restores the file text", async () => {
    const r = await mount({ steeringMode: "all" });
    tab(r, "json");
    const original = editor(r).value;
    type(r, BAD);
    expect(screen.getByTestId("settings-save-invalid").textContent).toBe("Fix 1 JSON error to save (line 8)");
    const save = screen.getByTestId("save-btn") as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(save);
    expect(r.save).not.toHaveBeenCalled();
    const discard = screen.getByTestId("discard-btn") as HTMLButtonElement;
    expect(discard.disabled).toBe(false);
    fireEvent.click(discard);
    await waitFor(() => expect(editor(r).value).toBe(original));
    expect(screen.queryByTestId("settings-save-invalid")).toBeNull();
  });
});

describe("19.68 AE68 Show defaults, managed keys, stored oddities", () => {
  const stored = { transport: "quic", httpIdleTimeoutMs: " Disabled ", websocketConnectTimeoutMs: "soon", defaultModel: "claude-opus-5-5" };

  it("Show defaults opens pi's built-in values read-only and does not count as a change", async () => {
    const r = await mount(stored);
    tab(r, "json");
    fireEvent.click(r.getByTestId("pi-json-show-defaults"));
    const panel = r.getByTestId("pi-json-defaults");
    expect(panel.textContent).toContain("pi's built-in values (read-only, not saved)");
    // real schema defaults, not a stand-in; a key the file sets is not listed
    expect(panel.textContent).toContain('"steeringMode"');
    expect(panel.textContent).not.toContain('"transport"');
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
  });

  it("an unrelated Form edit saves a patch without defaultModel or the three stored oddities", async () => {
    const r = await mount(stored);
    expect((r.getByTestId("pi-settings-field-transport") as HTMLSelectElement).value).toBe("quic");
    expect((r.getByTestId("pi-settings-field-httpIdleTimeoutMs") as HTMLInputElement).value).toBe("0");
    expect((r.getByTestId("pi-settings-field-websocketConnectTimeoutMs") as HTMLInputElement).value).toBe("");
    pick(r, "steeringMode", "all");
    await clickSave();
    await waitFor(() => expect(r.save).toHaveBeenCalledTimes(1));
    const patch = r.save.mock.calls[0][0].patch;
    expect(Object.keys(patch)).toEqual(["steeringMode"]);
  });

  it("a managed key edited in JSON shows the notice", async () => {
    const r = await mount(stored);
    tab(r, "json");
    type(r, JSON.stringify({ ...stored, defaultModel: "other" }, null, 2));
    expect(r.getByTestId("pi-settings-managed-notice").textContent).toMatch(/defaultModel.*managed by the Default model/);
  });
});

describe("19.64 AE64 JSON editor shows the home folder as ~ (page wiring)", () => {
  it("shows the server home as ~/ and saves the original absolute path", async () => {
    const raw = '{\n  "packages": [\n    "/Users/dana/code/x"\n  ]\n}\n';
    const r = await mount({ packages: ["/Users/dana/code/x"] }, { raw });
    tab(r, "json");
    expect(editor(r).value).toContain('"~/code/x"');
    type(r, editor(r).value.replace('"~/code/x"', '"~/code/x"').replace("]", '],\n  "quietStartup": "header"'));
    await clickSave();
    await waitFor(() => expect(r.save).toHaveBeenCalledTimes(1));
    expect(r.save.mock.calls[0][0].raw).toContain('"/Users/dana/code/x"');
  });
});
