// Startup error box of a source-only Electron build. Every box here is a DRAWING of the OS dialog
// that Electron main opens (dialog.showMessageBox): there is no client component to render.
// Current text = packages/electron/src/main.ts BundledServerMissingError arm. macOS shows no title;
// Windows shows it in the title bar. Locate = the app start: splash, then the box (no main window exists yet).
// See change: add-bundle-mode-marker (design D5, D6).
import { mdiAlertCircle } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useEffect, useState } from "react";

const RELEASES_URL = "https://github.com/BlackBeltTechnology/pi-agent-dashboard/releases";
const CLI = "/Applications/PI-Dashboard.app/Contents/Resources/server/node_modules/@blackbelt-technology/pi-dashboard-server/src/cli.ts";

type Box = { title: string; message: string; detail: string; buttons: string[] };

const TODAY: Box = {
  title: "PI Dashboard \u2014 Bundled Server Missing",
  message: `Bundled dashboard server not found at "${CLI}". The installation may be corrupted; reinstall the application.`,
  detail: "Reinstall the application from the official installer.",
  buttons: ["OK"],
};
/** A: message = err.message, as the spec delta says today. */
const OPTION_A: Box = {
  title: "PI Dashboard \u2014 Source-Only Build",
  message:
    "This build was packaged from a source-only server bundle (bundled 2026-12-07T10:00:00.000Z) and does not include the dependencies needed to start the dashboard.",
  detail: `Download a release from the Releases page, or rebuild the app without --source-only.\n\n${RELEASES_URL}`,
  buttons: ["Open Releases Page", "Close"],
};
/** B: short headline, cause and fix below it. */
const OPTION_B: Box = {
  title: OPTION_A.title,
  message: "This build cannot start the dashboard",
  detail: `It was packaged with --source-only, so the server's dependencies are missing. Reinstalling the same build does not help.\n\nDownload a release, or rebuild the app without --source-only.\n\n${RELEASES_URL}\n\nBundled: 2026-12-07T10:00:00.000Z`,
  buttons: OPTION_A.buttons,
};

const same = (n: ReactNode) => n;
type Rings = { text?: (n: ReactNode) => ReactNode; actions?: (n: ReactNode) => ReactNode };

function Stage({ children }: { children: ReactNode }) {
  return <div className="flex items-center justify-center bg-[var(--bg-primary)] p-6" style={{ minHeight: 460 }}>{children}</div>;
}

const btnBase = "flex min-h-[28px] items-center justify-center rounded-md px-3 text-[13px]";
const btnDefault = `${btnBase} bg-[var(--accent-solid)] font-semibold text-white`;
const btnPlain = `${btnBase} border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)]`;

/** macOS message box: icon, bold message, detail; button 0 is the default, on the right. */
function MacBox({ box, text = same, actions = same }: { box: Box } & Rings) {
  return (
    <div role="alertdialog" aria-label={box.message} data-testid="native-box"
      className="flex w-[340px] flex-col items-stretch gap-3 rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-4 pt-5 pb-4 text-center shadow-xl">
      <div className="flex h-14 w-14 self-center items-center justify-center rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[34px] font-bold text-[var(--accent-primary)]">{"\u03c0"}</div>
      {text(
        <div className="flex w-full flex-col gap-2">
          <h3 className="text-[13px] font-bold [overflow-wrap:anywhere] text-[var(--text-primary)]">{box.message}</h3>
          <p className="whitespace-pre-wrap text-[11px] [overflow-wrap:anywhere] text-[var(--text-primary)]">{box.detail}</p>
        </div>,
      )}
      {actions(
        <div className="flex w-full flex-row-reverse gap-2">
          {box.buttons.map((b, i) => <span key={b} className={`flex-1 ${i === 0 ? btnDefault : btnPlain}`}>{b}</span>)}
        </div>,
      )}
    </div>
  );
}

