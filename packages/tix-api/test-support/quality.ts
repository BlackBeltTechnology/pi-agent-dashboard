/** Queries for tickets somebody half remembers, as design A5 measured them: each looks for one known ticket. */
import type { Tickets } from "../src/api/types.js";
import { random } from "../src/format/__tests__/helpers/fixture.js";
import type { JngText } from "./generator.js";

interface Kind {
  name: string;
  /** `undefined` when the ticket has too little text for this kind. */
  query(ticket: JngText, pick: (words: string[], n: number) => string[] | undefined): string | undefined;
}

const wordsOf = (text: string): string[] => [...new Set(text.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4))];
/** Without its last third, at least one character and never below three. */
const cut = (word: string): string => word.slice(0, Math.max(3, Math.floor((word.length * 2) / 3)));
const notIn = (words: string[], text: string): string[] => words.filter((w) => !text.toLowerCase().includes(w.toLowerCase()));

const KINDS: Kind[] = [
  { name: "key", query: (t) => t.key },
  { name: "title", query: (t) => t.title },
  { name: "closed title", query: (t) => (t.closed ? t.title : undefined) },
  { name: "3 title words", query: (t, pick) => pick(wordsOf(t.title), 3)?.join(" ") },
  { name: "2 title words", query: (t, pick) => pick(wordsOf(t.title), 2)?.join(" ") },
  { name: "3 title words, one cut", query: (t, pick) => pick(wordsOf(t.title), 3)?.map((w, i) => (i === 0 ? cut(w) : w)).join(" ") },
  { name: "3 title words, two cut", query: (t, pick) => pick(wordsOf(t.title), 3)?.map((w, i) => (i < 2 ? cut(w) : w)).join(" ") },
  { name: "title and 2 description words", query: (t, pick) => mixed(t, t.description, pick) },
  { name: "title and 2 comment words", query: (t, pick) => mixed(t, t.comments.join(" "), pick) },
];

function mixed(ticket: JngText, text: string, pick: (words: string[], n: number) => string[] | undefined): string | undefined {
  const [title, rest] = [pick(wordsOf(ticket.title), 1), pick(notIn(wordsOf(text), ticket.title), 2)];
  return title && rest && [...title, ...rest].join(" ");
}

export interface Share {
  queries: number;
  /** Percent of the queries whose ticket is in the first ten, and first. */
  top10: number;
  first: number;
}

/** Search for every ticket with every kind of query. */
export async function measure(tickets: Tickets, sample: readonly JngText[], seed = 5): Promise<Record<string, Share>> {
  const next = random(seed);
  const pick = (words: string[], n: number): string[] | undefined => {
    if (words.length < n) return undefined;
    const left = [...words];
    return Array.from({ length: n }, () => left.splice(Math.floor(next() * left.length), 1)[0]);
  };
  const shares: Record<string, Share> = {};
  for (const { name, query } of KINDS) {
    let [queries, top10, first] = [0, 0, 0];
    // Keys and titles must always be found; for the rest every other ticket tells enough.
    const asked = /key|title$/.test(name) ? sample : sample.filter((_, i) => i % 2 === 0);
    for (const ticket of asked) {
      const text = query(ticket, pick);
      if (text === undefined) continue;
      queries++;
      const place = (await tickets.search(text)).hits.findIndex((h) => h.key === ticket.key);
      if (place >= 0) top10++;
      if (place === 0) first++;
    }
    const percent = (n: number) => Math.round((1000 * n) / queries) / 10;
    shares[name] = { queries, top10: percent(top10), first: percent(first) };
  }
  return shares;
}
