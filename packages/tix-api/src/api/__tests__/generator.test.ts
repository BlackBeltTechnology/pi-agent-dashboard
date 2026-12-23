import { describe, expect, it } from "vitest";
import { ATTACHMENTS, COMMENTS, DESCRIPTION, EVENTS, JNG_TICKETS, jngTree, MOST_CHILDREN, quantile } from "../../../test-support/generator.js";
import { check, errors } from "../../format/__tests__/helpers/fixture.js";

const text = (content: string | Uint8Array | undefined): string => String(content ?? "");

describe("the JNG tree of the budgets", () => {
  it("is valid, and the same for the same seed", () => {
    const [a, b, c] = [jngTree({ tickets: 300 }), jngTree({ tickets: 300 }), jngTree({ tickets: 300, seed: 2 })];
    expect([...a]).toEqual([...b]);
    expect(text(a.get("tickets/JNG-7/ticket.md"))).not.toBe(text(c.get("tickets/JNG-7/ticket.md")));
    expect(errors(check(a))).toEqual([]);
  });

  it("has the measured sizes (D17)", { timeout: 120_000 }, () => {
    const files = jngTree();
    const keys = Array.from({ length: JNG_TICKETS }, (_, i) => `JNG-${i + 1}`);
    expect(files.has(`tickets/JNG-${JNG_TICKETS + 1}/ticket.md`)).toBe(false);
    const sorted = (value: (key: string) => number) => keys.map(value).sort((x, y) => x - y);
    const at = (values: number[], q: number) => values[Math.floor(q * (values.length - 1))];
    const count = (name: string, line: RegExp) => sorted((key) => text(files.get(`tickets/${key}/${name}`)).match(line)?.length ?? 0);

    const descriptions = sorted((key) => text(files.get(`tickets/${key}/ticket.md`)).split("\n---\n")[1].length);
    // The derived lines come on top of the description.
    for (const q of [0.75, 0.9, 0.99, 1]) expect(Math.abs(at(descriptions, q) - quantile(DESCRIPTION, q))).toBeLessThan(260 + quantile(DESCRIPTION, q) * 0.05);
    const events = count("events.jsonl", /\n/g);
    for (const q of [0.5, 0.9, 0.99]) expect(Math.abs(at(events, q) - quantile(EVENTS, q))).toBeLessThanOrEqual(2 + quantile(EVENTS, q) * 0.1);
    expect(events.at(-1)).toBeGreaterThanOrEqual(quantile(EVENTS, 1));
    expect(count("comments.md", /^### /gm).at(-1)).toBe(quantile(COMMENTS, 1));
    expect(count("attachments.md", /s\.png \| att/g).at(-1)).toBe(quantile(ATTACHMENTS, 1));
    expect(text(files.get("tickets/JNG-1/relations.md")).match(/^- \[JNG/gm)).toHaveLength(MOST_CHILDREN);
    const done = keys.filter((key) => /^status: done$/m.test(text(files.get(`tickets/${key}/ticket.md`)))).length;
    expect(Math.abs(done - 4571)).toBeLessThan(120);
  });
});
