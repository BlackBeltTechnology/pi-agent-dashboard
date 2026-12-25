/**
 * Recommended pi extensions for pi-agent-dashboard.
 *
 * The dashboard has custom UI and wiring for a small set of pi extensions
 * it was built to work with. This manifest enumerates them so the dashboard
 * can surface installation status, offer one-click installs in the Packages
 * tab, walk users through setup in the first-launch wizard, and warn when
 * a `required` entry is missing.
 *
 * This list is intentionally curated (not auto-discovered from npm). Each
 * entry lives and dies by explicit PR review — the dashboard team owns the
 * decision of which extensions are promoted.
 *
 * Descriptions in `fallbackDescription` are shipped inline. At runtime the
 * dashboard server optionally enriches them with live descriptions fetched
 * from the npm registry or GitHub (see `/api/packages/recommended`).
 */

import type { PluginRequirements } from "./dashboard-plugin/manifest-types.js";
import type { PluginRequirementReport } from "./dashboard-plugin/plugin-status.js";

/** Relative importance of a recommended extension. */
export type RecommendedExtensionStatus =
	| "required"            // dashboard features or provider paths break without it
	| "strongly-suggested"  // dashboard has UI that depends on this
	| "optional";           // nice-to-have

/** Static manifest entry. Enriched at runtime via the recommended route. */
export interface RecommendedExtension {
	/** Stable kebab-case identifier. Used for skip/persist state and IPC. */
	id: string;

	/**
	 * pi install source. Any form parseable by pi's DefaultPackageManager:
	 *   - `npm:<name>`
	 *   - `git:<host>/<path>`
	 *   - `git@<host>:<path>.git`
	 *   - `https://<host>/<path>.git`
	 *   - local path
	 */
	source: string;

	/** Human-readable package name for the UI. */
	displayName: string;

	/**
	 * Fallback description. Used when npm/GitHub is unreachable. Kept
	 * short (one or two sentences).
	 */
	fallbackDescription: string;

	/** Relative importance. */
	status: RecommendedExtensionStatus;

	/** Which dashboard features light up when this is installed. */
	unlocks: string[];

	/** Tool names this extension registers (for diagnostics / UI hinting). */
	toolsRegistered?: string[];

	/**
	 * True when the extension self-wires into pi / dashboard without
	 * additional configuration — installing it is sufficient for it to
	 * start working.
	 */
	autowired?: boolean;

	/**
	 * Companion dashboard plugin id, if this extension is paired with one
	 * (e.g. an extension paired with its companion dashboard plugin).
	 * The recommended-extensions enricher carries this through alongside a
	 * computed `dashboardPluginInstalled: boolean` so the install browser
	 * can render a "+plugin: <id>" badge.
	 * See change: add-plugin-activation-ui (Layer 1.5).
	 */
	dashboardPlugin?: string;

	/**
	 * Optional declarative external requirements (system binaries, named
	 * service probes, or sibling pi extensions) that the extension needs to
	 * function. Reuses the dashboard-plugin `PluginRequirements` schema and is
	 * probed server-side with the same machinery; the result is surfaced as
	 * `EnrichedRecommendedExtension.requirements`.
	 *
	 * NOTE: declare ONLY genuinely-probeable, user-actionable requirements.
	 * Do NOT list a native npm dependency the package bundles itself (e.g.
	 * better-sqlite3) — that is an install concern, not a user requirement.
	 * Do NOT list a `services` name absent from the closed service-probe
	 * registry (it would always report unsatisfied).
	 * See change: align-pi-080-and-publish-baseline-packages (Piece A).
	 */
	requires?: PluginRequirements;
}

/** Enriched manifest entry returned by GET /api/packages/recommended. */
export interface EnrichedRecommendedExtension extends RecommendedExtension {
	/** Live description (falls back to `fallbackDescription` on fetch failure). */
	description: string;
	/** Current upstream version, if available. */
	version?: string;
	/**
	 * Install status by scope. `null` means not present on disk in any scope.
	 */
	installed: { scope: "global" | "local" | null };
	/** True iff the source is currently listed in `~/.pi/agent/settings.json` `packages[]`. */
	activeInPi: boolean;
	/** True iff a newer version is available upstream. */
	updateAvailable: boolean;
	/**
	 * Skill ids this extension ships, DERIVED from the package's own
	 * `pi.skills` manifest (installed package.json preferred, else the
	 * registry / GitHub package.json). Skill id = basename of each pi.skills
	 * path. Absent when the package ships no skills. Not curated in the
	 * static manifest — single source of truth is the package itself.
	 */
	skillsRegistered?: string[];
	/**
	 * True iff the entry declares a `dashboardPlugin` and the named plugin is
	 * present in the dashboard's plugin status store.
	 * See change: add-plugin-activation-ui.
	 */
	dashboardPluginInstalled?: boolean;

