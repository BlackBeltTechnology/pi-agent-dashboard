// Test fixture: a "slow git" for the bounded-async worktree-add tests.
//
// Used as `gitCommand: [process.execPath, "<this file>"]`, so the argv that
// follows is git's own. It:
//   1. spawns a sleeping child in the SAME process group (writes its pid to
//      $SLOW_GIT_PID_FILE) — proves the group kill reaches git's children;
//   2. sleeps $SLOW_MS;
//   3. runs the REAL git with the same argv and exits with its status.
// With SLOW_GIT_AFTER=1 steps 2 and 3 swap: git runs FIRST (so a real worktree,
// branch and registration exist) and the process then lingers $SLOW_MS before
// exiting — the shape of a checkout that finished writing but is still running,
// which is what the timeout cleanup must undo.
// $SLOW_GIT_PID_FILE also gets a sibling `<file>.self` holding THIS process's pid.
// With SLOW_GIT_DONE_FILE set (AFTER mode) the real git's exit status is written there
// once it finished, so a test can prove the residue it expects cleaned up really existed.
// Cross-platform: plain Node, no shell, no PATH/.cmd resolution of the wrapper.
// See change: make-worktree-add-async.
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const slowMs = Number(process.env.SLOW_MS ?? "0");
const pidFile = process.env.SLOW_GIT_PID_FILE;
const realGit = process.env.SLOW_GIT_REAL ?? "git";

const after = process.env.SLOW_GIT_AFTER === "1";

const sleeper = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], {
  stdio: "ignore",
  windowsHide: true,
});
sleeper.unref();
if (pidFile && sleeper.pid) writeFileSync(pidFile, String(sleeper.pid));
if (pidFile) writeFileSync(`${pidFile}.self`, String(process.pid));

const runGit = () => spawnSync(realGit, process.argv.slice(2), { stdio: "inherit" });
const finish = (status) => {
  try {
    sleeper.kill();
  } catch {
    /* already gone */
  }
  process.exit(status ?? 1);
};

if (after) {
  const res = runGit();
  if (process.env.SLOW_GIT_DONE_FILE) writeFileSync(process.env.SLOW_GIT_DONE_FILE, String(res.status));
  setTimeout(() => finish(res.status), slowMs);
} else {
  setTimeout(() => finish(runGit().status), slowMs);
}
