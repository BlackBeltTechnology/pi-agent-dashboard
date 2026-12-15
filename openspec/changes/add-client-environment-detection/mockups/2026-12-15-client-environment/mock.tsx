// Client environment detection: what changes on screen when "same device" comes from the server
// (`/api/health` clientLocality) and the shell from one `detectShell()`, instead of hostname / display-mode
// guesses. Visible parts: the connection chip's server-kind glyph and the phone install banner.
// Current = the SHIPPED ServerSelector / InstallBanner with today's inputs; Proposed chip = the same
// button markup fed by the new locality verdict (the component does not take it yet).
// See change: add-client-environment-detection.
import { ServerSelector } from "@app/components/connectivity/ServerSelector.tsx";
import { InstallBanner } from "@app/components/packages/InstallBanner.tsx";
import { PluginStalenessBanner } from "@app/components/packages/PluginStalenessBanner.tsx";
import { DashboardPage, locateSession } from "@locate/dashboard-page.tsx";
import { mdiChevronDown, mdiLaptop, mdiServerNetwork } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import type { ReactNode } from "react";

const CLOCK = "2026-12-15T10:00:00Z";
const CWD_DASH = "/Users/robson/Project/pi-agent-dashboard";
const SESSIONS = [
  locateSession("s-env", "add-client-environment-detection", CWD_DASH, { status: "streaming" }),
  locateSession("s-docs", "docs-sync", CWD_DASH),
];
const noop = () => {};

/** Host APIs the shipped chip reads on mount (server shape of GET /api/known-servers). */
const fixtures = (): Fixtures => ({
  http: {
    "GET /api/known-servers": () => ({ success: true, data: [], canManage: true }),
    "GET /api/plugins/blackhole/status": () => ({ installed: false }),
  },
});

type Kind = "local" | "remote";

/** The chip button as ServerSelector renders it, with the kind supplied by the locality verdict. */
function ProposedChip({ label, kind }: { label: string; kind: Kind }) {
  return (
    <button
      type="button"
      aria-label={`Server: ${label}, connected`}
      data-testid="connection-chip"
      className="focus-ring relative flex min-h-8 min-w-0 items-center gap-1.5 rounded-md px-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer"
    >
      <span className="relative inline-flex shrink-0" data-testid="connection-chip-glyph" data-kind={kind}>
        <Icon path={kind === "local" ? mdiLaptop : mdiServerNetwork} size={0.75} aria-hidden="true" />
        <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 size-2 rounded-full ring-2 ring-[var(--bg-secondary)] bg-[var(--status-idle)]" />
      </span>
      <span className="min-w-0 max-w-40 truncate">{label}</span>
      <Icon path={mdiChevronDown} size={0.45} />
    </button>
  );
}

const ShippedChip = ({ host }: { host: string }) => (
  <ServerSelector currentHost={host} currentPort={8000} connected onSwitch={noop} onManageServers={noop} />
);

interface Case {
  id: string;
  /** How this browser reaches the server. */
  how: string;
  /** Where the server really is. */
  where: string;
  host: string;
  proposed: Kind;
  /** Proposed basis shown under the row. */
  basis: string;
  change?: string;
}

const CASES: Case[] = [
  { id: "loopback", how: "http://localhost:8000", where: "this Mac", host: "localhost", proposed: "local", basis: "server-peer: loopback peer, no forwarding" },
  { id: "lan", how: "http://192.168.1.5:8000 (this Mac's Wi-Fi address)", where: "this Mac", host: "192.168.1.5", proposed: "local", basis: "server-peer: peer address is one of the server's own interfaces", change: "Own LAN address was shown as a remote server" },
  { id: "docker", how: "http://localhost:8000 (Docker port-map)", where: "container on this Mac", host: "localhost", proposed: "remote", basis: "server-peer: peer is the Docker bridge -> other-host; label falls back to the host name", change: "Container was shown as this laptop, labelled Local" },
  { id: "zrok", how: "https://pi-robson.share.zrok.io", where: "this Mac, via tunnel", host: "pi-robson.share.zrok.io", proposed: "remote", basis: "server-peer: forwarding headers present -> other-host" },
  { id: "remote", how: "http://home-imac.local:8000", where: "home-imac", host: "home-imac.local", proposed: "remote", basis: "server-peer: LAN peer" },
];

function CaseRow({ c, variant }: { c: Case; variant: "current" | "proposed" }) {
  const chip = variant === "current" ? <ShippedChip host={c.host} /> : <ProposedChip label={c.proposed === "local" && c.host === "localhost" ? "Local" : c.host} kind={c.proposed} />;
  const ringed = c.change
    ? variant === "current"
      ? <Issue n={c.id === "lan" ? 1 : 2} tip={c.change}>{chip}</Issue>
      : <Fix n={c.id === "lan" ? 1 : 2} tip={c.basis}>{chip}</Fix>
    : chip;
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-3 border-b border-[var(--border-secondary)] py-2 last:border-b-0">
      <div className="min-w-0">
        <div className="text-xs text-[var(--text-primary)] truncate">{c.how}</div>
        <div className="text-[11px] text-[var(--text-tertiary)]">Server: {c.where}</div>
        {variant === "proposed" ? <div className="text-[11px] text-[var(--text-tertiary)]">{c.basis}</div> : null}
      </div>
      <div className="flex justify-end">{ringed}</div>
    </div>
  );
}

