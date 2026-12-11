// Live mock, PHONE page (change mobile-enter-newline): Return = new line, Send button sends, also while
// the agent works. The desktop page is 2026-12-10-enter-key-desktop. Shared parts: @enter-key/chat.tsx.

import { Chat, onPhone, PHONE_H, SESSIONS, textarea } from "@enter-key/chat.tsx";
import { DashboardPage, sessionTarget } from "@locate/dashboard-page.tsx";
import { Fix, Issue, type Mock } from "mock-site/kit";

const locatePart = <Chat touch working initialDraft="Also add the AGENTS.md row" />;

const mock: Mock = {
  title: "Composer on phone - Return = new line, Send button",
  category: "Chat",
  change: "mobile-enter-newline",
  locate: {
    page: <DashboardPage sessions={SESSIONS} part={locatePart} />,
    script: [
      { say: "Open the working session", target: sessionTarget("s-main"), act: "click", expect: "composer-root" },
      { say: "the message box", target: "composer-root", act: "spot" },
    ],
    phone: {
      page: <DashboardPage phone sessions={SESSIONS} part={locatePart} />,
      script: [
        { say: "Open the working session", target: sessionTarget("s-main"), act: "click", expect: "composer-root" },
        { say: "the message box", target: "composer-root", act: "spot" },
      ],
    },
  },
  frames: [
    {
      title: "Phone - Return while typing", phone: true, surroundings: onPhone,
      why: "Today Return sends half a prompt (or not, by keyboard state). Proposed: Return = newline, Send sends.",
      current: <div className={PHONE_H}><Chat touch={false} ring={(c) => <Issue n={1} tip="Return sends half a prompt" block>{c}</Issue>} /></div>,
      proposed: <div className={PHONE_H}><Chat touch ring={(c) => <Fix n={1} tip="Return starts a new line" block>{c}</Fix>} /></div>,
      side: "both",
      script: [
        { say: "Type the first line", target: textarea, act: "type", text: "Run the client tests" },
        { say: "Press Return", target: textarea, act: "press", key: "Enter" },
        { say: "Type the second line", target: textarea, act: "type", text: "then summarise the failures" },
        { say: "Tap Send", target: "send-button", act: "click" },
      ],
    },
    {
      title: "Phone - agent working, Send beside Stop", phone: true, surroundings: onPhone,
      why: "Working: Stop replaces Send, so a phone cannot steer without Return. Proposed: Send next to Stop.",
      current: <div className={PHONE_H}><Chat touch={false} working initialDraft="Also add the AGENTS.md row for enter-key.ts" ring={(c) => <Issue n={2} tip="Working: Stop only, no Send" block>{c}</Issue>} /></div>,
      // Starts empty (Stop only); typing makes Send appear. Current keeps the typed draft to show the gap.
      proposed: <div className={PHONE_H}><Chat touch working /></div>,
      script: [
        { say: "Type a prompt while the agent works", target: textarea, act: "type", text: "Also add the AGENTS.md row",
          expect: "send-while-working" },
        { say: "Return: new line, nothing sent", target: textarea, act: "press", key: "Enter",
          expect: (d) => (d.querySelector("textarea") as HTMLTextAreaElement | null)?.value.endsWith("\n") === true && d.querySelector('[data-testid="sent-bubble"]') === null },
        { say: "Type the second line", target: textarea, act: "type", text: "and run quality:changed" },
        { say: "Tap Send: steers both lines", target: "send-while-working", act: "click",
          expect: (d) => (d.querySelector('[data-testid="sent-bubble"]') as HTMLElement | null)?.innerText.includes("quality:changed") === true },
      ],
    },
    {
      title: "Phone - /command list still picks on Return", phone: true, surroundings: onPhone,
      why: "With the list open, Return keeps picking the highlighted command (unchanged).",
      current: <div className={PHONE_H}><Chat touch={false} /></div>,
      proposed: <div className={PHONE_H}><Chat touch /></div>,
      side: "both",
      script: [
        { say: "Type /rel", target: textarea, act: "type", text: "/rel" },
        { say: "Press Return", target: textarea, act: "press", key: "Enter",
          expect: (d) => (d.querySelector("textarea") as HTMLTextAreaElement | null)?.value.startsWith("/reload") === true },
      ],
    },
  ],
};
export default mock;
