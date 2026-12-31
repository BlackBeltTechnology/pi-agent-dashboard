// Fixture: run by purify-jiti.test.ts under the server's real loader. jsdom's optional
// native addon is replaced by a stand-in that records every entry point it calls, so
// the real addon is not needed. Prints the calls made while sanitizing and, as a
// positive control, the calls a resource-loading jsdom window makes.
// See change: upgrade-server-libs (test-plan #E10).
import { createRequire, registerHooks } from "node:module";
import { DIAGRAM_SVG_PROFILE } from "@blackbelt-technology/pi-dashboard-shared/sanitize-profiles.js";
import { sanitizeBody } from "../../eml.js";
import { loadPurify } from "../../purify.js";

const calls: string[] = [];
(globalThis as { canvasCalls?: string[] }).canvasCalls = calls;
const STAND_IN = `
  exports.Image = class { constructor() { globalThis.canvasCalls.push("Image"); } };
  exports.createCanvas = () => { globalThis.canvasCalls.push("createCanvas"); return { getContext: () => null }; };
`;
const standInUrl = new URL("./canvas-stand-in.cjs", import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier !== "@napi-rs/canvas") return nextResolve(specifier, context);
    return { url: standInUrl, format: "commonjs", shortCircuit: true };
  },
  load(url, context, nextLoad) {
    if (url !== standInUrl) return nextLoad(url, context);
    return { format: "commonjs", source: STAND_IN, shortCircuit: true };
  },
});

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const markup = `<p>text</p><canvas width="4" height="4"></canvas><img src="${PNG}" srcset="${PNG} 2x">
<picture><source srcset="${PNG}"><img src="${PNG}"></picture><video poster="${PNG}"></video>
<svg><image href="${PNG}" width="1" height="1"/></svg>`;

const outputs = [(await sanitizeBody(markup, { allowRemote: false })).html];
const purify = await loadPurify();
outputs.push(purify.sanitize(markup), purify.sanitize(markup, DIAGRAM_SVG_PROFILE));
const sanitizing = [...calls];

// The control must use the very jsdom the sanitizer loaded.
const serverRequire = createRequire(import.meta.url);
const { JSDOM } = createRequire(serverRequire.resolve("isomorphic-dompurify"))("jsdom");
calls.length = 0;
const { document } = new JSDOM("<body></body>", { resources: "usable" }).window;
const img = document.createElement("img");
img.src = PNG;
document.body.append(img);
document.createElement("canvas").getContext("2d");

console.log(JSON.stringify({ kept: outputs.map((o) => o.includes("data:image/png")), sanitizing, control: calls }));
process.exit(0);
