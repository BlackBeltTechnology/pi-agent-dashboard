import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
	BUNDLED_EXTENSION_IDS,
	getRecommendedByStatus,
	getRecommendedExtension,
	RECOMMENDED_EXTENSIONS,
	type RecommendedExtension,
} from "../recommended-extensions.js";

describe("RECOMMENDED_EXTENSIONS manifest", () => {
	it("contains exactly the expected entries", () => {
		const ids = RECOMMENDED_EXTENSIONS.map((e) => e.id).sort();
		expect(ids).toEqual(
			[
				"@blackbelt-technology/pi-dashboard-cost-estimator",
				"@blackbelt-technology/pi-dashboard-mcp-client-plugin",
				"@blackbelt-technology/pi-dashboard-subagents",
				"@blackbelt-technology/pi-image-fit-extension",
				"@ricoyudog/pi-goal-hermes",
				"context-mode",
				"pi-flows",
				"pi-hermes-memory",
				"pi-simplify",
				"pi-web-access",
				"@blackbelt-technology/pi-dashboard-kb-extension",
				"@blackbelt-technology/frontend-mockup-loop",
				"@blackbelt-technology/pi-dashboard-plugin-skill",
				"@blackbelt-technology/pi-dashboard-document-converter",
				"@blackbelt-technology/anti-slop-frontend",
				"@blackbelt-technology/pi-dashboard-eng-disciplines",
				"@blackbelt-technology/pi-dashboard-authoring-toolkit",
				"@blackbelt-technology/pi-dashboard-apple-tools",
				"@blackbelt-technology/pi-dashboard-video-transcription",
				"@blackbelt-technology/pi-dashboard-forms-bpmn",
				"@blackbelt-technology/pi-dashboard-code-review-toolkit",
				"@blackbelt-technology/pi-dashboard-openspec-workflow",
				"@blackbelt-technology/pi-dashboard-distill-session-knowledge",
				"@blackbelt-technology/pi-dashboard-frontend-patterns",
				"@blackbelt-technology/pi-dashboard-video-production",
				"@blackbelt-technology/pi-dashboard-nano-banana",
				"@blackbelt-technology/pi-dashboard-craft-apps",
				"@blackbelt-technology/pi-dashboard-blender",
				"@blackbelt-technology/pi-untrusted-content-guard",
				"@blackbelt-technology/pi-dashboard-deck3d",
				"@blackbelt-technology/pi-dashboard-music-production",
				"@blackbelt-technology/pi-dashboard-codegraph-extension",
				"@blackbelt-technology/pi-dashboard-context-manager",
				"@blackbelt-technology/pi-dashboard-omni-embed",
				"@blackbelt-technology/pi-dashboard-openspec-pipeline",
				"@blackbelt-technology/pi-dashboard-skap",
				"@blackbelt-technology/pi-dashboard-obs-studio-plugin",
				"@blackbelt-technology/pi-dashboard-craft-web-plugin",
				"@blackbelt-technology/pi-dashboard-sim-extension",
			].sort(),
		);
	});

	it("every entry has the required shape", () => {
		for (const entry of RECOMMENDED_EXTENSIONS) {
			expect(typeof entry.id).toBe("string");
			expect(entry.id.length).toBeGreaterThan(0);
			expect(typeof entry.source).toBe("string");
			expect(entry.source.length).toBeGreaterThan(0);
			expect(typeof entry.displayName).toBe("string");
			expect(typeof entry.fallbackDescription).toBe("string");
			expect(entry.fallbackDescription.length).toBeGreaterThan(10);
			expect(["required", "strongly-suggested", "optional"]).toContain(entry.status);
			expect(Array.isArray(entry.unlocks)).toBe(true);
			expect(entry.unlocks.length).toBeGreaterThan(0);
			// dashboardPlugin is optional; when present, must be a non-empty string.
			// See change: add-plugin-activation-ui.
			if (entry.dashboardPlugin !== undefined) {
				expect(typeof entry.dashboardPlugin).toBe("string");
				expect(entry.dashboardPlugin.length).toBeGreaterThan(0);
			}
		}
	});

	it("pi-flows uses the npm source and registers flow-engine tools", () => {
		// Switched from the git URL to the published npm package so
		// sourcesMatch recognizes the npm install. Still NOT bundled
		// (absent from BUNDLED_EXTENSION_IDS) until upstream declares a license.
		const entry = getRecommendedExtension("pi-flows");
		expect(entry).toBeDefined();
		expect(entry?.source).toBe("npm:@blackbelt-technology/pi-flows");
		expect(entry?.toolsRegistered).toContain("subagent");
		expect(entry?.toolsRegistered).toContain("flow_write");
	});

	it("pi-dashboard-subagents registers Agent and pairs with the subagents plugin", () => {
		// See change: add-subagent-inspector.
		const entry = getRecommendedExtension("@blackbelt-technology/pi-dashboard-subagents");
		expect(entry).toBeDefined();
		expect(entry?.source).toBe(
			"npm:@blackbelt-technology/pi-dashboard-subagents",
		);
		expect(entry?.toolsRegistered).toEqual(["Agent", "AgentControl"]);
		expect(entry?.dashboardPlugin).toBe("subagents");
		expect(entry?.autowired).toBe(true);
	});

	// See change: add-agent-teams-in-process (test-plan S26).
	it("pi-dashboard-subagents copy describes background runs and the team API, not 'no background sessions'", () => {
		const entry = getRecommendedExtension("@blackbelt-technology/pi-dashboard-subagents");
		const text = entry?.fallbackDescription ?? "";
		expect(text).toMatch(/background/i);
		expect(text).toMatch(/team API/i);
		expect(text).not.toMatch(/no background sessions/i);
	});

	it("agent-teams does not list pi-dashboard-subagents in its manifest requires (session-only users get no pill)", () => {
		const pkgPath = resolve(import.meta.dirname, "../../../agent-teams-plugin/package.json");
		const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { "pi-dashboard-plugin"?: { requires?: { piExtensions?: unknown[] } } };
		const requires = pkg["pi-dashboard-plugin"]?.requires;
		expect(JSON.stringify(requires ?? {})).not.toContain("pi-dashboard-subagents");
	});

	it("every entry uses the npm: prefix (all recommended entries are now npm-sourced)", () => {
		const npmEntries = RECOMMENDED_EXTENSIONS.filter((e) => e.source.startsWith("npm:"));
		expect(npmEntries.map((e) => e.id).sort()).toEqual(
			RECOMMENDED_EXTENSIONS.map((e) => e.id).sort(),
		);
	});

	it("has no git-sourced entries", () => {
		// pi-flows moved to its npm source; no recommended entry is git-based.
		const gitEntries = RECOMMENDED_EXTENSIONS.filter(
			(e) => !e.source.startsWith("npm:"),
		);
		expect(gitEntries).toEqual([]);
	});

	it("pi-agent-browser is not recommended: the bridge ships the `browser` tool", () => {
		// See change: add-dashboard-browser-tool.
		expect(getRecommendedExtension("pi-agent-browser")).toBeUndefined();
		expect(RECOMMENDED_EXTENSIONS.some((e) => e.source.includes("pi-agent-browser"))).toBe(false);
		expect(RECOMMENDED_EXTENSIONS.some((e) => e.toolsRegistered?.includes("browser"))).toBe(false);
	});

	it("requires, when present, only names binaries/services/piExtensions that are probeable", () => {
		// Guard against shipping always-red requirements: a declared `services`
		// entry must be a known service probe (V1 closed registry: model-proxy).
		const KNOWN_SERVICES = new Set(["model-proxy"]);
		for (const e of RECOMMENDED_EXTENSIONS) {
			if (!e.requires) continue;
			for (const svc of e.requires.services ?? []) {
				expect(KNOWN_SERVICES.has(svc)).toBe(true);
			}
		}
	});

	it("E10: no entry references the upstream @blackbelt-technology/pi-model-proxy", () => {
		// See change: remove-pi-model-proxy-upstream-references.
		const upstream = RECOMMENDED_EXTENSIONS.filter(
			(e) =>
				e.id.includes("@blackbelt-technology/pi-model-proxy") ||
				e.source.includes("@blackbelt-technology/pi-model-proxy"),
		);
		expect(upstream).toEqual([]);
		for (const e of RECOMMENDED_EXTENSIONS) {
			expect(e.fallbackDescription.includes("pi-model-proxy")).toBe(false);
		}
	});

	it("E11: every declared service is in the closed registry {model-proxy}", () => {
		// See change: remove-pi-model-proxy-upstream-references.
		const services = new Set(
			RECOMMENDED_EXTENSIONS.flatMap((e) => e.requires?.services ?? []),
		);
		for (const svc of services) expect(["model-proxy"]).toContain(svc);
	});
});

