/**
 * Run the Python tests listed in `wasm-tests.txt` inside the pinned Blender WebAssembly runtime (one fresh scene per
 * test, one session for all). Usage: `node --import tsx python-tests/run-wasm.ts [skill] [name fragment] [--all]`;
 * `--all` tries every test file and prints which ones pass (to refresh the list).
 *
 * See change: port-blender-craft-skills (task 3.3).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { writeZip } from "../src/craft/zip.js";
import { defaultSupervisorDeps, Supervisor } from "../src/host/supervisor.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const pkg = path.dirname(here);
const args = process.argv.slice(2);
const all = args.includes("--all");
const [skill = "", name = ""] = args.filter((a) => a !== "--all");

function walk(rel: string): string[] {
  return fs.readdirSync(path.join(pkg, rel), { withFileTypes: true }).flatMap((e) => {
    if (e.name === "__pycache__") return [];
    return e.isDirectory() ? walk(`${rel}/${e.name}`) : [`${rel}/${e.name}`];
  });
}
const tree = [...walk(".pi/skills"), ...walk("python-tests")].filter((f) => /\.(py|json|md)$/.test(f));
const archive = writeZip(tree.map((f) => ({ name: f, bytes: new Uint8Array(fs.readFileSync(path.join(pkg, f))) })));

const listed = fs.readFileSync(path.join(here, "wasm-tests.txt"), "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#"));
const every = tree.filter((f) => /^python-tests\/[^/]+\/test_[^/]+\.py$/.test(f)).map((f) => f.slice("python-tests/".length));
const tests = (all ? every : listed).filter((t) => (!skill || t.startsWith(`${skill}/`)) && t.includes(name));

const run = (test: string): string => `
import runpy, shutil, sys, traceback, zipfile
root = "/tmp/pkg"
with zipfile.ZipFile("/in/pkg.zip") as z:
    z.extractall(root)
path, argv = list(sys.path), list(sys.argv)
error = None
try:
    sys.argv = ["blender", "--"]
    runpy.run_path(root + "/python-tests/" + ${JSON.stringify(test)}, run_name="__main__")
except SystemExit as exc:
    if exc.code not in (None, 0):
        error = "exit %s" % exc.code
except BaseException:
    error = traceback.format_exc()
finally:
    sys.path[:], sys.argv[:] = path, argv
    for key, mod in list(sys.modules.items()):
        if str(getattr(mod, "__file__", None) or "").startswith(root):
            del sys.modules[key]
    shutil.rmtree(root, ignore_errors=True)
if error:
    raise RuntimeError(error)
`;

const supervisor = new Supervisor(defaultSupervisorDeps());
let failed = 0;
for (const test of tests) {
  await supervisor.enqueue({ op: "reset", args: { mode: "factory" }, timeoutSec: 60, outputLimit: 1 }).promise;
  const o = await supervisor.enqueue({
    op: "python",
    args: { code: run(test) },
    timeoutSec: 300,
    outputLimit: 64 * 1024 * 1024,
    stage: async () => ({ files: { "/in/pkg.zip": archive } }),
  }).promise;
  if ("cancelled" in o) break;
  if (o.ok) console.log(`PASS ${test} (${o.durationMs} ms)`);
  else {
    failed++;
    console.log(`FAIL ${test}: ${o.message.trim().split("\n").slice(-1)[0]}`);
    if (!all || tests.length === 1) console.log(`${o.message}\n${o.output ?? ""}`);
  }
}
await supervisor.shutdown();
console.log(`---- ${tests.length - failed} passed, ${failed} failed`);
process.exit(failed === 0 && tests.length > 0 ? 0 : 1);
