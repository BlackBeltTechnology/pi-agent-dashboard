/**
 * `composer-toolbar-action` in the real composers: position, draft handle, key
 * order, composer identity (test-plan #E1-#E4). See change: add-dictation-plugin.
 */
import { createSlotRegistry, PluginContextProvider, type SlotRegistry } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { validateManifest } from "../../../../../dashboard-plugin-runtime/src/manifest-validator.js";
import type { ComposerToolbarHandle, SlotPropsMap } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type ComponentProps, type ReactNode, useState } from "react";
import { createPortal } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { ChatViewPrimitive } from "../../../lib/plugins/chat-view-primitive.js";
import { DirectoryHomeView } from "../../folder/DirectoryHomeView.js";
import { AboveComposerRegion } from "../AboveComposerRegion.js";
import { CommandInput } from "../CommandInput.js";

type ClaimProps = SlotPropsMap["composer-toolbar-action"];
type InputProps = ComponentProps<typeof CommandInput>;

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 404, headers: new Headers(), json: async () => ({}) }));
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Records the latest props per composerKey; renders a mic-like button. */
function makeClaim(pluginId = "mic", priority = 10, registry = createSlotRegistry()) {
  const seen = new Map<string, ClaimProps>();
  const Component = (props: ClaimProps) => {
    seen.set(props.composerKey, props);
    return <button type="button" data-testid={`claim-${pluginId}`}>mic</button>;
  };
  registry.addClaim({ pluginId, priority, slot: "composer-toolbar-action", Component, ariaLabel: "Dictation" });
  return { seen, registry };
}

const withRegistry = (registry: SlotRegistry, node: ReactNode) => <PluginContextProvider registry={registry}>{node}</PluginContextProvider>;

/** Controlled composer, as App mounts it: one draft per session, no remount on switch. */
function Composer({ initial = "", ...props }: { initial?: string } & Partial<InputProps>) {
  const key = props.composerKey ?? "none";
  const [drafts, setDrafts] = useState<Record<string, string>>({ [key]: initial });
  return (
    <CommandInput
      commands={[]}
      onSend={vi.fn()}
      draft={drafts[key] ?? ""}
      onDraftChange={(text) => setDrafts((d) => ({ ...d, [key]: text }))}
      {...props}
    />
  );
}

const textarea = () => screen.getByRole("textbox") as HTMLTextAreaElement;
const toolbarRow = () => screen.getByTestId("composer-settings-row");
const handleOf = (seen: Map<string, ClaimProps>, key = "s1"): ComposerToolbarHandle => seen.get(key)!.composer;
const caretAt = (pos: number) => {
  textarea().focus();
  textarea().setSelectionRange(pos, pos);
};

describe("position (#E1)", () => {
  it("renders the claim directly before the send button, and before the stop split while streaming", () => {
    const { registry } = makeClaim();
    const view = render(withRegistry(registry, <Composer composerKey="s1" sessionId="s1" />));
    const slot = screen.getByRole("group", { name: "Dictation" });
    expect(slot.nextElementSibling).toBe(screen.getByTestId("send-button"));
    view.rerender(withRegistry(registry, <Composer composerKey="s1" sessionId="s1" sessionStatus="streaming" onAbort={vi.fn()} onStopAfterTurn={vi.fn()} />));
    expect(screen.getByTestId("claim-mic")).toBeTruthy();
    expect(screen.getByRole("group", { name: "Dictation" }).nextElementSibling).toBe(screen.getByTestId("stop-split"));
  });

  it("keeps the action in the toolbar row with a 44 px target when text and an image are attached", () => {
    const { registry } = makeClaim();
    const images = [{ type: "image" as const, data: "iVBORw0KGgo=", mimeType: "image/png" }];
    render(withRegistry(registry, <Composer composerKey="s1" initial="text" images={images} onImagesChange={vi.fn()} sessionStatus="streaming" onAbort={vi.fn()} />));
    const slot = screen.getByRole("group", { name: "Dictation" });
    expect(toolbarRow().contains(slot)).toBe(true);
    expect(slot.className).toContain("[&>button]:min-h-[44px]");
    expect(slot.className).not.toContain("hidden @[");
  });

  it("adds nothing to the toolbar without a claim", () => {
    const shape = () => Array.from(toolbarRow().children).map((c) => c.getAttribute("data-testid") ?? c.tagName);
    const { unmount } = render(<Composer />);
    const today = shape();
    unmount();
    render(withRegistry(createSlotRegistry(), <Composer composerKey="s1" />));
    expect(shape()).toEqual(today);
  });

  it("rejects a claim without ariaLabel at validation", () => {
    const manifest = (claim: object) => ({ id: "mic", displayName: "Mic", priority: 1, claims: [{ slot: "composer-toolbar-action", component: "Mic", ...claim }] });
    expect(() => validateManifest(manifest({}))).toThrow(/ariaLabel/);
    expect(() => validateManifest(manifest({ ariaLabel: " " }))).toThrow(/ariaLabel/);
    expect(validateManifest(manifest({ ariaLabel: "Dictation" })).claims[0]).toMatchObject({ ariaLabel: "Dictation" });
  });
});

