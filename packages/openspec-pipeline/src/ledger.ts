/**
 * `openspec-pipeline ledger validate --prior <review-r<N>.md> --ledger <fix-ledger-r<N>.json> [--base <ref>]` —
 * the same check as `review-prompt --validate-ledger` (that module owns the diff lookup and the failure
 * log), so there is one implementation. Exit 0 complete, 1 incomplete, 2 usage.
 */
import { main as reviewPrompt } from "./review-prompt.ts";

export function main(argv: string[]): number {
  if (argv[0] !== "validate") {
    process.stderr.write(
      "usage: openspec-pipeline ledger validate --prior <review-r<N>.md> --ledger <fix-ledger-r<N>.json> [--base <ref>]\n",
    );
    return 2;
  }
  return reviewPrompt(["--validate-ledger", ...argv.slice(1)]);
}
