import { describe, expect, it } from "vitest";
import type { FeatureNode, ShotTarget } from "../../src/docs-registry.js";
import { expectedSessionIds, planCapture, profileDefs } from "../plan.js";

const base = (name: string, over: Partial<ShotTarget> = {}): ShotTarget => ({ name, kind: "view", route: "/", ready: { testid: "x" }, ...over });
const feat = (id: string, shots: ShotTarget[]): FeatureNode => ({ id, title: id, category: "chat", specs: ["s"], blurb: "b", shots });
const profiles = profileDefs({
  enable: [{ package: "goal-plugin" }, { package: "chat-gateway", env: { PI_CHAT_GATEWAY_FAKE: "1" } }],
  exclude: {},
});
const step = { caption: "c", target: { testid: "x" }, do: [] };

describe("planCapture", () => {
  it("E24 a walk target keeps its mobile still in the walk's profile and plays the desktop walk", () => {
    const walkT = base("first", { viewports: ["desktop", "mobile"], walk: { seed: "first-run", steps: [step], outcome: "done" } });
    const plan = planCapture([feat("a", [walkT])], profiles);
    const profileBoot = plan.boots.find((b) => b.kind === "profile" && b.profile === "first-run");
    expect(profileBoot?.targets).toEqual([{ name: "first", viewports: ["mobile"], mode: "still" }]);
    const walkBoot = plan.boots.find((b) => b.kind === "walk");
    expect(walkBoot).toMatchObject({ profile: "first-run", targets: [{ name: "first", viewports: ["desktop"], mode: "walk" }] });
  });

  it("groups still targets by seed profile in profile order, then one boot per walk in registry order", () => {
    const nodes = [
      feat("a", [
        base("s-default"),
        base("s-first", { seed: "first-run" }),
        base("w1", { viewports: ["desktop"], walk: { steps: [step], outcome: "o" } }),
        base("s-default-2"),
      ]),
      feat("b", [base("w2", { viewports: ["desktop"], walk: { seed: "first-run", steps: [step], outcome: "o" } })]),
    ];
    const plan = planCapture(nodes, profiles);
    expect(plan.boots.map((b) => `${b.kind}:${b.profile}:${b.targets.map((t) => t.name).join("+")}`)).toEqual([
      "profile:default:s-default+s-default-2",
      "profile:first-run:s-first",
      "walk:default:w1",
      "walk:first-run:w2",
    ]);
  });

  it("a desktop-only walk target yields no still boot", () => {
    const plan = planCapture([feat("a", [base("w", { viewports: ["desktop"], walk: { steps: [step], outcome: "o" } })])], profiles);
    expect(plan.boots.map((b) => b.kind)).toEqual(["walk"]);
  });

  it("only= narrows to the named targets and drops empty boots", () => {
    const nodes = [feat("a", [base("x"), base("y", { seed: "first-run" })])];
    expect(planCapture(nodes, profiles, ["y"]).boots.map((b) => b.profile)).toEqual(["first-run"]);
  });

  it("rejects an unknown seed profile naming the target", () => {
    expect(() => planCapture([feat("a", [base("z", { seed: "plugin:nope" })])], profiles)).toThrow(/target z.*plugin:nope/);
  });

  it("recurses into children", () => {
    const parent = { ...feat("p", []), children: [feat("c", [base("child-shot")])] };
    expect(planCapture([parent], profiles).boots[0].targets[0].name).toBe("child-shot");
  });
});

describe("profileDefs", () => {
  it("defines the three built-in profiles plus one plugin profile per enable entry with env", () => {
    expect(profiles.map((p) => p.id)).toEqual(["default", "first-run", "first-run-project", "plugin:chat-gateway"]);
  });

  it("every profile enables the fixture plugins; only the plugin profile carries its env", () => {
    const byId = Object.fromEntries(profiles.map((p) => [p.id, p]));
    expect(byId.default.enable).toEqual(["goal-plugin", "chat-gateway"]);
    expect(byId.default.env).toEqual({});
    expect(byId["plugin:chat-gateway"].env).toEqual({ PI_CHAT_GATEWAY_FAKE: "1" });
  });

  it("only the first-run profiles start without sessions", () => {
    const byId = Object.fromEntries(profiles.map((p) => [p.id, p]));
    expect(byId.default.emptyStore).toBe(false);
    expect(byId["first-run"].emptyStore).toBe(true);
    expect(byId["first-run-project"].emptyStore).toBe(true);
  });
});

describe("expectedSessionIds (E28 input)", () => {
  it("first-run profiles expect no sessions; the others the manifest ids", () => {
    expect(expectedSessionIds("first-run", ["a", "b"])).toEqual([]);
    expect(expectedSessionIds("first-run-project", ["a"])).toEqual([]);
    expect(expectedSessionIds("default", ["a", "b"])).toEqual(["a", "b"]);
    expect(expectedSessionIds("plugin:chat-gateway", ["a"])).toEqual(["a"]);
  });
});
