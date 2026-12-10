import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { spawn } from "node:child_process";
import os from "node:os";
import { rank } from "/Users/robson/.pi/agent/extensions/skill-search/rank.ts";
const HOME=os.homedir(), A=HOME+"/.pi/agent";
const CAT:any[]=JSON.parse(readFileSync("catalogue.json","utf8"));
const GLOBAL=[A+"/skills/",A+"/pi-hermes-memory/skills/",A+"/npm/",A+"/git/",HOME+"/.claude/skills/"];
const PIN=new Set(["plan-proposal","openspec-propose","doubt-driven-review","frontend-mockup-loop-dashboard","ship-change","ship-it","pi-dashboard","scenario-design","implement","browser","applescript-mail-draft","project-mail","video-transcription"]);
const root=(cwd:string)=>cwd.replace(/\/\.worktrees\/.*$/,"");
const catCache=new Map<string,any[]>();
function catalogueFor(cwd:string){ const r=root(cwd||HOME); if(catCache.has(r))return catCache.get(r)!;
  const pm=A+"/projects-memory/"+r.split("/").pop()+"/skills/";
  const c=CAT.filter(s=>GLOBAL.some(g=>s.filePath.startsWith(g))||(r!==HOME&&s.filePath.startsWith(r+"/"))||s.filePath.startsWith(pm)); catCache.set(r,c); return c; }
