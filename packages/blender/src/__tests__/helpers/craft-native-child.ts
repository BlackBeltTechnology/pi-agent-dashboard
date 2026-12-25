/**
 * Child process for E40: starts one native craft call (`argv`: skills dir, project root) and waits; the test SIGKILLs it
 * while the script runs. Prints `started` once the script wrote its marker file.
 *
 * See change: port-blender-craft-skills.
 */
import { startCraft } from "../../craft/runner.js";
import { resolveLimits } from "../../mcp/workspace.js";
import { FakeSupervisor } from "./fake-supervisor.js";

const [skillsDir, root] = process.argv.slice(2);
void startCraft(
  { skill: "demo", script: "sleep", args: [], inputs: [], outputDir: "blender-out", backend: "native", reset: false, timeoutSec: 120 },
  { root, limits: resolveLimits({}), supervisor: new FakeSupervisor(), skillsDir },
).promise.then((o) => process.stdout.write(`${JSON.stringify(o)}\n`));