describe("draft handle (#E2)", () => {
  it("inserts at the last known caret after focus moved away", () => {
    const { registry, seen } = makeClaim();
    render(withRegistry(registry, <Composer composerKey="s1" initial="refactor the auth" />));
    caretAt(17);
    screen.getByTestId("claim-mic").focus();
    act(() => void handleOf(seen).insertAtCursor("use the helper"));
    expect(textarea().value).toBe("refactor the auth use the helper");
    expect(textarea().selectionStart).toBe(32);
    expect(document.activeElement).toBe(screen.getByTestId("claim-mic"));
  });

  it("inserts in the middle with one space on both sides, and twice in a row in order", () => {
    const { registry, seen } = makeClaim();
    render(withRegistry(registry, <Composer composerKey="s1" initial="refactor module" />));
    caretAt(8);
    act(() => {
      handleOf(seen).insertAtCursor("the");
      handleOf(seen).insertAtCursor("auth");
    });
    expect(textarea().value).toBe("refactor the auth module");
    expect(textarea().selectionStart).toBe(17);
  });

  it("appends at the end when the field never had a caret, and refuses blank text", () => {
    const { registry, seen } = makeClaim();
    render(withRegistry(registry, <Composer composerKey="s1" initial="abc" />));
    textarea().setSelectionRange(0, 0);
    act(() => void handleOf(seen).insertAtCursor("def"));
    expect(textarea().value).toBe("abc def");
    expect(handleOf(seen).insertAtCursor("  ")).toBe(false);
  });

  it("restores draft and caret from a snapshot", () => {
    const { registry, seen } = makeClaim();
    render(withRegistry(registry, <Composer composerKey="s1" initial="keep this" />));
    caretAt(4);
    const snapshot = handleOf(seen).snapshot();
    expect(snapshot).toEqual({ text: "keep this", caret: 4 });
    act(() => void handleOf(seen).insertAtCursor("changed"));
    act(() => handleOf(seen).restore(snapshot));
    expect(textarea().value).toBe("keep this");
    expect(textarea().selectionStart).toBe(4);
  });

  it("submits like the send button, queueing when Queue is chosen, with text inserted in the same tick", () => {
    const { registry, seen } = makeClaim();
    const onSend = vi.fn();
    render(withRegistry(registry, <Composer composerKey="s1" sessionStatus="streaming" onAbort={vi.fn()} onSend={onSend} />));
    act(() => {
      handleOf(seen).insertAtCursor("first");
      handleOf(seen).submit();
    });
    expect(onSend).toHaveBeenLastCalledWith("first", undefined, "steer");
    fireEvent.click(screen.getByTestId("delivery-control"));
    fireEvent.click(screen.getByTestId("delivery-queue"));
    act(() => void handleOf(seen).insertAtCursor("second"));
    act(() => handleOf(seen).submit());
    expect(onSend).toHaveBeenLastCalledWith("second", undefined, "followUp");
  });

  it("turns inert after a session switch and after unmount", () => {
    const { registry, seen } = makeClaim();
    const view = render(withRegistry(registry, <Composer composerKey="s1" sessionId="s1" />));
    const old = handleOf(seen, "s1");
    view.rerender(withRegistry(registry, <Composer composerKey="s2" sessionId="s2" />));
    act(() => void expect(old.insertAtCursor("stray")).toBe(false));
    expect(textarea().value).toBe("");
    const current = handleOf(seen, "s2");
    view.unmount();
    expect(current.insertAtCursor("stray")).toBe(false);
  });
});

