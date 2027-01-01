// Sign-in card for command-line tools. One card, four kinds of step: code, link, pasted code, pasted address.
// See change: add-mid-turn-tool-oauth.
import { DashboardPage, locateSession, sessionTarget } from "@locate/dashboard-page.tsx";
import type { Mock } from "mock-site/kit";
import { CWD, SignInChat } from "./parts.tsx";

const sessions = [locateSession("s1", "Open the checkout PR", CWD), locateSession("s2", "Coupon rounding bug", CWD)];
const phaseIs = (p: string) => (d: Document) => d.querySelector('[data-testid="gh-card"]')?.getAttribute("data-phase") === p;

const walk = [
  { say: "Open the session", target: sessionTarget("s1"), act: "click" as const, expect: "gh-card" },
  { say: "the sign-in card", target: "gh-card", act: "spot" as const },
];
const done = { say: "Approved: the card closes itself, the agent goes on", target: "gh-card", act: "wait" as const, timeout: 8000, expect: phaseIs("signed-in") };
const code = [{ say: "One click copies the code and opens GitHub", target: "gh-open", act: "click" as const, expect: phaseIs("copied") }, done];
const link = [{ say: "Open npm and approve; there is no code", target: "gh-open", act: "click" as const, expect: phaseIs("opened") }, done];
const back = (page: string, what: string, text: string) => [
  { say: `Open ${page} and approve`, target: "gh-open", act: "click" as const, expect: phaseIs("opened") },
  { say: what, target: "gh-value", act: "type" as const, text },
  { say: "Continue", target: "gh-submit", act: "click" as const, expect: phaseIs("checking") },
  done,
];
const google = back("Google", "Paste the code Google shows", "4/0Aexample");
const address = back("Dropbox", "Paste the address of the page that did not load", "http://localhost:53682/?state=example&code=example");

const mock: Mock = {
  title: "Command-line sign-in card in chat",
  category: "Chat",
  change: "add-mid-turn-tool-oauth",
  locate: {
    page: <DashboardPage sessions={sessions} part={<SignInChat height="h-full" />} />,
    script: walk,
    phone: { page: <DashboardPage phone sessions={sessions} part={<SignInChat height="h-full" />} />, script: walk },
  },
  frames: [
    { title: "Today and proposed", why: "Today the agent sends you to a terminal; the card keeps the whole step in chat.", width: 620,
      current: <SignInChat today />, proposed: <SignInChat ring /> },
    { title: "Code: GitHub", why: "gh. The option you picked: one button copies the code and opens the page.", width: 720,
      proposed: <SignInChat tool="gh" />, script: code },
    { title: "Link only: npm", why: "npm login. Nothing to copy; approving on the page is enough.", width: 720,
      proposed: <SignInChat tool="npm" />, script: link },
    { title: "Code comes back: Google Cloud", why: "gcloud. Google shows a code; you bring it back.", width: 720,
      proposed: <SignInChat tool="gcloud" />, script: google },
    { title: "Address comes back: rclone, wrangler", why: "These tools wait on their own computer. Pasting the last address lets any device finish.", width: 720,
      proposed: <SignInChat tool="rclone" />, script: address },
    { title: "More access: GitHub", why: "The card names the extra access the agent asked for, before you approve it.", width: 620,
      proposed: <SignInChat tool="gh-scopes" /> },
    { title: "While waiting", why: "Always says what to do next and how long is left.", width: 620, steps: [
      { label: "copied", proposed: <SignInChat phase="copied" /> },
      { label: "browser refused to copy", proposed: <SignInChat phase="copy-failed" /> },
      { label: "under 2 minutes", proposed: <SignInChat phase="low" /> },
      { label: "wrong code", proposed: <SignInChat tool="gcloud" phase="refused" /> },
      { label: "wrong address", proposed: <SignInChat tool="wrangler" phase="refused" /> },
    ] },
    { title: "How it ends", why: "One line names the result; the account shows a wrong sign-in at once.", width: 620, steps: [
      { label: "signed in", proposed: <SignInChat phase="signed-in" /> },
      { label: "cancelled", proposed: <SignInChat phase="cancelled" /> },
      { label: "expired", proposed: <SignInChat tool="npm" phase="expired" /> },
      { label: "failed", proposed: <SignInChat tool="wrangler" phase="failed" /> },
    ] },
    { title: "Phone: GitHub", why: "44 px targets; GitHub opens on the phone itself.", phone: true,
      proposed: <SignInChat tool="gh" height="h-[640px]" />, script: code },
    { title: "Phone: rclone", why: "The longest card still fits above the composer.", phone: true,
      proposed: <SignInChat tool="rclone" height="h-[700px]" />, script: address },
  ],
};
export default mock;