describe("getRecommendedExtension", () => {
	it("returns the entry when id matches", () => {
		const e = getRecommendedExtension("pi-web-access");
		expect(e?.displayName).toBe("pi-web-access");
	});

	it("returns undefined for unknown ids", () => {
		expect(getRecommendedExtension("does-not-exist")).toBeUndefined();
	});
});

describe("getRecommendedByStatus", () => {
	it("filters by required", () => {
		const required = getRecommendedByStatus("required");
		// The former Claude peer was the only required entry; removed by change:
		// retire-anthropic-messages-bridge.
		expect(required.map((e) => e.id)).toEqual([]);
	});

	it("filters by strongly-suggested", () => {
		const suggested = getRecommendedByStatus("strongly-suggested");
		expect(suggested.map((e) => e.id).sort()).toEqual(
			[
				"pi-flows",
				"pi-web-access",
				"context-mode",
				"@blackbelt-technology/pi-dashboard-kb-extension",
				"@blackbelt-technology/pi-untrusted-content-guard", // harden-agent-tool-guards D5
			].sort(),
		);
	});

	it("filters by optional", () => {
		const optional = getRecommendedByStatus("optional");
		expect(optional.map((e) => e.id).sort()).toEqual(
			[
				"@blackbelt-technology/pi-dashboard-subagents",
				"@blackbelt-technology/pi-image-fit-extension",
				"@ricoyudog/pi-goal-hermes",
				"pi-hermes-memory",
				"pi-simplify",
				"@blackbelt-technology/frontend-mockup-loop",
				"@blackbelt-technology/pi-dashboard-plugin-skill",
				"@blackbelt-technology/pi-dashboard-document-converter",
				"@blackbelt-technology/anti-slop-frontend",
				"@blackbelt-technology/pi-dashboard-eng-disciplines",
				"@blackbelt-technology/pi-dashboard-authoring-toolkit",
				"@blackbelt-technology/pi-dashboard-apple-tools",
				"@blackbelt-technology/pi-dashboard-video-transcription",
				"@blackbelt-technology/pi-dashboard-forms-bpmn",
				"@blackbelt-technology/pi-dashboard-mcp-client-plugin",
				"@blackbelt-technology/pi-dashboard-cost-estimator",
				"@blackbelt-technology/pi-dashboard-code-review-toolkit",
				"@blackbelt-technology/pi-dashboard-openspec-workflow",
				"@blackbelt-technology/pi-dashboard-distill-session-knowledge",
				"@blackbelt-technology/pi-dashboard-frontend-patterns",
				"@blackbelt-technology/pi-dashboard-video-production",
				"@blackbelt-technology/pi-dashboard-nano-banana",
				"@blackbelt-technology/pi-dashboard-craft-apps",
				"@blackbelt-technology/pi-dashboard-blender",
				"@blackbelt-technology/pi-dashboard-deck3d",
				"@blackbelt-technology/pi-dashboard-music-production",
				"@blackbelt-technology/pi-dashboard-codegraph-extension",
				"@blackbelt-technology/pi-dashboard-context-manager",
				"@blackbelt-technology/pi-dashboard-omni-embed",
				"@blackbelt-technology/pi-dashboard-openspec-pipeline",
				"@blackbelt-technology/pi-dashboard-skap",
				"@blackbelt-technology/pi-dashboard-obs-studio-plugin",
				"@blackbelt-technology/pi-dashboard-craft-web-plugin",
				"@blackbelt-technology/pi-dashboard-sim-extension",
			].sort(),
		);
	});
});

