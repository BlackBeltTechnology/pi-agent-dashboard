/** Small ticket trees for the real API, built by the World of tix-api's own tests (`initTickets` and the format core). */
import { type Seed, World } from "../../../../tix-api/test-support/world.js";

export type { Seed };

/** Tickets in a plain directory; found through `TIX_ROOT`. Removed after each test. */
export const ticketTree = (seeds: Record<string, Seed>): Promise<World> =>
  World.createTree(seeds, (config) => {
    config.prefix = "JNG";
  });

export const titled = (title: string, seed: Seed = {}): Seed => ({ ...seed, static: { ...seed.static, title: JSON.stringify(title) } });
