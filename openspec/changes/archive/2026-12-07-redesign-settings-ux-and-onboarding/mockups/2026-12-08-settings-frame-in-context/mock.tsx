// Settings frame IN CONTEXT (2026-12-08 review): the whole dashboard window at real sizes, with Settings open over it.
// Accepted: B (dialog) - a 1040 px window that leaves the dashboard visible, dimmed. Current = today (full overlay, rail at the left edge).
import { DashboardPage, locateSession } from "@locate/dashboard-page.tsx";
import har from "@locate/settings.har.json";
import { HelpTip, NextSettings, PageHeader, Row, Section, Switch } from "@locate/settings-next.tsx";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const CWD = "/Users/me/Projects/pi-agent-dashboard";
const SESSIONS = [
  locateSession("s-1", "Settings polish fixes", CWD, { status: "streaming" }),
  locateSession("s-2", "Docs: onboarding copy", CWD),
  locateSession("s-3", "Release notes", "/Users/me/Projects/pi-skills"),
];

function ChatBody() {
  const [a, setA] = useState(true);
  const [b, setB] = useState(true);
  const [t, setT] = useState(false);
  return (
    <>
      <PageHeader title="Chat" description={<>Choose what the chat view shows.<HelpTip label="Chat view">A session can override this from its View menu.</HelpTip></>} />
      <Section title="Message elements">
        <Row label="Token and cost line" help="Token counts and cost under each answer." keyName="tokenStatsBar" def="On"><Switch checked={a} onChange={setA} label="Token and cost line" /></Row>
        <Row label="Context usage bar" help="How full the model's context window is." keyName="contextUsageBar" def="On"><Switch checked={b} onChange={setB} label="Context usage bar" /></Row>
      </Section>
      <Section title="Tool calls">
        <Row label="Start tool groups folded" help="Consecutive tool calls open folded; click to unfold." keyName="toolGroupDefaultCollapsed" def="Off"><Switch checked={t} onChange={setT} label="Start tool groups folded" /></Row>
      </Section>
    </>
  );
}

type FrameKind = "full" | "centred" | "split" | "dialog";
/** The browser window: the real dashboard, Settings overlaid the way App.tsx does it. */
function Window({ w, h, frame }: { w: number; h: number; frame: FrameKind }) {
  const settings = <NextSettings frame={frame} behind={null} page="chat" children={<ChatBody />} />;
  return (
    <div style={{ width: w, height: h }} className="relative overflow-hidden">
      <DashboardPage sessions={SESSIONS} open="s-1" part={<div className="p-6 text-[13px] text-[var(--text-secondary)]">Chat…</div>} />
      <div className="absolute inset-0 z-50">{settings}</div>
    </div>
  );
}

const frame = (w: number, h: number, kind: Exclude<FrameKind, "full">, n: number, label: string, tip: string, why: string) => ({
  title: `${label} - ${w}×${h} window`, width: w, fixtures, why,
  current: (<Issue n={n} tip="Today: rail at the left edge, empty right side" block><Window w={w} h={h} frame="full" /></Issue>),
  proposed: (<Fix n={n} tip={tip} block><Window w={w} h={h} frame={kind} /></Fix>),
});

const WB = "Settings opens as a 1040 px window over the dimmed dashboard; the dashboard stays visible behind it.";

const mock: Mock = {
  title: "Settings frame in context - smaller window at real window sizes",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <Window w={1440} h={900} frame="full" />, fixtures, width: 1440, height: 900,
    script: [{ say: "Settings, open over the dashboard", target: '[data-testid="next-settings"]', act: "spot" }],
  },
  frames: [
    frame(1440, 900, "dialog", 1, "Smaller window", "Smaller window over the dimmed dashboard", WB),
    frame(1920, 1080, "dialog", 2, "Smaller window", "Smaller window over the dimmed dashboard", WB),
    frame(2560, 1440, "dialog", 3, "Smaller window", "Smaller window over the dimmed dashboard", WB),
  ],
};
export default mock;
