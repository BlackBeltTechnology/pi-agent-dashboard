/**
 * Vitest reporter (change: prevent-flaky-tests, design decision 4).
 *
 * Counts errors raised outside any test, which the JSON report does not hold. A run that crashes writes nothing,
 * so a missing file means "unknown". It also keeps the reports of this run its own: some tests start vitest, and
 * that inner run must not write into them, or a crash here could be judged by the report of a fixture.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export default class OutsideErrorsReporter {
  /** @param {{ outputFile?: string }} options no `outputFile`: only separate inner runs */
  constructor({ outputFile } = {}) {
    this.outputFile = outputFile;
  }

  /** Runs before the workers start; they inherit this environment. The own report paths are resolved already. */
  onInit() {
    this.innerReports = path.join(os.tmpdir(), `pi-nested-reports-${process.pid}`);
    process.env.PI_TEST_REPORT_DIR = this.innerReports;
  }

  onTestRunEnd(_testModules, unhandledErrors) {
    fs.rmSync(this.innerReports, { recursive: true, force: true });
    if (!this.outputFile) return;
    fs.mkdirSync(path.dirname(this.outputFile), { recursive: true });
    fs.writeFileSync(this.outputFile, `${JSON.stringify({ count: unhandledErrors.length })}\n`);
  }
}
