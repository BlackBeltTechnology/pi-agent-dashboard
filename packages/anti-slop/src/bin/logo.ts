import { CliError, run } from "../logo.ts";

try {
  process.exitCode = await run(process.argv.slice(2));
} catch (e) {
  if (!(e instanceof CliError)) throw e;
  console.error(e.message);
  process.exitCode = e.exitCode;
}
