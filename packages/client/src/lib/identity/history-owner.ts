/**
 * Names the user the toast history belongs to, from `/auth/status`: the id of the login plugin
 * (`principal.sub`), else of the cookie sign-in (`user.email`), else `ANONYMOUS` for every other
 * successful answer. A failed request names nobody and is retried on the next connection.
 *
 * `useSignedInUser` does not fit: it is null for all of these but the first, and it is mounted in the
 * sidebar only. See change: centralize-notification-center (D3).
 */
import { getAccessToken } from "@blackbelt-technology/pi-dashboard-client-utils/identity/token-store";
import { useEffect, useState } from "react";
import { getApiBase } from "../api/api-context.js";
import { ANONYMOUS, notificationHistory } from "../state/notification-history.js";

interface AuthStatus {
  principal?: { sub?: string };
  user?: { email?: string };
}

async function fetchHistoryUser(): Promise<string | undefined> {
  // `/auth/status` sits outside `/api/`, so the bearer is sent explicitly.
  const token = getAccessToken();
  try {
    const res = await fetch(`${getApiBase()}/auth/status`, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined);
    if (!res.ok) return undefined;
    const data = (await res.json()) as AuthStatus;
    return data.principal?.sub || data.user?.email || ANONYMOUS;
  } catch {
    return undefined;
  }
}

/** The user on `server`, or undefined while unknown. Asked again on every connection. */
export function useHistoryUser(connected: boolean, server: string): string | undefined {
  const [answer, setAnswer] = useState<{ server: string; user: string } | null>(null);
  useEffect(() => {
    if (!connected) return;
    // This connection may be another user's.
    setAnswer(null);
    let alive = true;
    void fetchHistoryUser().then((user) => {
      if (alive && user !== undefined) setAnswer({ server, user });
    });
    return () => {
      alive = false;
    };
  }, [connected, server]);
  return answer?.server === server ? answer.user : undefined;
}

/** App-level: keeps the toast history bound to the current server and user. */
export function useHistoryOwner(connected: boolean, server: string): void {
  const user = useHistoryUser(connected, server);
  useEffect(() => {
    if (user === undefined) notificationHistory.unbind();
    else notificationHistory.bind({ server, user });
  }, [server, user]);
}