describe("craft-apps entry", () => {
	it("E22 is optional, npm-sourced and unlocks the router skill + CLIs; the superseded photocraft entry is gone", () => {
		const entry = RECOMMENDED_EXTENSIONS.find((e) => e.id === "@blackbelt-technology/pi-dashboard-craft-apps");
		expect(entry).toBeDefined();
		expect(entry?.status).toBe("optional");
		expect(entry?.source).toBe("npm:@blackbelt-technology/pi-dashboard-craft-apps");
		expect(entry?.unlocks.join(" ")).toMatch(/craft-studio/);
		expect(entry?.unlocks.join(" ")).toMatch(/per-app skills/);
		expect(entry?.unlocks.join(" ")).toMatch(/pi-craft CLI/);
		expect(RECOMMENDED_EXTENSIONS.some((e) => e.id === "@blackbelt-technology/pi-dashboard-photocraft")).toBe(false);
	});
});

describe("blender entry", () => {
	it("E66 is optional, npm-sourced and unlocks the blender skill, the pi-blender CLI and the blender-wasm MCP server", () => {
		const entry = RECOMMENDED_EXTENSIONS.find((e) => e.id === "@blackbelt-technology/pi-dashboard-blender");
		expect(entry).toBeDefined();
		expect(entry?.status).toBe("optional");
		expect(entry?.source).toBe("npm:@blackbelt-technology/pi-dashboard-blender");
		const unlocks = entry?.unlocks.join(" ") ?? "";
		expect(unlocks).toMatch(/\bblender skill/);
		expect(unlocks).toMatch(/pi-blender CLI/);
		expect(unlocks).toMatch(/blender-wasm MCP server/);
	});

	it("E71: unlocks names the blender skill, pi-blender with sculta/jolteon/render, sculta_eval and render", () => {
		const entry = RECOMMENDED_EXTENSIONS.find((e) => e.id === "@blackbelt-technology/pi-dashboard-blender");
		expect(entry?.status).toBe("optional");
		expect(entry?.source).toBe("npm:@blackbelt-technology/pi-dashboard-blender");
		const unlocks = entry?.unlocks ?? [];
		expect(unlocks.some((u) => /\bblender skill\b/.test(u))).toBe(true);
		const cli = unlocks.find((u) => u.startsWith("pi-blender CLI")) ?? "";
		for (const sub of ["sculta", "jolteon", "render"]) expect(cli, sub).toMatch(new RegExp(`\\b${sub}\\b`));
		expect(cli).toMatch(/\bcraft\b/);
		expect(unlocks.find((u) => u.startsWith("craft skills")) ?? "").toMatch(/blender-hard-surface-modeling.*blender-character-animation/);
		const mcp = unlocks.find((u) => u.startsWith("blender-wasm MCP server")) ?? "";
		expect(mcp).toMatch(/\bblender_craft\b/);
		expect(mcp).toMatch(/\bsculta_eval\b/);
		expect(mcp).toMatch(/\brender\b/);
		expect(entry?.fallbackDescription).toMatch(/Sculta/);
	});
});

