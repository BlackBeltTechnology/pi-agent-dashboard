/**
 * Guard: the packaged main-process bundle is self-contained ES module output.
 *
 * The asar ships no `node_modules` and the main bundle is ESM, which has no
 * `require`. A module left external, or a CommonJS `require` copied verbatim,
 * builds and unit-tests fine and only throws in the packaged app — the in-app
 * updater was dead that way from v0.2.0 to v0.12.1. `mainBundleGuard()` runs in
 * the bundle Forge ships (vite.main.config.ts) and fails the build instead.
 *
 * Not detected: `createRequire(import.meta.url)(x)` (used on purpose by
 * packages/shared) and computed `import(x)`.
 *
 * See change: fix-electron-updater-packaging (design D2).
 */
import { builtinModules } from "node:module";

const BUILTINS = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));

/**
 * Chunks allowed to keep a `require` identifier: `{ chunk }` is the file name
 * without content hash and extension. An entry hides the whole chunk, so fix the
 * conversion first (`rolldownOptions.platform` in vite.main.config.ts) and comment why.
 */
const REQUIRE_EXEMPTIONS = [];

/** `vendor-AbC12_x9.js` → `vendor`; Rollup content hashes are 8 characters. */
const hashFreeName = (fileName) => fileName.replace(/\.js$/, "").replace(/-[\w-]{8}$/, "");

const isAllowedImport = (specifier, ownChunks) =>
  BUILTINS.has(specifier) || specifier === "electron" || specifier.startsWith("electron/") || ownChunks.has(specifier);

/** `o.require` and `{ require: 1 }` / `{ require() {} }` name a property, not the function. */
function isPropertyName(parent, key) {
  if (!parent || parent.computed) return false;
  if (parent.type === "MemberExpression") return key === "property";
  return key === "key" && ["Property", "MethodDefinition", "PropertyDefinition"].includes(parent.type);
}

/** The literal module of `require("x")` / `require.resolve("x")`, else null. */
function requiredSpecifier(node, parent, grandparent) {
  const callee = parent?.type === "MemberExpression" && parent.object === node ? parent : node;
  const call = callee === node ? parent : grandparent;
  const arg = call?.type === "CallExpression" && call.callee === callee ? call.arguments[0] : undefined;
  return typeof arg?.value === "string" ? arg.value : null;
}

/** `[key, child]` for every child AST node. */
const childNodes = (node) =>
  Object.entries(node).flatMap(([key, value]) =>
    [value]
      .flat()
      .filter((child) => typeof child?.type === "string")
      .map((child) => [key, child]),
  );

function findRequires(ast) {
  const found = [];
  const visit = (node, key, parent, grandparent) => {
    if (node.type === "Identifier" && node.name === "require" && !isPropertyName(parent, key)) {
      found.push(requiredSpecifier(node, parent, grandparent));
    }
    for (const [childKey, child] of childNodes(node)) visit(child, childKey, node, parent);
  };
  visit(ast, null, null, null);
  return found;
}

/**
 * @param {{ chunks: { fileName: string, imports: string[], dynamicImports: string[], ast: object }[], exemptions?: { chunk: string }[] }} input
 * @returns {{ chunk: string, kind: "import" | "require", specifier: string | null }[]}
 */
export function findBundleViolations({ chunks, exemptions = REQUIRE_EXEMPTIONS }) {
  const ownChunks = new Set(chunks.map((c) => c.fileName));
  return chunks.flatMap(({ fileName, imports, dynamicImports, ast }) => {
    const external = [...imports, ...dynamicImports]
      .filter((specifier) => !isAllowedImport(specifier, ownChunks))
      .map((specifier) => ({ chunk: fileName, kind: "import", specifier }));
    if (exemptions.some((e) => e.chunk === hashFreeName(fileName))) return external;
    return [...external, ...findRequires(ast).map((specifier) => ({ chunk: fileName, kind: "require", specifier }))];
  });
}

const describeViolation = ({ chunk, kind, specifier }) =>
  kind === "import"
    ? `${chunk}: imports "${specifier}", which the packaged app cannot resolve`
    : `${chunk}: references require${specifier === null ? "" : `("${specifier}")`}, which does not exist in ES module output`;

/** Rollup plugin: fails the main build, listing every violation. */
export function mainBundleGuard() {
  return {
    name: "main-bundle-guard",
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle)
        .filter((output) => output.type === "chunk")
        .map(({ fileName, imports, dynamicImports, code }) => ({
          fileName,
          imports,
          dynamicImports,
          ast: this.parse(code),
        }));
      const violations = findBundleViolations({ chunks });
      if (violations.length === 0) return;
      this.error(
        `The Electron main bundle must be self-contained ES module output:\n${violations
          .map((v) => `  - ${describeViolation(v)}`)
          .join("\n")}\nBundle the module or use an import. See packages/electron/scripts/main-bundle-guard.mjs.`,
      );
    },
  };
}
