// Child process for the concurrent companion commit test (E46c): provisions Sculta native once from a local
// tarball, prints the report. A barrier dir makes both children finish "downloading" before either commits.
import * as fs from "node:fs";
import * as path from "node:path";
import type { CompanionPin } from "../../companion/pin.js";
import { provisionCompanion } from "../../companion/provision.js";

const [tgzPath, pinJson, scultaHome, barrier, peers] = process.argv.slice(2);
const pin = JSON.parse(pinJson) as CompanionPin;

async function waitForPeers(): Promise<void> {
  fs.writeFileSync(path.join(barrier, `ready-${process.pid}`), "");
  const deadline = Date.now() + 20_000;
  while (fs.readdirSync(barrier).length < Number(peers) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20));
}

provisionCompanion(pin, "native", {
  env: { SCULTA_HOME: scultaHome },
  platform: "darwin",
  arch: "arm64",
  log: () => {},
  fetch: async () => {
    await waitForPeers();
    return new Response(fs.readFileSync(tgzPath));
  },
}).then(
  (r) => process.stdout.write(`${JSON.stringify(r)}\n`),
  (e) => {
    process.stderr.write(`${(e as Error).stack ?? String(e)}\n`);
    process.exit(1);
  },
);
