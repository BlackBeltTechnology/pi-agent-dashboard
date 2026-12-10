import { readFileSync } from "node:fs";
import os from "node:os";
import { execSync } from "node:child_process";
import { pipeline } from "@huggingface/transformers";
import { loadSkills } from "/Users/robson/Project/pi-agent-dashboard/node_modules/@earendil-works/pi-coding-agent/dist/core/skills.js";
import { rank, bodySnippet } from "/Users/robson/.pi/agent/extensions/skill-search/rank.ts";
const model=process.argv[2], qp=process.argv[3]??"", dp=process.argv[4]??"";
const cwd="/Users/robson/Project/pi-agent-dashboard", H=os.homedir()+"/.pi/agent";
const extra=execSync(`find ${cwd}/packages -path '*/.pi/skills' -maxdepth 4 -type d -not -path '*/node_modules/*'; ls -d ${H}/pi-hermes-memory/skills ${H}/projects-memory/pi-agent-dashboard/skills`).toString().trim().split("\n");
const skills:any[]=(loadSkills({cwd,agentDir:H,skillPaths:extra}).skills).filter((s:any)=>!s.disableModelInvocation).map((s:any)=>({...s,body:bodySnippet(s.filePath)}));
const names=new Set(skills.map(s=>s.name));
const data=JSON.parse(readFileSync("/tmp/skill-eval.json","utf8")).filter((o:any)=>names.has(o.skill)&&!o.prompt.startsWith("/")&&o.prompt.split(/\s+/).length>=8&&!/SKILL\.md|^#|^---/.test(o.prompt.slice(0,200)));
let t=Date.now();
const ex=await pipeline("feature-extraction",model,{dtype:"q8"} as any);
console.log("load ms",Date.now()-t);
const emb=async(txts:string[])=>{const out:number[][]=[];for(let i=0;i<txts.length;i+=16){const r=await ex(txts.slice(i,i+16),{pooling:"mean",normalize:true});out.push(...(r.tolist() as number[][]));}return out;};
t=Date.now();
const sv=await emb(skills.map(s=>dp+`${s.name}: ${s.description} ${s.body.slice(0,300)}`));
console.log("index ms",Date.now()-t,"skills",skills.length);
t=Date.now();
const qv=await emb(data.map((o:any)=>qp+o.prompt.slice(0,300)));
console.log("query ms each",((Date.now()-t)/data.length).toFixed(1));
const dot=(a:number[],b:number[])=>a.reduce((x,y,i)=>x+y*b[i],0);
const K=[1,3,5];const r:any={sem:{1:0,3:0,5:0},hyb:{1:0,3:0,5:0}};
data.forEach((o:any,i:number)=>{
  const sem=skills.map((s,j)=>({n:s.name,sc:dot(qv[i],sv[j])})).sort((a,b)=>b.sc-a.sc);
  const lex=rank(o.prompt.slice(0,300),skills,50);
  // RRF hybrid
  const sc=new Map<string,number>();
  sem.forEach((x,k)=>sc.set(x.n,(sc.get(x.n)??0)+1/(60+k)));
  lex.forEach((x:any,k:number)=>sc.set(x.skill.name,(sc.get(x.skill.name)??0)+1/(60+k)));
  const hyb=[...sc.entries()].sort((a,b)=>b[1]-a[1]).map(x=>x[0]);
  for(const k of K){ if(sem.slice(0,k).some(x=>x.n===o.skill))r.sem[k]++; if(hyb.slice(0,k).includes(o.skill))r.hyb[k]++; }
});
for(const m of ["sem","hyb"]) console.log(m,K.map(k=>`@${k} ${(r[m][k]/data.length*100).toFixed(1)}%`).join("  "));
console.log("n",data.length);
