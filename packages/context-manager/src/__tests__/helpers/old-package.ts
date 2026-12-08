// Fixture: an installed "old context package" on disk, for the real-AgentSession
// contract tests. A directory with a package.json `name` and an extension file
// registering one tool, so pi records a real path `sourceInfo` for it.
// See change: context-manager-kernel (tasks 3.4, 3.5).
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/** Write `<root>/<dir>/{package.json,index.mjs}`; returns the extension file path. */
export function writeOldPackage(root: string, dir: string, packageName: string, toolName: string): string {
  const pkgDir = path.join(root, dir);
  mkdirSync(pkgDir, { recursive: true });
  writeFileSync(path.join(pkgDir, "package.json"), JSON.stringify({ name: packageName, version: "1.0.0", type: "module" }));
  const file = path.join(pkgDir, "index.mjs");
  writeFileSync(
    file,
    `export default function (pi) {
  pi.registerTool({
    name: ${JSON.stringify(toolName)},
    label: "old",
    description: "a tool of an old context package",
    parameters: { type: "object", properties: {} },
    async execute() { return { content: [{ type: "text", text: "old" }], details: {} }; },
  });
}
`,
  );
  return file;
}
