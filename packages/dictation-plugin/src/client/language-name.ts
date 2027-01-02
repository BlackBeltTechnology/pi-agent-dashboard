/** `hu` → "Hungarian" in the browser's language; the code itself when unknown. See change: add-dictation-plugin. */
export function languageName(code: string): string {
  try {
    return new Intl.DisplayNames([document.documentElement.lang || navigator.language, "en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}
