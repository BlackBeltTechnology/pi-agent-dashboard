// Child process for staleness-lock-wait.test.ts: takes the staleness lock and keeps refreshing `at`.
// argv: <stalenessFile> <heartbeatMs>. Prints "held" once the lock is taken.
import { acquireStalenessLock } from "@blackbelt-technology/pi-dashboard-kb";

const [file, heartbeatMs] = process.argv.slice(2);
acquireStalenessLock(file, { heartbeatMs: Number(heartbeatMs) });
console.log("held");
setInterval(() => {}, 1000); // stay alive (the heartbeat timer itself is unref'd)