/** Windows message box: title bar, error icon, message as headline, detail, buttons right-aligned. */
function WinBox({ box }: { box: Box }) {
  return (
    <div role="alertdialog" aria-label={box.title}
      className="flex w-[460px] flex-col border border-[var(--border-secondary)] bg-[var(--bg-secondary)] shadow-xl">
      <div className="border-b border-[var(--border-secondary)] px-3 py-2 text-[12px] text-[var(--text-primary)]">{box.title}</div>
      <div className="flex gap-3 px-4 py-4">
        <span className="shrink-0 text-[var(--severity-error-fg)]"><Icon path={mdiAlertCircle} size={1.4} /></span>
        <div className="flex min-w-0 flex-col gap-2">
          <h3 className="text-[15px] [overflow-wrap:anywhere] text-[var(--text-primary)]">{box.message}</h3>
          <p className="whitespace-pre-wrap text-[12px] [overflow-wrap:anywhere] text-[var(--text-primary)]">{box.detail}</p>
        </div>
      </div>
      <div className="flex justify-end gap-2 bg-[var(--bg-tertiary)] px-4 py-3">
        {box.buttons.map((b, i) => <span key={b} className={i === 0 ? btnDefault : btnPlain}>{b}</span>)}
      </div>
    </div>
  );
}

/** App start: the splash closes, then the box opens. Nothing else is on screen. */
function Startup() {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setFailed(true), 1500);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="flex items-center justify-center bg-[var(--bg-primary)]" style={{ height: 560 }}>
      {failed ? <MacBox box={OPTION_B} /> : (
        <div data-testid="splash" className="flex w-[220px] flex-col items-center gap-3 rounded-2xl bg-[var(--bg-secondary)] px-9 py-8 shadow-xl">
          <span className="text-[72px] leading-none font-bold text-[var(--accent-primary)]">{"\u03c0"}</span>
          <span className="text-sm text-[var(--text-primary)]">pi-agent-dashboard</span>
          <span className="text-center text-xs text-[var(--text-secondary)]">{"Checking dashboard server\u2026"}</span>
        </div>
      )}
    </div>
  );
}

const mock: Mock = {
  title: "Startup error - source-only build",
  category: "Desktop app",
  change: "add-bundle-mode-marker",
  locate: {
    page: <Startup />,
    width: 900,
    height: 560,
    script: [
      { say: "The desktop app starts", target: "splash", act: "wait" },
      { say: "the startup error box", target: "native-box", act: "spot" },
    ],
  },
  frames: [
    {
      title: "macOS - today and option A", width: 480,
      why: "Today's box blames a corrupted install. Option A is the drafted text: the real cause and a way out.",
      current: <Stage><MacBox box={TODAY} text={(n) => <Issue n={1} tip="Wrong cause, useless advice" block>{n}</Issue>} actions={(n) => <Issue n={2} tip="Dead end" block>{n}</Issue>} /></Stage>,
      proposed: <Stage><MacBox box={OPTION_A} text={(n) => <Fix n={1} tip="A: cause in one bold sentence" block>{n}</Fix>} actions={(n) => <Fix n={2} tip="Opens the Releases page" block>{n}</Fix>} /></Stage>,
    },
    {
      title: "macOS - option B, short headline", width: 480,
      why: "Same facts, easier to scan: short headline, then cause, fix, link and build time.",
      proposed: <Stage><MacBox box={OPTION_B} text={(n) => <Fix n={3} tip="B: headline, cause, fix" block>{n}</Fix>} /></Stage>,
    },
    {
      title: "Windows - options A and B", width: 540,
      why: "Windows also shows the title bar text; macOS does not.",
      steps: [
        { label: "option A", proposed: <Stage><WinBox box={OPTION_A} /></Stage> },
        { label: "option B", proposed: <Stage><WinBox box={OPTION_B} /></Stage> },
      ],
    },
  ],
};
export default mock;
