import { appendFileSync } from "node:fs";
export default function (pi: any) {
  pi.on("before_provider_request", (event: any) => {
    const p = event.payload ?? event;
    const sys = JSON.stringify(p.system ?? p.systemInstruction ?? p.instructions ?? p.messages?.[0] ?? "");
    appendFileSync("/tmp/payload.log", JSON.stringify({ tag: process.env.TAG, total: JSON.stringify(p).length, sys: sys.length, tools: JSON.stringify(p.tools ?? "").length }) + "\n");
  });
}
