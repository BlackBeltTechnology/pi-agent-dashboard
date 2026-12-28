/**
 * Child process of `eml.test.ts` (#X1): parses the `.eml` named by argv[2]
 * through the real preview path and prints its subject. A blocking parser can
 * only be stopped from outside, hence the separate process.
 * See change: bump-runtime-security-advisories.
 */
import fs from "node:fs/promises";
import { loadParsedEml, toParseResult } from "../../eml.ts";

const file = process.argv[2];
const parsed = await loadParsedEml(file, await fs.stat(file));
const result = await toParseResult(parsed, { allowRemote: false });
process.stdout.write(result.headers.subject);
process.exit(0);
