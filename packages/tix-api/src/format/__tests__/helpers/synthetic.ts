/** Generated trees of the performance fixtures (test-plan Q4): deterministic, valid, derived files included. */
import { type Event, eventId, type Files, type Json, link, move, pointer, type TicketSpec, tree } from "./fixture.js";

export interface SyntheticOptions {
  tickets?: number;
  config?: Json;
  /** Symmetric links per ticket, besides parent and child. */
  links?: number;
  /** Status names a move cycles through. */
  states?: string[];
  /** Extra events of the first ticket, for one long history. */
  longHistory?: number;
}

/** 6,320 tickets, each with 20 events, 5 comments and 2 attachments stored as LFS pointers. */
export function syntheticTree({ tickets = 6320, config, links = 1, states = ["todo", "in-progress", "in-review", "done"], longHistory = 0 }: SyntheticOptions = {}): Files {
  const key = (i: number) => `JNG-${((i + tickets) % tickets) + 1}`;
  const specs: Record<string, TicketSpec> = {};
  for (let i = 0; i < tickets; i++) {
    const events: Event[] = [{ op: "create", status: states[0] }];
    for (let n = 1; n <= links; n++) events.push(link("blocks", key(i + n)), link("is_blocked_by", key(i - n)));
    // Groups of four: the first is the parent of the others.
    if (i % 4 !== 0) events.push(link("parent", key(i - (i % 4))));
    else for (let n = 1; n < 4 && i + n < tickets; n++) events.push(link("child", key(i + n)));
    if (i % 5 === 0) events.push(link("relates_to", `EXT-${i + 1}`, { url: `https://x.example/browse/EXT-${i + 1}` }));
    let at = 0;
    const total = i === 0 && longHistory ? longHistory : Math.max(20, events.length);
    while (events.length < total) {
      if (events.length % 2) events.push(move(states[at % states.length], states[++at % states.length]));
      else events.push({ op: "assign", assignee: "Jane Doe" });
    }
    const oids = [0, 1].map((n) => (i * 2 + n).toString(16).padStart(64, "0"));
    specs[key(i)] = {
      events,
      static: { title: `Ticket ${i + 1}`, components: "[ESM, Runtime]", labels: "[backend]", rank: String(i) },
      description: "A paragraph of plain text that stands for a description.\n\n".repeat(8),
      comments: Array.from({ length: 5 }, (_, n) => `### 2026-11-0${n + 2} 10:00 · Jane Doe · c-${n + 1}\nthemes: decision\n\nA comment of ordinary length, decided.\n\n`).join(""),
      attachments: oids.map((oid, n) => [`${n + 1}`, "s.png", `attachments/${n + 1}-s.png`, "10", "image/png", oid, "Jane Doe", "2026-11-06T10:00:00Z"]),
      files: Object.fromEntries(oids.map((oid, n) => [`${n + 1}-s.png`, pointer(oid, 10)])),
    };
  }
  return tree({ config, tickets: specs });
}

/** The same tree with one more event in `count` tickets, derived files left stale. */
export function changedTickets(files: Files, count: number): Files {
  const out = new Map(files);
  for (let i = 1; i <= count; i++) {
    const path = `tickets/JNG-${i}/events.jsonl`;
    const event = { id: eventId(900_000 + i), ts: "2026-12-01T10:00:00Z", actor: "Jane Doe", op: "edit", fields: ["title"] };
    out.set(path, `${out.get(path)}${JSON.stringify(event)}\n`);
  }
  return out;
}
