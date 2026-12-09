#!/usr/bin/env node
// @ts-check
// mock-thumbs bin — see thumbs.mjs / headless.mjs. See change: redesign-settings-ux-and-onboarding.
import { main } from "./headless.mjs";

const { code, out } = await main("thumbs", process.argv.slice(2));
(code ? process.stderr : process.stdout).write(out + "\n");
process.exit(code);
