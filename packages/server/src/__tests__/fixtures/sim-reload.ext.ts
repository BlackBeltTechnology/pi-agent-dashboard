/**
 * Test-only pi extension: `/sim-test-reload` calls `ctx.reload()`. pi's
 * built-in `/reload` is a TUI command, unavailable over RPC; only a command
 * handler's ctx can reload. See change: add-self-improvement-memory (F12).
 */
export default function simReloadCommand(pi: { registerCommand: (name: string, cmd: unknown) => void }): void {
  pi.registerCommand("sim-test-reload", {
    description: "reload the extension runtime (test fixture)",
    handler: async (_args: string, ctx: { reload: () => Promise<void> }) => {
      await ctx.reload();
    },
  });
}
