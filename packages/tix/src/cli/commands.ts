/** Every command: its arguments, the one operation of the API it calls, and its text for people. No ticket logic here. */
import { type AttachResult, type EditChanges, type FetchResult, type InitResult, type LinkTarget, type ListResult, type NewResult, type NextResult, type NoteResult, type ResolveResult, type SearchResult, type ShowResult, TicketError, type TicketResult, type Tickets, type UnlinkTarget, type ValidateResult } from "@blackbelt-technology/tix-api/api";
import { type Args, absolute, assignment, bodyFile, FILTER_FLAGS, type Flags, fieldText, fieldValue, filters, given, usage, wholeNumber } from "./args.js";
import type { Context } from "./context.js";
import { editInEditor } from "./editor.js";
import { diagnosticLines, followUpLines, hitLines, plainLine, ticketLine, ticketPage, ticketTable } from "./output.js";

export interface Command<R = unknown> {
  summary: string;
  /** Names of the positional arguments; one in brackets may be left out. */
  takes: readonly string[];
  flags: Flags;
  /** Needs git, so it is refused with `--root`. */
  git?: true;
  /** May wait for the write lock, or run `git` while it holds it. */
  locks?: true;
  /** Reads the default branch: `TIX_BASE` applies. */
  base?: true;
  run(call: Call): Promise<R>;
  text(result: R): string;
}

export interface Call {
  ctx: Context;
  args: Args;
  json: boolean;
  /** Opens the tree. Not used by `init`. */
  tickets(): Promise<Tickets>;
}

/** Ties the result of `run` to the argument of `text`. */
const define = <R>(command: Command<R>): Command => command as Command;

const BASE: Flags = { base: { value: "ref", help: "the default branch to compare with (also TIX_BASE)" } };
const URL_FLAG: Flags = { url: { value: "url", help: "https URL of the commit, or of a ticket of another repository" } };
const TARGETS: Flags = {
  pr: { value: "url", help: "a pull request" },
  commit: { value: "repo@sha", help: "a commit" },
  change: { value: "name", help: "an openspec change" },
  path: { value: "dir", help: "only the change in this directory" },
  rel: { value: "relation", help: "a relation to the ticket <KEY2>" },
};
const CREATE_FLAGS: Flags = {
  component: { value: "name", many: true, help: "component" },
  module: { value: "name", many: true, help: "module" },
  label: { value: "name", many: true, help: "label" },
};

const LISTS = [
  ["component", "components", "Components"],
  ["module", "modules", "Modules"],
  ["label", "labels", "Labels"],
  ["fix-version", "fixVersions", "FixVersions"],
] as const;

const one = ({ ticket }: TicketResult): string => ticketLine(ticket);

function target(args: Args): Record<string, unknown> {
  const [, key] = args.positionals;
  return given({ pr: args.text("pr"), commit: args.text("commit"), change: args.text("change"), path: args.text("path"), rel: args.text("rel"), key });
}

function editChanges(ctx: Context, args: Args): EditChanges {
  const rank = args.text("rank");
  const set = args.all("set")?.map((text) => {
    const [name, value] = assignment(text, "set");
    return [name, fieldValue(name, value)] as const;
  });
  const lists = LISTS.flatMap(([flag, name, suffix]) => [
    [name, args.all(flag)],
    [`add${suffix}`, args.all(`add-${flag}`)],
    [`remove${suffix}`, args.all(`remove-${flag}`)],
  ]);
  return given({
    title: args.text("title"),
    type: args.text("type"),
    priority: args.text("priority"),
    rank: rank === undefined ? undefined : rank === "" ? null : wholeNumber(rank, "--rank"),
    parent: args.text("parent"),
    description: bodyFile(ctx, args.text("body-file")),
    // `--label ""` empties the list.
    ...Object.fromEntries(lists.map(([name, values]) => [name as string, (values as string[] | undefined)?.filter((v) => v !== "")])),
    set: set && Object.fromEntries(set),
    unset: args.all("unset"),
  });
}

/**
 * `1.2` is a number, but a version name where the key takes text. The repo's schema decides: the API refuses the
 * wrong one before it writes and names the key, which is then given as text.
 */
