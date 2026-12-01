// Asks the parent session one question and returns how it closed.
// The task text carries the timeout in seconds (default 120).
// Plain JS syntax (valid TS) so any loader runs it. See change: adopt-flow-parent-mailbox (F14).
export default async function (input, ctx) {
  const timeoutS = Number.parseInt(String(input?.timeout ?? ""), 10) || 120;
  const r = await ctx.parent.ask({
    question: "E2E: ship or rework?",
    options: ["ship", "rework"],
    timeoutS,
    default: "rework",
  });
  return { via: String(r?.via ?? ""), answer: String(r?.answer ?? "") };
}
