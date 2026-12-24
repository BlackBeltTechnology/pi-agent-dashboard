import * as fs from "node:fs";
import { defaultSupervisorDeps, Supervisor } from "./host/supervisor.ts";
const s=new Supervisor(defaultSupervisorDeps());
for(const [n,code] of Object.entries(JSON.parse(fs.readFileSync("/tmp/bc/probe.json","utf8")) as Record<string,string>)){
 const o:any=await s.enqueue({op:"python",args:{code},timeoutSec:60,outputLimit:1e8}).promise;
 console.log("##",n,o.ok?"ok":"FAIL "+o.code+" "+o.message.slice(-900),"\n",(o.output??"").slice(-700));
}
await s.shutdown();process.exit(0);
