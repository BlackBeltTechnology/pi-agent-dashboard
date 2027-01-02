/**
 * Dictation in a real browser: Chromium's fake microphone, and a scripted Soniox in
 * place of the real one. See change: add-dictation-plugin.
 */
import { expect, type Page } from "@playwright/test";

const FAKE_DEVICE = "--use-fake-device-for-media-stream";
/**
 * `test.use(FAKE_MIC)`: a working microphone that beeps. The second flag answers the permission
 * prompt (the headless shell has none and refuses without it), whatever the context grants.
 * macOS: these captures hang in a session without a desktop login; run the browser in Linux there.
 */
export const FAKE_MIC = { launchOptions: { args: [FAKE_DEVICE, "--use-fake-ui-for-media-stream"] } };
/** `test.use(DENIED_MIC)`: the user says no. */
export const DENIED_MIC = { launchOptions: { args: [FAKE_DEVICE, "--use-fake-ui-for-media-stream=deny"] } };

export const mic = (page: Page) => page.getByTestId("dictation-mic");
export const strip = (page: Page) => page.getByTestId("dictation-strip");
export const draft = (page: Page) => page.getByTestId("composer-root").getByRole("textbox");

export interface FakeSoniox {
  /** Samples of audio received. */
  samples(): number;
  prepares(): number;
  say(text: string, final?: boolean): void;
}

/** Answer status and prepare as a ready Soniox would, and take its WebSocket. Call before the page loads. */
export async function fakeSoniox(page: Page): Promise<FakeSoniox> {
  await page.addInitScript(() => localStorage.setItem("pi-dictation-device", JSON.stringify({ engine: "soniox", language: "en" })));
  await page.route("**/api/plugins/dictation/status*", (route) => route.fulfill({ json: { engines: { soniox: { state: "ready", keySource: "store" } } } }));
  let prepares = 0;
  await page.route("**/api/plugins/dictation/prepare", (route) => {
    prepares++;
    return route.fulfill({ json: { ticket: { key: `temporary-${prepares}` } } });
  });
  let samples = 0;
  let send: (tokens: { text: string; is_final: boolean }[]) => void = () => {
    throw new Error("no Soniox connection");
  };
  await page.routeWebSocket("wss://stt-rt.soniox.com/**", (ws) => {
    send = (tokens) => ws.send(JSON.stringify({ tokens }));
    ws.onMessage((message) => {
      if (typeof message !== "string") samples += message.length / 2;
      else if (message.includes('"finalize"')) send([{ text: "<fin>", is_final: true }]);
    });
  });
  return { samples: () => samples, prepares: () => prepares, say: (text, final = true) => send([{ text: ` ${text}`, is_final: final }]) };
}

/** Start, and wait until audio reaches the engine. */
export async function startDictation(page: Page, soniox: FakeSoniox): Promise<void> {
  const before = soniox.samples();
  await mic(page).click();
  await expect(mic(page)).toHaveAttribute("data-phase", "recording", { timeout: 15_000 });
  await expect.poll(() => soniox.samples(), { timeout: 15_000 }).toBeGreaterThan(before);
}
