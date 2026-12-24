/** Entry of the background process of `update.ts`: one request for the newest version, then the cache file. */
import { isVersion, PACKAGE, writeKnown } from "./update.js";

const LARGEST_ANSWER = 64 * 1024;

const [registry, path] = process.argv.slice(2);
try {
  const url = `${registry.replace(/\/+$/, "")}/-/package/${PACKAGE.replaceAll("/", "%2f")}/dist-tags`;
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  let text = "";
  const decoder = new TextDecoder();
  if (response.ok && response.body) {
    for await (const chunk of response.body) {
      text += decoder.decode(chunk, { stream: true });
      if (text.length > LARGEST_ANSWER) throw new Error("the answer is too long");
    }
    const { latest } = JSON.parse(text) as { latest?: unknown };
    if (isVersion(latest)) writeKnown(path, { latest, checkedAt: Date.now() });
  }
} catch {
  // Best effort: the parent has recorded the attempt, and the next one is tomorrow.
}