describe("untrusted-content guard posture (harden-agent-tool-guards D5, T.85)", () => {
	it("is strongly-suggested, not bundled / default-installed, and says it is not installed by default; others unchanged", () => {
		const id = "@blackbelt-technology/pi-untrusted-content-guard";
		const entry = getRecommendedExtension(id);
		expect(entry?.status).toBe("strongly-suggested");
		expect(entry?.source).toBe(`npm:${id}`);
		expect(entry?.fallbackDescription).toMatch(/not installed by default/i);
		expect(BUNDLED_EXTENSION_IDS.includes(id)).toBe(false);
		// every other entry keeps the status it had (deck3d / music-production stay optional)
		expect(getRecommendedExtension("@blackbelt-technology/pi-dashboard-deck3d")?.status).toBe("optional");
		expect(getRecommendedExtension("@blackbelt-technology/pi-dashboard-music-production")?.status).toBe("optional");
	});
});

describe("first-party additions (deck3d, music-production)", () => {
	it("are optional, npm-sourced from their own package name, and say what they unlock", () => {
		for (const id of [
			"@blackbelt-technology/pi-dashboard-deck3d",
			"@blackbelt-technology/pi-dashboard-music-production",
		]) {
			const entry = getRecommendedExtension(id);
			expect(entry?.status).toBe("optional");
			expect(entry?.source).toBe(`npm:${id}`);
			expect(entry?.unlocks.length).toBeGreaterThan(0);
		}
	});

	it("context-budget is NOT recommended (its meter writes ./context-budget.json in every session cwd)", () => {
		expect(getRecommendedExtension("@blackbelt-technology/pi-dashboard-context-budget")).toBeUndefined();
	});
});

