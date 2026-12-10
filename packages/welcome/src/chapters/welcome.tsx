import { useT } from "../i18n";

/** Placeholder chapter — content agents replace the body. See change: add-welcome-tutorial. */
export default function WelcomeChapter() {
  const t = useT();
  return <h1>{t("chapter.welcome.title")}</h1>;
}