const Cases = ({ variant }: { variant: "current" | "proposed" }): ReactNode => (
  <div className="flex flex-col rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3 py-1">
    {CASES.map((c) => <CaseRow key={c.id} c={c} variant={variant} />)}
  </div>
);

/** Cold load at localhost: the chip before `/api/health` answers. */
function ColdLoad({ variant }: { variant: "current" | "proposed" }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3">
      <div className="text-xs text-[var(--text-secondary)]">http://localhost:8000 - first paint, health not answered yet</div>
      {variant === "current" ? (
        <ShippedChip host="localhost" />
      ) : (
        <Fix n={3} tip="Locality unknown -> less-privileged variant: server glyph + host label until /api/health answers, then laptop/Local">
          <ProposedChip label="localhost" kind="remote" />
        </Fix>
      )}
    </div>
  );
}

/** Phone: iOS home-screen app where only navigator.standalone is true (no display-mode match). */
function PhoneTop({ variant }: { variant: "current" | "proposed" }) {
  const banner =
    variant === "current" ? (
      <Issue n={4} tip="Installed iOS app still told to Add to Home Screen" block>
        <InstallBanner canInstall={false} isIOS isInstalled={false} prompt={noop} />
      </Issue>
    ) : (
      <Fix n={4} tip="detectShell(): navigator.standalone -> pwa (ios-standalone), banner hidden" block>
        <InstallBanner canInstall={false} isIOS={false} isInstalled prompt={noop} />
        <div className="px-3 py-2 text-xs text-[var(--text-tertiary)]">(no install banner)</div>
      </Fix>
    );
  return (
    <div className="flex flex-col bg-[var(--bg-primary)] min-h-[200px]">
      {banner}
      <div className="p-3 text-sm text-[var(--text-secondary)]">Sessions</div>
    </div>
  );
}

/** Health whose bundle hash differs from the embedded registry hash (plugins updated on the server). */
const staleFixtures = (): Fixtures => ({
  http: {
    ...fixtures().http,
    "GET /api/health": () => ({ status: "ok", bundleHash: "0000-server-updated" }),
  },
});

/** Installed mobile PWA after a plugin update on the server. */
function PwaStale({ variant }: { variant: "current" | "proposed" }) {
  return (
    <div className="flex flex-col bg-[var(--bg-primary)] min-h-[200px]">
      {variant === "current" ? (
        <Issue n={5} tip="Refresh cannot be performed usefully in the installed PWA" block>
          <PluginStalenessBanner />
        </Issue>
      ) : (
        <Fix n={5} tip="shell === pwa: staleness message ignored" block>
          <div className="px-3 py-2 text-xs text-[var(--text-tertiary)]">(no staleness banner)</div>
        </Fix>
      )}
      <div className="p-3 text-sm text-[var(--text-secondary)]">Sessions</div>
    </div>
  );
}

const locatePart = <div className="p-4 text-sm text-[var(--text-secondary)]">Session view</div>;

const mock: Mock = {
  title: "Client environment - server kind + install banner",
  category: "Connectivity",
  change: "add-client-environment-detection",
  fixtures,
  locate: {
    page: <DashboardPage sessions={SESSIONS} part={locatePart} sidebarHeader={<ProposedChip label="192.168.1.5" kind="local" />} />,
    clockAt: CLOCK,
    script: [{ say: "the connection chip", target: "connection-chip", act: "spot" }],
    phone: {
      page: <DashboardPage phone sessions={SESSIONS} part={locatePart} sidebarHeader={<ProposedChip label="192.168.1.5" kind="local" />} />,
      clockAt: CLOCK,
      script: [{ say: "the connection chip (install banner sits above the list)", target: "connection-chip", act: "spot" }],
    },
  },
  frames: [
    {
      title: "Connection chip - by how the server is reached",
      why: "Laptop vs server glyph follows where the server really is (server-reported), not the URL's hostname.",
      width: 560,
      clockAt: CLOCK,
      current: <Cases variant="current" />,
      proposed: <Cases variant="proposed" />,
    },
    {
      title: "Connection chip - cold load",
      why: "Before /api/health answers locality is unknown, so the chip shows the less-privileged (server) variant; it upgrades once the verdict arrives.",
      width: 420,
      clockAt: CLOCK,
      current: <ColdLoad variant="current" />,
      proposed: <ColdLoad variant="proposed" />,
    },
    {
      title: "Phone - iOS home-screen app",
      why: "One shell detection covers navigator.standalone, so an installed iOS app no longer shows the install banner.",
      phone: true,
      clockAt: CLOCK,
      current: <PhoneTop variant="current" />,
      proposed: <PhoneTop variant="proposed" />,
    },
    {
      title: "Phone - installed PWA, plugins updated",
      why: "In an installed PWA the plugin staleness banner is not shown: its Refresh cannot be performed there.",
      phone: true,
      clockAt: CLOCK,
      fixtures: staleFixtures,
      current: <PwaStale variant="current" />,
      proposed: <PwaStale variant="proposed" />,
    },
  ],
};

export default mock;
