/** Tells the folder entry that a board was opened: the server can count the folder's tickets from then on. */
const listeners = new Set<(cwd: string) => void>();

export function announceOpened(cwd: string): void {
  for (const listener of listeners) listener(cwd);
}
export function onOpened(listener: (cwd: string) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
