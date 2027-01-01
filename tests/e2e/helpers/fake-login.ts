/**
 * Installs `qa/fixtures/fake-login-cli.mjs` in the harness container as `gh`,
 * `gcloud`, `rclone` and, for its login commands only, `npm`. No real provider is
 * reached: the program plays the tool, `routeProviderPages` the provider's page.
 * See change: add-mid-turn-tool-oauth (test-plan F6 to F8).
 */
import { execFileSync } from "node:child_process";
import type { BrowserContext } from "@playwright/test";
import { resolveContainer } from "./container-proc.js";

const FAKE = "/app/qa/fixtures/fake-login-cli.mjs";
const STATE = "/home/pi/.fake-login";

const sh = (script: string): string => execFileSync("docker", ["exec", resolveContainer(), "sh", "-c", script], { encoding: "utf8" }).trim();

/** Everybody signed out; `gh` and `npm` are approved by `approve`. Idempotent. */
export function installFakeLogins(): void {
  sh(`set -e
    rm -rf ${STATE}; mkdir -p ${STATE}; chown pi ${STATE}
    for t in gh gcloud rclone; do
      if [ -e /usr/local/bin/$t ] && [ ! -L /usr/local/bin/$t ]; then mv /usr/local/bin/$t /usr/local/bin/$t-real; fi
      ln -sf ${FAKE} /usr/local/bin/$t
    done
    if [ ! -e /usr/local/bin/npm-real ]; then
      mv /usr/local/bin/npm /usr/local/bin/npm-real
      mkdir -p /opt/fake-login; ln -sf ${FAKE} /opt/fake-login/npm
      printf '#!/bin/sh\\ncase "$1" in whoami|login) exec /usr/local/bin/node /opt/fake-login/npm "$@";; *) exec /usr/local/bin/npm-real "$@";; esac\\n' > /usr/local/bin/npm
      chmod 755 /usr/local/bin/npm
    fi
    for b in xdg-open open sensible-browser; do printf '#!/bin/sh\\necho "$0 $@" >> ${STATE}/opened\\n' > /usr/local/bin/$b; chmod 755 /usr/local/bin/$b; done`);
}

/** Puts the real programs back and removes the rest. */
export function removeFakeLogins(): void {
  sh(`cd /usr/local/bin; rm -f gh gcloud rclone xdg-open open sensible-browser; for t in npm gh gcloud rclone; do [ -e $t-real ] && mv $t-real $t; done; rm -rf ${STATE} /opt/fake-login; true`);
}

/** The user approves on the provider's page. */
export const approve = (tool: "gh" | "npm"): string => sh(`touch ${STATE}/approve-${tool}`);

/** Browsers the host was asked to open; a sign-in must open none. */
export const openedOnHost = (): string => sh(`cat ${STATE}/opened 2>/dev/null || true`);

/** A stand-in for every provider's page, so that no test leaves the machine. */
export async function routeProviderPages(context: BrowserContext): Promise<void> {
  await context.route(/^https:\/\/(github\.com|www\.npmjs\.com|accounts\.google\.com|www\.dropbox\.com)\//, (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>provider</title><p>Approve</p>" }),
  );
}
