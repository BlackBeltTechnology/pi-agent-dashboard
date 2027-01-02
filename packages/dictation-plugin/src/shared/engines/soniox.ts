/** Soniox: cloud engine, streamed from the client. See change: add-dictation-plugin (design D7). */
import type { EngineDescriptor } from "../contract.js";

/** What `prepare` returns: a single-use key for one connection. */
export interface SonioxTicket {
  key: string;
}

export const soniox: EngineDescriptor = {
  id: "soniox",
  label: "Soniox",
  processing: "cloud",
  languages: [
    "af", "sq", "ar", "az", "eu", "be", "bn", "bs", "bg", "ca", "zh", "hr", "cs", "da", "nl", "en", "et", "fi", "fr", "gl", "de", "el", "gu", "he", "hi",
    "hu", "is", "id", "it", "ja", "kn", "kk", "ko", "lv", "lt", "mk", "ms", "ml", "mr", "no", "fa", "pl", "pt", "pa", "ro", "ru", "sr", "sk", "sl", "es",
    "su", "sw", "sv", "tl", "ta", "te", "th", "tr", "uk", "ur", "uz", "vi", "cy",
  ],
  mixesLanguages: true,
  acceptsHints: true,
  notes: ["Audio and hint words are sent to Soniox."],
  settings: [
    {
      kind: "secret",
      key: "apiKey",
      label: "Soniox API key",
      hint: "Stored encrypted on the dashboard server. Your browser only gets a key that expires within a minute.",
      env: "SONIOX_API_KEY",
    },
  ],
};
