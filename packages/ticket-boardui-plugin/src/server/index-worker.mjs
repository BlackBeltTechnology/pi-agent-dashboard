// Index worker: reads tickets through the ticket API, takes file metadata, and watches. It keeps no cards; those live
// in the server's main thread. Calls overlap: the API gives the thread back between batches, so a small read is
// answered while a large one runs. See change: add-ticket-boardui (design D2, D3).
import { lstatSync, readdirSync, watch } from "node:fs";
import { join } from "node:path";
import { parentPort } from "node:worker_threads";
import { openTree, plainError } from "./worker-api.mjs";

const TICKET_KEY = /^[A-Z][A-Z0-9]*-[1-9][0-9]{0,14}$/;
const TICKET_FILES = ["ticket.md", "relations.md", "comments.md", "attachments.md", "events.jsonl"];
/** Tickets looked at before the thread is given back. */
const BATCH = 200;

const watchers = new Map();
const breathe = () => new Promise((resolve) => setImmediate(resolve));

function print(path) {
  let stat;
  try {
    stat = lstatSync(path, { throwIfNoEntry: false });
  } catch {
    return "?";
  }
  return stat ? `${stat.mode}:${stat.size}:${stat.mtimeMs}` : "";
}

function ticketPrint(dir) {
  let stat;
  try {
    stat = lstatSync(dir, { throwIfNoEntry: false });
  } catch {
    return "?";
  }
  if (!stat) return undefined;
  // A symlink is not followed: its files would be read through it.
  return stat.isDirectory() ? TICKET_FILES.map((name) => print(join(dir, name))).join("|") : `${stat.mode}`;
}

const ignored = (name) => name === ".lock" || name.endsWith(".tix-tmp");

/** Prints of the files outside ticket folders, `.schema/` included. */
function otherPrint(dir, names) {
  return names
    .filter((name) => !ignored(name))
    .sort()
    .flatMap((name) => {
      const path = join(dir, name);
      const own = `${name}=${print(path)}`;
      if (!lstatSync(path, { throwIfNoEntry: false })?.isDirectory()) return [own];
      return [own, ...readdirSync(path).sort().map((inner) => `${name}/${inner}=${print(join(path, inner))}`)];
    })
    .join("\n");
}

async function scan(root, only) {
  const dir = join(root, "tickets");
  const names = only ?? readdirSync(dir);
  const tickets = [];
  const others = [];
  let looked = 0;
  for (const name of names) {
    if (!TICKET_KEY.test(name)) {
      others.push(name);
      continue;
    }
    const value = ticketPrint(join(dir, name));
    if (value !== undefined) tickets.push([name, value]);
    if (++looked % BATCH === 0) await breathe();
  }
  return only ? { tickets } : { tickets, other: otherPrint(dir, others) };
}

const cardOf = (t) => ({
  key: t.key,
  title: t.title,
  status: t.status,
  type: t.type,
  priority: t.priority,
  assignee: t.assignee,
  rank: t.rank,
  created: t.created,
  resolved: t.resolved,
  components: t.components,
  labels: t.labels,
  referenced_modules: t.modules,
  parent: t.parent,
  relationCount: t.relationCount,
  commentCount: t.commentCount,
});

/** The prints come first: a file that changes during the read differs at the next scan. */
async function read({ root, keys }) {
  const prints = await scan(root, keys);
  const tickets = await openTree(root);
  const { config, tickets: found, unreadable, missing } = await tickets.board(keys ? { keys } : {});
  return { prints, config, cards: found.map(cardOf), unreadable, missing };
}

function unwatch(root) {
  watchers.get(root)?.close();
  watchers.delete(root);
}

function startWatch(root) {
  unwatch(root);
  const watcher = watch(join(root, "tickets"), { recursive: true }, (_event, file) => {
    parentPort.postMessage({ event: { root, file: file === null || file === undefined ? null : String(file) } });
  });
  watcher.on("error", (error) => {
    if (watchers.get(root) !== watcher) return;
    unwatch(root);
    parentPort.postMessage({ event: { root, error: String(error?.message ?? error) } });
  });
  watchers.set(root, watcher);
}

const run = {
  scan: ({ root }) => scan(root),
  read,
  watch: ({ root }) => startWatch(root),
  unwatch: ({ root }) => unwatch(root),
};

parentPort.on("message", async (message) => {
  let reply;
  try {
    reply = { value: await run[message.op](message) };
  } catch (error) {
    reply = { error: plainError(error) };
  }
  if (message.id !== undefined) parentPort.postMessage({ id: message.id, ...reply });
});
