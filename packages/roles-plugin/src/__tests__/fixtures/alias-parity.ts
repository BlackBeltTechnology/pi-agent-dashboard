/**
 * Loader for the alias parity corpus (`alias-parity.json`) and its divergence
 * list. Case ids are `<config>|<ref>`. See change: extract-roles-from-core
 * (design "Testing strategy" 1, task 1.1).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

export interface AliasParityCorpus {
  registry: Array<{ provider: string; id: string; reasoning: boolean }>;
  configs: Record<string, { description: string; providersJson: string | null }>;
  refs: string[];
  defaults: { configs: string[]; models: string[]; thinkingLevels: string[] };
  naming: { configs: string[] };
}

export interface AliasParityCase {
  caseId: string;
  config: string;
  ref: string;
  providersJson: string | null;
}

export function loadAliasParityCorpus(): AliasParityCorpus {
  return JSON.parse(readFileSync(join(here, "alias-parity.json"), "utf8")) as AliasParityCorpus;
}

/** Divergence list: case id → proposal divergence reason number (1-4). */
export function loadAliasParityDivergences(): Record<string, number> {
  return JSON.parse(readFileSync(join(here, "alias-parity.divergences.json"), "utf8")) as Record<string, number>;
}

/** Every config × ref row of the corpus, in corpus order. */
export function aliasParityCases(corpus: AliasParityCorpus = loadAliasParityCorpus()): AliasParityCase[] {
  const out: AliasParityCase[] = [];
  for (const [config, { providersJson }] of Object.entries(corpus.configs)) {
    for (const ref of corpus.refs) out.push({ caseId: `${config}|${ref}`, config, ref, providersJson });
  }
  return out;
}
