/**
 * Build guard: the full @mdi/js icon set (~2.78 MB raw) must NOT be part of
 * the cold-landing load. The landing graph is `index.html`'s entry script plus
 * its `modulepreload` hrefs, closed over the static `import"./x.js"` /
 * `from"./x.js"` specifiers of each chunk. No chunk in that graph may carry
 * the full-set marker, yet a separately loadable chunk must (the lazy set
 * behind `useMdiIconByKey`). Also caps the gzipped entry chunk.
 *
 * Build-conditional: skips when no production build is present (CI builds
 * first).
 *
 * See change: shrink-client-index-chunk (test-plan #S1);
 * harden-ios-safari-memory-and-ws-diagnostics (test-plan #E1).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

// A minified-survivable @mdi/js export name that no shell code imports by
// name — present only in a chunk that carries the FULL icon set.
const MDI_MARKER = "mdiZodiacAquarius";
// History: raised 900 → 910 → 920 → 930 → 940 KB as features landed; develop CI sat
// at 944,327 B (an inflated, lazy-loadable entry) with every PR ~1.8 KB from red.
// shrink-client-entry-lazy-islands (2026-10-14) moved katex, the hu/zh-CN
// catalogs and the Settings panel off the cold landing. Measured, same base
// (local build; CI measures ~0.4% higher, e.g. 944,327 vs 940,548):
//   entry `index-*.js` gz: 950,470 B → 694,038 B (−256,432 B; 689,543 B before
//   merging retro-ux-credential-vault, whose vault.* keys stay in the entry)
//   landing graph gz total (entry + modulepreload closure): 1,391,815 B → 1,135,386 B
// lazy-plugin-claim-modules (2026-10-14): plugin claim components (settings,
// overlay boards, flow dashboard/graph, blackhole pipeline view, MCP folder
// page, …) moved behind manifest `module` lazy chunks. Measured, same base,
// local build:
//   entry `index-*.js` gz: 690,616 B → 584,020 B (−106,596 B)
//   landing graph gz total: 1,135,756 B → 1,028,118 B (−107,638 B)
// Cap = measured + CI skew (~0.4%) rounded up to the next 10 KiB = 580 KiB
// (spec ceiling 800 KiB). Do not raise it again without a size win first —
// lazy a subsystem instead.
// add-operator-browser-relay (2026-10-17): 580 → 581 KiB. develop sat 289 B under the
// cap (593,631 B local). The change's carrier + pane + settings are lazy chunks; what
// is unavoidably in the entry is +483 B gz (plugin hu/zh-CN catalog keys, the REST seed
// stamping `host`, `usePluginSocket`, the Feed's lazy mount) → 594,114 B before trimming
// the strings to 594,020 B. Smallest step that clears it; not a general raise.
// edit-office-in-pane-with-craft-web (2026-10-19): 581 → 582 KiB. The file-handler layer, the host
// (snapshot/save/conflict flow), the craft-web claim module (CraftFrameHost + frame protocol) and
// the new dialogs are lazy chunks (−~13 KB gz vs. eager). Unavoidably in the entry: the file-handler
// store + claim lookup + mode switcher (EditorPane's seam), the `fileHandler.*` hu/zh-CN keys and
// the craft-web plugin catalog → 595,550 B. Smallest step that clears it; not a general raise.
// colorize-actions-menus (2026-10-19): 582 → 583 KiB. develop sat 417 B under the cap; the change's
// tone helper (`client-utils/tone`), the host tone assignments and the lifecycle-row glyph map are
// unavoidably in the entry (+~1.1 KB gz) → 596,669 B. Smallest step that clears it; not a general raise.
// harden-server-capability-bounds (2026-10-20): 583 -> 585 KiB. develop HEAD was already 404 B OVER the
// 583 KiB cap (597,396 B on CI: the recommended-extensions catalog commit landed on a 417 B margin). The
// change adds, unavoidably in the entry: the `terminal_limit_reached` / `folder_refused` handlers + notice
// store (useMessageHandler), the typed browse refusal (browse-api), and the PathPicker confined/refused
// states + their English fallbacks (+~1.2 KB gz) -> 598,604 B on CI. Smallest KiB step that clears both
// (435 B headroom); not a general raise.
// add-fluid-chat-motion (2026-10-20): 585 -> 589 KiB. Fluid chat motion is ChatView behaviour, so it is
// unavoidably in the entry: the arrival tracker + context, the paced-reveal hook, the follow-glide
// controller + pin planner, the parser-based tail block split, the trailing-edge overlay, `useChatMotion`
// and the pref plumbing/i18n (~+3 KB gz) -> 602,323 B in this test's own gzip (1,283 B over the old cap). Smallest KiB step
// that leaves ~800 B of headroom for CI's compressor variance; not a general raise.
// improve-gmail-plugin-setup-ux (2026-10-21): 589 -> 591 KiB. The Gmail plugin's hu/zh-CN catalog keys
// (setup wizard, consent copy, filter control) ship in the entry like every plugin catalog (+~1.9 KB gz)
// -> 604,237 B on CI, 1,101 B over the old cap; 590 KiB would still be 77 B short. Smallest KiB step
// that clears it (~950 B headroom); not a general raise.
// add-openspec-change-dependencies (2026-10-21): 589 -> 591 KiB. Size win first: the dependencies dialog
// (the largest new component, click-only) is code-split via lazy-openspec-dialogs (-1.6 KB gz; 605,474 ->
// 603,857 B). What stays is board behaviour that cannot split: the per-card chips + wave/issue badges, the
// execution-order sort/drop helpers, the API client and the inline English fallbacks. 603,857 B is 721 B
// over the old cap; 591 KiB (605,184 B) leaves ~1.3 KB. Smallest step with headroom; not a general raise.
// keep-oversized-chat-selection (2026-10-23): 591 -> 593 KiB. ChatView is entry-resident, and the change
// adds what cannot split: the live-selection/retention helpers (chat-virtual-rows), the three-part copy
// serializer (chat-selection-copy), the document copy listener + toast wiring in ChatView and the swipe
// guard. 606,473 B on CI, 1,289 B over the old cap; 592 KiB would still be 265 B short, so 593 KiB
// (607,232 B) leaves ~750 B. Smallest KiB step that clears it; not a general raise.
// harden-auth-credentials (2026-10-24): 593 -> 594 KiB. The per-origin browser-bearer slots, rotation scheduler and
// bearer_expired re-pair live in `lib/pairing/device-auth.ts`, which installs the global fetch wrapper at boot, so it
// cannot be lazy. 607,837 B on CI, 605 B over the old cap; 594 KiB (608,256 B) leaves ~420 B. Smallest KiB step that
// clears it; not a general raise.
// add-trusted-types-shadow-enforce (2026-10-24): 594 -> 596 KiB. The shadow classifier lives in the Trusted
// Types `default` policy, which `bootClient` installs synchronously before first render, so it cannot split:
// the six-outcome classifier (memo + per-window budget + two-pass HTML test) and the shadow aggregate
// transport (clamp/carry, byte-bounded priority report) are unavoidably in the entry (+~1 KB gz alone:
// 607,648 B vs the 593 KiB cap before merging harden-auth-credentials). Merged with develop: 608,974 B in this
// test's own gzip, 718 B over the 594 KiB cap; 595 KiB (609,280 B) would leave ~300 B, so 596 KiB
// (610,304 B, ~1.3 KB headroom for CI's compressor variance). Smallest step with headroom; not a general raise.
// prove-vault-bridge-tls (2026-10-25): 596 -> 598 KiB. The Settings dialog, the Built-in HTTPS switch and the token
// dialog changes are lazy chunks; unavoidably in the entry: the session-header vault chip's eight-cause refusal view
// (`trustDetail` icon + cause + remedy, shown in the chat header) with its English fallbacks, the `vault.*` /
// `gateway.tls.*` / `settings.*` en catalog keys, and the `paired-devices-api` purpose/refusal plumbing (+~1.2 KB gz)
// -> 610,877 B on CI, 573 B over the old cap; 597 KiB (611,328 B) would leave only ~450 B, so 598 KiB (612,352 B,
// ~1.5 KB headroom for CI's compressor variance). Smallest step with headroom; not a general raise.
// flows-dock-chip-and-panel-actions (2026-11-01): 598 -> 599 KiB. Size win first: the flow action dialogs and the
// pencil popover are lazy chunks (FlowActionDialogs.tsx, FlowEditPopover.tsx; -~1.4 KB gz vs. eager). What stays is
// the FLOWS chip itself, which claims the hot `composer-context-group` slot and so must not suspend
// (lazy-plugin-claims policy): the chip, the shared flow-actions hook, the catalog hook + timings and the pill
// copy. 612,367 B on CI, 15 B over the old cap; 599 KiB (613,376 B) leaves ~1 KB for CI's compressor variance.
// Smallest KiB step that clears it; not a general raise.
// subagent-queue-visibility (2026-11-05): 599 -> 602 KiB. Unavoidably eager: the `Agent` tool-renderer claim's
// `rowStatus` / `stop` / `stopLabel` fns (+ the shared per-subagent stop store) live in the subagents plugin's EAGER
// entry because the shell's ToolCallStep calls them synchronously on every Agent row; the queued/stopped row glyphs
// (`mdiClockOutline`, `mdiStopCircleOutline`) in ToolCallStep / agent-card-utils / MinimalChatView; and the plugin's
// zh-CN + hu catalog rows for the queued / stopped / stop / "Max parallel subagents" copy (+~1.5 KB gz).
// 614,850 B locally, 1,474 B over the old cap; 601 KiB would leave ~570 B, so 602 KiB (616,448 B, ~1.6 KB
// headroom for CI's compressor variance). Smallest step with headroom; not a general raise.
// update-flows-plugin (2026-11-05): 602 -> 604 KiB. Size win first: the new group / decision / skipped cards
// (FlowStepCards) and the Agent cards section live in the lazy FlowDashboard claim module; the flow graph stays
// off the landing graph (asserted below). What stays is the flows plugin's session-event reducer, which every
// session reduces through and so cannot be lazy: pi-flows 0.10 fan-out items + group-parent precedence,
// flow_decision routes / skipped targets and the frozen-terminal guard, plus the generic plugin entry-type
// reducer input (+~1.5 KB gz). Merged with subagent-queue-visibility: 617,321 B in this test's own gzip, 873 B
// over the old cap; 603 KiB would leave ~150 B, so 604 KiB (618,496 B, ~1.2 KB headroom for CI's compressor
// variance). Smallest step with headroom; not a general raise.
// polish-automation-board (2026-11-06): 604 -> 605 KiB. The board, editor, run history and orphan Stop UI are
// lazy claim modules (AutomationBoard and its editor); every new catalog key is used (no dead-string
// win). Unavoidably in the entry: the automation plugin's zh-CN + hu catalog rows for the honest-Stop outcomes,
// orphan notice, stop-confirm and run-history copy, since every plugin catalog ships eagerly (+~1.2 KB gz).
// 618,595 B on CI, 99 B over the old cap; 605 KiB (619,520 B) leaves ~925 B for CI's compressor variance.
// Smallest KiB step that clears it; not a general raise.
// fix-background-subagent-ghost-rows (2026-11-10): 605 -> 607 KiB. Unavoidably eager: the subagents plugin's
// Agent finalizer reconcile arms (`subagent_stop_result` / `subagent_registry_snapshot` -> untracked /
// session_reconcile, the `lastFrameAt` freshness guard, the untracked revive) and the slice's two extra owned
// event types, because the shell reduces every session event through the plugin's slice + finalizer
// synchronously; plus the plugin's zh-CN + hu `subagentUntracked` rows. +966 B gz measured locally against the
// same develop base (618,011 -> 618,977 B); 620,150 B on CI, 630 B over the old cap. 606 KiB would leave ~390 B
// (below the ~570 B judged too thin above), so 607 KiB (621,568 B, ~1.4 KB headroom for CI's compressor
// variance). Smallest step with headroom; not a general raise.
// device-key-mutual-check (2026-11-15): 607 -> 610 KiB. The IndexedDB/WebCrypto key store, the device check,
// the key-pending bind and the refused-credential discard were moved behind dynamic imports first (they load on
// a menu open, a refusal or a pairing, never on the cold landing). What stays eager: the shared
// `device-key-proof` module (the header row-state labels, the request-page companion-fragment parse and the
// challenge `deviceNonce` check all import it, so Rollup hoists the module into `index`), the app-wide approval
// dialog's device-key row + companion checkbox, and the new en-source rows. +2,327 B gz measured locally against
// the same develop base (620,962 -> 623,289 B). 609 KiB would leave ~327 B (below the ~570 B judged too thin
// above), so 610 KiB (624,640 B, ~1.35 KB headroom). Smallest step with headroom; not a general raise.
// fix-file-link-editor-routing (2026-11-21): 610 -> 611 KiB. Unavoidably eager: the unsaved-edits store
// (`unsaved-store.ts`, called synchronously by `handleSelect` / pane close / LayoutModeSwitch before any lazy chunk
// can load), the FileLink routing rewrite, and the en/hu/zh-CN catalog rows (dialog, Write badge, write prompt copy).
// The dialog host is a lazy chunk. 624,927 B on CI, 287 B over the old cap; 611 KiB (625,664 B) leaves ~740 B for
// CI's compressor variance. Smallest KiB step that clears it; not a general raise.
// fix-input-state-consistency (2026-11-21): 611 -> 613 KiB. Unavoidably eager: the interactive renderers
// (`Select`/`Multiselect`/`Input`/`Batch`) mount in ChatView on first paint and now restore/mirror their answer
// draft, so the prompt-draft store (`prompt-draft-storage.ts`), its two hooks and the App-level sweep ride the
// index chunk, plus the image-only-send guards. +1,950 B gz measured locally against the same develop base
// (624,927 CI -> 626,877 B). 612 KiB (626,688 B) would still be 189 B short, so 613 KiB (627,712 B, ~835 B
// headroom for CI's compressor variance). Smallest KiB step that clears it; not a general raise.
// sidebar-folder-ux (2026-11-22): 613 -> 615 KiB. Unavoidably eager: the folder-card header lives in SessionList
// (index chunk) and now carries the Remove-from-sidebar item, the live-session confirm dialog, the compact count
// button and the Focus chip suppression. +~1.5 KB gz measured locally (626,877 B develop -> 628,405 B). 614 KiB
// (628,736 B) would leave only ~330 B for CI's compressor variance, so 615 KiB (629,760 B, ~1.3 KB headroom).
// Smallest KiB step with CI headroom; not a general raise.
//
// rich-chat-links (2026-11-23): 615 -> 624 KiB. Unavoidably eager: file/web link icons, provider classification,
// the link-resolution provider/store and the web-page card ride the ChatView and preview shells that live in the
// index chunk. +~9 KB gz measured locally (628,405 B -> 637,599 B). 624 KiB (638,976 B) leaves ~1.4 KB for CI's
// compressor variance. Smallest KiB step with CI headroom; not a general raise.
//
// add-file-download (2026-11-24): 624 -> 626 KiB. Unavoidably eager: the row actions menu (EditorFileTree),
// the Download item + hint (DocumentBar/MenuPopover) and the download helper ride the editor-pane shell that
// lives in the index chunk. +~1.6 KB gz (CI: 637,599 B -> 639,186 B). 625 KiB (640,000 B) would leave only
// ~800 B for CI's compressor variance, so 626 KiB (641,024 B, ~1.8 KB headroom). Smallest KiB step with CI
// headroom; not a general raise.
//
// add-google-connect (2026-11-24): 626 -> 629 KiB. Unavoidably eager: the google plugin's i18n catalog (en +
// zh-CN + hu, ~270 keys for the accounts page, connect dialog and setup wizard) ships with every plugin
// catalog in the entry chunk, partly offset by the gmail catalog shrinking to its 4 pointer-notice keys; the
// accounts UI itself is a lazy `import()` behind a thin wrapper (lazy-plugin-claims allow-list). 642,761 B on
// CI, 1,737 B over the old cap; 628 KiB (643,072 B) would leave only ~300 B for CI's compressor variance, so
// 629 KiB (644,096 B, ~1.3 KB headroom). Smallest KiB step with CI headroom; not a general raise.
//
// add-agent-teams-ui (2026-11-25): the plugin's 16 generated claim rows (11 tool-renderer, 3 custom-entry
// renderer, 1 overlay route, 1 badge), the `isTeamSession` predicate and the badge add +856 B gz (the eager
// catalog is 3 badge keys, +46 B); every other string and component is a lazy module. 644,215 B locally, 119 B
// over the old cap; owner-approved raise: 630 KiB (645,120 B, ~900 B headroom). Smallest KiB step; not a
// general raise.
//
// move-subagents-to-plugin (2026-11-27): the eagerly-registered subagents reducer slice + finalizer grew
// (idempotent arms, `subagents:list` reconcile, the settle heal moved out of core), core gained the generic
// `plugin_event_carry` handler and generic settle heal, and the plugin catalog gained 2 keys; the deleted
// resync loop and core subagent code did not fully offset it. 645,479 B locally, 359 B over the old cap;
// owner-approved raise: 640 KiB (655,360 B, ~9.6 KB headroom). Not a general raise.
//
// adopt-flow-parent-mailbox (2026-12-01): 640 -> 643 KiB. Unavoidably eager: the reducer's parent-mailbox
// question folding, the `flow-questions` helpers (countdown + whole-run waiting state for the FLOWS badge and
// the session-card bar), the Ask session store + button (`AskSession.tsx`, split from the lazy Question block
// so the card bar does not pull it in) and the flows i18n keys. develop sat at 652,734 B (2.6 KB headroom
// after #1235/#1236); this change -> 656,830 B locally (CI matched local), 1,470 B over. Owner-approved raise:
// 643 KiB (658,432 B, ~1.6 KB headroom). Smallest KiB step with CI headroom; not a general raise.
//
// fix-flow-reattach-per-run-state (2026-12-01): 643 -> 645 KiB. Unavoidably eager: the flows reducer now folds
// per run (run map, start-time ranking, snapshot seeding via `deserializeFlowState`) and the eager FLOWS dock
// chip hosts the orphan-run re-ask (`useRunReattach`). 659,120 B locally and on CI, 688 B over. 644 KiB
// (659,456 B) would leave only ~340 B for CI's compressor variance. Owner-approved raise: 645 KiB (660,480 B,
// ~1.36 KB headroom). Smallest KiB step with CI headroom; not a general raise.
//
// add-btw-side-thread (2026-12-06): 645 -> 652 KiB. Unavoidably eager: the Side thread dock lane (header
// status + Stop answer, transcript, copy/staleness notices, hand-off preview and its own composer, which
// `Alt+/` must focus synchronously, so the body cannot suspend), the `/btw` interception + autocomplete in
// CommandInput, the btw state fold in the message handler / event reducer, the shared `parseBtwCommand` /
// fold helpers and the `btw.*` / `dock.btw.*` i18n keys. 666,308 B locally and on CI, 5,828 B over.
// Owner-approved raise: 652 KiB (667,648 B, ~1.3 KB headroom). Smallest KiB step with CI headroom; not a
// general raise.
//
// add-codegraph-code-plane (2026-12-07): 652 -> 658 KiB. Size win first: the folder dialog and the global settings
// section are lazy `module` claims (CodegraphFolderClaim / CodegraphSettingsClaim; panels, ladder, install flow stay
// out of the entry). Unavoidably eager, like every plugin: the hot sidebar/worktree-card row (`CodegraphFolderSection`:
// a `sidebar-folder-section` claim must not suspend), its two-axis row-state + per-scope stores + REST client, and the
// zh-CN/hu catalog (~3.9 KB gz of the delta; the shell merges plugin catalogs eagerly). Measured like-for-like against
// the same tree with the plugin manifest disabled: 672,588 B locally with the plugin, under the 652 KiB cap without
// it. 658 KiB (673,792 B) leaves ~1.2 KB for CI's compressor variance. Smallest KiB step with headroom; needs owner
// approval like every raise; not a general raise.
//
// add-context-manager-skill-search (2026-12-10): 658 -> 660 KiB. Size win first: the Skill search section is a lazy
// `module` claim behind its own Suspense wrapper (form, combobox, API client stay out of the entry). Unavoidable:
// the zh-CN/hu catalog (33 keys, ~2.7 KB gz; the shell merges plugin catalogs eagerly) -> 674,955 B locally, 1,163 B
// over the old cap. 659 KiB (674,816 B) would still be 139 B short; 660 KiB (675,840 B) leaves ~0.9 KB. Smallest KiB
// step that clears it; needs owner approval like every raise; not a general raise.
//
// lazy-load-route-views-and-previews (2026-12-11): 660 -> 616 KiB (ratchet DOWN). The OpenSpec board / archive /
// specs views, `FolderEditorView`, `OpenSpecArtifactDialog`, `ZrokInstallGuide`, `EditorPane` and the six rich
// previewers (+ `EditableSpreadsheetTab`, `MermaidViewer`) are now `React.lazy` chunks, so they leave the entry.
// Measured 629,176 B (614.4 KiB) locally; 616 KiB (630,784 B) leaves ~1.6 KB for CI's compressor variance.
//
// decouple-kb-plugin-core-hooks (2026-12-16): 616 -> 617 KiB. Size win first: nothing eager was added in core (the
// kb card section, `kb_search` summary and trust/config hooks all left it). Unavoidable: the kb plugin's manifest
// entries (`cardSections`, a summary-only `tool-renderer` claim) now sit in the eager generated registry, and the
// `kb_search` icon path is emitted twice by the generator (manifest copy + claim copy), ~330 B of the delta.
// 629,681 B on the base tree -> 630,148 B locally (+467 B); 631,090 B on CI, 306 B over the old cap (develop had
// only ~160 B CI headroom). 617 KiB (631,808 B) leaves ~720 B for CI's compressor variance. Smallest KiB step with
// headroom; owner-approved raise; not a general raise.
//
// move-canvas-server-chip-to-dock-lane (2026-12-17): 617 -> 621 KiB. Size win first: the surfaced dock rows
// are a lazy chunk (`lazy-dock-surfaced-rows.ts`) and the retired `CanvasServerChip` left the entry (~0.85 KB).
// Unavoidable eager: the per-session surface store `dock-surfaces.ts` (App injects known sessions + auto-hide at
// boot; the dock and the Preview lane read it, ~2 KB), the Preview lane hook (~1.2 KB) and the runtime's
// plugin-input sanitizer (~0.6 KB). ~630,150 B on the base tree -> 634,396 B locally (+4.2 KB). 621 KiB
// (635,904 B) leaves ~1.5 KB for CI's compressor variance. Owner-approved raise; not a general raise.
// addons-queue-strip-and-result-banners (2026-12-17): 621 -> 624 KiB. Size win first: the Add-ons strip
// (AddonsQueueStrip) renders only inside the lazy Settings pages. Unavoidably eager: the ONE always-mounted
// banner host (NotificationStackHost + store, replacing the 13 per-site toast columns), the run-banner feed
// (PackageRunBannerHost + run-view copy) that must raise the result banner on any page, the queue store's
// run/offer handling + reload answer, and the en/hu/zh-CN rows for that copy. Merged with
// move-canvas-server-chip-to-dock-lane: ~634,396 B on that base -> 637,478 B locally (+~3.1 KB). 623 KiB
// (637,952 B) would leave only ~470 B (below the ~570 B judged too thin above), so 624 KiB (638,976 B, ~1.5 KB
// headroom for CI's compressor variance). Smallest KiB step with headroom; needs owner approval; not a general raise.
// extract-roles-from-core (2026-12-19): 624 -> 625 KiB. Unavoidably eager: the browser alias registry
// (dashboard-plugin-runtime alias-registry.ts, read via useSyncExternalStore by ModelSelector / Default model /
// Home status; its subscribe is the #1358 live-update fix), the home-verb handler registry, and the roles
// plugin's client alias provider + applyRolePreset handler, which must register synchronously at client-plugin
// init (design D3 loading handshake). Partly offset by deleting core useRolesSnapshot and the core
// applyRolePreset branch. After the second develop merge: 640,054 B (local == CI), 54 B over. Size win: the
// roles REST write helpers split into roles-write-api.ts (lazy Roles section chunk) -> 639,873 B, ~127 B
// headroom (local and CI gzip matched byte-for-byte on the same tree). Owner-approved: keep 625; not a general raise.
// add-electron-local-agent-browser (2026-12-21): 625 -> 626 KiB. Size win first: dropped 4 dead browser-plugin
// catalog keys (`enabledLabel`, `profilesWarning`, `tokenSet`, `tokenMissing`; 8 zh-CN/hu rows, -112 B) and
// tightened the new copy (-22 B). Unavoidably eager: the browser plugin's zh-CN/hu rows for the "Electron embedded
// browser" default choice (every plugin catalog ships in the entry) and the runtime `useClientEnvironment` seam
// (plugin-context hook + App provider prop, +67 B for the prop alone). 639,873 B develop -> 640,024 B locally
// (local == CI), 24 B over; + the three pane-action audit labels -> 640,051 B. 626 KiB (641,024 B) leaves ~970 B. Owner-approved raise; not a
// general raise.
// reduce-client-per-event-cost (2026-12-22): 626 -> 627 KiB. Unavoidably eager: the sidebar render boundary
// (SidebarSessionList), the session-state mirror behind two plugin hooks, the label clock and the event-following
// slot gates all run on the cold landing. 640,673 B develop -> 641,508 B locally (+835 B), 484 B over; 627 KiB
// (642,048 B) leaves 540 B. Owner-approved raise; not a general raise.
// add-chat-prompt-rail (2026-12-25): 627 -> 630 KiB. Size win first: the rail and its position / preview logic are a
// lazy chunk (`lazy-prompt-rail.ts`, 647,497 B -> 644,455 B). Unavoidably eager: ChatView's jump path (shared with the
// token bars), the prompt model that decides whether the rail shows, and the hu/zh-CN catalog rows. 641,896 B develop
// (152 B under the old cap) -> 644,455 B locally (+2,559 B), 2,407 B over; 630 KiB (645,120 B) leaves 665 B.
// Owner-approved raise; not a general raise.
const INDEX_GZ_CAP_BYTES = 630 * 1024;
// upgrade-build-toolchain (2026-12-28): all JavaScript of the first page, measured on Vite 6 just before the move to
// Vite 8. The entry cap does not see a library that moves into another first-page chunk; this one does.
const LANDING_GZ_CAP_BYTES = 1_149_959;

const here = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(here, "../../dist");
const assetsDir = path.join(distDir, "assets");
const indexHtmlPath = path.join(distDir, "index.html");

const basenameOf = (href: string): string => href.split("/").pop() ?? "";

function readIndexHtml(): string | null {
  return existsSync(indexHtmlPath) ? readFileSync(indexHtmlPath, "utf8") : null;
}

function entryChunk(html: string): string | null {
  const m = /<script[^>]+type="module"[^>]+src="([^"]+)"/i.exec(html);
  return m ? basenameOf(m[1]) : null;
}

/** Entry + modulepreload chunks, closed over static relative imports. */
function landingGraph(html: string): Set<string> {
  const roots = [
    ...[...html.matchAll(/<script[^>]+type="module"[^>]+src="([^"]+)"/gi)].map((m) => m[1]),
    ...[...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+)"/gi)].map((m) => m[1]),
  ].map(basenameOf);
  const seen = new Set<string>();
  const queue = [...roots];
  while (queue.length > 0) {
    const file = queue.shift() as string;
    if (seen.has(file)) continue;
    const full = path.join(assetsDir, file);
    if (!existsSync(full)) continue;
    seen.add(file);
    const src = readFileSync(full, "utf8");
    // Static imports only: `import"./x.js"` / `from"./x.js"`. Dynamic
    // `import("./x.js")` is a lazy boundary and deliberately not followed.
    for (const m of src.matchAll(/(?:\bimport|\bfrom)\s*["']\.\/([^"']+\.js)["']/g)) queue.push(m[1]);
  }
  return seen;
}

