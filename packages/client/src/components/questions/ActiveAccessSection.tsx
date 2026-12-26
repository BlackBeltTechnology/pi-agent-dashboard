/**
 * "Active access" of the notification center: sessions whose sudo password the server remembers, with
 * Forget. An entry leaves when the server reports the cache as gone, never on the press.
 * Lazy: part of the panel chunk. See changes: add-sudo-credential-prompt, centralize-notification-center.
 */
import { mdiKeyVariant } from "@mdi/js";
import { Icon } from "@mdi/react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { CenterSection, EntryAction, EntryTitle, entryBox } from "./center-parts.js";

export function ActiveAccessSection({
  cache,
  sessionName,
  connected,
  mobile,
  onForget,
}: {
  /** Session id → epoch ms at which the server forgets the password. */
  cache: Readonly<Record<string, number>>;
  sessionName: (sessionId: string) => string;
  connected: boolean;
  mobile: boolean;
  onForget: (sessionId: string) => void;
}) {
  const entries = Object.entries(cache);
  if (entries.length === 0) return null;
  return (
    <CenterSection testId="access-section" title={i18nT("center.access", { count: entries.length }, "Active access · {count}")}>
      {entries.map(([sessionId, expiresAt]) => {
        const session = sessionName(sessionId);
        const time = new Date(expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        return (
          <li key={sessionId} className={`${entryBox} bg-[var(--bg-tertiary)]`}>
            <EntryTitle name={session} side={i18nT("center.accessUntil", { time }, "until {time}")} />
            <span className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
              <Icon path={mdiKeyVariant} size={0.55} className="shrink-0 text-[var(--severity-warning-fg)]" />
              <span className="min-w-0 flex-1">{i18nT("center.sudoRemembered", undefined, "Sudo password is remembered")}</span>
              <EntryAction
                label={i18nT("center.forget", undefined, "Forget")}
                name={i18nT("sudo.forget", { session }, "Forget sudo password ({session})")}
                mobile={mobile}
                disabled={!connected}
                testId="sudo-credential-forget"
                onClick={() => onForget(sessionId)}
              />
            </span>
          </li>
        );
      })}
    </CenterSection>
  );
}
