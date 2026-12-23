import { Ajv2020 } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";
import { expect, it } from "vitest";
import { parse } from "yaml";
import { kindOfPath } from "../binding.js";
import { KINDS, type Kind } from "../schemas.js";
import { check, create, link, move, pointer, text, tree } from "./helpers/fixture.js";

const addFormats = (addFormatsModule as any).default ?? addFormatsModule;

it("a standard validator accepts every file of a valid tree (E152)", () => {
  const oid = "a".repeat(64);
  const files = tree({
    tickets: {
      "JNG-10": {
        events: [create(), link("blocks", "T-1"), move("todo", "done", { resolution: "Fixed" }), { op: "edit", fields: ["title"] }, { op: "link", change: "x", path: "openspec/changes/x" }],
        comments: "### 2026-11-05 10:00 · Jane Doe · c-1\nthemes: decision\n\nHello\n",
        attachments: [["58123", "s.png", "attachments/58123-s.png", "10", "image/png", oid, "Jane Doe", "2026-11-06T10:00:00Z"]],
        files: { "58123-s.png": pointer(oid, 10) },
      },
      "T-1": { events: [create(), link("is_blocked_by", "JNG-10")], static: { reporter: "", priority: "", type: "" } },
    },
    extra: { "openspec/changes/x/proposal.md": "x" },
  });
  expect(check(files)).toEqual([]);
  const ajv = new Ajv2020({ strict: true });
  addFormats(ajv);
  ajv.addKeyword({ keyword: "formerly" });
  const compiled = Object.fromEntries(KINDS.map((k) => [k, ajv.compile(JSON.parse(text(files, `tickets/.schema/${k}.json`)))]));
  let checked = 0;
  for (const path of files.keys()) {
    const kind = path === "tickets/.frontmatter.yaml" ? "binding" : kindOfPath(path.replace("tickets/", ""));
    if (!kind) continue;
    const source = text(files, path);
    const values =
      kind === "event" ? source.trim().split("\n").map((l) => JSON.parse(l)) : [parse(path.endsWith(".md") ? source.split("---\n")[1] : source, { version: "1.2" })];
    for (const value of values) {
      expect(compiled[kind as Kind](value), `${path} ${JSON.stringify(compiled[kind as Kind].errors)}`).toBe(true);
      checked++;
    }
  }
  expect(checked).toBeGreaterThan(12);
});