describe("@mdi/js full icon set is off the cold landing (test-plan #E1)", () => {
  it("no chunk in the landing graph contains the full icon set", () => {
    const html = readIndexHtml();
    if (!html) return; // no build output — CI builds first
    const graph = landingGraph(html);
    expect(graph.size).toBeGreaterThan(0);
    const offenders = [...graph].filter((f) => readFileSync(path.join(assetsDir, f), "utf8").includes(MDI_MARKER));
    expect(offenders, `landing-graph chunk(s) carry the full @mdi/js set: ${offenders.join(", ")}`).toEqual([]);
  });

  it("emits a separately loadable chunk containing the full icon set", () => {
    const html = readIndexHtml();
    if (!html) return;
    const graph = landingGraph(html);
    const lazy = readdirSync(assetsDir)
      .filter((f) => f.endsWith(".js") && !graph.has(f))
      .filter((f) => readFileSync(path.join(assetsDir, f), "utf8").includes(MDI_MARKER));
    expect(lazy.length, "expected a lazy chunk carrying the full @mdi/js set").toBeGreaterThan(0);
  });

  it("keeps the gzipped index entry chunk under the cap", () => {
    const html = readIndexHtml();
    const entry = html ? entryChunk(html) : null;
    if (!entry || !existsSync(path.join(assetsDir, entry))) return;
    const gzipped = gzipSync(readFileSync(path.join(assetsDir, entry))).length;
    const kb = (gzipped / 1024).toFixed(0);
    expect(
      gzipped,
      `index entry chunk ${kb} KB gzipped exceeds the ${INDEX_GZ_CAP_BYTES / 1024} KB cap`,
    ).toBeLessThanOrEqual(INDEX_GZ_CAP_BYTES);
  });

  it("keeps the gzipped JavaScript of the whole first page under the cap (upgrade-build-toolchain, test-plan #P1)", () => {
    const html = readIndexHtml();
    if (!html) return;
    const sizes = [...landingGraph(html)]
      .map((file) => ({ file, bytes: gzipSync(readFileSync(path.join(assetsDir, file))).length }))
      .sort((a, b) => b.bytes - a.bytes);
    const total = sizes.reduce((sum, s) => sum + s.bytes, 0);
    const largest = sizes.slice(0, 5).map((s) => `${s.file} ${s.bytes}`).join(", ");
    expect(total, `first page loads ${total} B gzipped; largest: ${largest}`).toBeLessThanOrEqual(LANDING_GZ_CAP_BYTES);
  });
});

