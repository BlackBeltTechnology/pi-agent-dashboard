// Child process for test-plan E3: record one attempt and print its id.
import { createAttempt } from "../../core/attempt.js";
import { baseRecord, ctxFor } from "./fixtures.js";

const [cwd, agent] = process.argv.slice(2);
const res = createAttempt(baseRecord(), ctxFor(cwd, agent));
process.stdout.write(res.attempt.id);
