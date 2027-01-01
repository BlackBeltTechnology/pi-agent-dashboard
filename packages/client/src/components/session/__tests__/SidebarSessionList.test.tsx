/** See change: reduce-client-per-event-cost (D4). */
import { cleanup, render } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SessionList } from "../SessionList.js";
import { SidebarSessionList } from "../SidebarSessionList.js";

type ListProps = ComponentProps<typeof SessionList>;
const seen = vi.hoisted(() => ({ props: [] as unknown[] }));
vi.mock("../SessionList.js", () => ({
  SessionList: (props: unknown) => {
    seen.props.push(props);
    return null;
  },
}));
const last = () => seen.props.at(-1) as ListProps;

const sessions: ListProps["sessions"] = [];
/** Fresh handlers and fresh, equal collections on every call, as `App` builds them per frame. */
const props = (over: Partial<ListProps> = {}): ListProps => ({
  sessions,
  onSelect: () => {},
  addSpawningCwd: () => {},
  contextUsageMap: new Map([["s1", { tokens: 5, contextWindow: 10, compaction: { reason: "manual" } as never }]]),
  inflightBashMap: new Map([["s1", [{ toolCallId: "t", command: "ls", startedAt: 1 } as never]]]),
  historyPhaseMap: new Map([["s1", { phase: "loading" } as never]]),
  retryAttemptMap: new Map([["s1", 2]]),
  errorSessionIds: new Set(["s1"]),
  ...over,
});

beforeEach(() => {
  seen.props.length = 0;
});
afterEach(cleanup);

it("fresh handlers and equal collections cause no extra SessionList render", () => {
  const view = render(<SidebarSessionList {...props()} />);
  view.rerender(<SidebarSessionList {...props()} />);
  view.rerender(<SidebarSessionList {...props()} />);
  expect(seen.props).toHaveLength(1);
});

it.each<[string, Partial<ListProps>]>([
  ["context usage", { contextUsageMap: new Map([["s1", { tokens: 6, contextWindow: 10, compaction: { reason: "manual" } as never }]]) }],
  ["compaction inside context usage", { contextUsageMap: new Map([["s1", { tokens: 5, contextWindow: 10, compaction: { reason: "auto" } as never }]]) }],
  ["a running bash tool", { inflightBashMap: new Map([["s1", [{ toolCallId: "t", command: "pwd", startedAt: 1 } as never]]]) }],
  ["one more bash tool", { inflightBashMap: new Map([["s1", [{ toolCallId: "t", command: "ls", startedAt: 1 } as never, { toolCallId: "u" } as never]]]) }],
  ["the history phase", { historyPhaseMap: new Map([["s1", { phase: "failed" } as never]]) }],
  ["the retry attempt", { retryAttemptMap: new Map([["s1", 3]]) }],
  ["a different key", { retryAttemptMap: new Map([["s2", 2]]) }],
  ["the error ids", { errorSessionIds: new Set(["s2"]) }],
])("a change of %s causes one render with the new value", (_name, over) => {
  const view = render(<SidebarSessionList {...props()} />);
  view.rerender(<SidebarSessionList {...props(over)} />);
  expect(seen.props).toHaveLength(2);
  for (const [key, value] of Object.entries(over)) expect(last()[key as keyof ListProps]).toBe(value);
});

it("runs the latest handler after a skipped render", () => {
  const first = vi.fn();
  const latest = vi.fn();
  const view = render(<SidebarSessionList {...props({ onSelect: first })} />);
  view.rerender(<SidebarSessionList {...props({ onSelect: latest })} />);
  expect(seen.props).toHaveLength(1);
  last().onSelect("s1");
  expect(first).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledWith("s1");
});

it("an absent handler stays undefined, and appears when it is supplied", () => {
  const view = render(<SidebarSessionList {...props({ onRename: undefined })} />);
  expect(last().onRename).toBeUndefined();
  const onRename = vi.fn();
  view.rerender(<SidebarSessionList {...props({ onRename })} />);
  expect(seen.props).toHaveLength(2);
  last().onRename?.("s1", "n");
  expect(onRename).toHaveBeenCalledWith("s1", "n");
  view.rerender(<SidebarSessionList {...props({ onRename: undefined })} />);
  expect(last().onRename).toBeUndefined();
});

// test-plan #P5. See change: add-app-bar-status-slot.
it("the app-bar status element causes no extra SessionList render over 20 parent re-renders", () => {
  // Same shape as App's `APP_BAR_STATUS` module constant (pinned by app-bar-status-mount.test.ts).
  const appBarStatus = <i />;
  const view = render(<SidebarSessionList {...props({ appBarStatus })} />);
  for (let i = 0; i < 20; i++) view.rerender(<SidebarSessionList {...props({ appBarStatus })} />);
  expect(seen.props).toHaveLength(1);
  expect(last().appBarStatus).toBe(appBarStatus);
});
