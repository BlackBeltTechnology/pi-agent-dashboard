// Forked from pi-blackhole v0.5.20 tests/clipboard.test.ts (MIT, © 2026 k0valik).
/**
 * Clipboard tests — ported from upstream pi-observational-memory.
 *
 * Upstream: https://github.com/elpapi42/pi-observational-memory (tests/clipboard.test.ts)
 * Ported with import path adjusted from src/clipboard.js → src/om/clipboard.js.
 */

import { describe, expect, it, vi } from "vitest";

import {
  type ClipboardCommand,
  copyTextToClipboard,
  getClipboardCommands,
} from "../om/clipboard.js";

describe("clipboard helper", () => {
  it("uses pbcopy on macOS", () => {
    expect(getClipboardCommands("darwin")).toEqual([{ command: "pbcopy", args: [] }]);
  });

  it("uses clip on Windows", () => {
    expect(getClipboardCommands("win32")).toEqual([{ command: "clip", args: [] }]);
  });

  it("tries common Linux clipboard commands", () => {
    expect(getClipboardCommands("linux").map((command) => command.command)).toEqual([
      "wl-copy",
      "xclip",
      "xsel",
      "termux-clipboard-set",
    ]);
  });

  it("stops after the first successful clipboard command", async () => {
    const commands: ClipboardCommand[] = [
      { command: "first", args: [] },
      { command: "second", args: [] },
      { command: "third", args: [] },
    ];
    const runner = vi.fn(async (command: ClipboardCommand) => command.command === "second");

    await expect(copyTextToClipboard("text", runner, commands)).resolves.toBe(true);
    expect(runner.mock.calls.map(([command]) => command.command)).toEqual(["first", "second"]);
  });

  it("returns false when all clipboard commands fail", async () => {
    const commands: ClipboardCommand[] = [
      { command: "first", args: [] },
      { command: "second", args: [] },
    ];
    const runner = vi.fn(async () => false);

    await expect(copyTextToClipboard("text", runner, commands)).resolves.toBe(false);
    expect(runner).toHaveBeenCalledTimes(2);
  });
});
