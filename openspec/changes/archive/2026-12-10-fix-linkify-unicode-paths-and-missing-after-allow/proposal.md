# Proposal

## Why

A tool-output path with an accented folder name (`…/mobil applikáció/Mobil_Feladatlap_Ajanlat.md`) was cut at `á`; the tail `/Mobil_Feladatlap_Ajanlat.md` was then tokenized as a POSIX root-absolute path. Clicking it opened an editor tab on `/Mobil_Feladatlap_Ajanlat.md`, raised an access dialog for that bogus subject, persisted a useless grant, and the preview still failed with "Access was allowed, but the file still couldn't be read." — a message that hid the real cause (no file at that path).

## What Changes

- **Root boundary (client).** `file_posix` in `client/src/lib/chat/linkify-tool-output.ts` matches only when its `/` is not glued to a word char (incl. non-ASCII), `.` or `-`.
- **Accented segments (client).** `RDIR`/`ASEG`/`URISEG` admit Latin-1, Latin Extended-A/B, Greek and Cyrillic letters (explicit ranges, no `u` flag). Typographic quotes stay outside.
- **`allowed-but-missing` outcome (server + client).** `evaluateContainment` (`server/src/access/containment-gate.ts`) reports it when an allow's re-evaluation refuses and the target is ENOENT inside the allowed (canonical) subject; `DenialNotice` renders "Access was allowed, but there is no file at this path." with no Settings pointer. Client mirror `PROMPT_OUTCOMES`; i18n en/hu/zh-CN.

Out of scope: cleaning grants already persisted for bogus root subjects (operator revokes in Settings → Access).

## Capabilities

### Modified Capabilities

- `tool-output-linkification`: accented path segments; POSIX root boundary.
- `path-anchor-grants`: new `allowed-but-missing` prompt outcome.
- `preview-denial-remedy`: notice copy for `allowed-but-missing`.

## Impact

Client tokenizer + `DenialNotice`; server containment gate. No API/schema/storage change; additive outcome literal (unknown literals already degrade to `unavailable` on older clients).

## Discipline Skills

- `security-hardening`: the new outcome discloses file absence — limited to paths inside the subject the operator just allowed.
