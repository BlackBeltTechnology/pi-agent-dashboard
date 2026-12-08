// Shared rig for the lessons shutdown suites (`lessons-shutdown.test.ts`, blocking, and
// `lessons-shutdown.budget.test.ts`, budget lane): lessons rig + cleanup hook, a second docs session, and the
// indexed first session. See change: context-manager-kernel (task 8.4); migrate-budget-assertions.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect } from "vitest";
import { setPassHooksForTest } from "../../lessons-lock.js";
import { REGISTRY_KEY } from "../../registry.js";
import { searchScope } from "../../scopes.js";
import { kernelExtension } from "./chassis-fixtures.js";
import { createFakePi } from "./fake-pi.js";
import { kbFake } from "./kb-rig.js";
import { body, call, installRecordingHost, sleep, useLessonsRig, writeLesson } from "./lessons-rig.js";
import { killLockHolders } from "./lock-holder-rig.js";

export function useShutdownRig() {
  const rig = useLessonsRig();
  const cleanup: (() => void)[] = [];
  afterEach(async () => {
    setPassHooksForTest(undefined);
    await killLockHolders();
    for (const f of cleanup.splice(0)) f();
    delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
  });

  const until = async (pred: () => boolean, ms = 5000) => {
    for (let t = 0; !pred() && t < ms; t += 10) await sleep(10);
    expect(pred()).toBe(true);
  };
  const notAcked = () => rig.warn.mock.calls.filter((c) => String(c[0]).includes("lessons.db close not acknowledged"));

  /** A second pi session of the process with kb-extension and an indexed docs fixture (its own cwd). */
  async function docsSession() {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "cm-shutdown-docs-")));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, ".pi", "dashboard"), { recursive: true });
    writeFileSync(join(dir, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ sources: [{ ref: "docs" }], dbPath: ".pi/dashboard/kb/index.db" }));
    mkdirSync(join(dir, "docs"), { recursive: true });
    writeFileSync(join(dir, "docs", "guide.md"), `# Guide\n${body("the sessionquark guide explains the refresh flow")}\n`);
    const fake = createFakePi({ cwd: dir, extensions: [kbFake()] });
    await fake.start();
    return fake;
  }

  async function session(release: string) {
    writeLesson(rig, "a.md", "shutquark lesson: close handles before exit");
    const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir)] });
    await fake.start();
    const host = installRecordingHost();
    cleanup.push(() => writeFileSync(release, ""));
    const owner = fake.ctx.sessionManager;
    const c = call(rig, owner);
    const first = await searchScope("lessons", { query: "shutquark" }, c); // builds; the worker caches its handle
    expect(first.outcome).toBe("ok");
    return { fake, host, owner, c };
  }

  return { rig, until, notAcked, docsSession, session };
}
