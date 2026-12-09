import { test, expect } from "./fixtures.js";
import { inContainer } from "./helpers/folder-collapse.js";
import { sendPrompt, spawnFreshGitSession } from "./helpers/index.js";

// End-to-end: no oversize reconnect loop on a large session.
//
// `[[faux:spike-bloat]]` makes the faux model call `spike_bloat`
// (qa/fixtures/spike-bloat.ext.ts), which returns a 40 MiB text result. Before
// the fix, pi's `turn_end` boundary `context` preview carried that result
// several times over, the forwarded frame passed the gateway's 100 MiB
// `maxPayload`, the socket closed, the session re-registered and was wiped
// ("No messages yet"), and the loop repeated. Now the bridge strips the
// boundary payload and caps every frame at 64 MiB.
//
// See change: bound-bridge-event-payloads (test-plan #F3).
const PLAIN_TEXT_MARKER = "The quick brown faux jumps over the lazy dog.";

test.describe("oversize turn_end", () => {
  test("F3: a 40 MiB tool result completes without a rejection or session reset", async ({ page }) => {
    test.setTimeout(180_000);
    const card = await spawnFreshGitSession(page);
    await card.click();

    await sendPrompt(page, "[[faux:plain-text]] warm up");
    await expect(page.getByText(PLAIN_TEXT_MARKER).first()).toBeVisible({ timeout: 30_000 });

    await sendPrompt(page, "[[faux:spike-bloat]] tell me the details");
    await expect(page.getByText("spike bloat done").first()).toBeVisible({ timeout: 120_000 });

    // The 40 MiB tool call itself succeeded: the faux reply follows an ERROR
    // tool result too, so the reply alone proves nothing. Newest session file
    // holding a spike_bloat result; its toolResult line is ~40 MiB, so only
    // small fields are extracted in the container.
    const result = inContainer(
      'f=$(ls -t $(grep -rl \'"toolName":"spike_bloat"\' "$HOME/.pi/agent/sessions") | head -1); ' +
        'grep \'"role":"toolResult"\' "$f" | grep \'"toolName":"spike_bloat"\' | grep -oE \'"isError":(true|false)|bloat [0-9]+ bytes\' | sort -u',
    );
    expect(result).toContain('"isError":false');
    expect(result).toContain(`bloat ${40 * 1024 * 1024} bytes`);
    expect(result).not.toContain('"isError":true');

    // The earlier turn is still rendered: no wipe-and-replay reset.
    await expect(page.getByText(PLAIN_TEXT_MARKER).first()).toBeVisible();
    await expect(page.getByText("No messages yet")).toHaveCount(0);

    // grep in the container: server.log can exceed execFileSync's default buffer.
    // An unreadable log fails the test (non-zero exit); grep's "no match" (1) is clean.
    const hits = inContainer(
      'f="$HOME/.pi/dashboard/server.log"; test -r "$f" || exit 2; grep -E "frame rejected|Max payload" "$f"; [ $? -le 1 ]',
    );
    expect(hits.trim()).toBe("");
  });
});
