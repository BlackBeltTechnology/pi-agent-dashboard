// Actors + function-actor (permission) matrix of a rebuild package. Optional record:
// diagrams/actors.json {actors: [{id, name, description?, account?, inherits?: [actorId],
// screens?: [screenId], refs?: [ref]}], matrix?: {columns: [actorId], groups: [{title,
// rows: [{op, cells: {actorId: text}, refs?: [ref]}]}]}}. Refs: BR-/QUIRK-/GAP-NNN or
// spec:<cap>#<Requirement>. A cell is free text ("yes", "own", "-", a condition); "-" or an
// empty cell means not allowed. See change: add-catalog-actors.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { packageResolver } from "./lib.mjs";

const SPEC_REF = /^spec:([^#]+)#(.+)$/;
const ID_REF = /^(BR|QUIRK|GAP)-\d+$/;

/** diagrams/actors.json or null. */
export function readActors(pkgDir) {
  const f = join(pkgDir, "diagrams", "actors.json");
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
}

/** True when a matrix cell grants the operation (anything but "-" / blank). */
export const allows = (cell) => Boolean(cell && String(cell).trim() && String(cell).trim() !== "-");

function refErrors(where, refs, resolve) {
  const out = [];
  for (const ref of refs ?? []) {
    const s = ref.match(SPEC_REF);
    const ok = s ? resolve.spec(s[1], s[2]) : ID_REF.test(ref) && resolve.id(ref);
    if (!ok) out.push(`${where}: dangling ref ${ref}`);
  }
  return out;
}

const actorIdErrors = (a, seen) => [
  ...(!a.id || !a.name ? [`actor ${a.id ?? "?"}: id and name are required`] : []),
  ...(seen.has(a.id) ? [`actor ${a.id}: duplicate id`] : []),
];

const actorLinkErrors = (a, ids, screens, resolve) => [
  ...(a.inherits ?? []).filter((p) => !ids.has(p) || p === a.id).map((p) => `actor ${a.id}: inherits unknown actor ${p}`),
  ...(a.screens ?? []).filter((s) => !screens.has(s)).map((s) => `actor ${a.id}: unknown screen ${s}`),
  ...refErrors(`actor ${a.id}`, a.refs, resolve),
];

function actorListErrors(rec, screens, resolve) {
  const errors = [];
  const ids = new Set();
  for (const a of rec.actors ?? []) {
    errors.push(...actorIdErrors(a, ids));
    ids.add(a.id);
  }
  for (const a of rec.actors ?? []) errors.push(...actorLinkErrors(a, ids, screens, resolve));
  return { errors, ids };
}

function matrixErrors(m, ids, resolve) {
  const errors = (m.columns ?? []).filter((c) => !ids.has(c)).map((c) => `matrix: unknown column actor ${c}`);
  const cols = new Set(m.columns ?? []);
  for (const r of (m.groups ?? []).flatMap((g) => (g.rows ?? []).map((row) => ({ ...row, where: `matrix ${g.title} / ${String(row.op).slice(0, 40)}` })))) {
    for (const c of Object.keys(r.cells ?? {})) if (!cols.has(c)) errors.push(`${r.where}: cell for unknown column ${c}`);
    errors.push(...refErrors(r.where, r.refs, resolve));
  }
  return errors;
}

/** Gate: unique known actors, known inherits/screens/columns/cells, resolvable refs, use-case actors listed. */
export function checkActors(pkgDir, rec, useCases, ui) {
  const resolve = packageResolver(pkgDir);
  const { errors, ids } = actorListErrors(rec, new Set(ui.screens.map((s) => s.id)), resolve);
  for (const uc of useCases) if (uc.actor && !ids.has(uc.actor)) errors.push(`use case ${uc.id}: actor ${uc.actor} is not in diagrams/actors.json`);
  return rec.matrix ? [...errors, ...matrixErrors(rec.matrix, ids, resolve)] : errors;
}

/** Catalog data: actors with derived use cases, screens (record + use-case screens) and op count. */
export function actorsData(rec, useCases) {
  const rows = (rec.matrix?.groups ?? []).flatMap((g) => g.rows ?? []);
  const actors = (rec.actors ?? []).map((a) => {
    const ucs = useCases.filter((u) => u.actor === a.id).map((u) => u.id);
    const viaUc = useCases.filter((u) => u.actor === a.id).flatMap((u) => u.screens ?? []);
    return {
      ...a,
      inherits: a.inherits ?? [],
      refs: a.refs ?? [],
      useCases: ucs,
      screens: [...new Set([...(a.screens ?? []), ...viaUc])].sort(),
      allowed: rows.filter((r) => allows(r.cells?.[a.id])).length,
    };
  });
  return { actors, matrix: rec.matrix ? { columns: rec.matrix.columns ?? [], groups: rec.matrix.groups ?? [] } : null };
}