// ---------------------------------------------------------------------------
// On-demand subsystems stay off the cold landing graph (design D5).
// Each marker is a string literal that survives minification and is unique to
// its subsystem's source (asserted below, so a marker that drifts into shared
// code fails loudly instead of passing vacuously).
// See change: shrink-client-entry-lazy-islands.
// ---------------------------------------------------------------------------
const srcDir = path.resolve(here, "..");

function walkSrc(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "__tests__" || name === "generated") continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walkSrc(full, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

const LAZY_SUBSYSTEMS: ReadonlyArray<{
  name: string;
  marker: string;
  /** Source files (relative to `root`) allowed to contain the marker; `[]` = none (third-party). */
  owners: readonly string[];
  /** Source root the owners are relative to and the uniqueness scan walks. Default: client `src/`. */
  root?: string;
}> = [
  { name: "katex", marker: "KaTeX parse error", owners: [] },
  {
    name: "hu catalog",
    marker: "a visszajátszási ablak dönti el, mennyit kap a böngésző előre",
    owners: ["lib/i18n/i18n-hu.ts"],
  },
  {
    name: "zh-CN catalog",
    marker: "最大回放事件数与每会话最大事件数共同起作用",
    owners: ["lib/i18n/i18n-zh-CN.ts"],
  },
  {
    name: "settings panel",
    marker: "settings-restart-pending-dot",
    owners: ["components/settings/pages/ServerPage.tsx"],
  },
  // Flow dashboard graph: a `module` claim (`FlowDashboardClaim`), so dagre/d3/
  // lodash behind FlowGraph stay off the landing graph.
  // See change: lazy-plugin-claim-modules.
  {
    name: "flow graph (lazy plugin claim module)",
    marker: "flow-dag-graph",
    owners: ["client/FlowGraph.tsx"],
    root: path.resolve(here, "../../../flows-plugin/src"),
  },
  // Route-only views, `EditorPane` and the specialized rich previewers: each is a `React.lazy` boundary
  // (App.tsx / `LazyEditorPane` / `preview/lazy-previewers.tsx`), so none may be in the landing graph.
  // See change: lazy-load-route-views-and-previews (test-plan #S1, #S2).
  {
    name: "openspec board view (route view)",
    marker: "board-add-group",
    owners: ["components/openspec/OpenSpecBoardView.tsx"],
  },
  {
    name: "openspec archive browser (route view)",
    marker: "archive-attached-sessions",
    owners: ["components/openspec/ArchiveBrowserView.tsx"],
  },
  {
    name: "openspec specs browser (route view)",
    marker: "specs-browser-combobox",
    owners: ["components/openspec/SpecsBrowserView.tsx"],
  },
  {
    name: "folder editor view (route view)",
    marker: "folder-editor-view",
    owners: ["components/folder/FolderEditorView.tsx"],
  },
  {
    name: "editor pane",
    marker: "editor-pane-cwd-pending",
    owners: ["components/editor-pane/EditorPane.tsx"],
  },
  {
    name: "asciidoc previewer",
    marker: "asciidoc-preview",
    owners: ["components/preview/AsciiDocPreview.tsx"],
  },
  {
    name: "docx previewer",
    marker: "docx-preview",
    owners: ["components/preview/DocxPreview.tsx"],
  },
  {
    name: "eml previewer",
    marker: "eml-header-toggle",
    owners: ["components/preview/EmlPreview.tsx"],
  },
  {
    name: "pptx previewer",
    marker: "pptx-render-slides",
    owners: ["components/preview/PptxPreview.tsx"],
  },
  {
    name: "spreadsheet previewer",
    marker: "sheet-tabs",
    owners: ["components/preview/SpreadsheetPreview.tsx"],
  },
  {
    name: "editable spreadsheet tab",
    marker: "editable-spreadsheet-preview",
    owners: ["components/editor-pane/EditableSpreadsheetTab.tsx"],
  },
  {
    name: "diagram previewer",
    marker: "diagram-svg-container",
    owners: ["components/preview/DiagramPreview.tsx"],
  },
  {
    name: "mermaid viewer",
    marker: "mermaid-viewer",
    owners: ["components/editor-pane/MermaidViewer.tsx"],
  },
];

// An entry whose scan root lives in an externalized plugin package is skipped while that package is
// absent (removal tree / after relocation). See change: externalize-flows-and-subagents (D7, task 5.4).
const PRESENT_LAZY_SUBSYSTEMS = LAZY_SUBSYSTEMS.filter(({ root }) => root === undefined || existsSync(root));

describe("on-demand subsystems are off the cold landing (shrink-client-entry-lazy-islands)", () => {
  for (const { name, marker, owners, root: scanRoot } of PRESENT_LAZY_SUBSYSTEMS) {
    it(`${name}: marker is unique to its subsystem's source`, () => {
      const root = scanRoot ?? srcDir;
      const holders = walkSrc(root)
        .filter((f) => readFileSync(f, "utf8").includes(marker))
        .map((f) => path.relative(root, f).split(path.sep).join("/"));
      expect(holders).toEqual([...owners]);
    });

    it(`${name}: no landing-graph chunk contains it, a separate chunk does`, () => {
      const html = readIndexHtml();
      if (!html) return; // no build output — CI builds first
      const graph = landingGraph(html);
      const offenders = [...graph].filter((f) => readFileSync(path.join(assetsDir, f), "utf8").includes(marker));
      expect(offenders, `landing-graph chunk(s) carry ${name}: ${offenders.join(", ")}`).toEqual([]);
      const lazy = readdirSync(assetsDir)
        .filter((f) => f.endsWith(".js") && !graph.has(f))
        .filter((f) => readFileSync(path.join(assetsDir, f), "utf8").includes(marker));
      expect(lazy.length, `expected a lazy chunk carrying ${name}`).toBeGreaterThan(0);
    });
  }

  it("entry stylesheet has no .katex rule", () => {
    const html = readIndexHtml();
    if (!html) return;
    const sheets = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/gi)].map((m) => basenameOf(m[1]));
    expect(sheets.length).toBeGreaterThan(0);
    for (const sheet of sheets) {
      const css = readFileSync(path.join(assetsDir, sheet), "utf8");
      expect(css.includes(".katex"), `${sheet} still carries KaTeX rules`).toBe(false);
    }
  });
});
