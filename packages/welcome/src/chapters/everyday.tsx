import { useT } from "../i18n";

/** Placeholder chapter — content agents replace the body. See change: add-welcome-tutorial. */
export default function EverydayChapter() {
  const t = useT();
  return <h1>{t("chapter.everyday.title")}</h1>;
}
