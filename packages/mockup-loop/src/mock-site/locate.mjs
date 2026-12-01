// @ts-check
// Locate problems of a mock (framework-free): shared by the site shell (problem list,
// sidebar / title markers) and `mock-check <mock-id>`. See change: add-mock-locate-frame (design D4).

/**
 * @typedef {{ act?: string, unless?: unknown }} Step
 * @typedef {{ script?: Step[] }} Walk
 * @typedef {{ frames?: { phone?: boolean }[], locate?: Walk & { phone?: Walk } }} LocateMock
 */

/** Problems of one Locate walk (desktop or phone). @param {Walk} w @returns {string[]} */
function walkProblems(w) {
  const script = w.script ?? [];
  const last = script[script.length - 1];
  if (last?.act !== "spot") return ["LOCATE WITHOUT SPOT"];
  return script.some((s) => s.act === "spot" && s.unless !== undefined) ? ["SPOT WITH UNLESS"] : [];
}

/**
 * `NO LOCATE`, `NO PHONE LOCATE`, `LOCATE WITHOUT SPOT`, `SPOT WITH UNLESS` (Locate scripts only).
 * @param {LocateMock} mock @returns {string[]}
 */
export function locateProblems(mock) {
  const l = mock.locate;
  if (!l) return ["NO LOCATE"];
  const out = walkProblems(l);
  if (l.phone) out.push(...walkProblems(l.phone));
  else if ((mock.frames ?? []).some((f) => f.phone)) out.push("NO PHONE LOCATE");
  return [...new Set(out)];
}
