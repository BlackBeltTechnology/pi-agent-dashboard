/**
 * Shared jsdom fixtures for the chat-virtual-rows selection tests (`liveSelectionRowSpan` & co): a container of
 * `data-index` / `data-row-key` rows, a selection helper and the row-span literals. Used by the blocking
 * `chat-virtual-rows.test.ts` and the nightly `chat-virtual-rows.budget.test.ts`.
 *
 * See change: migrate-budget-assertions (B-client-03).
 */

export const span = (min: number, max: number) => ({ min, max });
export const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

export interface SelectionDom {
  container: HTMLElement;
  rows: HTMLElement[];
  keyToIndex: Map<string, number>;
}

/** Mount `count` keyed rows (`k0..k<count-1>`) under a container appended to `document.body`. */
export function setupSelectionDom(count = 10): SelectionDom {
  const container = document.createElement("div");
  const rows = Array.from({ length: count }, (_, i) => {
    const row = document.createElement("div");
    row.setAttribute("data-index", String(i));
    row.setAttribute("data-row-key", `k${i}`);
    row.textContent = `row ${i}`;
    container.appendChild(row);
    return row;
  });
  document.body.appendChild(container);
  const keyToIndex = new Map(rows.map((_, i) => [`k${i}`, i] as [string, number]));
  return { container, rows, keyToIndex };
}

/** Select from the start of `startNode` to the end of `endNode`. */
export function selectBetween(startNode: Node, endNode: Node): void {
  const r = document.createRange();
  r.setStart(startNode.firstChild ?? startNode, 0);
  const end = endNode.firstChild ?? endNode;
  r.setEnd(end, end.textContent?.length ?? 0);
  const sel = window.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(r);
}

/** `afterEach` body: drop the mounted DOM and any live selection. */
export function resetSelectionDom(): void {
  document.body.innerHTML = "";
  window.getSelection()?.removeAllRanges();
}
