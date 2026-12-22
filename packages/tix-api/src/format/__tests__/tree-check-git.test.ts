import { expect, it } from "vitest";
import { create, type Event, move, tree } from "./helpers/fixture.js";
import { checkLanding } from "./helpers/git.js";

it("names the event of a stale move (E288)", () => {
  const before = [create(), move("todo", "in-progress")];
  const files = (list: Event[]) => tree({ tickets: { "JNG-10": { events: list } } });
  expect(checkLanding(files(before), files([...before, move("todo", "done", { id: "7K2M9P" })]))).toMatchObject([
    { rule: "move-from-stale", eventId: "7K2M9P", file: "tickets/JNG-10/events.jsonl", line: 3 },
  ]);
});
