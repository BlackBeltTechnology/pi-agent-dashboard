/**
 * skill-search: replace the injected <available_skills> index with
 *  (a) a `skill_search` tool, (b) a few pinned skills, (c) a per-prompt hidden "likely skills" hint.
 * Ranking lives in ./rank.ts (also used by the offline recall eval).
 */
import { readFileSync } from "node:fs";
import { Type } from "@earendil-works/pi-ai";
import { defineTool, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { bodySnippet, rank, type Skill } from "./rank.ts";

// Pinned = most-used skills that the user did NOT trigger via a /slash command (mined from past sessions;
// openspec-* slash commands are excluded since pi expands them explicitly). Missing ones are skipped.
const PINNED = new Set([
	"plan-proposal", "openspec-propose", "doubt-driven-review", "frontend-mockup-loop-dashboard",
	"ship-change", "ship-it", "pi-dashboard", "scenario-design", "implement", "browser",
	"applescript-mail-draft", "project-mail", "video-transcription",
]);
// Auto-hint tuning (from /tmp/ev/eval.mts): fire only on substantive prompts with a confident top hit.
const HINT_MIN_WORDS = 6;
const HINT_MIN_SCORE = 6;
const HINT_MAX = 3;
const HINT_QUERY_CHARS = 300;

let catalogue: Skill[] = [];
const bodyCache = new Map<string, string>();
const INDEX_RE = /\n*The following skills provide[\s\S]*?<\/available_skills>/;

function pinnedBlock(skills: Skill[]): string {
	const lines = ["", `Skills: ${skills.length} installed; most are search-only. Call \`skill_search\` with task keywords to find and load a matching skill before specialized work. A "Likely skills" hint may be attached to a request; verify it fits before loading.`, ""];
	const pinned = skills.filter((s) => PINNED.has(s.name));
	if (pinned.length) {
		lines.push("Pinned skills (read the file when the task matches):");
		for (const s of pinned) lines.push(`- ${s.name}: ${s.description.slice(0, 110)} (${s.filePath})`);
	}
	return lines.join("\n");
}

const skillSearch = defineTool({
	name: "skill_search",
	label: "Skill search",
	description:
		"Search installed skills by keywords (name + description + start of body). Returns top matches; set load=true to also return the full SKILL.md of the best match. Use before specialized tasks (release, spike, openspec, docs, debugging, mockups...).",
	parameters: Type.Object({
		query: Type.String({ description: "Task keywords or trigger phrases" }),
		limit: Type.Optional(Type.Number({ description: "Max hits (default 5)" })),
		load: Type.Optional(Type.Boolean({ description: "Also return full content of the top hit" })),
	}),
	async execute(_id, params) {
		const hits = rank(params.query, catalogue, Math.min(params.limit ?? 5, 15));
		if (!hits.length) {
			return { content: [{ type: "text", text: `No skill matches "${params.query}" (${catalogue.length} indexed). Proceed without one.` }], details: {} };
		}
		let text = hits.map((h, i) => `${i + 1}. ${h.skill.name}\n   ${h.skill.description}\n   path: ${h.skill.filePath}`).join("\n");
		if (params.load) {
			const top = hits[0].skill;
			try {
				text += `\n\n===== ${top.name} (${top.filePath}) =====\n${readFileSync(top.filePath, "utf8")}`;
			} catch (e) {
				text += `\n\n(failed to load ${top.filePath}: ${(e as Error).message})`;
			}
		} else {
			text += "\n\nLoad one with the read tool on its path (relative paths resolve against the skill dir).";
		}
		return { content: [{ type: "text", text }], details: { hits: hits.map((h) => h.skill.name) } };
	},
});

export default function (pi: ExtensionAPI) {
	pi.registerTool(skillSearch);

	pi.on("before_agent_start", (event) => {
		const e = event as any;
		const opts = e.systemPromptOptions as { skills?: Skill[] } | undefined;
		if (opts?.skills?.length) {
			catalogue = opts.skills
				.filter((s) => !s.disableModelInvocation)
				.map((s) => {
					if (!bodyCache.has(s.filePath)) bodyCache.set(s.filePath, bodySnippet(s.filePath));
					return { ...s, body: bodyCache.get(s.filePath) };
				});
		}
		if (!catalogue.length) return;

		const result: { systemPrompt?: string; message?: any } = {};
		const prompt: string = e.systemPrompt ?? "";
		if (INDEX_RE.test(prompt)) result.systemPrompt = prompt.replace(INDEX_RE, pinnedBlock(catalogue));

		// Hidden per-turn hint goes in a message, not the system prompt, to keep the cached prefix stable.
		const user: string | undefined = e.messageType === "user" ? e.prompt : undefined;
		if (user && !user.startsWith("/") && user.split(/\s+/).length >= HINT_MIN_WORDS) {
			const hits = rank(user.slice(0, HINT_QUERY_CHARS), catalogue, HINT_MAX).filter((h) => h.score >= HINT_MIN_SCORE);
			if (hits.length) {
				result.message = {
					customType: "skill-hint",
					display: false,
					content: "Likely skills for this request (keyword match; verify fit, ignore if irrelevant):\n" + hits.map((h) => `- ${h.skill.name} (${h.skill.filePath})`).join("\n"),
				};
			}
		}
		return result.systemPrompt || result.message ? result : undefined;
	});
}
