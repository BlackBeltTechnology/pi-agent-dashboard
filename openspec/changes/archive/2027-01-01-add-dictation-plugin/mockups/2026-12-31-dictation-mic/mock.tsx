// Dictation: mic beside Send, live text, one insertion on Done. Two placements to choose from (frames 2 and 3).
// See change: add-dictation-plugin.
import { DashboardPage, locateSession, sessionTarget } from "@locate/dashboard-page.tsx";
import { Fix, type Mock } from "mock-site/kit";
import { CWD, DictationSettings, DictChat } from "./parts.tsx";

const sessions = [
  locateSession("s1", "Bridge reconnect refactor", CWD),
  locateSession("s2", "Docs: composer dock", CWD),
];
const MIC = "dict-mic";
const phaseIs = (p: string) => (d: Document) => d.querySelector('[data-testid="dict-mic"]')?.getAttribute("data-phase") === p;
const draftHas = (s: string) => (d: Document) => !!d.querySelector("textarea")?.value.includes(s);
const draftLacks = (s: string) => (d: Document) => !d.querySelector("textarea")?.value.includes(s);

const dictate = [
  { say: "Click the mic", target: MIC, act: "click" as const, expect: phaseIs("recording") },
  { say: "Words appear while speaking", target: "live-text", act: "wait" as const, timeout: 8000,
    expect: (d: Document) => !!d.querySelector('[data-testid="live-text"]')?.textContent?.includes("reconnect") },
  { say: "The draft is still unchanged", target: "textarea", act: "hover" as const, expect: draftLacks("reconnect") },
  { say: "Done: text goes into the draft, not sent", target: MIC, act: "click" as const, expect: draftHas("reconnect") },
];
// Visible, not only present: the toolbar row must not be clipped.

const walk = [
  { say: "Open the session", target: sessionTarget("s1"), act: "click" as const, expect: MIC },
  { say: "the mic button", target: MIC, act: "spot" as const },
];

const mock: Mock = {
  title: "Dictation - mic in the composer",
  category: "Chat",
  change: "add-dictation-plugin",
  locate: {
    page: <DashboardPage sessions={sessions} part={<DictChat height="h-full" />} />,
    script: walk,
    phone: { page: <DashboardPage phone sessions={sessions} part={<DictChat height="h-full" />} />, script: walk },
  },
  frames: [
    { title: "Composer at rest", why: "One new button, directly before Send.", width: 620,
      current: <DictChat today height="h-[400px]" />, proposed: <DictChat ring height="h-[400px]" /> },
    { title: "Option A: live text above the composer", why: "Full width, never covers the draft or the chat you are typing under.", width: 720,
      proposed: <DictChat variant="strip" ring />, script: dictate },
    { title: "Option B: live text in a popover", why: "Nothing moves, but it covers the end of the chat and is narrow.", width: 720,
      proposed: <DictChat variant="popover" ring />, script: dictate },
    { title: "Keep typing while the agent works", why: "Existing draft text stays; dictation does not stop the agent.", width: 720,
      proposed: <DictChat working initialDraft="Before you continue:" ring />,
      script: [dictate[0], dictate[1], { say: "Done: added after the typed text", target: MIC, act: "click", expect: draftHas("Before you continue: Refactor") }] },
    { title: "Other states", why: "Every state is written out, never colour alone.", width: 620, steps: [
      { label: "not available (plain http)", proposed: <DictChat phase="unavailable" height="h-[460px]" /> },
      { label: "no sound", proposed: <DictChat phase="silent" height="h-[460px]" /> },
      { label: "connection lost, no fallback", proposed: <DictChat phase="failed" words={9} height="h-[460px]" /> },
      { label: "switched to on-device", proposed: <DictChat phase="switched" words={9} engine="tinyasr" height="h-[460px]" /> },
      { label: "on-device failed: ask before cloud", proposed: <DictChat phase="ask-cloud" words={6} engine="tinyasr" height="h-[460px]" /> },
    ] },
    { title: "Phone", why: "44 px targets; the button stays in the toolbar row.", phone: true,
      proposed: <DictChat ring height="h-[600px]" />, script: dictate },
    { title: "Settings: Soniox", why: "Says where audio goes before you choose.", width: 620, proposed: <Fix n={3} tip="Engine describes itself" block><DictationSettings /></Fix> },
    { title: "Settings: tinyasr", why: "Same page; only the engine's own fields change.", width: 620, proposed: <Fix n={4} tip="Only the engine fields differ" block><DictationSettings engine="tinyasr" /></Fix> },
  ],
};
export default mock;
