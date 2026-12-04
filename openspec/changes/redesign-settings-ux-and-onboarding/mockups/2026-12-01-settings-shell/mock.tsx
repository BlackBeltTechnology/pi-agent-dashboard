// Settings shell: information architecture, rail, search entry, Save bar, phone list.
// Current = the REAL SettingsPanel over fixtures captured from an isolated dashboard (R2).
// Proposed = the shared next shell (`@locate/settings-next.tsx`, ui-plan.md §2/§4/P10).
// Audit: F4 (46-item rail, no search), F9 (4 save models), F10 (phone strip), F13 (two shells), F16 (opens on General).
import { HelpTip, NextPhone, NextSettings, PageHeader, Row, Section, Select, Switch } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsStatusPill } from "@rt/settings-fields.tsx";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 760;

/** A small real body so the shell is judged with content in it (Chat page, see the chat mock). Style lock S1: help in `?`. */
function ChatBody({ dirty = false }: { dirty?: boolean }) {
  const [a, setA] = useState(true);
  const [b, setB] = useState(!dirty);
  const [t, setT] = useState("compact");
  return (
    <>
      <PageHeader title="Chat" description={<>What the chat view shows.<HelpTip label="Chat view">A session can override this from its View menu.</HelpTip></>} />
      <Section title="Message elements">
        <Row label="Token and cost line" help="Token counts and cost under each answer." keyName="tokenStatsBar" def="On" testId="token-stats"><Switch checked={a} onChange={setA} label="Token and cost line" /></Row>
        <Row label="Context usage bar" help="How full the model's context window is. Hide it if you never reach the limit." keyName="contextUsageBar" def="On"
          status={dirty ? <SettingsStatusPill tone="info">Changed</SettingsStatusPill> : undefined} testId="context-bar"><Switch checked={b} onChange={setB} label="Context usage bar" /></Row>
        <Row label="Tool calls" help="How tool calls appear in the chat." keyName="toolCalls" def="Compact" testId="tool-calls">
          <Select value={t} onChange={setT} label="Tool calls" options={[{ value: "compact", label: "Compact (one line each)" }, { value: "full", label: "Full output" }]} />
        </Row>
      </Section>
    </>
  );
}

const mock: Mock = {
  title: "Settings shell - rail, search, scope, save",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="general" />, fixtures, width: 1200, height: H,
    script: [{ say: "the Settings rail", target: '[data-testid="settings-nav-rail"]', act: "spot" }],
    phone: { page: <SettingsPage page="general" />, fixtures, script: [{ say: "the Settings tab strip", target: '[data-testid="settings-nav-rail"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Settings shell - desktop", width: 1200, fixtures,
      why: "46 flat rail items, no search, Restart in the header -> 5 groups, search, breadcrumb.",
      current: (
        <Issue n={1} tip="46 items, no search, no scope" block>
          <div style={{ height: H }}><SettingsPage page="general" /></div>
        </Issue>
      ),
      proposed: (
        <Fix n={1} tip="5 groups + search + breadcrumb" block>
          <div style={{ height: H }}><NextSettings page="chat" children={<ChatBody />} /></div>
        </Fix>
      ),
    },
    {
      title: "Settings shell - help on demand", width: 1200, fixtures,
      why: "Descriptions moved into a ? tip (hover, focus or tap; Esc closes) so rows stay one line (S1, WCAG 1.4.13).",
      proposed: <div style={{ height: 520 }}><NextSettings page="chat" setup={null} children={<ChatBody />} /></div>,
      script: [
        { say: "Hover the ? next to a setting", target: '[data-testid="context-bar"] [data-testid="next-help"]', act: "hover", expect: (d) => !!d.querySelector('[data-testid="next-help-tip"]') },
        { say: "Why, the setting key and the default", target: "next-help-tip", act: "spot" },
      ],
    },
    {
      title: "Settings shell - Save bar states", width: 1200, fixtures,
      why: "One save contract: hidden when clean, count + Discard/Save when dirty, Saved, Restart when needed, Retry on error.",
      steps: [
        { label: "clean", proposed: <div style={{ height: 520 }}><NextSettings page="chat" setup={null} children={<ChatBody />} /></div> },
        { label: "dirty", proposed: <div style={{ height: 520 }}><Fix n={2} tip="Rail dot + count + Save" block><div style={{ height: 520 }}><NextSettings page="chat" setup={null} dirty={["chat"]} saveBar={{ kind: "dirty", count: 1 }} children={<ChatBody dirty />} /></div></Fix></div> },
        { label: "saved", proposed: <div style={{ height: 520 }}><NextSettings page="chat" setup={null} saveBar={{ kind: "saved" }} children={<ChatBody />} /></div> },
        { label: "save failed", proposed: <div style={{ height: 520 }}><Fix n={5} tip="Says why, Retry keeps your edits" block><div style={{ height: 520 }}><NextSettings page="chat" setup={null} dirty={["chat"]} saveBar={{ kind: "error", reason: "The config file is read-only." }} children={<ChatBody dirty />} /></div></Fix></div> },
        { label: "restart needed", proposed: <div style={{ height: 520 }}><Fix n={3} tip="Restart only when a change needs it" block><div style={{ height: 520 }}><NextSettings page="server" setup={null} saveBar={{ kind: "restart" }} /></div></Fix></div> },
      ],
    },
    {
      title: "Settings shell - Folder settings", width: 1200, fixtures,
      why: "Folder settings use the same shell, opened from the folder ⚙ menu; the rail keeps only pages a folder can override.",
      proposed: <div style={{ height: H }}><NextSettings page="session-cards" scope="folder" setup={null} /></div>,
      script: [
        { say: "Only folder pages remain", target: "next-rail", act: "spot" },
      ],
    },
    {
      title: "Settings shell - add-on settings group", width: 1200, fixtures,
      why: "Plugin pages get their own labelled group, A-Z, collapsed; Needs setup shown as a pill.",
      proposed: <div style={{ height: 980 }}><NextSettings page="chat" setup={null} children={<ChatBody />} /></div>,
      script: [
        { say: "Open Add-on settings", target: "next-addons-toggle", act: "click" },
        { say: "Plugin pages, A-Z", target: "next-group-addon-settings", act: "spot" },
      ],
    },
    {
      title: "Settings shell - phone", phone: true, fixtures,
      why: "A 46-tab strip that hides the active page -> grouped list, tap to open, back arrow.",
      current: <Issue n={4} tip="Tab strip hides where you are" block><div style={{ height: 760 }}><SettingsPage page="security" /></div></Issue>,
      proposed: <Fix n={4} tip="Grouped list, drill-down" block><div style={{ height: 760 }}><NextPhone pages={{ chat: <ChatBody /> }} /></div></Fix>,
    },
  ],
};
export default mock;
