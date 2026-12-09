// Child-process writer for staleness-lock.test.ts. argv: <mode> <cwd> <target>.
//   ack = the kb ack phase (`ackTargets`, what resolveDecisions runs under the lock)
//   ext = a kb-extension style writer: lock, load, set one record, atomic save
import { ackTargets } from "../../dox-triage.js";
import { readStaleness, withStalenessLock, writeStalenessFile } from "../../staleness.js";

const [mode, cwd, target] = process.argv.slice(2);
const stalenessFile = `${cwd}/.pi/dashboard/kb/dox-staleness.json`;
if (mode === "ack") {
  ackTargets({ cwd, targets: [target], stalenessFile, lock: { waitMs: 20_000 } });
} else {
  withStalenessLock(
    stalenessFile,
    () => {
      const map = readStaleness(stalenessFile);
      map[target] = { sha256: "ext" };
      writeStalenessFile(stalenessFile, map);
    },
    { waitMs: 20_000 },
  );
}
