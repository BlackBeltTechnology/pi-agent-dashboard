// Detail worker: `show` of one ticket at a time, used for nothing else, so that the server can end a stuck call by
// ending this thread. A result over the limit never leaves it. See change: add-ticket-boardui (design D2, D10).
import { parentPort } from "node:worker_threads";
import { openTree, plainError } from "./worker-api.mjs";

const running = new Map();

async function detail({ root, key, maxBytes }, signal) {
  const tickets = await openTree(root);
  const show = await tickets.show(key, { signal });
  if (Buffer.byteLength(JSON.stringify(show)) <= maxBytes) return { show };
  try {
    return { tooLarge: true, ...(await tickets.preview(key, { signal })) };
  } catch {
    return { tooLarge: true };
  }
}

parentPort.on("message", async (message) => {
  if (message.cancel !== undefined) {
    running.get(message.cancel)?.abort();
    return;
  }
  const controller = new AbortController();
  running.set(message.id, controller);
  try {
    parentPort.postMessage({ id: message.id, value: await detail(message, controller.signal) });
  } catch (error) {
    parentPort.postMessage({ id: message.id, error: plainError(error) });
  } finally {
    running.delete(message.id);
  }
});