async function editFields(tickets: Tickets, key: string, args: Args, changes: EditChanges): Promise<TicketResult> {
  const refused = new Map<string, unknown>();
  for (;;) {
    try {
      return await tickets.edit(key, changes);
    } catch (error) {
      const field = error instanceof TicketError && error.code === "usage" ? error.details.field : undefined;
      const given = args.all("set")?.map((text) => assignment(text, "set")).findLast(([name]) => name === field);
      const text = given && fieldText(...given);
      if (field === undefined || text === undefined || refused.has(field)) throw refused.get(field ?? "") ?? error;
      refused.set(field, error);
      changes = { ...changes, set: { ...changes.set, [field]: text } };
    }
  }
}

export const COMMANDS: Readonly<Record<string, Command>> = {
  init: define<InitResult>({
    summary: "create tickets/ in this repository; a re-run only adds what is missing",
    takes: [],
    flags: {
      prefix: { value: "P", help: "prefix of the ticket keys, for example JNG" },
      "lfs-url": { value: "url", help: "a separate Git LFS server for the whole repository" },
    },
    git: true,
    run: ({ ctx, args }) => {
      const prefix = args.text("prefix");
      if (prefix === undefined) throw usage("init needs --prefix <P>");
      return ctx.initTickets(given({ root: ctx.cwd, prefix, lfsUrl: args.text("lfs-url") }));
    },
    text: ({ root, created, updated, skipped }) =>
      [`tickets of ${plainLine(root)}`, ...created.map((p) => `created: ${p}`), ...updated.map((p) => `updated: ${p}`), ...skipped.map((p) => `kept: ${p}`)].join("\n"),
  }),
  new: define<NewResult>({
    summary: "create a ticket in the initial state",
    takes: ["type", "title"],
    flags: {
      parent: { value: "KEY", help: "parent ticket" },
      priority: { value: "name", help: "priority" },
      ...CREATE_FLAGS,
      "body-file": { value: "file", help: "description; - reads standard input" },
      status: { value: "state", help: "create in a `done`-category state; needs --confirm-done" },
      resolution: { value: "name", help: "resolution, with --status" },
      "confirm-done": { help: "the user has confirmed the creation in a done state" },
      ...BASE,
    },
    locks: true,
    base: true,
    run: async ({ ctx, args, tickets }) => {
      const [type, title] = args.positionals;
      const options = given({
        parent: args.text("parent"),
        priority: args.text("priority"),
        components: args.all("component"),
        modules: args.all("module"),
        labels: args.all("label"),
        description: bodyFile(ctx, args.text("body-file")),
        base: args.text("base"),
        status: args.text("status"),
        resolution: args.text("resolution"),
        confirmDone: args.on("confirm-done") || undefined,
      });
      return (await tickets()).new(type, title, options);
    },
    text: one,
  }),
  list: define<ListResult>({
    summary: "list tickets",
    takes: [],
    flags: FILTER_FLAGS,
    run: async ({ args, tickets }) => {
      const wanted = filters(args);
      return (await tickets()).list({ filters: wanted });
    },
    text: ({ tickets }) => ticketTable(tickets),
  }),
  search: define<SearchResult>({
    summary: "search titles, descriptions and comments, best match first",
    takes: ["query"],
    flags: { ...FILTER_FLAGS, limit: { value: "n", help: "at most this many hits (default 10)" } },
    run: async ({ args, tickets }) => {
      const [query] = args.positionals;
      if (query.trim() === "") throw usage("the query is empty; `tix list` lists tickets without one");
      const limit = args.text("limit");
      const options = given({ filters: filters(args), limit: limit === undefined ? undefined : wholeNumber(limit, "--limit") });
      return (await tickets()).search(query, options);
    },
    text: ({ hits }) => hitLines(hits),
  }),
  show: define<ShowResult>({
    summary: "show a ticket with its history, relations, comments and attachments",
    takes: ["KEY"],
    flags: {},
    run: async ({ args, tickets }) => (await tickets()).show(args.positionals[0]),
    text: ticketPage,
  }),
  next: define<NextResult>({
    summary: "take the next ready ticket: assign it to you and start it",
    takes: [],
    flags: {
      component: { value: "name", help: "of this component" },
      module: { value: "name", help: "that references this module" },
      backward: { help: "the user has confirmed a move backward" },
    },
    locks: true,
    run: async ({ args, tickets }) =>
      (await tickets()).next(given({ component: args.text("component"), module: args.text("module"), backward: args.on("backward") || undefined })),
    text: ({ ticket }) => (ticket ? ticketLine(ticket) : "no ticket is ready"),
  }),
  claim: define<TicketResult>({
    summary: "assign a ticket to you and start it",
    takes: ["KEY"],
    flags: {
      force: { help: "take it from somebody else or from another worktree" },
      backward: { help: "claim a ticket that is past the start state" },
    },
    locks: true,
    run: async ({ args, tickets }) => (await tickets()).claim(args.positionals[0], given({ force: args.on("force") || undefined, backward: args.on("backward") || undefined })),
    text: one,
  }),
  release: define<TicketResult>({
    summary: "give a ticket back: no assignee, initial state",
    takes: ["KEY"],
    flags: { force: { help: "release a ticket of somebody else" } },
    locks: true,
    run: async ({ args, tickets }) => (await tickets()).release(args.positionals[0], given({ force: args.on("force") || undefined })),
    text: one,
  }),
  move: define<TicketResult>({
    summary: "move a ticket to another state",
    takes: ["KEY", "status"],
    flags: {
      reason: { value: "text", help: "recorded as a comment" },
      resolution: { value: "name", help: "resolution of a done state; also changes it in place" },
      of: { value: "KEY2", help: "with `duplicate`: the ticket this one duplicates" },
    },
    locks: true,
    run: async ({ args, tickets }) => {
      const [key, status] = args.positionals;
      return (await tickets()).move(key, status, given({ reason: args.text("reason"), resolution: args.text("resolution"), of: args.text("of") }));
    },
    text: one,
  }),
  link: define<TicketResult>({
    summary: "link a pull request, a commit, a change or another ticket",
    takes: ["KEY", "[KEY2]"],
    flags: { ...TARGETS, ...URL_FLAG, archived: { help: "with --change: the change was archived, link its new place" } },
    locks: true,
    run: async ({ args, tickets }) => {
      const link = given({ ...target(args), url: args.text("url"), archived: args.on("archived") || undefined });
      return (await tickets()).link(args.positionals[0], link as unknown as LinkTarget);
    },
    text: one,
  }),
  unlink: define<TicketResult>({
    summary: "remove a link, on both sides",
    takes: ["KEY", "[KEY2]"],
    flags: TARGETS,
    locks: true,
    run: async ({ args, tickets }) => (await tickets()).unlink(args.positionals[0], target(args) as unknown as UnlinkTarget),
    text: one,
  }),
  note: define<NoteResult>({
    summary: "add a comment",
    takes: ["KEY", "[text]"],
    flags: {
      "body-file": { value: "file", help: "the comment; - reads standard input" },
      theme: { value: "theme", many: true, help: "a theme of `comment_themes`" },
    },
    locks: true,
    run: async ({ ctx, args, tickets }) => {
      const [key, text] = args.positionals;
      const file = args.text("body-file");
      if ((text === undefined) === (file === undefined)) throw usage("note takes the text or --body-file, one of them");
      const body = text ?? (bodyFile(ctx, file) as string);
      return (await tickets()).note(key, body, given({ themes: args.all("theme") }));
    },
    text: ({ id, ticket }) => `${id}  ${ticketLine(ticket)}`,
  }),
  attach: define<AttachResult>({
    summary: "attach a file through Git LFS, or a repo: or https: reference",
    takes: ["KEY", "file"],
    flags: { type: { value: "mime", help: "MIME type; guessed from the name" } },
    locks: true,
    run: async ({ ctx, args, tickets }) => {
      const [key, source] = args.positionals;
      const reference = source.startsWith("repo:") || /^[a-z][a-z0-9+.-]+:\/\//i.test(source);
      return (await tickets()).attach(key, reference ? source : absolute(ctx, source), given({ type: args.text("type") }));
    },
    text: ({ attachment }) => plainLine(`${attachment.id}  ${attachment.location}`),
  }),
  fetch: define<FetchResult>({
    summary: "download one attachment into place",
    takes: ["KEY", "id"],
    flags: {},
    git: true,
    run: async ({ args, tickets }) => (await tickets()).fetch(args.positionals[0], args.positionals[1]),
    text: ({ path }) => plainLine(path),
  }),
  edit: define<TicketResult>({
    summary: "change fields; without a field flag, in $EDITOR",
    takes: ["KEY"],
    flags: {
      title: { value: "text", help: "title" },
      type: { value: "name", help: "type" },
      priority: { value: "name", help: 'priority; "" clears it' },
      rank: { value: "n", help: 'place in the order; "" clears it' },
      parent: { value: "KEY", help: 'parent; "" clears it' },
      "body-file": { value: "file", help: "description; - reads standard input" },
      ...Object.fromEntries(
        LISTS.flatMap(([flag]) => [
          [flag, { value: "name", many: true as const, help: `the ${flag.replace("-", " ")}s, instead of the present ones` }],
          [`add-${flag}`, { value: "name", many: true as const, help: `one more ${flag.replace("-", " ")}` }],
          [`remove-${flag}`, { value: "name", many: true as const, help: `one ${flag.replace("-", " ")} less` }],
        ]),
      ),
      set: { value: "key=value", many: true, help: "any static key of tickets/.schema/ticket.json; the value is `x` or `[a, b]`" },
      unset: { value: "key", many: true, help: "remove a key" },
    },
    locks: true,
    run: async ({ ctx, args, json, tickets }) => {
      const [key] = args.positionals;
      const changes = editChanges(ctx, args);
      if (Object.keys(changes).length > 0) return editFields(await tickets(), key, args, changes);
      if (json || !ctx.interactive) throw usage("edit needs a field flag; the editor opens only in a terminal and without --json");
      return editInEditor(ctx, await tickets(), key);
    },
    text: one,
  }),
  resolve: define<ResolveResult>({
    summary: "settle the ticket files of a merge",
    takes: [],
    flags: {
      ...BASE,
      "drop-event": { value: "KEY", pair: true, many: true, help: "remove an event only this branch has: KEY and event id" },
      reid: { value: "KEY", pair: true, many: true, help: "give a new id to an event, comment or attachment of this branch: KEY and id" },
    },
    git: true,
    locks: true,
    base: true,
    run: async ({ args, tickets }) => (await tickets()).resolve(given({ base: args.text("base"), dropEvents: args.pairs("drop-event"), reid: args.pairs("reid") })),
    text: ({ paths, renumbered, followUps }) =>
      [
        ...renumbered.map(({ from, to }) => `${from} is now ${to}`),
        ...(paths.length === 0 ? ["nothing to stage"] : paths.map((path) => `to stage: ${plainLine(path)}`)),
        ...followUpLines(followUps),
      ].join("\n"),
  }),
  validate: define<ValidateResult>({
    summary: "check all tickets, or one; --fix applies former names",
    takes: ["[KEY]"],
    flags: {
      base: { value: "ref", help: "also compare with this ref: key collisions, stale moves, changed history" },
      "allow-import": { help: "accept imported tickets that are new against --base" },
      "fix-derived": { help: "repair derived files and interrupted writes" },
      "drop-torn-line": { value: "KEY", many: true, help: "drop the unreadable last event line of this ticket" },
      fix: { help: "as --fix-derived, and replace former names of keys and values" },
      "rename-key": { value: "role=key", many: true, help: "with --fix: the user has confirmed this key rename" },
    },
    locks: true,
    run: async ({ args, tickets }) => {
      const renames = args.all("rename-key")?.map((text) => assignment(text, "rename-key"));
      return (await tickets()).validate(
        given({
          key: args.positionals[0],
          base: args.text("base"),
          allowImport: args.on("allow-import") || undefined,
          fixDerived: args.on("fix-derived") || undefined,
          dropTornLine: args.all("drop-torn-line"),
          fix: args.on("fix") || undefined,
          renameKey: renames && Object.fromEntries(renames),
        }),
      );
    },
    text: ({ diagnostics, paths = [] }) => [...diagnosticLines(diagnostics), ...paths.map((path) => `written: ${plainLine(path)}`), "no errors"].join("\n"),
  }),
};
