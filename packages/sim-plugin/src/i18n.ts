/**
 * SIM plugin i18n catalog — UNPREFIXED leaf keys, merged under `plugin.sim.*`.
 * It ships in the cold index chunk, so it holds the sidebar tile only; the page
 * and the settings section are lazy and bring their own table
 * (`client/page-i18n.ts`). English lives at the call sites
 * (`t(key, vars, fallback)`); zh-CN and hu keep identical key sets. {var}
 * placeholders are interpolated by `t`. See change: add-self-improvement-memory,
 * redesign-sim-page-and-agent-checks.
 */
export const catalog = {
  "zh-CN": {
    fixes: "{n} 个修复",
    needYou: "{n} 项需要你处理",
    oneFix: "1 个修复",
    oneNeedsYou: "1 项需要你处理",
    openFixes: "打开代理修复",
    title: "代理修复",
  },
  hu: {
    fixes: "{n} javítás",
    needYou: "{n} vár rád",
    oneFix: "1 javítás",
    oneNeedsYou: "1 vár rád",
    openFixes: "Ügynökjavítások megnyitása",
    title: "Ügynökjavítások",
  },
} as const;
