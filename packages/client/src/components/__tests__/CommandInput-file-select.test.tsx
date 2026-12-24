/**
 * What choosing an entry of the composer's `@` file list puts in the draft: a file's plain path (pi
 * 1.11.0 reads a leading `@` as part of the name), a directory's `@dir/` so completion continues.
 * See change: update-pi-core-1-11-adopt-apis (D9, test-plan #E21).
 */

import type { FileEntry } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandInput } from "../chat/CommandInput.js";

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const file = (path: string): FileEntry => ({ path, isDirectory: false });
const dir = (path: string): FileEntry => ({ path, isDirectory: true });

function composer() {
  const onListFiles = vi.fn<(query: string) => void>();
  const onSend = vi.fn();
  const ui = (fileResults?: { query: string; files: FileEntry[] }) => (
    <CommandInput commands={[]} onSend={onSend} onListFiles={onListFiles} fileResults={fileResults} currentCwd="/p" />
  );
  const view = render(ui());
  const textarea = view.container.querySelector("textarea") as HTMLTextAreaElement;
  return {
    textarea,
    onSend,
    /** Type `text` (cursor at `cursor`, default the end); returns the file query the composer asked for. */
    type(text: string, cursor = text.length): string | undefined {
      onListFiles.mockClear();
      fireEvent.change(textarea, { target: { value: text, selectionStart: cursor, selectionEnd: cursor } });
      act(() => void vi.advanceTimersByTime(200));
      return onListFiles.mock.calls.at(-1)?.[0];
    },
    /** The server answers `query` with one entry, chosen with Enter. */
    pick(query: string, entry: FileEntry): string {
      view.rerender(ui({ query, files: [entry] }));
      fireEvent.keyDown(textarea, { key: "Enter" });
      act(() => void vi.advanceTimersByTime(50)); // the cursor moves in the next frame
      return textarea.value;
    },
  };
}

describe("choosing from the @ file list (E21)", () => {
  it("a file replaces the @query with its plain path and a space", () => {
    const c = composer();
    expect(c.type("@src/ser")).toBe("src/ser");
    expect(c.pick("src/ser", file("src/server/db.ts"))).toBe("src/server/db.ts ");
    expect(c.onSend).not.toHaveBeenCalled();
  });

  it("the /view command keeps the @ it requires, without ./", () => {
    const c = composer();
    c.type("/view @src/ser");
    expect(c.pick("src/ser", file("src/server/db.ts"))).toBe("/view @src/server/db.ts ");
    c.type("/view @typ");
    expect(c.pick("typ", file("@types/global.d.ts"))).toBe("/view @@types/global.d.ts ");
  });

  it("a directory keeps its @ and no space; a file chosen inside it replaces the whole @ text", () => {
    const c = composer();
    c.type("see @src/s");
    expect(c.pick("src/s", dir("src/server/"))).toBe("see @src/server/");
    expect(c.type("see @src/server/d")).toBe("src/server/d");
    expect(c.pick("src/server/d", file("src/server/db.ts"))).toBe("see src/server/db.ts ");
  });

  it("completion continues inside a folder whose name starts with @; its file gets ./", () => {
    const c = composer();
    c.type("@typ");
    expect(c.pick("typ", dir("@types/"))).toBe("@@types/");
    expect(c.type("@@types/glo")).toBe("@types/glo");
    expect(c.pick("@types/glo", file("@types/global.d.ts"))).toBe("./@types/global.d.ts ");
  });

  it("text around the cursor is kept and the cursor lands after the path", () => {
    const c = composer();
    const before = "open @src/ser";
    expect(c.type(`${before} and fix it`, before.length)).toBe("src/ser");
    expect(c.pick("src/ser", file("src/server/db.ts"))).toBe("open src/server/db.ts  and fix it");
    expect(c.textarea.selectionStart).toBe("open src/server/db.ts ".length);
  });

  it("a name starting with ! does not become a shell command", () => {
    const c = composer();
    c.type("@!no");
    expect(c.pick("!no", file("!notes.md"))).toBe("./!notes.md ");
  });

  it("an @ inside a word starts no completion", () => {
    const c = composer();
    expect(c.type("mail me@example.com")).toBeUndefined();
  });
});
