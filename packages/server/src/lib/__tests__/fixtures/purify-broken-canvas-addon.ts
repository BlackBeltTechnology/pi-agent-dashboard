// Fixture: run by purify-jiti.test.ts under the server's real loader. Every request
// for jsdom's optional native addon fails the way a broken binary does. Prints the
// sanitized SVG and the number of requests as JSON.
// See change: upgrade-server-libs (test-plan #E6).
import { registerHooks } from "node:module";
import { loadPurify } from "../../purify.js";

let requests = 0;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier !== "@napi-rs/canvas") return nextResolve(specifier, context);
    requests++;
    throw Object.assign(new Error("dlopen failed (simulated)"), { code: "ERR_DLOPEN_FAILED" });
  },
});

const purify = await loadPurify();
const svg = purify.sanitize("<svg><script>alert(1)</script><g/></svg>", { USE_PROFILES: { svg: true } });
console.log(JSON.stringify({ svg, requests }));
