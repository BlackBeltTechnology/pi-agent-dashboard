import { useT } from "../i18n";
import { DashLink, Shot, Specimen, useDashboardStatus } from "../sdk";
import { Callout, CodeBlock, Figure, Rich, Section } from "./kit";

/** Steps of the chapter, in order (`data-section`). */
export const REMOTE_STEPS = ["path", "zrok", "reserve", "safety", "qr", "nocam", "devices"] as const;

const PATHS = ["lan", "mesh", "public"] as const;

const ZROK_COMMANDS = `# macOS
brew install zrok
# Linux
curl -sSf https://get.openziti.io/install.bash | sudo bash -s zrok
# Windows: download the release and add it to PATH
#   https://github.com/openziti/zrok/releases/latest
# every system: enrol this computer with the token from your zrok account
zrok enable <token>`;

const APPROVE_COMMANDS = `pi-dashboard pair list                      # pending requests (never shows the code)
pi-dashboard pair approve [<pendingId>]     # prompts for the 8-digit code shown on the device
pi-dashboard pair deny <pendingId>
pi-dashboard open                           # or authorize this browser tab, then press Approve again`;

/**
 * Chapter 9 — Use it from anywhere (task 3.11). Listed only while `status.features.remoteAccessSafe` is true
 * (`chapter-ids.ts`). The safety step reads `status.trustedHasLoopback` (spec "Loopback trust warning").
 */
export default function RemoteChapter() {
  const t = useT();
  const status = useDashboardStatus();

  return (
    <>
      <h1>{t("chapter.remote.title")}</h1>
      <p>
        <Rich text={t("remote.intro")} />
      </p>
      <p>
        <DashLink to="/settings/remote-access">{t("remote.link")}</DashLink>
      </p>
      {status ? (
        <p className="status-line" data-testid="remote-live">
          {t("remote.live", { tunnel: status.tunnel.status, count: status.pairedDevices })}
        </p>
      ) : null}

      <Section slug="path" title={t("remote.path.heading")}>
        <p>{t("remote.path.intro")}</p>
        {PATHS.map((p) => (
          <div key={p} data-path={p}>
            <h3>{t(`remote.path.${p}.title`)}</h3>
            <p>
              <Rich text={t(`remote.path.${p}.body`)} />
            </p>
          </div>
        ))}
        <p>
          <Rich text={t("remote.path.phone")} />
        </p>
      </Section>

      <Section slug="zrok" title={t("remote.zrok.heading")}>
        <p>
          <Rich text={t("remote.zrok.body")} />
        </p>
        <CodeBlock>{ZROK_COMMANDS}</CodeBlock>
        <p>
          <Rich text={t("remote.zrok.after")} />
        </p>
      </Section>

      <Section slug="reserve" title={t("remote.reserve.heading")}>
        <p>
          <Rich text={t("remote.reserve.body")} />
        </p>
        <p>
          <Rich text={t("remote.reserve.auto")} />
        </p>
        <p>
          <Rich text={t("remote.reserve.release")} />
        </p>
      </Section>

      <Section slug="safety" title={t("remote.safety.heading")}>
        <p>
          <Rich text={t("remote.safety.body")} />
        </p>
        {status?.trustedHasLoopback ? (
          <div data-safety="loopback-warning">
            <Callout kind="warn">
              <Rich text={t("remote.safety.loopback.warn")} />
            </Callout>
          </div>
        ) : status ? (
          <div data-safety="loopback-ok">
            <Callout>
              <Rich text={t("remote.safety.loopback.ok")} />
            </Callout>
          </div>
        ) : null}
        {status ? (
          <p data-safety="auth">
            <Rich text={t(status.authConfigured ? "remote.safety.auth.on" : "remote.safety.auth.off")} />
          </p>
        ) : null}
        <p>
          <DashLink to="/settings/devices">{t("remote.safety.link")}</DashLink>
        </p>
      </Section>

      <Section slug="qr" title={t("remote.qr.heading")}>
        <ol>
          <li>
            <Rich text={t("remote.qr.step1")} />
          </li>
          <li>
            <Rich text={t("remote.qr.step2")} />
          </li>
          <li>
            <Rich text={t("remote.qr.step3")} />
          </li>
          <li>
            <Rich text={t("remote.qr.step4")} />
          </li>
          <li>
            <Rich text={t("remote.qr.step5")} />
          </li>
        </ol>
        <Figure caption={t("remote.qr.caption")}>
          <Specimen of="pairing-requests" fixture="qr-link" />
        </Figure>
        <Figure caption={t("remote.qr.dialog.caption")}>
          <Shot id="pairing-dialog" alt={t("remote.qr.dialog.alt")} />
        </Figure>
        <p>
          <Rich text={t("remote.qr.host")} />
        </p>
        <CodeBlock>{APPROVE_COMMANDS}</CodeBlock>
        <p>
          <Rich text={t("remote.qr.attempts")} />
        </p>
      </Section>

      <Section slug="nocam" title={t("remote.nocam.heading")}>
        <p>
          <Rich text={t("remote.nocam.body")} />
        </p>
        <p>
          <Rich text={t("remote.nocam.lan")} />
        </p>
        <p>
          <Rich text={t("remote.nocam.none")} />
        </p>
      </Section>

      <Section slug="devices" title={t("remote.devices.heading")}>
        <p>
          <Rich text={t("remote.devices.body")} />
        </p>
        <p>
          <Rich text={t("remote.devices.unpair")} />
        </p>
        <p>
          <Rich text={t("remote.devices.tier")} />
        </p>
        <p>
          <DashLink to="/settings/devices">{t("remote.devices.link")}</DashLink>
        </p>
      </Section>

      <p>
        <a href="#/troubleshooting">{t("remote.next")}</a>
      </p>
    </>
  );
}