	/**
	 * Structured probe result for the entry's declarative `requires`, computed
	 * server-side with the same probe used for dashboard plugins. Absent when
	 * the entry declares no `requires`.
	 * See change: align-pi-080-and-publish-baseline-packages (Piece A).
	 */
	requirements?: PluginRequirementReport;

	/**
	 * Flat list of unsatisfied requirement names across all categories. `[]`
	 * when everything is satisfied; absent when the entry declares no
	 * `requires`.
	 */
	missingRequirements?: string[];
}

// pi-anthropic-messages is no longer recommended or required: its only
// billing-relevant effect (pi's docs-section wording) moved to the dashboard's
// Claude subscription compat switch. See change: retire-anthropic-messages-bridge.
export const RECOMMENDED_EXTENSIONS: readonly RecommendedExtension[] = [
	{
		id: "@blackbelt-technology/pi-dashboard-subagents",
		source: "npm:@blackbelt-technology/pi-dashboard-subagents",
		displayName: "pi-dashboard-subagents",
		fallbackDescription:
			"Foreground and background in-memory subagents for pi with a streamed " +
			"timeline (every tool call, reasoning step, and assistant text). " +
			"Pairs with the dashboard's subagent-inspector plugin for inline-expand " +
			"+ popout card UI. Producer of the Agent and AgentControl tools " +
			"(background runs, steer, wait, cancel). Release 0.9.0 or newer adds the " +
			"programmatic team API that agent-teams in-process teammates need.",
		status: "optional",
		unlocks: [
			"Agent tool card UI",
			"Subagent inspector (inline expand + popout)",
			"agent-md path display",
		],
		toolsRegistered: ["Agent", "AgentControl"],
		autowired: true,
		// Companion dashboard plugin id. See change: add-subagent-inspector.
		dashboardPlugin: "subagents",
		// Version floor for agent-teams in-process mode: 0.9.0, published (the bus capability query,
		// spawn / steer / interrupt requests and managed children, `apiVersion` 1). Not an install
		// requirement: agent-teams does NOT list this package in its manifest `requires`
		// (session mode stays warning-free) and gates at runtime on the capability handshake,
		// reporting `mode_unavailable` until a release that answers it is installed.
		// See change: add-agent-teams-in-process.
		// Version floor >= 0.2.3: emits `agentSessionId` on AgentDetails so the
		// subagent inspector resolves a run by its v7 runner session id (not just
		// the v4 agentId). Source is unversioned (installs latest) so fresh installs
		// satisfy the floor. Graceful degrade: an older producer omits the field and
		// the inspector keeps today's single-key behaviour (no regression).
		// See change: resolve-subagent-inspector-by-session-id.
	},
	{
		id: "pi-flows",
		// Published to the @blackbelt-technology npm scope. Source is the npm
		// spec so sourcesMatch() recognizes the npm install. NOTE: still excluded
		// from BUNDLED_EXTENSION_IDS until upstream declares an SPDX license — the
		// pre-bundle path is git-only and license-gated; the npm recommend path is not.
		// Version floor >= 0.8.1 for a clean git tree: drops pi-flows' own
		// project-local skill sync at session_start and makes setEditFlowFlag a
		// no-op on an unchanged value. Documented, not enforced (no extension
		// version-floor mechanism); the dashboard side is correct with older
		// pi-flows. See change: stop-flows-edit-mode-project-writes.
		// Parent-mailbox floor >= 0.14 (flow:question / flow:ask-session,
		// flow_run / flow_control tools; AUTO removed in 0.12). Documented, not
		// enforced. See change: adopt-flow-parent-mailbox.
		source: "npm:@blackbelt-technology/pi-flows",
		displayName: "pi-flows",
		fallbackDescription:
			"Flow engine, dashboard, and orchestration extensions for pi. " +
			"Powers the dashboard's Flow view, role aliases, and multi-agent " +
			"orchestration tools.",
		status: "strongly-suggested",
		unlocks: [
			"Flow dashboard",
			"Role aliases (@planning, @coding, …)",
			"subagent / flow_write / flow_results / agent_write / ask_user / skill_read / finish tools",
		],
		toolsRegistered: [
			"subagent",
			"agent_catalog",
			"agent_write",
			"flow_write",
			"flow_results",
			"skill_read",
			"ask_user",
			"finish",
			"flow_run",
			"flow_control",
		],
		autowired: true,
	},
	{
		id: "pi-web-access",
		source: "npm:pi-web-access",
		displayName: "pi-web-access",
		fallbackDescription:
			"Web search, URL fetching, GitHub repo cloning, PDF extraction, " +
			"and YouTube / local video analysis for pi.",
		status: "strongly-suggested",
		unlocks: ["web_search", "code_search", "fetch_content", "get_search_content"],
		toolsRegistered: [
			"web_search",
			"code_search",
			"fetch_content",
			"get_search_content",
		],
	},
	{
		id: "@blackbelt-technology/pi-image-fit-extension",
		source: "npm:@blackbelt-technology/pi-image-fit-extension",
		displayName: "pi-image-fit",
		fallbackDescription:
			"Transparently downsizes oversize images before they reach the " +
			"model (defaults: 1568 px long edge / 4 MiB / quality 85), saving " +
			"tokens and avoiding provider image-size rejections. Intercepts the " +
			"Read tool and swaps in a cached, resized copy — note this silently " +
			"reduces image quality.",
		status: "optional",
		unlocks: [
			"Automatic image downscaling on Read (saves tokens, avoids provider image-size limits)",
		],
	},
	{
		id: "context-mode",
		source: "npm:context-mode",
		displayName: "context-mode",
		fallbackDescription:
			"Context-window saver: sandboxed code execution over large outputs, " +
			"an FTS5 knowledge base, and intent-driven search. Processes big logs " +
			"and files in a sandbox so only summaries reach the model context.",
		status: "strongly-suggested",
		unlocks: [
			"ctx_execute / ctx_execute_file (run code over large data, return only summaries)",
			"ctx_search / ctx_index (persistent FTS5 knowledge base)",
			"ctx_batch_execute (multi-command gather + query in one round trip)",
		],
		toolsRegistered: [
			"ctx_execute",
			"ctx_execute_file",
			"ctx_batch_execute",
			"ctx_search",
			"ctx_index",
			"ctx_fetch_and_index",
		],
		autowired: true,
	},
	{
		id: "pi-hermes-memory",
		source: "npm:pi-hermes-memory",
		displayName: "pi-hermes-memory",
		fallbackDescription:
			"Default persistent cross-session memory backend: token-aware, " +
			"policy-only memory, SQLite FTS5 session search, secret scanning, " +
			"auto-consolidation, and procedural skills. Local-first; no external " +
			"service required.",
		status: "optional",
		unlocks: [
			"Persistent memory (memory, memory_search)",
			"Cross-session conversation search (session_search)",
			"Procedural skills (skill_manage)",
		],
		toolsRegistered: [
			"memory",
			"memory_search",
			"session_search",
			"skill_manage",
		],
		autowired: true,
	},
	{
		id: "@ricoyudog/pi-goal-hermes",
		source: "npm:@ricoyudog/pi-goal-hermes",
		displayName: "pi-goal-hermes",
		fallbackDescription:
			"Goal-driven autonomous continuation: set a goal and let the agent " +
			"work until done, with an LLM-based judge evaluating completion before " +
			"stopping.",
		status: "optional",
		unlocks: [
			"Goal-driven autonomous loop with LLM judge evaluation",
		],
		autowired: true,
	},
	{
		id: "pi-simplify",
		source: "npm:pi-simplify",
		displayName: "pi-simplify",
		fallbackDescription:
			"Reviews recently changed code for clarity, consistency, and " +
			"maintainability, surfacing simplification opportunities.",
		status: "optional",
		unlocks: [
			"Clarity / consistency / maintainability review of recent changes",
		],
	},
	// ── First-party monorepo extensions (published to the @blackbelt-technology
	// npm scope). See change: recommend-monorepo-extensions.
	{
		id: "@blackbelt-technology/pi-dashboard-kb-extension",
		source: "npm:@blackbelt-technology/pi-dashboard-kb-extension",
		displayName: "pi-dashboard-kb-extension",
		fallbackDescription:
			"Isolated pi extension over @blackbelt-technology/pi-dashboard-kb: " +
			"registers kb_search/kb_neighbors/kb_get tools and a tool_result hook " +
			"that reindexes markdown on edit and (opt-in) nudges DOX AGENTS.md row " +
			"upkeep. Directory-based SQLite/FTS5 knowledge base over markdown.",
		status: "strongly-suggested",
		unlocks: [
			"kb_search / kb_neighbors / kb_get (FTS5 knowledge base over repo markdown)",
			"Auto-reindex markdown on edit",
		],
		toolsRegistered: ["kb_search", "kb_neighbors", "kb_get"],
		autowired: true,
	},
	{
		id: "@blackbelt-technology/frontend-mockup-loop",
		source: "npm:@blackbelt-technology/frontend-mockup-loop",
		displayName: "frontend-mockup-loop",
		fallbackDescription:
			"Pi extension + skill for a ground\u2192contract\u2192mockup\u2192test\u2192fix\u2192learn " +
			"frontend design loop. Ships a live mockup server tool, a Playwright " +
			"breakpoint-screenshot scorer, and a design-contract scaffolder. Works " +
			"in any React/Tailwind/shadcn project.",
		status: "optional",
		unlocks: [
			"frontend-mockup-loop skill (7-step design loop)",
			"serve_mockup / score_mockup / init_ui_contract / validate_mockup tools",
		],
		toolsRegistered: [
			"serve_mockup",
			"score_mockup",
			"init_ui_contract",
			"list_design_systems",
			"validate_mockup",
		],
		autowired: true,
	},
	{
		id: "@blackbelt-technology/pi-dashboard-plugin-skill",
		source: "npm:@blackbelt-technology/pi-dashboard-plugin-skill",
		displayName: "pi-dashboard-plugin-skill",
		fallbackDescription:
			"Pi skill that scaffolds new dashboard plugins or augments existing " +
			"pi-extension projects with dashboard plugin contributions (manifest, " +
			"renderer, slots). Use when building a new dashboard plugin.",
		status: "optional",
		unlocks: [
			"dashboard-plugin-scaffold skill (scaffold / augment dashboard plugins)",
		],
	},
	{
		id: "@blackbelt-technology/pi-dashboard-document-converter",
		source: "npm:@blackbelt-technology/pi-dashboard-document-converter",
		displayName: "pi-dashboard-document-converter",
		fallbackDescription:
			"TypeScript facade + skill over a Dockerized Python document engine " +
			"(pi-doc-engine). Ingest PDF/DOCX/PPTX/XLSX \u2192 provenance-stamped " +
			"Markdown for kb (selectable OCR); produce templated DOCX/PDF from " +
			"Markdown with diagrams, TOC, cover page, and round-trip edit/merge. " +
			"Requires Docker.",
		status: "optional",
		unlocks: [
			"document-converter skill (bidirectional doc conversion)",
			"Ingest docs \u2192 Markdown for kb; produce DOCX/PDF from Markdown",
		],
		// Facade orchestrates a Dockerized engine; docker must be on PATH.
		requires: { binaries: ["docker"] },
	},
	{
		id: "@blackbelt-technology/anti-slop-frontend",
		source: "npm:@blackbelt-technology/anti-slop-frontend",
		displayName: "anti-slop-frontend",
		fallbackDescription:
			"Pi skills: a mechanical, countable anti-slop suite for " +
			"AI-generated frontend. AI-tell checklist with surface profiles " +
			"(product UI, marketing, new site) and theme parity, a redesign " +
			"protocol, opt-in image-direction and brand-kit skills, and a logo, " +
			"font and brand identity skill. " +
			"Advisory; pairs with frontend-mockup-loop. Works in any " +
			"React/Tailwind/HTML project.",
		status: "optional",
		unlocks: [
			"anti-slop-frontend skill (countable AI-tell checklist for frontend)",
		],
	},
	{
		id: "@blackbelt-technology/pi-dashboard-eng-disciplines",
		source: "npm:@blackbelt-technology/pi-dashboard-eng-disciplines",
		displayName: "pi-dashboard-eng-disciplines",
		fallbackDescription:
			"Pi skills bundle for engineering disciplines: doubt-driven review, " +
			"interview-me requirements elicitation, observability " +
			"instrumentation, performance optimization, and security hardening.",
		status: "optional",
		unlocks: [
			"doubt-driven-review / interview-me / observability-instrumentation / performance-optimization / security-hardening skills",
		],
	},
	{
		id: "@blackbelt-technology/pi-dashboard-authoring-toolkit",
		source: "npm:@blackbelt-technology/pi-dashboard-authoring-toolkit",
		displayName: "pi-dashboard-authoring-toolkit",
		fallbackDescription:
			"Pi skills for authoring pi artifacts: session-to-guideline distills " +
			"a session into a reusable guideline, and skill-creator scaffolds new " +
			"pi skills.",
		status: "optional",
		unlocks: [
			"session-to-guideline / skill-creator skills (author guidelines and new skills)",
		],
	},
	{
		// Generic MCP server manager plugin over pi's BUILT-IN MCP config. No
		// pi-mcp-adapter: an installed adapter disables the built-in MCP.
		// See changes: extract-mcp-client-plugin, migrate-mcp-to-pi-builtin.
		id: "@blackbelt-technology/pi-dashboard-mcp-client-plugin",
		source: "npm:@blackbelt-technology/pi-dashboard-mcp-client-plugin",
		displayName: "pi-dashboard-mcp-client-plugin",
		fallbackDescription:
			"Dashboard plugin for pi's built-in MCP configuration: Pi-global + " +
			"trusted-folder mcp.json view with live state, server " +
			"create/edit/enable/disable, exposure, and the published entry schema.",
		status: "optional",
		unlocks: [
			"MCP server manager (create/edit/enable/disable + exposure)",
			"Effective MCP config view with Pi global / Pi folder provenance",
		],
		dashboardPlugin: "mcp-client",
	},
	{
		// Apple PIM (iMCP) integration. See change: add-apple-tools-imcp-plugin.
		id: "@blackbelt-technology/pi-dashboard-apple-tools",
		source: "npm:@blackbelt-technology/pi-dashboard-apple-tools",
		displayName: "pi-dashboard-apple-tools",
		fallbackDescription:
			"Provision and surface iMCP (Apple Calendar, Contacts, Reminders, " +
			"Messages, Location, Maps, Weather) for pi. One-command installer, a " +
			"dashboard provisioning panel, and an agent skill. macOS-only; no Apple Mail.",
		status: "optional",
		unlocks: [
			"Apple PIM access via iMCP + pi's built-in MCP",
			"Provisioning panel + one-command installer",
		],
		dashboardPlugin: "apple-tools",
	},
	{
		id: "@blackbelt-technology/pi-dashboard-video-transcription",
		source: "npm:@blackbelt-technology/pi-dashboard-video-transcription",
		displayName: "pi-dashboard-video-transcription",
		fallbackDescription:
			"Pi skill + CLI (pi-transcribe) that transcribes local video/audio " +
			"in-place to speaker-diarized SRT via the Soniox async API, with " +
			"long-recording chunking and idempotent re-runs. Full TypeScript port " +
			"of the standalone skill (no Python). Needs ffmpeg/ffprobe on PATH and " +
			"a SONIOX_API_KEY.",
		status: "optional",
		unlocks: [
			"video-transcription skill (/transcribe audio/video to speaker-diarized SRT)",
			"pi-transcribe CLI",
		],
		// The transcriber shells out to ffmpeg/ffprobe for audio extraction and
		// duration probing; both are probed on PATH via the shared ToolRegistry.
		requires: { binaries: ["ffmpeg", "ffprobe"] },
	},
	{
		id: "@blackbelt-technology/pi-dashboard-forms-bpmn",
		source: "npm:@blackbelt-technology/pi-dashboard-forms-bpmn",
		displayName: "pi-dashboard-forms-bpmn",
		fallbackDescription:
			"Two bundled pi skills (not merged): openforms-mui renders/authors an " +
			"OpenForms FormSchemaJSON as themed, accessible MUI (14 field types, " +
			"conditional logic, calculated fields); bpmn-package-explorer generates " +
			"and views vendor-neutral BPMN 2.0 + DMN process packages (buildless, " +
			"offline, vendored bpmn.io viewers). Canvas rendering is documented by " +
			"the dashboard extension's own canvas-webapp skill.",
		status: "optional",
		unlocks: [
			"openforms-mui skill (OpenForms schema \u2192 MUI form renderer/author)",
			"bpmn-package-explorer skill (generate/view BPMN 2.0 + DMN packages)",
		],
	},
	{
		id: "@blackbelt-technology/pi-dashboard-cost-estimator",
		source: "npm:@blackbelt-technology/pi-dashboard-cost-estimator",
		displayName: "pi-dashboard-cost-estimator",
		fallbackDescription:
			"Software cost & effort estimation from use cases, functional and " +
			"non-functional requirements, and a tech stack. Sizes with Use Case " +
			"Points + COCOMO II, distributes effort across 11 roles, compares four " +
			"delivery modes, and runs a Beta-PERT Monte Carlo plus an NPV/ROI " +
			"business case. Calibrates agent cost from real pi session telemetry.",
		status: "optional",
		unlocks: [
			"software-cost-estimator skill (estimate cost/effort from requirements)",
			"Cost dashboard plugin (content view + settings) and pi-estimate CLI",
		],
		dashboardPlugin: "cost-estimator",
	},
	{
		id: "@blackbelt-technology/pi-dashboard-code-review-toolkit",
		source: "npm:@blackbelt-technology/pi-dashboard-code-review-toolkit",
		displayName: "pi-dashboard-code-review-toolkit",
		fallbackDescription:
			"Code-review workflow skills: code-review (AI-powered review with " +
			"severity labels via the CodeRabbit CLI) and autofix (review and apply " +
			"CodeRabbit PR review-thread feedback with per-change approval).",
		status: "optional",
		unlocks: [
			"code-review / autofix skills (CodeRabbit-backed review + safe autofix)",
		],
	},
	{
		id: "@blackbelt-technology/pi-dashboard-openspec-workflow",
		source: "npm:@blackbelt-technology/pi-dashboard-openspec-workflow",
		displayName: "pi-dashboard-openspec-workflow",
		fallbackDescription:
			"OpenSpec-lifecycle helper skills: spec-coherence-check (sweep active " +
			"proposals for staleness/conflicts), pre-scaffold-openspec-coherence-check " +
			"(guard before scaffolding), fix-worktree-opsx-skills-not-created, and " +
			"reverse-spec-from-code.",
		status: "optional",
		unlocks: [
			"spec-coherence-check / pre-scaffold-coherence / reverse-spec-from-code skills",
		],
	},
	{
		id: "@blackbelt-technology/pi-dashboard-distill-session-knowledge",
		source: "npm:@blackbelt-technology/pi-dashboard-distill-session-knowledge",
		displayName: "pi-dashboard-distill-session-knowledge",
		fallbackDescription:
			"Pi skill that offline-mines pi session JSONL logs into reusable, " +
			"verified knowledge (skills, memory, docs).",
		status: "optional",
		unlocks: [
			"distill-session-knowledge skill (mine session logs into skills/memory/docs)",
		],
	},
	{
		id: "@blackbelt-technology/pi-dashboard-frontend-patterns",
		source: "npm:@blackbelt-technology/pi-dashboard-frontend-patterns",
		displayName: "pi-dashboard-frontend-patterns",
		fallbackDescription:
			"Frontend implementation-pattern skills: accessibility-a11y (WCAG, " +
			"keyboard nav, focus, ARIA), component-architecture, " +
			"responsive-mobile-first, tailwind-shadcn, typescript-strict, and " +
			"zod-react-hook-form.",
		status: "optional",
		unlocks: [
			"accessibility-a11y / component-architecture / responsive-mobile-first / tailwind-shadcn / typescript-strict / zod-react-hook-form skills",
		],
	},
	{
		id: "@blackbelt-technology/pi-dashboard-video-production",
		source: "npm:@blackbelt-technology/pi-dashboard-video-production",
		displayName: "pi-dashboard-video-production",
		fallbackDescription:
			"TypeScript port of the veo-generator + veo-showreel-production-kit " +
			"skills. Parses a scripted shot package (shots/*.md) and renders one mp4 " +
			"clip per camera cut with the Google Veo 3.1 API, plus storyboard " +
			"first-frame generation. Exposes the pi-veo CLI. Needs a Gemini API key.",
		status: "optional",
		unlocks: [
			"veo-showreel-production-kit / veo-generator skills",
			"pi-veo CLI (render Veo 3.1 clips from a shot package)",
		],
	},
	{
		id: "@blackbelt-technology/pi-dashboard-nano-banana",
		source: "npm:@blackbelt-technology/pi-dashboard-nano-banana",
		displayName: "pi-dashboard-nano-banana",
		fallbackDescription:
			"TypeScript port of the nano-banana-imagegen skill. Generate and edit " +
			"images with Google Gemini image models via the nano-banana CLI, with " +
			"GEMINI_API_KEY resolution, output-path handling, and batch generation. " +
			"Exposes the pi-nano-banana CLI.",
		status: "optional",
		unlocks: [
			"nano-banana-imagegen skill (text-to-image + image editing via Gemini)",
			"pi-nano-banana CLI",
		],
	},
	{
		id: "@blackbelt-technology/pi-dashboard-craft-apps",
		source: "npm:@blackbelt-technology/pi-dashboard-craft-apps",
		displayName: "pi-dashboard-craft-apps",
		fallbackDescription:
			"Headless ArtCraft Crafting Apps (PhotoCraft, VectorCraft, FilmCraft, " +
			"LightCraft, PdfCraft, EffectCraft, DesignCraft, FigCraft, WordCraft, " +
			"SoundCraft, DeckCraft, CADCraft, GridCraft): provisions each app's CLI on " +
			"demand, exposes it over bash and per-app confined MCP servers, verifies " +
			"outputs mechanically (pi-craft verify) and adds PhotoCraft replace-region " +
			"(generative part-replacement with pi-nano-banana). Supersedes " +
			"pi-dashboard-photocraft. Exposes the pi-craft and pi-photocraft CLIs.",
		status: "optional",
		unlocks: [
			"craft-studio router skill + 13 per-app skills (headless creative work: image, video, audio, PDF, documents, slides, spreadsheets, CAD)",
			"pi-craft CLI (apps, install, exec, verify, per-app MCP)",
			"pi-photocraft CLI (compatibility alias; replace-region)",
		],
	},
	{
		id: "@blackbelt-technology/pi-dashboard-blender",
		source: "npm:@blackbelt-technology/pi-dashboard-blender",
		displayName: "pi-dashboard-blender",
		fallbackDescription:
			"3D modelling and rendering for pi agents without a native install: " +
			"Sculta (declarative CSG modeller, GPL-3.0, fetched on demand as a " +
			"separate process) for modelling, headless Blender (WebAssembly bpy, " +
			"Node 24+, ~1.2 GB per session) for imports, staging and conversion, " +
			"and a render tool (Jolteon CPU renderer or native Blender Cycles). " +
			"Runtimes are integrity-pinned and provisioned on first use; GLB is the " +
			"hand-off format. One sandboxed, project-root-confined stdio MCP server " +
			"(blender-wasm) plus the pi-blender CLI, and eight craft skills whose " +
			"tested bpy scripts run on WebAssembly or an installed Blender.",
		status: "optional",
		unlocks: [
			"blender skill (Sculta-first 3D modelling, Blender staging, rendering, GLB export)",
			"craft skills (blender-hard-surface-modeling, blender-reference-modeling, blender-materials-texturing, blender-lighting-render, blender-camera-cinematography, blender-object-animation, blender-human-character, blender-character-animation)",
			"pi-blender CLI (ensure, status, mcp, mcp --register, sculta, jolteon, render, craft)",
			"blender-wasm MCP server (blender_scene, blender_python, blender_import, blender_export, blender_reset, blender_craft, sculta_eval, sculta_inspect, sculta_tx, sculta_export, render)",
		],
	},
	{
		id: "@blackbelt-technology/pi-untrusted-content-guard",
		source: "npm:@blackbelt-technology/pi-untrusted-content-guard",
		displayName: "pi-untrusted-content-guard",
		fallbackDescription:
			"Defends against indirect prompt injection: strips hidden payloads " +
			"from untrusted tool results (web pages, search, email), spotlights " +
			"them as data, and asks for confirmation before sensitive tools " +
			"(bash, *_send, *_delete, ...) once untrusted content entered the run. " +
			"Not installed by default; install to enable. Active on install in strip mode; " +
			"a project's settings can only tighten it.",
		status: "strongly-suggested",
		unlocks: [
			"Hidden prompt-injection payload removal in untrusted tool results",
			"Confirmation gate on sensitive tools after untrusted content was read",
		],
		autowired: true,
	},
	{
		id: "@blackbelt-technology/pi-dashboard-deck3d",
		source: "npm:@blackbelt-technology/pi-dashboard-deck3d",
		displayName: "pi-dashboard-deck3d",
		fallbackDescription:
			"Deterministic Markdown to self-contained 3D presentation engine " +
			"(three.js runtime, effects, props, mermaid diagrams). Mermaid " +
			"harvest needs Playwright chromium (npx playwright install chromium). " +
			"Exposes the deck3d CLI.",
		status: "optional",
		unlocks: [
			"deck3d + deck3d-from-pptx skills (Markdown or PPTX to 3D HTML deck)",
			"deck3d CLI",
		],
	},
	{
		id: "@blackbelt-technology/pi-dashboard-music-production",
		source: "npm:@blackbelt-technology/pi-dashboard-music-production",
		displayName: "pi-dashboard-music-production",
		fallbackDescription:
			"Music-production skills: analyse an audio file into a music map " +
			"(tempo, downbeat grid, key, sections, stems), cut it to length on " +
			"the beat grid with click-free joins, and pick camera-punch hits for " +
			"beat-synced video edits. Python scripts; uses ffmpeg and uv.",
		status: "optional",
		unlocks: [
			"music-analysis, music-edit-to-length and beat-sync-video skills",
		],
	},
	{
		id: "@blackbelt-technology/pi-dashboard-codegraph-extension",
		source: "npm:@blackbelt-technology/pi-dashboard-codegraph-extension",
		displayName: "pi-dashboard-codegraph-extension",
		fallbackDescription:
			"Pi-side half of the codegraph plugin: registers the codegraph_explore " +
			"tool (code-structure / who-calls / blast-radius via the local CodeGraph " +
			"CLI), a lazy background cold-start init and a debounced source-write " +
			"sync hook. No-op when the codegraph binary is absent.",
		status: "optional",
		unlocks: [
			"codegraph_explore tool (symbol graph, callers/callees, blast radius)",
		],
	},
	{
		id: "@blackbelt-technology/pi-dashboard-context-manager",
		source: "npm:@blackbelt-technology/pi-dashboard-context-manager",
		displayName: "pi-dashboard-context-manager",
		fallbackDescription:
			"Context manager kernel: a flag-gated pi extension that owns the hook " +
			"chassis, the shared registry and the pinned system-prompt block for " +
			"dashboard context extensions.",
		status: "optional",
		unlocks: [
			"Shared hook chassis + pinned system-prompt block for context extensions",
		],
	},
	{
		id: "@blackbelt-technology/pi-dashboard-omni-embed",
		source: "npm:@blackbelt-technology/pi-dashboard-omni-embed",
		displayName: "pi-dashboard-omni-embed",
		fallbackDescription:
			"Local omni-modal embedding sidecar for the dashboard knowledge base: a " +
			"uv-managed Python service (loopback, bearer token) serving " +
			"Ovis-Omni-Embedding-3B vectors. Exposes the pi-omni-embed CLI. Uses uv " +
			"and ffmpeg.",
		status: "optional",
		unlocks: [
			"pi-omni-embed CLI (serve, pull, validate, doctor)",
			"Omni-modal (audio/video/image) embeddings for the knowledge base",
		],
	},
	{
		id: "@blackbelt-technology/pi-dashboard-openspec-pipeline",
		source: "npm:@blackbelt-technology/pi-dashboard-openspec-pipeline",
		displayName: "pi-dashboard-openspec-pipeline",
		fallbackDescription:
			"Portable OpenSpec pipeline: plan-proposal, ship-it and ship-change " +
			"orchestrator skills driven by .pi/openspec-pipeline.json, a setup " +
			"wizard and the openspec-pipeline CLI. Works in worktree, branch or " +
			"in-place isolation, with or without the dashboard.",
		status: "optional",
		unlocks: [
			"plan-proposal / ship-it / ship-change / setup-openspec-pipeline skills",
			"openspec-pipeline CLI",
		],
	},
	{
		id: "@blackbelt-technology/pi-dashboard-skap",
		source: "npm:@blackbelt-technology/pi-dashboard-skap",
		displayName: "pi-dashboard-skap",
		fallbackDescription:
			"Code-first game assets with the skap CLI: three.js *.asset.js, PNG " +
			"preview renders, triangle budget checks, GLB/STL/module export and " +
			"hand-off to Blender.",
		status: "optional",
		unlocks: [
			"skap skill (code-first game assets, GLB/STL export)",
		],
	},
	{
		// Pi-side half (obs-studio skill + pi-obs CLI) of the bundled obs-studio
		// dashboard plugin; Electron ships the plugin, pi needs the package.
		id: "@blackbelt-technology/pi-dashboard-obs-studio-plugin",
		source: "npm:@blackbelt-technology/pi-dashboard-obs-studio-plugin",
		displayName: "pi-dashboard-obs-studio-plugin",
		fallbackDescription:
			"OBS Studio for pi agents: detect/install, obs-websocket provisioning as " +
			"a managed service, the pi-obs CLI and skill (scenes, cameras, virtual " +
			"camera, recording, stream target, screenshots, diagnostics).",
		status: "optional",
		unlocks: [
			"obs-studio skill (drive OBS scenes, virtual camera, recording)",
			"pi-obs CLI",
		],
		dashboardPlugin: "obs-studio",
	},
	{
		// Pi-side half (craft-live-edit skill) of the bundled craft-web dashboard
		// plugin (editor-pane ArtCraft editors, disabled by default).
		id: "@blackbelt-technology/pi-dashboard-craft-web-plugin",
		source: "npm:@blackbelt-technology/pi-dashboard-craft-web-plugin",
		displayName: "pi-dashboard-craft-web-plugin",
		fallbackDescription:
			"Skill for live-editing documents open in the dashboard editor pane " +
			"with the ArtCraft web editors (craft_control), paired with the " +
			"craft-web dashboard plugin.",
		status: "optional",
		unlocks: [
			"craft-live-edit skill (edit the document open in the editor pane live)",
		],
		dashboardPlugin: "craft-web",
	},
	{
		// pi extension paired with the bundled sim dashboard plugin.
		id: "@blackbelt-technology/pi-dashboard-sim-extension",
		source: "npm:@blackbelt-technology/pi-dashboard-sim-extension",
		displayName: "pi-dashboard-sim-extension",
		fallbackDescription:
			"Self-Improvement Memory (SIM): records why a harness edit (AGENTS.md, " +
			"skills, agents, settings) was made and what it predicted, delivers past " +
			"records to sessions that edit the harness, and observes outcomes later. " +
			"Exposes the pi-sim CLI.",
		status: "optional",
		unlocks: [
			"Harness-edit memory delivered to sessions editing AGENTS.md / skills / settings",
			"SIM dashboard plugin data + pi-sim CLI",
		],
		dashboardPlugin: "sim",
	},
];

