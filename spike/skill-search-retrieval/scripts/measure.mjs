import { loadSkills, formatSkillsForPrompt } from "/Users/robson/Project/pi-agent-dashboard/node_modules/@earendil-works/pi-coding-agent/dist/core/skills.js";
import os from "node:os";
const cwd = process.argv[2];
import { execSync } from "node:child_process";
const H=os.homedir()+"/.pi/agent";
const extra = process.argv[3]==="all" ? execSync(`find ${cwd}/packages -path '*/.pi/skills' -maxdepth 4 -type d -not -path '*/node_modules/*'; ls -d ${H}/pi-hermes-memory/skills ${H}/projects-memory/pi-agent-dashboard/skills`).toString().trim().split("\n") : [];
const r = loadSkills({ cwd, agentDir: H, skillPaths: extra });
const skills = r.skills ?? r;
const full = formatSkillsForPrompt(skills);
const pinned = new Set(["implement","browser","debug-dashboard","openspec-explore","ship-it"]);
const p = skills.filter(s=>pinned.has(s.name));
const after = `\n\nSkills: ${skills.length} installed; most are search-only. Call \`skill_search\` with task keywords to find and load a matching skill before specialized work.\n\nPinned skills (read the file when the task matches):\n` + p.map(s=>`- ${s.name}: ${s.description.slice(0,160)} (${s.filePath})`).join("\n");
const toolDef = 420; // approx skill_search tool declaration chars
console.log(JSON.stringify({cwd, skills: skills.length, beforeChars: full.length, afterChars: after.length+toolDef}));
