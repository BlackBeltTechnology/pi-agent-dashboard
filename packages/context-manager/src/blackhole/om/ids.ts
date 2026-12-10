// Forked from pi-blackhole v0.5.20 src/om/ids.ts (MIT, © 2026 k0valik).
import { createHash } from "node:crypto";

export function hashId(content: string): string {
  return createHash("sha256").update(content).digest("hex").slice(0, 12);
}
