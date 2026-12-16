/**
 * Pending access edits of one account card (the draft that Apply sends as ONE product change). Pure, no React.
 * `null` = turn off; an entry equal to the stored selection is dropped, so reverting by hand clears it.
 * See change: batch-google-product-changes.
 */
import { levelRank, type Product, type ProductSelection } from "../shared/products.js";
import type { ProductWish } from "./AccountCard.js";
import type { AccountSummary } from "./types.js";

export type Draft = Partial<Record<Product, ProductWish>>;

/** Options that are on, sorted (`{filters:false}` ≡ absent). */
const onOptions = (sel: ProductSelection | undefined | null): string =>
  Object.entries(sel?.options ?? {})
    .filter(([, on]) => on)
    .map(([k]) => k)
    .sort()
    .join(",");

function same(wish: ProductWish | undefined, stored: ProductSelection | undefined): boolean {
  if (!wish) return !stored;
  return !!stored && wish.level === stored.level && onOptions(wish) === onOptions(stored);
}

/** The draft after one edit of `product`; an edit equal to the stored selection removes the entry. */
export function editDraft(acct: AccountSummary, draft: Draft, product: Product, wish: ProductWish): Draft {
  const next = { ...draft };
  if (same(wish, acct.products[product])) delete next[product];
  else next[product] = wish;
  return next;
}

/** What a control shows: the draft wins over the stored selection. */
export function effective(acct: AccountSummary, draft: Draft, product: Product): ProductSelection | undefined {
  return product in draft ? (draft[product] ?? undefined) : acct.products[product];
}

/** Products the draft turns on, raises, or turns an option on for (off → on). */
export function raisedProducts(acct: AccountSummary, draft: Draft): Product[] {
  return (Object.keys(draft) as Product[]).filter((p) => {
    const w = draft[p];
    const cur = acct.products[p];
    if (!w) return false;
    if (!cur || levelRank(p, w.level) > levelRank(p, cur.level)) return true;
    return Object.entries(w.options ?? {}).some(([k, on]) => on && !cur.options?.[k]);
  });
}

/** A raise in the draft: Google MAY ask for a sign-in (the server decides). */
export function hasRaise(acct: AccountSummary, draft: Draft): boolean {
  return raisedProducts(acct, draft).length > 0;
}

/** The stored selection is what the wish asked for (a wish without options keeps the stored ones). */
export function matchesWish(wish: ProductWish | undefined, stored: ProductSelection | undefined): boolean {
  if (!wish || !stored || wish.level !== stored.level) return false;
  return wish.options === undefined || onOptions(wish) === onOptions(stored);
}
