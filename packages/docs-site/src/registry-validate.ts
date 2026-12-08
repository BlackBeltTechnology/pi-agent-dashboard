/**
 * Registry invariants (pure; filesystem facts are injected).
 * See change: add-end-user-docs (spec "Registry is validated").
 */

import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { type FeatureNode, isInternalCapability } from "./docs-registry.js";

export interface ValidateContext {
  specExists: (spec: string) => boolean;
  /** Content pages relative to src/content/docs, without extension. */
  pages: string[];
}

function checkSpecs(node: FeatureNode, ctx: ValidateContext, errors: string[]): void {
  if (node.specs.length === 0) errors.push(`feature ${node.id}: empty specs`);
  for (const spec of node.specs) {
    if (isInternalCapability(spec)) errors.push(`feature ${node.id}: internal capability ${spec}`);
    else if (!ctx.specExists(spec)) errors.push(`feature ${node.id}: unknown capability ${spec}`);
  }
}

function checkTargets(node: FeatureNode, names: Map<string, string>, errors: string[]): void {
  for (const t of node.shots) {
    const prev = names.get(t.name);
    if (prev) errors.push(`duplicate target name ${t.name} (features ${prev}, ${node.id})`);
    else names.set(t.name, node.id);
    if (t.kind !== "view" && !t.testid) errors.push(`target ${t.name}: ${t.kind} requires testid`);
    if (t.kind === "dialog" && !t.openVia?.length) errors.push(`target ${t.name}: dialog requires openVia`);
  }
}

function checkPages(registry: FeatureNode[], pageList: string[], errors: string[]): void {
  const featurePages = new Set(registry.map((n) => `${n.category}/${n.id}`));
  const pages = new Set(pageList);
  for (const slug of featurePages) if (!pages.has(slug)) errors.push(`feature ${slug}: no MDX page`);
  for (const page of pages) {
    if (page !== "index" && !featurePages.has(page)) errors.push(`page ${page}: no main feature`);
  }
}

/** Returns human-readable violations; empty = valid. */
export function validateRegistry(registry: FeatureNode[], ctx: ValidateContext): string[] {
  const errors: string[] = [];
  const names = new Map<string, string>();
  const visit = (node: FeatureNode): void => {
    checkSpecs(node, ctx, errors);
    checkTargets(node, names, errors);
    for (const child of node.children ?? []) visit(child);
  };
  for (const node of registry) visit(node);
  checkPages(registry, ctx.pages, errors);
  return errors;
}

/** List .md/.mdx pages under `root`, relative, extension stripped. */
export function listContentPages(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const abs = join(dir, entry);
      if (statSync(abs).isDirectory()) walk(abs);
      else if (/\.mdx?$/.test(entry)) out.push(relative(root, abs).replace(/\\/g, "/").replace(/\.mdx?$/, ""));
    }
  };
  walk(root);
  return out.sort();
}
