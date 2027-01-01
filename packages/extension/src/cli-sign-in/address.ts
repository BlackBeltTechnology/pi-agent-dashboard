/**
 * The address a remote browser ended on, and the one request it is worth.
 *
 * `rclone` and `wrangler` listen on their own computer, so a browser elsewhere ends
 * on a page that does not load. Its address is accepted only when it is exactly the
 * one the tool waits for; then it is sent once, to a loopback literal, and a redirect
 * is never followed. A wrong state ends rclone, so the check comes first.
 *
 * See change: add-mid-turn-tool-oauth (D3).
 */
import http from "node:http";

const LOOPBACK_TEXT = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?[/?]/i;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const REQUEST_TIMEOUT_MS = 10_000;

export interface LoopbackTarget {
  port: number;
  /** Path and query, ready for the request line. */
  path: string;
}

const portOf = (url: URL): number => (url.port === "" ? 80 : Number(url.port));

/** Where the tool waits, read from the link that was shown: `redirect_uri` and `state`. */
function waitingFor(link: string): { port: number; pathname: string; state: string } | undefined {
  try {
    const shown = new URL(link);
    const redirect = new URL(shown.searchParams.get("redirect_uri") ?? "");
    const state = shown.searchParams.get("state");
    if (redirect.protocol !== "http:" || !LOOPBACK_HOSTS.has(redirect.hostname) || !state) return undefined;
    return { port: portOf(redirect), pathname: redirect.pathname, state };
  } catch {
    return undefined;
  }
}

/** Null unless `pasted` is the address the login behind `link` is waiting for. */
export function checkPastedAddress(pasted: string, link: string): LoopbackTarget | null {
  const expected = waitingFor(link);
  const text = pasted.trim();
  // The text itself, before URL parsing repairs it: no other spelling of a local host, no hidden characters.
  if (!expected || !/^[\x21-\x7e]+$/.test(text) || text.includes("\\") || !LOOPBACK_TEXT.test(text)) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const states = url.searchParams.getAll("state");
  const ok =
    url.protocol === "http:" &&
    url.username === "" &&
    url.password === "" &&
    LOOPBACK_HOSTS.has(url.hostname) &&
    portOf(url) === expected.port &&
    url.pathname === expected.pathname &&
    states.length === 1 &&
    states[0] === expected.state;
  return ok ? { port: expected.port, path: url.pathname + url.search } : null;
}

export interface LoopbackAnswer {
  status: number;
  location?: string;
}

function request(host: string, target: LoopbackTarget): Promise<LoopbackAnswer> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host, port: target.port, path: target.path, method: "GET", agent: false, headers: { Host: `localhost:${target.port}` }, timeout: REQUEST_TIMEOUT_MS },
      (res) => {
        res.resume();
        resolve({ status: res.statusCode ?? 0, ...(res.headers.location ? { location: res.headers.location } : {}) });
      },
    );
    req.once("timeout", () => req.destroy(new Error("timeout")));
    req.once("error", reject);
    req.end();
  });
}

/** One GET to the local listener; `::1` only when nothing listens on `127.0.0.1`. Null when neither answers. */
export async function askLoopback(target: LoopbackTarget): Promise<LoopbackAnswer | null> {
  for (const host of ["127.0.0.1", "::1"]) {
    try {
      return await request(host, target);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ECONNREFUSED") return null;
    }
  }
  return null;
}
