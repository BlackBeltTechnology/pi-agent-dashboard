/**
 * Pinned Jolteon runtime identity (upstream wrong-nebula/jolteon @ 211fdc4, MIT).
 *
 * The asset map is EMPTY on purpose: the real pin is a post-merge follow-up (task 4.3) — after
 * `.github/workflows/jolteon-runtime.yml` publishes `jolteon-runtime-0.1.0-g211fdc4`, run
 * `node scripts/pin-companion.mjs jolteon 0.1.0-g211fdc4` and commit its output here. Until then every
 * platform resolves `unsupported-platform` unless `JOLTEON_BIN` names a local `jolteon` executable.
 *
 * See change: add-sculta-modelling (design D5, D6).
 */
import type { CompanionPin } from "../companion/pin.js";

export const JOLTEON_PIN: CompanionPin = {
  runtime: "jolteon",
  version: "0.1.0-g211fdc4",
  licence: "MIT",
  licenceUrl: "https://github.com/wrong-nebula/jolteon/blob/211fdc43be42782a6597f5432a77b14f6e5b5b29/LICENSE",
  assets: {},
};
