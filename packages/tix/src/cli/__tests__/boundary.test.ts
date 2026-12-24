/**
 * @structural-pin the command's boundary (only the public API, no `git`, no ticket file) is a property of its source: a
 * forbidden access on a rare path would pass every behavioural test.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const API = "@blackbelt-technology/tix-api";

/** Modules and string literals of a source file. */
function contents(source: string): { modules: string[]; strings: string[] } {
  const [modules, strings]: string[][] = [[], []];
  const imported = (node: ts.Node): ts.Expression | undefined => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
    const isImport = ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === "require"));
    return isImport ? node.arguments[0] : undefined;
  };
  const visit = (node: ts.Node): void => {
    const module = imported(node);
    if (module) return void modules.push(ts.isStringLiteralLike(module) ? module.text : "a computed module");
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) strings.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile("x.ts", source, ts.ScriptTarget.Latest, true));
  return { modules, strings };
}

/** What a source file of `src/cli` must not do (`add-ticket-api` A6). `file` is its name. */
function violations(source: string, file = "other.ts"): string[] {
  const { modules, strings } = contents(source);
  const allowed = (name: string): boolean =>
    /^(?:node:)?child_process$/.test(name) ? file === "exec.ts" : name.startsWith("node:") || /^\.\/[\w-]+\.js$/.test(name) || name === API || name === `${API}/api`;
  const found = modules.filter((name) => !allowed(name));
  // The programs that `exec.ts` starts are named by its callers.
  if (strings.some((text) => /^git(?:\.exe)?$/.test(text))) found.push("git");
  if (modules.some((name) => /^(?:node:)?fs(?:\/promises)?$/.test(name)) && strings.some((text) => /^tickets$|(?:^|\/)tickets\//.test(text))) found.push("tickets/");
  return found;
}

it("finds each forbidden access (task 1.6)", () => {
  expect(violations(`import { fold } from "${API}/dist/format/events.js"`)).toEqual([`${API}/dist/format/events.js`]);
  expect(violations(`import { x } from "../../../tix-api/src/api/open.js"`)).toEqual(["../../../tix-api/src/api/open.js"]);
  expect(violations(`export * from "yaml"`)).toEqual(["yaml"]);
  expect(violations(`await import(name)`)).toEqual(["a computed module"]);
  expect(violations(`import { spawn } from "node:child_process"`)).toEqual(["node:child_process"]);
  expect(violations(`exec.interactive("git", ["status"])`)).toEqual(["git"]);
  expect(violations("import { readFileSync } from 'node:fs'; readFileSync(`${root}/tickets/${key}/ticket.md`)")).toEqual(["tickets/"]);
  expect(violations(`import fs from "node:fs"; join(root, "tickets", key)`)).toEqual(["tickets/"]);
  expect(violations(`import { openTickets } from "${API}/api"; import { a } from "./a.js"; import "node:fs"`)).toEqual([]);
  expect(violations(`import { spawn } from "node:child_process"`, "exec.ts")).toEqual([]);
});

it("holds for every source file, and the package pins the API (task 1.6)", () => {
  const directory = join(import.meta.dirname, "..");
  const files = readdirSync(directory).filter((name) => name.endsWith(".ts"));
  expect(files).toContain("main.ts");
  for (const file of files) expect([file, violations(readFileSync(join(directory, file), "utf8"), file)]).toEqual([file, []]);
  const { version, dependencies } = JSON.parse(readFileSync(join(directory, "../../package.json"), "utf8"));
  expect(dependencies).toEqual({ [API]: version });
});
