import { readFileSync } from "node:fs";
import os from "node:os";
import { execSync } from "node:child_process";
import { loadSkills } from "/Users/robson/Project/pi-agent-dashboard/node_modules/@earendil-works/pi-coding-agent/dist/core/skills.js";
import { rank, bodySnippet } from "/Users/robson/.pi/agent/extensions/skill-search/rank.ts";
const cwd="/Users/robson/Project/pi-agent-dashboard", H=os.homedir()+"/.pi/agent";
const extra=execSync(`find ${cwd}/packages -path '*/.pi/skills' -maxdepth 4 -type d -not -path '*/node_modules/*'; ls -d ${H}/pi-hermes-memory/skills ${H}/projects-memory/pi-agent-dashboard/skills`).toString().trim().split("\n");
const skills=(loadSkills({cwd,agentDir:H,skillPaths:extra}).skills).filter((s:any)=>!s.disableModelInvocation).map((s:any)=>({...s,body:bodySnippet(s.filePath)}));
const names=new Set(skills.map((s:any)=>s.name));
let data=JSON.parse(readFileSync("/tmp/skill-eval.json","utf8")).filter((o:any)=>names.has(o.skill)&&!o.prompt.startsWith("/")&&o.prompt.split(/\s+/).length>=+(process.env.MINW??1)&&!/SKILL\.md|^#|^---/.test(o.prompt.slice(0,200)));
console.log("catalogue",skills.length,"samples",data.length);
const mode=process.argv[2]??"both";
const ks=[1,3,5]; const res:any={}; const top:number[]=[];
for(const k of ks)res[k]=0;
const rows:any[]=[];
for(const o of data){
  const hits=rank(o.prompt.slice(0,+(process.env.CAP??1500)),skills,5); const idx=hits.findIndex(h=>h.skill.name===o.skill);
  for(const k of ks) if(idx>=0&&idx<k) res[k]++;
  rows.push({ok:idx===0,score:hits[0]?.score??0,hit:idx>=0&&idx<3});
}
for(const k of ks) console.log(`recall@${k}`,(res[k]/data.length*100).toFixed(1)+"%");
// threshold table for auto-hint on top-1: precision of "top1 correct" and share of prompts that fire
for(const th of [2,4,6,8,10,12,15]){
  const f=rows.filter(r=>r.score>=th); console.log(`th=${th} fires ${(f.length/rows.length*100).toFixed(0)}%  top1-correct among fired ${(f.filter(r=>r.ok).length/Math.max(f.length,1)*100).toFixed(0)}%  top3-contains ${(f.filter(r=>r.hit).length/Math.max(f.length,1)*100).toFixed(0)}%`);
}
const PIN=new Set(["plan-proposal","openspec-propose","doubt-driven-review","frontend-mockup-loop-dashboard","ship-change","ship-it","pi-dashboard","scenario-design","implement","browser","applescript-mail-draft","project-mail","video-transcription"]);
let c3=0,pinned=0;
for(const o of data){ if(PIN.has(o.skill)){pinned++;c3++;continue;} if(rank(o.prompt.slice(0,300),skills,3).some((h:any)=>h.skill.name===o.skill))c3++; }
console.log(`pinned-share ${(pinned/data.length*100).toFixed(0)}%  recall@3 incl. pinned ${(c3/data.length*100).toFixed(1)}%  (installed pinned: ${[...PIN].filter(n=>names.has(n)).length}/${PIN.size})`);
