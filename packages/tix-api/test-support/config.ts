import { readFileSync } from "node:fs";
import { parse } from "yaml";
import type { Json } from "../src/format/__tests__/helpers/fixture.js";

/** The test-owned `config.yaml`, so that no case depends on the wording of the template. */
export function testConfig(edit: (config: Json) => void = () => {}): Json {
  const config = parse(readFileSync(new URL("../templates/config.yaml", import.meta.url), "utf8")) as Json;
  Object.assign(config, {
    types: ["Task", "Bug", "Epic"],
    priorities: ["High", "Medium", "Low"],
    resolutions: ["Fixed", "Obsolete"],
    people: { "Levente Kiss": ["levente"], "Anna Szabó": ["anna"] },
    modules: ["judo-tatami", "judo-core"],
    comment_themes: [
      { theme: "decision", pattern: "decided" },
      { theme: "resolution", pattern: "resolved" },
    ],
  });
  edit(config);
  return config;
}
