import { Ajv2020 } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";
import { expect, it, vi } from "vitest";
import { getSchema } from "../index.js";
import { KINDS } from "../schemas.js";

const addFormats = (addFormatsModule as any).default ?? addFormatsModule;

function regexKeywords(node: unknown, at = "", inNames = false): string[] {
  if (Array.isArray(node)) return node.flatMap((n, i) => regexKeywords(n, `${at}/${i}`));
  if (typeof node !== "object" || node === null) return [];
  return Object.entries(node).flatMap(([key, value]) => [
    ...(!inNames && (key === "pattern" || key === "patternProperties") ? [`${at}/${key}`] : []),
    ...regexKeywords(value, `${at}/${key}`, !inNames && (key === "properties" || key === "$defs")),
  ]);
}

it.each(KINDS)("the bundled %s schema is a valid repo schema (E20)", (kind) => {
  const log = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const meta = new Ajv2020({ strict: true, allowUnionTypes: true, logger: log });
  expect(meta.compile(getSchema("meta") as object)(getSchema(kind))).toBe(true);
  const ajv = new Ajv2020({ strict: true, logger: log });
  addFormats(ajv);
  ajv.addKeyword({ keyword: "formerly" });
  ajv.compile(getSchema(kind) as object);
  expect(log.warn).not.toHaveBeenCalled();
  expect(regexKeywords(getSchema(kind))).toEqual([]);
});
