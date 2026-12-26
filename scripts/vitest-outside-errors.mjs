/**
 * Vitest reporter: how many errors were raised outside any test (change: prevent-flaky-tests, design decision 4).
 * The JSON report does not hold them. A run that crashes writes nothing, so a missing file means "unknown".
 */
import fs from "node:fs";
import path from "node:path";

export default class OutsideErrorsReporter {
  constructor(options) {
    this.outputFile = options.outputFile;
  }

  onTestRunEnd(_testModules, unhandledErrors) {
    fs.mkdirSync(path.dirname(this.outputFile), { recursive: true });
    fs.writeFileSync(this.outputFile, `${JSON.stringify({ count: unhandledErrors.length })}\n`);
  }
}