describe("RecommendedExtension type", () => {
	it("accepts a minimal entry", () => {
		const entry: RecommendedExtension = {
			id: "x",
			source: "npm:x",
			displayName: "X",
			fallbackDescription: "A test extension description.",
			status: "optional",
			unlocks: ["something"],
		};
		expect(entry.id).toBe("x");
	});
});

// ── BUNDLED_EXTENSION_IDS manifest (task 2 of bundle-first-party-extensions) ──

describe("BUNDLED_EXTENSION_IDS manifest", () => {
	it("contains exactly the v0.x initial bundled set", () => {
		// Empty: every previously-bundled extension has migrated to an npm:
		// source and now installs via the recommended-extensions UI, not the
		// pre-bundle path (which only handles git sources).
		// - @blackbelt-technology/pi-dashboard-subagents: npm: source in v0.2.0.
		// - pi-flows: not bundled until upstream declares an SPDX license.
		expect([...BUNDLED_EXTENSION_IDS]).toEqual([]);
	});

	it("every bundled id appears in RECOMMENDED_EXTENSIONS", () => {
		const recommendedIds = new Set(RECOMMENDED_EXTENSIONS.map((e) => e.id));
		for (const id of BUNDLED_EXTENSION_IDS) {
			expect(recommendedIds.has(id)).toBe(true);
		}
	});

	it("every bundled id has a git-based source (no npm:, no local paths)", () => {
		for (const id of BUNDLED_EXTENSION_IDS) {
			const entry = RECOMMENDED_EXTENSIONS.find((e) => e.id === id);
			expect(entry, `RECOMMENDED_EXTENSIONS missing entry for ${id}`).toBeDefined();
			const source = entry!.source;
			const isGit =
				source.endsWith(".git") ||
				source.startsWith("git@") ||
				source.startsWith("git:") ||
				/^https?:\/\/.+\/.+/.test(source);
			expect(isGit, `${id} source is not git-based: ${source}`).toBe(true);
			expect(source.startsWith("npm:"), `${id} must not be an npm source`).toBe(false);
		}
	});
});

// migrate-mcp-to-pi-builtin test-plan E17: an installed pi-mcp-adapter
// disables pi's built-in MCP, so nothing first-party may require it.
describe("E17 — no adapter requirement", () => {
	it("no recommended entry is or requires pi-mcp-adapter", () => {
		for (const e of RECOMMENDED_EXTENSIONS) {
			expect(e.id).not.toBe("pi-mcp-adapter");
			expect(e.source).not.toContain("pi-mcp-adapter");
			expect(e.requires?.piExtensions ?? []).not.toContain("pi-mcp-adapter");
		}
	});

	it("no first-party plugin manifest or package dependency lists pi-mcp-adapter", () => {
		const root = resolve(import.meta.dirname, "../../..");
		const offenders: string[] = [];
		for (const dir of readdirSync(root)) {
			let pkg: Record<string, unknown>;
			try {
				pkg = JSON.parse(readFileSync(join(root, dir, "package.json"), "utf8"));
			} catch {
				continue;
			}
			const manifest = (pkg["pi-dashboard-plugin"] ?? {}) as { requires?: { piExtensions?: string[] } };
			const deps = { ...(pkg.dependencies as object), ...(pkg.peerDependencies as object) } as Record<string, string>;
			if (manifest.requires?.piExtensions?.includes("pi-mcp-adapter") || "pi-mcp-adapter" in deps) {
				offenders.push(dir);
			}
		}
		expect(offenders).toEqual([]);
	});
});
