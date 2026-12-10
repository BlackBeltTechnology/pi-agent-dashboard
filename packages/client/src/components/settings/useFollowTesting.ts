/**
 * Follow a running completion test: while either settings read reports `testing`, call `reread` about every
 * 1.5 s for at most 50 s, then give up so a row shows its last finished result instead of a lingering
 * "Testing…". The re-read never dispatches the credential-change notification (the caller passes a plain
 * refetch). See change: add-provider-completion-test (D8, spec "Rows follow a running test").
 */
import { useEffect, useRef, useState } from "react";

const FOLLOW_TESTING_INTERVAL_MS = 1500;
const FOLLOW_TESTING_BOUND_MS = 50_000;

export function useFollowTesting(testing: boolean, reread: () => Promise<unknown>): { gaveUp: boolean } {
  const [gaveUp, setGaveUp] = useState(false);
  // The latest `reread` without re-arming the timers on every render.
  const rereadRef = useRef(reread);
  rereadRef.current = reread;

  useEffect(() => {
    if (!testing) {
      setGaveUp(false);
      return;
    }
    let inFlight = false;
    const interval = setInterval(() => {
      if (inFlight) return;
      inFlight = true;
      void Promise.resolve(rereadRef.current())
        .catch(() => {})
        .finally(() => { inFlight = false; });
    }, FOLLOW_TESTING_INTERVAL_MS);
    const bound = setTimeout(() => {
      clearInterval(interval);
      setGaveUp(true);
    }, FOLLOW_TESTING_BOUND_MS);
    return () => {
      clearInterval(interval);
      clearTimeout(bound);
    };
  }, [testing]);

  return { gaveUp };
}
