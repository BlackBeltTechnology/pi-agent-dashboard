/**
 * E16 — harvest: sequence converted (#E16, 10.16).
 *
 * Observable: actors in declaration order (`U,S,D`); `messages.length === 5`
 * with ids `m0..m4`; solid/dotted kinds preserved; the self-message has
 * `from === to`.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { chromiumAvailable } from "../../../__tests__/helpers/chromium.js";
import type { Diagram } from "../../../ir/types.js";

const BIN = new URL("../../../../bin/deck3d", import.meta.url).pathname;
const hasChromium = await chromiumAvailable();

/** One message per mapped arrow, solid and dotted, with half arrows (not mapped) first and in the middle. */
const ARROWS = [
  "sequenceDiagram",
  "  A-|\\B: half",
  "  A->>B: full",
  "  A->B: open",
  "  A-xB: cross",
  "  A-)B: point",
  "  A<<->>B: both",
  "  B--|/A: half",
  "  B-->>A: full dotted",
  "  B-->A: open dotted",
  "  B--xA: cross dotted",
  "  B--)A: point dotted",
  "  B<<-->>A: both dotted",
].join("\n");

function parseDiagram(mermaid: string): Diagram {
  const dir = mkdtempSync(join(tmpdir(), "deck3d-harvest-e16-"));
  writeFileSync(join(dir, "seq.md"), `# Sequence\n\n\`\`\`mermaid\n${mermaid}\n\`\`\`\n`);
  const r = spawnSync(BIN, ["parse", "seq.md", "-o", "seq.json"], { cwd: dir, encoding: "utf8" });
  expect(r.status, r.stderr).toBe(0);
  return (JSON.parse(readFileSync(join(dir, "seq.json"), "utf8")) as { slides: Array<{ diagram: Diagram }> }).slides[0].diagram;
}

const MERMAID = [
  "sequenceDiagram",
  "  actor U as User",
  "  participant S as Server",
  "  participant D as DB",
  "  U->>S: one",
  "  S-->>U: two",
  "  S->>D: three",
  "  D-->>S: four",
  "  S->>S: five",
].join("\n");

describe.skipIf(!hasChromium)("harvest: sequence converted (E16)", () => {
  it("preserves actor order, message order, kinds and the self-message", () => {
    const diagram = parseDiagram(MERMAID);
    expect(diagram.kind).toBe("sequence");

    expect(diagram.actors?.map((a) => a.id)).toEqual(["U", "S", "D"]);
    expect(diagram.actors?.map((a) => a.label)).toEqual(["User", "Server", "DB"]);

    const messages = diagram.messages ?? [];
    expect(messages).toHaveLength(5);
    expect(messages.map((m) => m.id)).toEqual(["m0", "m1", "m2", "m3", "m4"]);
    expect(messages.map((m) => m.kind)).toEqual(["solid", "dotted", "solid", "dotted", "solid"]);
    expect(messages.map((m) => [m.from, m.to, m.text])).toEqual([
      ["U", "S", "one"],
      ["S", "U", "two"],
      ["S", "D", "three"],
      ["D", "S", "four"],
      ["S", "S", "five"],
    ]);
    const self = messages[4];
    expect(self.from).toBe(self.to);
  }, 90_000);

  it("keeps the messages inside loop, alt and rect blocks, in source order", () => {
    const messages = parseDiagram(
      [
        "sequenceDiagram",
        "  A->>B: before",
        "  rect rgb(200, 220, 240)",
        "    B->>A: in rect",
        "    loop each",
        "      A->>B: in loop",
        "    end",
        "  end",
        "  alt yes",
        "    B->>A: in alt",
        "  else no",
        "    B->>A: in else",
        "  end",
        "  A->>B: after",
      ].join("\n"),
    ).messages ?? [];
    expect(messages.map((m) => m.text)).toEqual(["before", "in rect", "in loop", "in alt", "in else", "after"]);
  }, 90_000);

  // Message ids are positions among the mapped messages, so a half arrow that starts to be mapped
  // would shift them. See change: upgrade-mermaid-13 (design D5).
  it("maps all ten arrows and drops half arrows without shifting the message ids", () => {
    const messages = parseDiagram(ARROWS).messages ?? [];
    expect(messages.map((m) => [m.id, m.kind, m.text])).toEqual([
      ["m0", "solid", "full"],
      ["m1", "solid", "open"],
      ["m2", "solid", "cross"],
      ["m3", "solid", "point"],
      ["m4", "solid", "both"],
      ["m5", "dotted", "full dotted"],
      ["m6", "dotted", "open dotted"],
      ["m7", "dotted", "cross dotted"],
      ["m8", "dotted", "point dotted"],
      ["m9", "dotted", "both dotted"],
    ]);
  }, 90_000);
});
