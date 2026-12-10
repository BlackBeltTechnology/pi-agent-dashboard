import { useT } from "../i18n";

/** Placeholder chapter — content agents replace the body. See change: add-welcome-tutorial. */
export default function ExtensionsChapter() {
  const t = useT();
  return <h1>{t("chapter.extensions.title")}</h1>;
}