const words=(s:string)=>s.split(/\s+/).filter(Boolean).length;
let data=JSON.parse(readFileSync("/tmp/skill-eval-big.json","utf8")).filter((o:any)=>!["edit","write"].includes(o.how)&&!o.prompt.startsWith("/")&&!/SKILL\.md|^#|^---|^Base directory/.test(o.prompt.slice(0,200)));
data=data.map((o:any)=>({...o,cat:catalogueFor(o.cwd)})).filter((o:any)=>o.cat.some((s:any)=>s.name===o.skill));
const scores=(q:string,c:any[])=>new Map(rank(q,c,80).map((h:any)=>[h.skill.name,h.score]));
function implTop(o:any,q?:string){ // lexical, context only for short prompts
  const sp=scores((q??o.prompt).slice(0,300),o.cat); if(q||words(o.prompt)>=8) return [...sp.entries()].sort((a,b)=>b[1]-a[1]).map(x=>x[0]);
  const su=scores(o.prevUser.join(" ").slice(0,500),o.cat), sa=scores(o.prevAsst.slice(-400),o.cat), m=new Map(sp);
  for(const [k,v] of su)m.set(k,(m.get(k)??0)+v); for(const [k,v] of sa)m.set(k,(m.get(k)??0)+0.5*v);
  return [...m.entries()].sort((a,b)=>b[1]-a[1]).map(x=>x[0]); }
const pct=(a:number,n:number)=>(a/n*100).toFixed(1)+"%";
// ---------- Part 1: lexical on full set ----------
const sizes=data.map((o:any)=>o.cat.length); sizes.sort((a:number,b:number)=>a-b);
console.log(`samples ${data.length}, distinct skills ${new Set(data.map((o:any)=>o.skill)).size}, projects ${new Set(data.map((o:any)=>root(o.cwd||""))).size}, catalogue size median ${sizes[sizes.length>>1]} (min ${sizes[0]} max ${sizes.at(-1)})`);
for(const [n,f] of [["all",()=>true],["short<8w",(o:any)=>words(o.prompt)<8],["long>=8w",(o:any)=>words(o.prompt)>=8]] as const){
  const d=data.filter(f as any); let a=0,b=0,p=0;
  for(const o of d){const t=implTop(o); if(t[0]===o.skill)a++; if(t.slice(0,3).includes(o.skill))b++; if(PIN.has(o.skill)||t.slice(0,3).includes(o.skill))p++;}
  console.log(`lexical ${n.padEnd(9)} n=${String(d.length).padEnd(5)} @1 ${pct(a,d.length)}  @3 ${pct(b,d.length)}  pinned∪@3 ${pct(p,d.length)}`);
}
if(process.argv[2]!=="llm") process.exit(0);
// ---------- Part 2: LLM simulation on a seeded subset ----------
let seed=42; const rnd=()=>((seed=(seed*1103515245+12345)%2147483648)/2147483648);
const sub=[...data].sort(()=>rnd()-0.5).slice(0,+(process.env.N??300)).map((o:any,i:number)=>({...o,id:i}));
mkdirSync("llm",{recursive:true});
const esc=(s:string)=>s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
const fullIndex=(c:any[])=>"<available_skills>\n"+c.map(s=>`  <skill>\n    <name>${esc(s.name)}</name>\n    <description>${esc(s.description)}</description>\n  </skill>`).join("\n")+"\n</available_skills>";
const pinnedIdx=(c:any[])=>c.filter(s=>PIN.has(s.name)).map(s=>`- ${s.name}: ${s.description.slice(0,110)}`).join("\n");
const req=(o:any,hint:string)=>`### id=${o.id}\n[previous assistant message, tail]: ${o.prevAsst.slice(-300).replace(/\s+/g," ")}\n[user request]: ${o.prompt.slice(0,700)}${hint}`;
function hintFor(o:any){ if(words(o.prompt)<6) return ""; const h=rank(o.prompt.slice(0,300),o.cat,3).filter((x:any)=>x.score>=6); return h.length?`\n[Likely skills hint]: ${h.map((x:any)=>x.skill.name).join(", ")}`:""; }
const run=(sys:string,user:string,tag:string)=>new Promise<string>((res)=>{ const sf=`llm/${tag}.sys.txt`; writeFileSync(sf,sys);
  const ch=spawn("pi",["-p","-ne","-ns","-nc","-nt","--no-session","--model",process.env.MODEL??"anthropic/claude-haiku-5-5","--system-prompt","You are a skill router for a coding agent.","--append-system-prompt",sf,user],{stdio:["ignore","pipe","pipe"]});
  let out="",err=""; const t=setTimeout(()=>ch.kill(),240000);
  ch.stdout.on("data",d=>out+=d); ch.stderr.on("data",d=>err+=d);
  ch.on("close",()=>{clearTimeout(t);writeFileSync(`llm/${tag}.out.txt`,out||("ERR "+err));res(out);});});
const parse=(s:string)=>{const m=s.match(/\{[\s\S]*\}/);try{return m?JSON.parse(m[0]):{};}catch{return{};}};
const groups=new Map<string,any[]>(); for(const o of sub){const k=root(o.cwd||"");(groups.get(k)??groups.set(k,[]).get(k)!).push(o);}
const batches:any[][]=[]; for(const g of groups.values()) for(let i=0;i<g.length;i+=25) batches.push(g.slice(i,i+25));
const native:any={}, impl:any={};
const tasks=batches.flatMap((b,bi)=>[
 async()=>{ const sys=`The agent has these skills installed (this is exactly what it sees in its system prompt):\n${fullIndex(b[0].cat)}\n\nFor each request below, decide which skill the agent should load. Return ONLY JSON: {"<id>": ["best","2nd","3rd"], ...} using exact skill names; use [] if no skill fits.`;
   Object.assign(native,parse(await run(sys,b.map(o=>req(o,"")).join("\n\n"),`native-${bi}`))); },
 async()=>{ const sys=`The agent sees only these pinned skills in its system prompt:\n${pinnedIdx(b[0].cat)}\n\nOther skills (${b[0].cat.length} installed in total) are reachable only through a skill_search(query) keyword tool. Some requests carry a "Likely skills hint" from automatic keyword matching (may be wrong).\nFor each request decide: pick a skill you can see (pinned or hinted), OR write a short keyword query for skill_search, OR none. Return ONLY JSON: {"<id>": {"pick": "<skill name or null>", "query": "<keywords or null>"}, ...}`;
   Object.assign(impl,parse(await run(sys,b.map(o=>req(o,hintFor(o))).join("\n\n"),`impl-${bi}`))); },
]);
let i=0; await Promise.all(Array.from({length:6},async()=>{while(i<tasks.length)await tasks[i++]();}));
const segs:[string,(o:any)=>boolean][]=[["all",()=>true],["short<8w",o=>words(o.prompt)<8],["long>=8w",o=>words(o.prompt)>=8]];
let missing=0;
for(const [n,f] of segs){ const d=sub.filter(f); let n1=0,n3=0,i1=0,i3=0,srch=0;
  for(const o of d){ const nv:string[]=native[o.id]??[]; if(!native[o.id])missing++;
    if(nv[0]===o.skill)n1++; if(nv.slice(0,3).includes(o.skill))n3++;
    const iv=impl[o.id]??{}; let list:string[]=[];
    if(iv.pick) list=[iv.pick]; else if(iv.query){srch++; list=implTop(o,iv.query).slice(0,3);}
    if(list[0]===o.skill)i1++; if(list.slice(0,3).includes(o.skill)||(iv.pick===o.skill))i3++; }
  console.log(`LLM ${n.padEnd(9)} n=${String(d.length).padEnd(4)} native(full index) @1 ${pct(n1,d.length)} @3 ${pct(n3,d.length)} | implemented(pinned+hint+search) @1 ${pct(i1,d.length)} @3 ${pct(i3,d.length)}  searched ${pct(srch,d.length)}`);
}
console.log("unparsed native answers:",missing, " batches:",batches.length);
