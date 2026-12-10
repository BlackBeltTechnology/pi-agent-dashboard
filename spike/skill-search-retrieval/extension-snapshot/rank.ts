import { readFileSync } from "node:fs";

export interface Skill {
	name: string;
	description: string;
	filePath: string;
	disableModelInvocation?: boolean;
	body?: string;
}

export const BODY_CHARS = 700;
export const BODY_WEIGHT = 0.3;
const STOP = new Set(["the", "and", "for", "with", "this", "that", "use", "when", "から", "you", "are", "not", "can", "from", "into", "how", "what", "will", "have", "all", "any", "its", "your"]);

export const tokenize = (s: string): string[] =>
	(s.toLowerCase().match(/[a-z0-9áéíóöőúüű]{2,}/g) ?? []).filter((t) => !STOP.has(t));

export function bodySnippet(filePath: string): string {
	try {
		return readFileSync(filePath, "utf8").replace(/^---[\s\S]*?\n---\s*/, "").slice(0, BODY_CHARS);
	} catch {
		return "";
	}
}

export interface Hit {
	skill: Skill;
	score: number;
}

export function rank(query: string, skills: Skill[], limit: number): Hit[] {
	const q = tokenize(query);
	if (q.length === 0) return [];
	const uq = [...new Set(q)];
	const docs = skills.map((s) => ({
		s,
		name: new Set(tokenize(s.name)),
		tf: tokenize(`${s.name} ${s.description}`),
		bf: tokenize(s.body ?? ""),
	}));
	const N = docs.length;
	const avg = docs.reduce((a, d) => a + d.tf.length, 0) / Math.max(N, 1);
	const df = new Map<string, number>();
	for (const t of uq) df.set(t, docs.filter((d) => d.tf.includes(t) || d.bf.includes(t)).length);
	return docs
		.map((d) => {
			let score = 0;
			for (const t of uq) {
				const f = d.tf.filter((x) => x === t).length + BODY_WEIGHT * d.bf.filter((x) => x === t).length;
				if (!f) continue;
				const n = df.get(t) ?? 0;
				const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
				score += idf * ((f * 2.2) / (f + 1.2 * (0.25 + (0.75 * d.tf.length) / avg)));
				if (d.name.has(t)) score += 1.5;
			}
			return { skill: d.s, score };
		})
		.filter((x) => x.score > 0)
		.sort((a, b) => b.score - a.score)
		.slice(0, limit);
}