/**
 * Ids of recommended extensions treated as bundled. The manifest is EMPTY:
 * there is no installer pre-bundle path any more, so every recommended
 * extension installs through the recommended-extensions UI. Every id listed
 * here MUST also appear in `RECOMMENDED_EXTENSIONS` (enforced by a test).
 */
export const BUNDLED_EXTENSION_IDS: readonly string[] = [
	// pi-anthropic-messages was previously bundled via its git source. It was
	// republished to the @blackbelt-technology npm scope (npm: source so
	// sourcesMatch recognizes the npm install), so it is no longer pre-bundled
	// — it installs through the recommended-extensions UI like the other npm
	// entries. The pre-bundle path only handles git sources.
	// See change: suppress-hidden-session-auto-navigation (develop regression
	// follow-up); mirrors the earlier pi-dashboard-subagents v0.2.0 migration.
	//
	// @blackbelt-technology/pi-dashboard-subagents was likewise migrated to an
	// npm: source in v0.2.0 and removed from the pre-bundle set.
	//
	// "pi-flows" was never bundled (upstream license blocker); see
	// openspec/changes/archive/2026-04-21-bundle-first-party-extensions/design.md
	// §"License blockers" for history.
];

/** Retrieve a recommended entry by id, or `undefined`. */
export function getRecommendedExtension(id: string): RecommendedExtension | undefined {
	return RECOMMENDED_EXTENSIONS.find((e) => e.id === id);
}

/** Retrieve all entries with the given status. */
export function getRecommendedByStatus(
	status: RecommendedExtensionStatus,
): readonly RecommendedExtension[] {
	return RECOMMENDED_EXTENSIONS.filter((e) => e.status === status);
}
