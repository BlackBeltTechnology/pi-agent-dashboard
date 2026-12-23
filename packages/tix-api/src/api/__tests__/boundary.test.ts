/**
 * @structural-pin the API's boundary (no environment, cwd, output, network or stray subprocess) is a property of its
 * source: a forbidden use on a rare path would pass every behavioural test.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const NETWORK = new Set(["http", "https", "http2", "net", "tls", "dgram", "dns", "undici", "ws"]);
const PROCESS = new Set(["env", "cwd", "exit", "stdout", "stderr", "stdin", "exitCode", "argv", "chdir"]);

/** What a source file of `src/api` must not do (design A6). `file` is its name. */
function violations(source: string, file = "other.ts"): string[] {
  const found: string[] = [];
  const isExec = file === "exec.ts";
  const checkModule = (name: string) => {
    const module = name.replace(/^node:/, "").split("/")[0];
    if (module === "child_process" && !isExec) found.push("child_process");
    if (NETWORK.has(module)) found.push(module);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) checkModule(node.moduleSpecifier.text);
    if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) checkModule(node.moduleSpecifier.text);
    if (ts.isCallExpression(node) && ts.isStringLiteralLike(node.arguments[0] ?? node)) {
      const callee = node.expression;
      if (callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === "require")) checkModule((node.arguments[0] as ts.StringLiteralLike).text);
    }
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
      if (node.expression.text === "process" && PROCESS.has(node.name.text) && !(isExec && node.name.text === "env")) found.push(`process.${node.name.text}`);
      if (node.expression.text === "console") found.push("console");
    }
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isIdentifier(node.initializer) && node.initializer.text === "process") found.push("process alias");
    // The operation of that name is imported from this package; the global one is a network request.
    if (ts.isIdentifier(node) && node.text === "XMLHttpRequest") found.push("XMLHttpRequest");
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "globalThis" && node.name.text === "fetch") found.push("fetch");
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true));
  return found;
}

describe("boundary of the API (design A6)", () => {
  const directory = join(import.meta.dirname, "..");
  const files = readdirSync(directory).filter((name) => name.endsWith(".ts"));

  it("finds each forbidden use", () => {
    expect(violations("process.env.HOME")).toEqual(["process.env"]);
    expect(violations("process.cwd()")).toEqual(["process.cwd"]);
    expect(violations("process.exit(1)")).toEqual(["process.exit"]);
    expect(violations("process.stdout.write('x')")).toEqual(["process.stdout"]);
    expect(violations("console.log('x')")).toEqual(["console"]);
    expect(violations("import https from 'node:https'")).toEqual(["https"]);
    expect(violations("await import('node:net')")).toEqual(["net"]);
    expect(violations("import { spawn } from 'node:child_process'")).toEqual(["child_process"]);
    expect(violations("globalThis.fetch('x')")).toEqual(["fetch"]);
    expect(violations("const { env } = process")).toEqual(["process alias"]);
    expect(violations("import { spawn } from 'node:child_process'; process.env", "exec.ts")).toEqual([]);
    expect(violations("process.cwd()", "exec.ts")).toEqual(["process.cwd"]);
  });

  it("holds for every source file", () => {
    expect(files).toContain("exec.ts");
    for (const file of files) expect([file, violations(readFileSync(join(directory, file), "utf8"), file)]).toEqual([file, []]);
  });

  it("calls no global fetch: the only `fetch` is the operation", () => {
    for (const file of files) {
      const source = readFileSync(join(directory, file), "utf8");
      if (/\bfetch\(/.test(source) && !["attach.ts", "open.ts", "types.ts"].includes(file)) throw new Error(`${file} calls fetch`);
    }
  });
});
