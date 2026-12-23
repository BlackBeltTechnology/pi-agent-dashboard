// Team messages (Buzz). Spec: ../../specs/buzz-connector/spec.md. Plan: ../ui-plan.md.
import { Fix, type Mock } from "mock-site/kit";
import { MESSAGES } from "./data.ts";
import { Bare, ChatView, Inbox, Settings, Site } from "./parts.tsx";

const WALK = [
  { say: "Open the bell", target: "bell", act: "click" as const, expect: "bell-panel" },
  { say: "Open team messages", target: "open-messages", act: "click" as const, expect: "team-messages" },
  { say: "Team messages", target: "team-messages", act: "spot" as const },
];
/** An own document per frame: the shipped toast stack is one store per page. */
const own = () => ({ http: {} });
const READ = MESSAGES.map((m) => ({ ...m, read: true }));

const mock: Mock = {
  title: "Team messages",
  category: "Buzz",
  locate: { page: <Site />, script: WALK, phone: { page: <Site phone height={760} />, script: WALK } },
  frames: [
    { title: "Entry A: section in the bell (chosen)", width: 900, why: "The planned notification center gets one more section. One place to look, no new icon.",
      proposed: <Site ring start height={420} /> },
    { title: "Entry B: separate icon (rejected)", width: 900, why: "One click to the page and an exact count, but a second thing to watch in a crowded header.",
      proposed: <Site entry="icon" height={420} /> },
    { title: "Page A: inbox (chosen)", width: 900, why: "What is addressed to you, newest first. Reply opens under the message it answers.",
      proposed: <Bare><Fix n={3} tip="Unread first, answer in place" block><div style={{ height: 556 }}><Inbox /></div></Fix></Bare> },
    { title: "Page B: chat by channel (rejected)", width: 900, why: "Looks like a chat app, but with mentions only it shows a conversation with holes.",
      proposed: <Bare><Fix n={4} tip="Needs a note about missing messages" block><div style={{ height: 556 }}><ChatView /></div></Fix></Bare> },
    { title: "Reply, fail, retry", width: 900, why: "A failed message keeps its text. It says Sent only once Buzz has accepted it.",
      proposed: <Bare><Inbox outcome="fail-once" /></Bare>,
      script: [
        { say: "Reply to botond-dashboard", target: "reply-m1", act: "click", expect: "composer" },
        { say: "Write the answer", target: "message-text", act: "type", text: "Looking at it now.", expect: (d: Document) => d.querySelector("textarea")?.value === "Looking at it now." },
        { say: "Send while Buzz is unreachable", target: "send", act: "click", expect: "send-failed" },
        { say: "Retry", target: "send", act: "click", expect: "msg-sent" },
      ] },
    { title: "New message with a mention", width: 900, why: "People are picked from the channel. The key tells apart two members with one name.",
      proposed: <Bare><Inbox /></Bare>,
      script: [
        { say: "New message", target: "new-message", act: "click", expect: "composer" },
        { say: "Choose people", target: "pick-member", act: "click", expect: "member-p1" },
        { say: "Pick Bence", target: "member-p1", act: "click" },
        { say: "Write the message", target: "message-text", act: "type", text: "0.12.2 is ready to tag.", expect: (d: Document) => d.querySelector("textarea")?.value === "0.12.2 is ready to tag." },
        { say: "Send", target: "send", act: "click", expect: "msg-sent" },
      ] },
    { title: "Other page states", width: 760, why: "First run, connection lost, and a long absence.", steps: [
      { label: "no messages yet", proposed: <Bare height={300}><Inbox messages={[]} /></Bare> },
      { label: "offline", proposed: <Bare height={420}><Inbox net="offline" messages={READ.slice(0, 2)} /></Bare> },
      { label: "older messages skipped", proposed: <Bare height={420}><Inbox messages={READ.slice(0, 2)} skipped={137} /></Bare> },
    ] },
    { title: "Popup: one message", width: 900, fixtures: own, why: "Shipped toast: sender, channel and the start of the text.", proposed: <Site toast="one" height={360} /> },
    { title: "Popup: many at once", width: 900, fixtures: own, why: "Four or more within two seconds become one line.", proposed: <Site toast="many" height={360} /> },
    { title: "Settings: waiting for admission", width: 720, why: "The one step the user cannot do alone, with the exact command to pass on.",
      proposed: <Fix n={10} tip="Who does what, ready to copy" block><Settings state="waiting" /></Fix> },
    { title: "Settings: connected", width: 720, why: "Channel choices, private alerts by default, identity last.",
      proposed: <Settings state="online" /> },
    { title: "Phone", phone: true, why: "Same page, 44 px targets, message box in place.",
      proposed: <Bare height={760}><Inbox replyTo="m1" draft="Looking at it now." /></Bare> },
  ],
};
export default mock;
