// Live mock, DESKTOP page (change mobile-enter-newline). Desktop keeps every Return behaviour; the only
// change is the Send button beside Stop while the agent works and the draft has text (frame 1).
// Frames 2-7 run the SAME script on both panes: each must end alike (no rings = no change).
// The phone page is 2026-12-10-enter-key-phone. Shared parts: @enter-key/chat.tsx.

import { Chat, DESK_H, DESK_W, onDesktop, SESSIONS, textarea } from "@enter-key/chat.tsx";
import { DashboardPage, sessionTarget } from "@locate/dashboard-page.tsx";
import { Issue, type Mock } from "mock-site/kit";

const value = (d: Document) => (d.querySelector("textarea") as HTMLTextAreaElement | null)?.value ?? "";
const bubbles = (d: Document) => [...d.querySelectorAll<HTMLElement>('[data-testid="sent-bubble"]')];
const DRAFT = "Also add the AGENTS.md row for enter-key.ts";

const mock: Mock = {
  title: "Composer on desktop - Return unchanged, Send while working",
  category: "Chat",
  change: "mobile-enter-newline",
  locate: {
    page: <DashboardPage sessions={SESSIONS} part={<Chat touch={false} midSend working initialDraft={DRAFT} />} />,
    script: [
      { say: "Open the working session", target: sessionTarget("s-main"), act: "click", expect: "composer-root" },
      { say: "the message box", target: "composer-root", act: "spot" },
    ],
  },
  frames: [
    {
      title: "Desktop - the one change: Send beside Stop while working", width: DESK_W, surroundings: onDesktop,
      why: "Working + typed text: a click Send appears next to Stop. Return still steers too (frame 4).",
      current: <div className={DESK_H}><Chat touch={false} working initialDraft={DRAFT} ring={(c) => <Issue n={2} tip="Working: Stop only, no Send" block>{c}</Issue>} /></div>,
      proposed: <div className={DESK_H}><Chat touch={false} midSend working initialDraft={DRAFT} /></div>,
      script: [
        { say: "Click Send next to Stop", target: "send-while-working", act: "click",
          expect: (d) => bubbles(d).length === 1 && value(d) === "" },
      ],
    },
    {
      title: "Desktop - Return sends at once (unchanged)", width: DESK_W, surroundings: onDesktop,
      why: "Idle: Return sends right away; the hint still reads ⏎ send · ⇧⏎ newline. Both panes end alike.",
      current: <div className={DESK_H}><Chat touch={false} /></div>,
      proposed: <div className={DESK_H}><Chat touch={false} midSend /></div>,
      side: "both",
      script: [
        { say: "Type a prompt", target: textarea, act: "type", text: "Run the client tests" },
        { say: "Press Return: sent", target: textarea, act: "press", key: "Enter",
          expect: (d) => bubbles(d).length === 1 && value(d) === "" },
      ],
    },
    {
      title: "Desktop - Shift+Return new line, Return sends (unchanged)", width: DESK_W, surroundings: onDesktop,
      why: "Multi-line on desktop stays Shift+Return; Return sends both lines as one prompt.",
      current: <div className={DESK_H}><Chat touch={false} /></div>,
      proposed: <div className={DESK_H}><Chat touch={false} midSend /></div>,
      side: "both",
      script: [
        { say: "Type the first line", target: textarea, act: "type", text: "Run the client tests" },
        { say: "Shift+Return: new line", target: textarea, act: "press", key: "{Shift>}{Enter}{/Shift}",
          expect: (d) => value(d).endsWith("\n") && bubbles(d).length === 0 },
        { say: "Type the second line", target: textarea, act: "type", text: "then summarise the failures" },
        { say: "Return: one two-line prompt", target: textarea, act: "press", key: "Enter",
          expect: (d) => bubbles(d).length === 1 && bubbles(d)[0].innerText.includes("summarise") },
      ],
    },
    {
      title: "Desktop - agent working: Return steers at once (unchanged)", width: DESK_W, surroundings: onDesktop,
      why: "While a prompt runs, Return sends the new one instantly as a steer, never a new line.",
      current: <div className={DESK_H}><Chat touch={false} working /></div>,
      proposed: <div className={DESK_H}><Chat touch={false} midSend working /></div>,
      side: "both",
      script: [
        { say: "Type while the agent works", target: textarea, act: "type", text: "Then run quality:changed" },
        { say: "Return: steers at once", target: textarea, act: "press", key: "Enter",
          expect: (d) => bubbles(d).length === 1 && bubbles(d)[0].innerText.includes("steering") && value(d) === "" },
      ],
    },
    {
      title: "Desktop - agent working: Alt+Return queues (unchanged)", width: DESK_W, surroundings: onDesktop,
      why: "Alt/Option+Return still queues the prompt as a follow-up while the agent works.",
      current: <div className={DESK_H}><Chat touch={false} working /></div>,
      proposed: <div className={DESK_H}><Chat touch={false} midSend working /></div>,
      side: "both",
      script: [
        { say: "Type while the agent works", target: textarea, act: "type", text: "After this, open a PR" },
        { say: "Alt+Return: queued", target: textarea, act: "press", key: "{Alt>}{Enter}{/Alt}",
          expect: (d) => bubbles(d).length === 1 && bubbles(d)[0].innerText.includes("queued") && value(d) === "" },
      ],
    },
    {
      title: "Desktop - /command list picks on Return (unchanged)", width: DESK_W, surroundings: onDesktop,
      why: "Return with the list open picks the command, as today.",
      current: <div className={DESK_H}><Chat touch={false} /></div>,
      proposed: <div className={DESK_H}><Chat touch={false} midSend /></div>,
      side: "both",
      script: [
        { say: "Type /rel", target: textarea, act: "type", text: "/rel" },
        { say: "Press Return: picks /reload", target: textarea, act: "press", key: "Enter",
          expect: (d) => value(d).startsWith("/reload") && bubbles(d).length === 0 },
      ],
    },
    {
      title: "Desktop - ArrowUp recalls the last prompt (unchanged)", width: DESK_W, surroundings: onDesktop,
      why: "History recall in an empty box keeps working; Return then sends the recalled prompt.",
      current: <div className={DESK_H}><Chat touch={false} history={["Run the client tests"]} /></div>,
      proposed: <div className={DESK_H}><Chat touch={false} midSend history={["Run the client tests"]} /></div>,
      side: "both",
      script: [
        { say: "ArrowUp in the empty box", target: textarea, act: "press", key: "ArrowUp",
          expect: (d) => value(d) === "Run the client tests" },
        { say: "Return: sends it", target: textarea, act: "press", key: "Enter",
          expect: (d) => bubbles(d).length === 1 && value(d) === "" },
      ],
    },
  ],
};
export default mock;
