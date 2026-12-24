// Chat prompt rail: three placements over the SHIPPED ChatView, after T3 Code's timeline minimap and
// Codex desktop's navigation rail. Panes are live: hover, click and scroll them.
import { DashboardPage, locateSession, sessionTarget } from "@locate/dashboard-page.tsx";
import type { Fixtures, Mock } from "mock-site/kit";
import type { ReactNode } from "react";
import { LONG_MESSAGES } from "./data.ts";
import { Chat } from "./rail.tsx";

const sessions = [
  locateSession("s-export", "Invoice CSV export", "/Users/robson/work/billing-app"),
  locateSession("s-login", "Fix login redirect", "/Users/robson/work/billing-app"),
  locateSession("s-docs", "Refresh the handbook", "/Users/robson/work/handbook"),
];
const fixtures = (): Fixtures => ({ http: {} });
const Pane = ({ children }: { children: ReactNode }) => (
  <div style={{ height: 620 }}><DashboardPage bare sessions={sessions} open="s-export" part={<div className="flex h-full flex-col">{children}</div>} /></div>
);

const mock: Mock = {
  title: "Chat - prompt rail",
  category: "Chat",
  locate: {
    fixtures,
    page: <DashboardPage sessions={sessions} part={<div className="flex h-full flex-col"><Chat placement="left" ring="L" /></div>} />,
    script: [
      { say: "Open a session", target: sessionTarget("s-export"), act: "click", expect: "prompt-rail" },
      { say: "the prompt rail", target: "prompt-rail", act: "spot" },
    ],
  },
  frames: [
    { title: "A - left, reserved gutter", width: 820, fixtures, why: "Always visible and never covers text. Costs 28px of width.",
      current: <Pane><Chat issue="Only jumps to the ends" /></Pane>,
      proposed: <Pane><Chat placement="left" tip="Gutter" /></Pane> },
    { title: "B - left, shown on hover", width: 820, fixtures, why: "Costs no width, but nothing shows it exists and it covers text while open.",
      proposed: <Pane><Chat placement="overlay" ring="2" tip="Hover" /></Pane> },
    { title: "C - right, beside the scrollbar", width: 820, fixtures, why: "Next to the scrollbar, where people already look. Costs 28px of width.",
      proposed: <Pane><Chat placement="right" ring="3" tip="Right" /></Pane> },
    { title: "How it behaves", width: 820, fixtures, why: "Hover previews, click jumps, arrows step one prompt at a time.",
      proposed: <Pane><Chat placement="left" ring="4" /></Pane>,
      script: [
        { say: "Hover a mark to preview it", target: "rail-track", act: "hover", expect: "rail-preview" },
        { say: "Click to jump there", target: "rail-track", act: "click" },
        { say: "Step to the next prompt", target: "rail-next", act: "click" },
        { say: "Step back", target: "rail-previous", act: "click" },
      ] },
    { title: "Messages missing in the middle", width: 820, fixtures, why: "Dotted line = not loaded here. Click it to reach the chat's own Load earlier button.",
      proposed: <Pane><Chat placement="left" ring="5" tip="Break" gap /></Pane>,
      script: [
        { say: "Click the break", target: "rail-break", act: "click" },
        { say: "Load earlier is in view", target: "history-gap-load", act: "wait", expect: "history-gap-load" },
        { say: "Load the missing messages", target: "history-gap-load", act: "click", expect: (d: Document) => !d.querySelector('[data-testid="rail-break"]') },
      ] },
    { title: "Long session, 120 prompts", width: 820, fixtures, why: "Neighbours share a mark when space runs out; every prompt stays reachable.",
      proposed: <Pane><Chat placement="left" ring="6" tip="Grouped" messages={LONG_MESSAGES} /></Pane> },
  ],
};
export default mock;
