import { readFileSync } from "node:fs";
import os from "node:os";
import { execSync } from "node:child_process";
import { loadSkills } from "/Users/robson/Project/pi-agent-dashboard/node_modules/@earendil-works/pi-coding-agent/dist/core/skills.js";
import { rank, bodySnippet } from "/Users/robson/.pi/agent/extensions/skill-search/rank.ts";
const cwd="/Users/robson/Project/pi-agent-dashboard", H=os.homedir()+"/.pi/agent";
const extra=execSync(`find ${cwd}/packages -path '*/.pi/skills' -maxdepth 4 -type d -not -path '*/node_modules/*'; ls -d ${H}/pi-hermes-memory/skills ${H}/projects-memory/pi-agent-dashboard/skills`).toString().trim().split("\n");
const skills:any[]=(loadSkills({cwd,agentDir:H,skillPaths:extra}).skills).filter((s:any)=>!s.disableModelInvocation).map((s:any)=>({...s,body:bodySnippet(s.filePath)}));
const names=new Set(skills.map(s=>s.name));
const all=JSON.parse(readFileSync("/tmp/skill-eval-ctx.json","utf8")).filter((o:any)=>names.has(o.skill)&&!o.prompt.startsWith("/")&&!/SKILL\.md|^#|^---/.test(o.prompt.slice(0,200)));
const words=(s:string)=>s.split(/\s+/).filter(Boolean).length;
const scores=(q:string)=>new Map(rank(q,skills,60).map((h:any)=>[h.skill.name,h.score]));
type V={name:string,f:(o:any)=>string[]};
function top(o:any,wU:number,wA:number,adaptive:boolean,stripName:boolean){
  const sp=scores(o.prompt.slice(0,300));
  const short=words(o.prompt)<8;
  const useCtx=!adaptive||short;
  const strip=(t:string)=>stripName?t.replace(new RegExp(o.skill.replace(/-/g,"[- ]?"),"gi"),""):t;
  const su=useCtx&&wU?scores(strip(o.prevUser.join(" ")).slice(0,500)):new Map();
  const sa=useCtx&&wA?scores(strip(o.prevAsst).slice(-400)):new Map();
  const m=new Map<string,number>();
  for(const [k,v] of sp)m.set(k,(m.get(k)??0)+v);
  for(const [k,v] of su)m.set(k,(m.get(k)??0)+wU*v);
  for(const [k,v] of sa)m.set(k,(m.get(k)??0)+wA*v);
  return [...m.entries()].sort((a,b)=>b[1]-a[1]).map(x=>x[0]);
}
const variants:[string,number,number,boolean][]=[
 ["prompt only",0,0,false],
 ["+prevUser 0.5",0.5,0,false],
 ["+prevUser 1.0",1,0,false],
 ["+prevAsst 0.5",0,0.5,false],
 ["+both 0.5/0.5",0.5,0.5,false],
 ["+both 1/0.5",1,0.5,false],
 ["adaptive(short only) 1/0.5",1,0.5,true],
 ["adaptive(short only) 1/1",1,1,true],
];
const segs:[string,(o:any)=>boolean][]=[["all",()=>true],["short<8w",o=>words(o.prompt)<8],["long>=8w",o=>words(o.prompt)>=8]];
for(const strip of [false,true]){
 console.log(strip?"\n== skill name stripped from context (leak-free)":"== raw context");
 console.log("variant".padEnd(30),segs.map(([n,f])=>`${n}(n=${all.filter(f).length}) @1/@3`).join("   "));
 for(const [n,wU,wA,ad] of variants){
  const cols=segs.map(([,f])=>{const d=all.filter(f);let a=0,b=0;for(const o of d){const t=top(o,wU,wA,ad,strip);if(t[0]===o.skill)a++;if(t.slice(0,3).includes(o.skill))b++;}return `${(a/d.length*100).toFixed(1)}/${(b/d.length*100).toFixed(1)}`.padEnd(22);});
  console.log(n.padEnd(30),cols.join(" "));
 }
}
const mention=all.filter((o:any)=>(o.prevUser.join(" ")+o.prevAsst).toLowerCase().includes(o.skill)).length;
console.log(`\ncontext literally names target skill: ${(mention/all.length*100).toFixed(0)}%`);
