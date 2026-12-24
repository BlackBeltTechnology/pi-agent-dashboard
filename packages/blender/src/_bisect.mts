import * as fs from "node:fs"; import * as path from "node:path";
import { writeZip } from "./craft/zip.js"; import { defaultSupervisorDeps, Supervisor } from "./host/supervisor.js";
const walk=(d:string):string[]=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.name==="__pycache__"?[]:e.isDirectory()?walk(d+"/"+e.name):[d+"/"+e.name]);
const tree=[...walk(".pi/skills"),...walk("python-tests")].filter(f=>/\.(py|json)$/.test(f));
const zip=writeZip(tree.map(name=>({name,bytes:new Uint8Array(fs.readFileSync(name))})));
const s=new Supervisor(defaultSupervisorDeps());
const go=async(t:string,n:number)=>{const code=`
import ast,sys,zipfile,shutil
shutil.rmtree("/tmp/pkg",ignore_errors=True); zipfile.ZipFile("/in/p.zip").extractall("/tmp/pkg")
f="/tmp/pkg/python-tests/${t}"; src=open(f).read(); tree=ast.parse(src); N=${n}
if N<0: print(len(tree.body))
else:
    print("NEXT", ast.get_source_segment(src,tree.body[min(N,len(tree.body))-1])[:300])
    tree.body=tree.body[:N]; sys.argv=["b","--"]
    try: exec(compile(tree,f,"exec"),{"__name__":"__main__","__file__":f})
    except SystemExit as e: print("EXIT",e)
`; await s.enqueue({op:"reset",args:{mode:"factory"},timeoutSec:60,outputLimit:1}).promise;
 return await s.enqueue({op:"python",args:{code},timeoutSec:100,outputLimit:1e8,stage:async()=>({files:{"/in/p.zip":zip}})}).promise as any;};
for(const t of process.argv.slice(2)){
 const total=+(await go(t,-1)).output.trim().split("\n").pop(); let lo=0,hi=total;
 const crash=async(n:number)=>{const o=await go(t,n);return !o.ok&&o.code==="session-crashed"};
 if(!(await crash(total))){const o=await go(t,total);console.log(t,"no crash",o.ok,o.message?.slice(-300));continue;}
 while(hi-lo>1){const m=(lo+hi)>>1; if(await crash(m))hi=m;else lo=m;}
 const f=fs.readFileSync("python-tests/"+t,"utf8"); console.log("##",t,"crash at stmt",hi,"/",total);
 const o=await s.enqueue({op:"python",args:{code:`import ast
src=${JSON.stringify(f)}
print(ast.get_source_segment(src,ast.parse(src).body[${hi-1}])[:600])`},timeoutSec:30,outputLimit:1}).promise as any; console.log(o.output);
}
await s.shutdown(); process.exit(0);
