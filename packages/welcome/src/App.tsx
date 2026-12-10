/**
 * Tutorial shell: sticky chapter nav, theme-token layout, lazy chapter body, hash routing.
 * See change: add-welcome-tutorial (task 3.3).
 */
import { lazy, Suspense, useEffect, useMemo, useRef } from "react";
import { visibleChapters } from "./chapters/registry";
import { normalizeLang, useT } from "./i18n";
import { useChapterRoute, useGalleryRoute } from "./route";
import { type SdkLabels, SdkLabelsProvider, useDashboardLang, useDashboardStatus, useDashboardTheme } from "./sdk";

/** Hidden author/QA page (`#/specimens`): every specimen × fixture. Own chunk, evaluated only when opened. */
const Gallery = lazy(() => import("./specimens/Gallery"));

export function App() {
  const t = useT();
  useDashboardTheme();
  const lang = useDashboardLang();
  const status = useDashboardStatus();
  const mainRef = useRef<HTMLElement>(null);
  const gallery = useGalleryRoute();

  const chapters = visibleChapters(status);
  const [currentId, go] = useChapterRoute(chapters.map((c) => c.id));
  const current = chapters.find((c) => c.id === currentId) ?? (chapters[0] as (typeof chapters)[number]);

  useEffect(() => {
    document.documentElement.lang = normalizeLang(lang);
  }, [lang]);

  // Move focus to the content when the chapter changes (not on first render).
  const shown = useRef(currentId);
  useEffect(() => {
    if (shown.current === currentId) return;
    shown.current = currentId;
    mainRef.current?.focus();
  });

  const labels = useMemo<SdkLabels>(
    () => ({
      shotMissing: (id) => t("sdk.shotMissing", { id }),
      specimenPlaceholder: (id, fixture) => t("sdk.specimenPlaceholder", { id, fixture }),
      popClose: t("sdk.popClose"),
    }),
    [t],
  );

  const Chapter = current.Component;
  return (
    <SdkLabelsProvider labels={labels}>
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          mainRef.current?.focus();
        }}
      >
        {t("nav.skipToContent")}
      </a>
      <div className="layout">
        <header className="layout-header">
          <p className="layout-title">{t("app.title")}</p>
          <p className="layout-subtitle">{t("app.subtitle")}</p>
        </header>
        <nav className="layout-nav" aria-label={t("nav.label")}>
          <ol>
            {chapters.map((c) => (
              <li key={c.id}>
                <a
                  href={`#/${c.id}`}
                  aria-current={c.id === current.id ? "page" : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    go(c.id);
                  }}
                >
                  {t(c.titleKey)}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <main id="main" className="layout-main" tabIndex={-1} ref={mainRef}>
          <Suspense fallback={<p role="status">{t("chapter.loading")}</p>}>
            {gallery ? <Gallery /> : <Chapter />}
          </Suspense>
        </main>
      </div>
    </SdkLabelsProvider>
  );
}