describe("keys (#E3)", () => {
  function recalled(consume: boolean) {
    const { registry, seen } = makeClaim();
    const onAbort = vi.fn();
    render(withRegistry(registry, <Composer composerKey="s1" history={["earlier prompt"]} sessionStatus="streaming" onAbort={onAbort} />));
    textarea().focus();
    fireEvent.keyDown(textarea(), { key: "ArrowUp" });
    expect(textarea().value).toBe("earlier prompt");
    const handler = vi.fn((e: { key: string }) => consume && e.key === "Escape");
    act(() => void handleOf(seen).onKey(handler));
    fireEvent.keyDown(textarea(), { key: "Escape" });
    return { onAbort, handler };
  }

  it("a consumed Esc leaves the recalled prompt and the agent alone", () => {
    const { onAbort, handler } = recalled(true);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(textarea().value).toBe("earlier prompt");
    expect(onAbort).not.toHaveBeenCalled();
  });

  it("a declined Esc restores the saved draft as today", () => {
    recalled(false);
    expect(textarea().value).toBe("");
  });

  it("asks claims in slot order until one consumes, and drops a handler with its claim", () => {
    const registry = createSlotRegistry();
    const second = makeClaim("second", 20, registry);
    const first = makeClaim("first", 10, registry);
    const asked: string[] = [];
    const view = render(withRegistry(registry, <Composer composerKey="s1" />));
    act(() => {
      handleOf(second.seen).onKey(() => asked.push("second") > 0);
      handleOf(first.seen).onKey(() => {
        asked.push("first");
        return asked.length > 2;
      });
    });
    fireEvent.keyDown(textarea(), { key: "a" });
    fireEvent.keyDown(textarea(), { key: "b" });
    expect(asked).toEqual(["first", "second", "first"]);
    view.rerender(withRegistry(registry, <Composer composerKey="s2" />));
    fireEvent.keyDown(textarea(), { key: "c" });
    expect(asked).toHaveLength(3);
  });
});

describe("composer identity (#E4)", () => {
  const { hook } = memoryLocation({ path: "/", static: true });
  const folder = (cwd: string) => (
    <Router hook={hook}>
      <DirectoryHomeView cwd={cwd} onSpawnSession={vi.fn()} />
    </Router>
  );

  it("folder pages pass folder:<cwd> without a session, sessions pass their id", () => {
    const { registry, seen } = makeClaim();
    const view = render(withRegistry(registry, folder("/a")));
    view.rerender(withRegistry(registry, folder("/b")));
    view.unmount();
    render(withRegistry(registry, <Composer composerKey="s1" sessionId="s1" />));
    expect([...seen.keys()]).toEqual(["folder:/a", "folder:/b", "s1"]);
    expect(seen.get("folder:/a")?.sessionId).toBeUndefined();
    expect(seen.get("s1")?.sessionId).toBe("s1");
  });

  it("a chat embedded by a plugin has a composer but no slot", () => {
    const { registry, seen } = makeClaim();
    render(withRegistry(registry, <ChatViewPrimitive sessionId="s1" />));
    expect(textarea()).toBeTruthy();
    expect(seen.size).toBe(0);
  });
});

describe("region above the composer", () => {
  function Stack() {
    const [region, setRegion] = useState<HTMLElement | null>(null);
    return (
      <div data-testid="stack">
        <AboveComposerRegion ref={setRegion} />
        <Composer composerKey="s1" aboveComposer={region} />
      </div>
    );
  }

  it("receives claim content, scrolls inside its own height limit, and is empty again when the claim goes", () => {
    const registry = createSlotRegistry();
    const Claim = ({ aboveComposer }: ClaimProps) => (aboveComposer ? createPortal(<p>live text</p>, aboveComposer) : null);
    registry.addClaim({ pluginId: "mic", priority: 1, slot: "composer-toolbar-action", Component: Claim, ariaLabel: "Dictation" });
    const view = render(withRegistry(registry, <Stack />));
    const region = screen.getByTestId("above-composer");
    expect(region.textContent).toBe("live text");
    expect(region.nextElementSibling).toBe(screen.getByTestId("composer-root"));
    expect(region.className).toContain("overflow-y-auto");
    expect(region.className).toContain("max-h-");
    expect(region.className).not.toMatch(/(^|\s)(p|py|border)-/);
    view.rerender(withRegistry(createSlotRegistry(), <Stack />));
    expect(screen.getByTestId("above-composer").childNodes).toHaveLength(0);
  });
});

it("a throwing action leaves the composer working", () => {
  const err = vi.spyOn(console, "error").mockImplementation(() => {});
  const registry = createSlotRegistry();
  registry.addClaim({
    pluginId: "bad",
    priority: 1,
    slot: "composer-toolbar-action",
    ariaLabel: "Bad",
    Component: () => {
      throw new Error("boom");
    },
  });
  render(withRegistry(registry, <Composer composerKey="s1" />));
  fireEvent.change(textarea(), { target: { value: "still works" } });
  expect(textarea().value).toBe("still works");
  err.mockRestore();
});
